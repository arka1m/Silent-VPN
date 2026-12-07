#!/usr/bin/env python3
"""
SILENT VPN — Local In-App VPN Engine Daemon (127.0.0.1:41990)
Bridges the SILENT VPN UI/Dashboard to real OS-level transport engines:
  - xray (VLESS + REALITY TCP 443 + TLS Fragmentation + Chrome uTLS)
  - sslocal (Shadowsocks-2022 AEAD)
  - wg-quick / wireguard.exe (WireGuard / WireGuard-over-TCP-443)

Security guarantees:
  - Binds strictly to loopback 127.0.0.1:41990.
  - Private keys are generated and stored locally under ~/.silentvpn/keys/ and NEVER sent to the API.
  - Never reports 'connected' unless the underlying transport process is genuinely running.
"""

import base64
import hashlib
import os
import platform
import shutil
import subprocess
import threading
import time
import zipfile
from collections import deque
from pathlib import Path
from typing import IO, Literal

import httpx
import uvicorn
from cryptography.hazmat.primitives.asymmetric import x25519
from cryptography.hazmat.primitives.serialization import (
    Encoding,
    NoEncryption,
    PrivateFormat,
    PublicFormat,
)
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

HOME_DIR = Path.home() / ".silentvpn"
KEYS_DIR = HOME_DIR / "keys"
BIN_DIR = HOME_DIR / "bin"
CONF_DIR = HOME_DIR / "configs"
LOGS_DIR = HOME_DIR / "logs"
for _d in (HOME_DIR, KEYS_DIR, BIN_DIR, CONF_DIR, LOGS_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def _key_file_for_pub(public_key: str) -> Path:
    digest = hashlib.sha256(public_key.strip().encode("utf-8")).hexdigest()[:24]
    return KEYS_DIR / f"{digest}.key"


def detect_binaries() -> dict[str, str | None]:
    """Finds installed transport binaries in PATH, ~/.silentvpn/bin, or standard Windows paths."""
    is_win = platform.system().lower().startswith("win")
    exe_suffix = ".exe" if is_win else ""

    def _find(name: str, extra_paths: list[Path] | None = None) -> str | None:
        local_bin = BIN_DIR / f"{name}{exe_suffix}"
        if local_bin.is_file():
            return str(local_bin)
        found = shutil.which(name)
        if found:
            return found
        if extra_paths:
            for p in extra_paths:
                if p.is_file():
                    return str(p)
        return None

    return {
        "xray": _find("xray"),
        "sslocal": _find("sslocal"),
        "wg": _find("wg", [Path(r"C:\Program Files\WireGuard\wg.exe")]),
        "wg_quick": None if is_win else _find("wg-quick"),
        "wireguard_exe": (
            _find("wireguard", [Path(r"C:\Program Files\WireGuard\wireguard.exe")])
            if is_win
            else None
        ),
    }


class LocalEngineState:
    def __init__(self) -> None:
        self.process: subprocess.Popen | None = None
        self.secondary_process: subprocess.Popen | None = None
        self.log_handle: IO[str] | None = None
        self.log_path: Path | None = None
        self.state: str = "disconnected"
        self.active_device_id: int | None = None
        self.active_server_id: str | None = None
        self.active_transport: str | None = None
        self.endpoint: str | None = None
        self.assigned_ip: str | None = None
        self.connected_at: float | None = None
        self.last_error: str | None = None
        self.logs: deque[str] = deque(maxlen=40)
        self.installer: dict = {
            "state": "idle",
            "bytes_downloaded": 0,
            "total_bytes": 0,
            "percent": 0,
            "message": "",
        }

    def refresh_process_health(self) -> None:
        if self.process is not None:
            rc = self.process.poll()
            if rc is not None:
                self.logs.append(f"[engine] primary transport exited with code {rc}")
                self.last_error = f"Transport process exited unexpectedly (code {rc})."
                self.stop()

    def stop(self) -> None:
        for proc in (self.secondary_process, self.process):
            if proc is not None and proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    proc.kill()
        if self.log_handle is not None:
            try:
                self.log_handle.close()
            except OSError:
                pass
        self.process = None
        self.secondary_process = None
        self.log_handle = None
        self.state = "disconnected"
        self.active_device_id = None
        self.active_server_id = None
        self.active_transport = None
        self.endpoint = None
        self.assigned_ip = None
        self.connected_at = None


engine_state = LocalEngineState()

app = FastAPI(title="SILENT VPN Local Engine", version="0.3.1")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def allow_private_network_access(request: Request, call_next):
    response = await call_next(request)
    if request.headers.get("access-control-request-private-network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


class KeygenResponse(BaseModel):
    public_key: str
    key_stored_locally: bool


class ConnectRequest(BaseModel):
    api_base_url: str = "http://127.0.0.1:8000/api/v1"
    access_token: str
    device_id: int
    device_public_key: str | None = None
    transport_mode: Literal[
        "vless-reality",
        "shadowsocks-2022",
        "wireguard",
        "wireguard-over-tls443",
    ] = "vless-reality"


def _spawn_transport(cmd: list[str], log_file: Path) -> subprocess.Popen:
    """Starts a transport binary redirecting stdout/stderr to a log file (prevents pipe deadlocks)."""
    handle = open(log_file, "w", encoding="utf-8", errors="replace")
    popen_kwargs: dict = {
        "stdout": handle,
        "stderr": subprocess.STDOUT,
    }
    if platform.system().lower().startswith("win"):
        popen_kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)

    proc = subprocess.Popen(cmd, **popen_kwargs)
    time.sleep(0.7)
    if proc.poll() is not None:
        handle.close()
        err_text = log_file.read_text(encoding="utf-8", errors="replace")[-500:]
        raise HTTPException(
            status_code=500,
            detail=f"Transport failed to start (code {proc.returncode}): {err_text}",
        )
    engine_state.log_handle = handle
    engine_state.log_path = log_file
    return proc


@app.get("/local/status")
def get_local_status() -> dict:
    engine_state.refresh_process_health()
    uptime = (
        int(time.time() - engine_state.connected_at)
        if engine_state.state == "connected" and engine_state.connected_at
        else 0
    )
    bins = detect_binaries()
    return {
        "daemon_online": True,
        "platform": platform.system().lower(),
        "tunnel_state": engine_state.state,
        "active_device_id": engine_state.active_device_id,
        "active_server_id": engine_state.active_server_id,
        "active_transport": engine_state.active_transport,
        "endpoint": engine_state.endpoint,
        "assigned_ip": engine_state.assigned_ip,
        "uptime_seconds": uptime,
        "socks_proxy": (
            "127.0.0.1:10808"
            if engine_state.state == "connected"
            and engine_state.active_transport in ("vless-reality", "wireguard-over-tls443")
            else "127.0.0.1:10810"
            if engine_state.state == "connected"
            and engine_state.active_transport == "shadowsocks-2022"
            else None
        ),
        "http_proxy": (
            "127.0.0.1:10809"
            if engine_state.state == "connected"
            and engine_state.active_transport in ("vless-reality", "wireguard-over-tls443")
            else None
        ),
        "installed_binaries": bins,
        "installer": dict(engine_state.installer),
        "last_error": engine_state.last_error,
        "recent_logs": list(engine_state.logs),
    }


@app.post("/local/keygen", response_model=KeygenResponse)
def generate_local_device_keypair() -> KeygenResponse:
    priv = x25519.X25519PrivateKey.generate()
    priv_b64 = base64.b64encode(
        priv.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
    ).decode("ascii")
    pub_b64 = base64.b64encode(
        priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    ).decode("ascii")

    key_path = _key_file_for_pub(pub_b64)
    key_path.write_text(priv_b64, encoding="utf-8")
    if not platform.system().lower().startswith("win"):
        os.chmod(key_path, 0o600)

    engine_state.logs.append(f"[keygen] stored local Curve25519 private key in {key_path.name}")
    return KeygenResponse(public_key=pub_b64, key_stored_locally=True)


@app.post("/local/connect")
def connect_local_tunnel(payload: ConnectRequest) -> dict:
    engine_state.refresh_process_health()
    if engine_state.state == "connected":
        engine_state.stop()

    engine_state.last_error = None
    bins = detect_binaries()

    try:
        with httpx.Client(timeout=10.0, trust_env=False) as client:
            resp = client.get(
                f"{payload.api_base_url.rstrip('/')}/devices/{payload.device_id}/config",
                params={"transport": payload.transport_mode},
                headers={"Authorization": f"Bearer {payload.access_token}"},
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Control Plane API unreachable: {exc}",
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(status_code=resp.status_code, detail=resp.text)
    cfg = resp.json()

    if not cfg.get("deployment_ready"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=cfg.get("notice") or "Target server/VM node is not online.",
        )

    config_text = cfg["config_text"]
    if "<INSERT_LOCAL_DEVICE_PRIVATE_KEY>" in config_text:
        if not payload.device_public_key:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="WireGuard mode requires device_public_key to load local private key.",
            )
        key_path = _key_file_for_pub(payload.device_public_key)
        if not key_path.is_file():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Local private key not found on this machine. Register the device using the local daemon keygen.",
            )
        config_text = config_text.replace(
            "<INSERT_LOCAL_DEVICE_PRIVATE_KEY>", key_path.read_text(encoding="utf-8").strip()
        )

    if payload.transport_mode == "vless-reality":
        xray_bin = bins.get("xray")
        if not xray_bin:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"xray binary not found. Place xray executable in {BIN_DIR} or PATH.",
            )
        conf_path = CONF_DIR / f"dev{payload.device_id}-vless-reality.json"
        conf_path.write_text(config_text, encoding="utf-8")
        engine_state.process = _spawn_transport(
            [xray_bin, "run", "-c", str(conf_path)],
            LOGS_DIR / "xray.log",
        )

    elif payload.transport_mode == "shadowsocks-2022":
        ss_bin = bins.get("sslocal")
        if not ss_bin:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"sslocal binary not found. Place shadowsocks-rust sslocal in {BIN_DIR} or PATH.",
            )
        conf_path = CONF_DIR / f"dev{payload.device_id}-ss2022.json"
        conf_path.write_text(config_text, encoding="utf-8")
        engine_state.process = _spawn_transport(
            [ss_bin, "-c", str(conf_path)],
            LOGS_DIR / "sslocal.log",
        )

    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="For kernel WireGuard interface elevation, download the generated .conf or run silent_vpn_cli.py --connect with Administrator/sudo privileges.",
        )

    engine_state.state = "connected"
    engine_state.active_device_id = payload.device_id
    engine_state.active_server_id = cfg["server_id"]
    engine_state.active_transport = payload.transport_mode
    engine_state.endpoint = cfg.get("endpoint")
    engine_state.assigned_ip = cfg.get("assigned_address")
    engine_state.connected_at = time.time()
    engine_state.logs.append(
        f"[engine] connected {payload.transport_mode} -> {cfg.get('endpoint')}"
    )
    return get_local_status()


