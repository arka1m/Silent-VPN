#!/usr/bin/env python3
"""
SILENT VPN — Local Real Xray Exit Node Runner (Self-Test / Local VM Mode)
Runs a genuine Xray-core VLESS + REALITY + xtls-rprx-vision + Shadowsocks-2022
exit server locally on 127.0.0.1:19443 / 19444, syncs registered device UUIDs/PSKs
from the FastAPI Control Plane, and reports live heartbeats so you can establish
and test a real encrypted tunnel directly inside the SILENT VPN app with zero VPS.
"""

import base64
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path
import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_ENV = ROOT_DIR / "backend" / ".env"

CONTROL_PLANE_URL = os.environ.get("CONTROL_PLANE_URL", "http://127.0.0.1:8000/api/v1")
SERVER_ID = os.environ.get("SILENT_SERVER_ID", "local-dev-01")
ENDPOINT_HOST = os.environ.get("SILENT_ENDPOINT_HOST", "127.0.0.1")
REALITY_PORT = int(os.environ.get("REALITY_PORT", "19443"))
SS_PORT = int(os.environ.get("SS_PORT", "19444"))
REALITY_SNI = os.environ.get("REALITY_SNI", "www.cloudflare.com")

NODE_DIR = Path.home() / ".silentvpn" / "node"
BIN_DIR = Path.home() / ".silentvpn" / "bin"
NODE_DIR.mkdir(parents=True, exist_ok=True)


def load_node_secret() -> str:
    env_secret = os.environ.get("NODE_AGENT_SHARED_SECRET", "").strip()
    if env_secret:
        return env_secret
    if BACKEND_ENV.is_file():
        for line in BACKEND_ENV.read_text(encoding="utf-8").splitlines():
            if line.startswith("NODE_AGENT_SHARED_SECRET="):
                return line.split("=", 1)[1].strip()
    raise RuntimeError("NODE_AGENT_SHARED_SECRET not found in env or backend/.env")


def find_xray_binary() -> str:
    exe = "xray.exe" if sys.platform.startswith("win") else "xray"
    local_bin = BIN_DIR / exe
    if local_bin.is_file():
        return str(local_bin)
    found = shutil.which("xray")
    if found:
        return found
    raise FileNotFoundError(f"xray binary not found in {BIN_DIR} or PATH.")


def ensure_node_keys(xray_bin: str) -> tuple[str, str, str, str]:
    priv_file = NODE_DIR / "reality_private.key"
    pub_file = NODE_DIR / "reality_public.key"
    sid_file = NODE_DIR / "reality_short_id"
    ss_file = NODE_DIR / "ss2022_server.psk"

    if not priv_file.is_file() or not pub_file.is_file():
        out = subprocess.run([xray_bin, "x25519"], check=True, capture_output=True, text=True).stdout
        priv = ""
        pub = ""
        for line in out.splitlines():
            if "Private" in line:
                priv = line.split(":", 1)[1].strip()
            elif "Public" in line or "Password" in line:
                pub = line.split(":", 1)[1].strip()
        if not priv or not pub:
            raise RuntimeError(f"Failed to parse xray x25519 output: {out}")
        priv_file.write_text(priv, encoding="utf-8")
        pub_file.write_text(pub, encoding="utf-8")

    if not sid_file.is_file():
        sid_file.write_text(secrets.token_hex(8), encoding="utf-8")

    if not ss_file.is_file():
        ss_file.write_text(base64.b64encode(secrets.token_bytes(32)).decode("ascii"), encoding="utf-8")

    return (
        priv_file.read_text(encoding="utf-8").strip(),
        pub_file.read_text(encoding="utf-8").strip(),
        sid_file.read_text(encoding="utf-8").strip(),
        ss_file.read_text(encoding="utf-8").strip(),
    )