@app.post("/local/disconnect")
def disconnect_local_tunnel() -> dict:
    engine_state.stop()
    engine_state.logs.append("[engine] tunnel disconnected")
    return get_local_status()


def _run_xray_install_worker(url: str, part_path: Path, exe_name: str, target_bin: Path, is_win: bool) -> None:
    try:
        engine_state.installer = {
            "state": "downloading",
            "bytes_downloaded": 0,
            "total_bytes": 0,
            "percent": 0,
            "message": "Connecting to XTLS/Xray-core release...",
        }
        timeout = httpx.Timeout(connect=20.0, read=60.0, write=20.0, pool=20.0)
        with httpx.Client(follow_redirects=True, timeout=timeout) as client:
            with client.stream("GET", url) as resp:
                resp.raise_for_status()
                total = int(resp.headers.get("content-length") or 0)
                downloaded = 0
                with open(part_path, "wb") as out_fh:
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        out_fh.write(chunk)
                        downloaded += len(chunk)
                        pct = int((downloaded * 100) / total) if total > 0 else 0
                        engine_state.installer = {
                            "state": "downloading",
                            "bytes_downloaded": downloaded,
                            "total_bytes": total,
                            "percent": min(pct, 99),
                            "message": f"Downloading {downloaded // 1024} KB"
                            + (f" / {total // 1024} KB" if total > 0 else ""),
                        }

        engine_state.installer = {
            "state": "extracting",
            "bytes_downloaded": downloaded,
            "total_bytes": total or downloaded,
            "percent": 99,
            "message": f"Extracting {exe_name}...",
        }
        with zipfile.ZipFile(part_path, "r") as zf:
            names = zf.namelist()
            match = next((n for n in names if n.endswith(exe_name)), None)
            if not match:
                raise RuntimeError(f"{exe_name} not found inside archive")
            zf.extract(match, BIN_DIR)
            extracted = BIN_DIR / match
            if extracted != target_bin:
                shutil.move(str(extracted), str(target_bin))

        if not is_win:
            os.chmod(target_bin, 0o755)

        ver = subprocess.run(
            [str(target_bin), "version"],
            check=True,
            capture_output=True,
            text=True,
        )
        first_line = ver.stdout.strip().splitlines()[0] if ver.stdout else "installed"
        engine_state.logs.append(f"[installer] installed {first_line}")
        engine_state.installer = {
            "state": "ready",
            "bytes_downloaded": downloaded,
            "total_bytes": total or downloaded,
            "percent": 100,
            "message": first_line,
        }
    except Exception as exc:
        engine_state.installer = {
            "state": "error",
            "bytes_downloaded": engine_state.installer.get("bytes_downloaded", 0),
            "total_bytes": engine_state.installer.get("total_bytes", 0),
            "percent": 0,
            "message": str(exc),
        }
        engine_state.logs.append(f"[installer] error: {exc}")
    finally:
        if part_path.exists():
            try:
                part_path.unlink()
            except OSError:
                pass


@app.post("/local/install-xray")
def install_xray_binary() -> dict:
    """
    Starts a non-blocking download of the official XTLS/Xray-core binary into ~/.silentvpn/bin/.
    Progress is reported via GET /local/status -> installer.
    """
    if engine_state.installer.get("state") in ("downloading", "extracting"):
        return {"status": "in_progress", "local_status": get_local_status()}

    sys_name = platform.system().lower()
    machine = platform.machine().lower()
    is_win = sys_name.startswith("win")

    if is_win:
        asset_name = "Xray-windows-64.zip"
        exe_name = "xray.exe"
    elif sys_name == "darwin":
        asset_name = (
            "Xray-macos-arm64-v8a.zip"
            if ("arm" in machine or "aarch64" in machine)
            else "Xray-macos-64.zip"
        )
        exe_name = "xray"
    elif sys_name == "linux":
        asset_name = (
            "Xray-linux-arm64-v8a.zip"
            if ("arm" in machine or "aarch64" in machine)
            else "Xray-linux-64.zip"
        )
        exe_name = "xray"
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported OS for auto-install: {sys_name}")

    url = f"https://github.com/XTLS/Xray-core/releases/latest/download/{asset_name}"
    part_path = CONF_DIR / f"{asset_name}.part"
    target_bin = BIN_DIR / exe_name

    worker = threading.Thread(
        target=_run_xray_install_worker,
        args=(url, part_path, exe_name, target_bin, is_win),
        daemon=True,
    )
    worker.start()
    return {"status": "started", "local_status": get_local_status()}


@app.post("/local/public-ip")
def check_real_public_ip() -> dict:
    engine_state.refresh_process_health()
    proxy_url = None
    if engine_state.state == "connected":
        if engine_state.active_transport in ("vless-reality", "wireguard-over-tls443"):
            proxy_url = "http://127.0.0.1:10809"
    try:
        with httpx.Client(proxy=proxy_url, timeout=6.0, trust_env=False) as client:
            res = client.get("https://api.ipify.org")
            res.raise_for_status()
            return {
                "public_ip": res.text.strip(),
                "via_tunnel": bool(proxy_url),
            }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Public IP check failed: {exc}") from exc


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=41990)