def build_server_config(
    reality_priv: str,
    reality_sid: str,
    ss_psk: str,
    peers: list[dict],
) -> dict:
    vless_clients = [
        {"id": p["vless_uuid"], "flow": "xtls-rprx-vision"}
        for p in peers
        if p.get("vless_uuid")
    ]
    ss_clients = [
        {"password": p["ss_user_psk"]}
        for p in peers
        if p.get("ss_user_psk")
    ]
    return {
        "log": {"loglevel": "warning"},
        "inbounds": [
            {
                "tag": "vless-reality-in",
                "listen": ENDPOINT_HOST,
                "port": REALITY_PORT,
                "protocol": "vless",
                "settings": {"clients": vless_clients, "decryption": "none"},
                "streamSettings": {
                    "network": "tcp",
                    "security": "reality",
                    "realitySettings": {
                        "show": False,
                        "dest": f"{REALITY_SNI}:443",
                        "xver": 0,
                        "serverNames": [REALITY_SNI],
                        "privateKey": reality_priv,
                        "shortIds": [reality_sid],
                    },
                },
                "sniffing": {"enabled": True, "destOverride": ["http", "tls", "quic"]},
            },
            {
                "tag": "ss2022-in",
                "listen": ENDPOINT_HOST,
                "port": SS_PORT,
                "protocol": "shadowsocks",
                "settings": {
                    "method": "2022-blake3-aes-256-gcm",
                    "password": ss_psk,
                    "network": "tcp,udp",
                    "clients": ss_clients,
                },
            },
        ],
        "outbounds": [{"tag": "direct", "protocol": "freedom"}],
    }


def main() -> None:
    secret = load_node_secret()
    xray_bin = find_xray_binary()
    reality_priv, reality_pub, reality_sid, ss_psk = ensure_node_keys(xray_bin)
    # Valid deterministic node WG pubkey placeholder for API schema (Xray is active transport here)
    node_wg_pub = base64.b64encode(b"SILENTVPN-LOCAL-XRAY-EXIT-NODE01").decode("ascii")

    cfg_path = NODE_DIR / "xray-server.json"
    log_path = NODE_DIR / "xray-server.log"
    proc: subprocess.Popen | None = None
    last_cfg_json = ""

    print(f"[local-exit-node] Starting {SERVER_ID} on {ENDPOINT_HOST}:{REALITY_PORT} (VLESS+REALITY)", flush=True)

    try:
        while True:
            try:
                headers = {"X-Node-Secret": secret}
                with httpx.Client(timeout=8.0, trust_env=False) as client:
                    peers_res = client.get(f"{CONTROL_PLANE_URL}/servers/{SERVER_ID}/peers", headers=headers)
                    peers_res.raise_for_status()
                    peers = peers_res.json()

                    cfg_obj = build_server_config(reality_priv, reality_sid, ss_psk, peers)
                    cfg_json = json.dumps(cfg_obj, indent=2)
                    if cfg_json != last_cfg_json or proc is None or proc.poll() is not None:
                        if proc is not None and proc.poll() is None:
                            proc.terminate()
                            proc.wait(timeout=3)
                        cfg_path.write_text(cfg_json, encoding="utf-8")
                        log_fh = open(log_path, "w", encoding="utf-8", errors="replace")
                        popen_kw: dict = {"stdout": log_fh, "stderr": subprocess.STDOUT}
                        if sys.platform.startswith("win"):
                            popen_kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                        proc = subprocess.Popen([xray_bin, "run", "-c", str(cfg_path)], **popen_kw)
                        time.sleep(0.5)
                        if proc.poll() is not None:
                            raise RuntimeError(f"xray server exited: {log_path.read_text(encoding='utf-8')}")
                        last_cfg_json = cfg_json
                        print(f"[local-exit-node] synced {len(peers)} peer(s) to Xray REALITY server", flush=True)

                    hb_payload = {
                        "server_id": SERVER_ID,
                        "endpoint_host": ENDPOINT_HOST,
                        "listen_port": 51820,
                        "server_public_key": node_wg_pub,
                        "reality_port": REALITY_PORT,
                        "reality_public_key": reality_pub,
                        "reality_short_id": reality_sid,
                        "reality_sni": REALITY_SNI,
                        "shadowsocks_port": SS_PORT,
                        "shadowsocks_method": "2022-blake3-aes-256-gcm",
                        "shadowsocks_server_psk": ss_psk,
                        "cpu_percent": 5.0,
                        "ram_percent": 25.0,
                        "load_percent": float(min(100, len(peers) * 2)),
                        "active_peers": len(peers),
                        "rx_bytes": 0,
                        "tx_bytes": 0,
                        "peers": [],
                    }
                    hb_res = client.post(f"{CONTROL_PLANE_URL}/servers/heartbeat", headers=headers, json=hb_payload)
                    hb_res.raise_for_status()
            except Exception as exc:
                print(f"[local-exit-node] warning: {exc}", flush=True)

            time.sleep(2)
    finally:
        if proc is not None and proc.poll() is None:
            proc.terminate()


if __name__ == "__main__":
    main()
