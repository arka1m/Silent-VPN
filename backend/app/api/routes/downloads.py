import io
import zipfile
from pathlib import Path
from typing import Literal
from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import StreamingResponse

router = APIRouter(prefix="/downloads", tags=["downloads"])

PlatformName = Literal["windows", "macos", "linux", "android", "all"]

CLEAN_FILENAME_MAP: dict[str, PlatformName] = {
    "windows": "windows",
    "mac": "macos",
    "macos": "macos",
    "linux": "linux",
    "android": "android",
    "all": "all",
}

WINDOWS_LAUNCHER = """@echo off
title SILENT VPN Client Engine
cd /d "%~dp0"
if not exist ".venv\\Scripts\\python.exe" (
  echo [SILENT VPN] Creating isolated Python environment...
  python -m venv .venv
  if errorlevel 1 (
    echo [ERROR] Python 3.10+ is required on PATH. Download from https://python.org/
    pause
    exit /b 1
  )
  ".venv\\Scripts\\python.exe" -m pip install --upgrade pip
  ".venv\\Scripts\\pip.exe" install -r requirements.txt
)
echo [SILENT VPN] Starting Local Client Engine on 127.0.0.1:41990 ...
echo [SILENT VPN] Keep this window open and click Connect on your SILENT VPN Dashboard.
".venv\\Scripts\\python.exe" silent_vpn_daemon.py
"""

MACOS_LAUNCHER = """#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "[SILENT VPN] Error: python3 is required (install via brew install python or python.org)."
  exit 1
fi

if [ ! -x ".venv/bin/python" ]; then
  echo "[SILENT VPN] Initializing macOS client runtime..."
  python3 -m venv .venv
  .venv/bin/python -m pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
fi

echo "[SILENT VPN] Starting Local Client Engine on 127.0.0.1:41990 ..."
echo "[SILENT VPN] Open the SILENT VPN Dashboard in your browser and click Connect."
exec .venv/bin/python silent_vpn_daemon.py
"""

LINUX_LAUNCHER = """#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "[SILENT VPN] Error: python3 is required (e.g. sudo apt install python3 python3-venv)."
  exit 1
fi

if [ ! -x ".venv/bin/python" ]; then
  echo "[SILENT VPN] Initializing Linux client runtime..."
  python3 -m venv .venv
  .venv/bin/python -m pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
fi

echo "[SILENT VPN] Starting Local Client Engine on 127.0.0.1:41990 ..."
echo "[SILENT VPN] Open the SILENT VPN Dashboard in your browser and click Connect."
exec .venv/bin/python silent_vpn_daemon.py
"""

DESKTOP_README = """# SILENT VPN Client Bundle (Windows, macOS & Linux)

## Quick Start (Zero Manual Config)
1. Start the Local Client Engine for your OS:
   - **Windows**: Double-click `Run-SilentVPN-Client.bat`
   - **macOS**: Double-click `Run-SilentVPN-macOS.command` (or run `chmod +x Run-SilentVPN-macOS.command && ./Run-SilentVPN-macOS.command`)
   - **Linux**: Run `chmod +x run_silent_vpn_linux.sh && ./run_silent_vpn_linux.sh`
2. Wait until you see `Uvicorn running on http://127.0.0.1:41990`.
3. Open the **SILENT VPN Website** (`https://arka1m.github.io/Silent-VPN` or your hosted dashboard) and sign in.
4. Go to **Dashboard** -> If prompted once, click **Install Xray Engine (One-Click)** -> Click **Connect**!
   - Free accounts automatically pick the fastest Free server and generate a local Curve25519 key in `~/.silentvpn/keys/`.
   - Pro & Admin accounts unlock Premium regions (`Germany`, `United States`, `United Kingdom`), dual-layer `wireguard-over-tls443`, and up to 10/25 devices.

## Optional Headless CLI Mode
```bash
python silent_vpn_cli.py --api https://YOUR-SILENTVPN-API/api/v1 --email you@example.com
```
"""

ANDROID_GUIDE = """# SILENT VPN on Android (Real Share-URI & WireGuard Import)

A signed native SILENT VPN `.apk` is planned for **Phase 6** (we do not publish unsigned or placeholder APKs).
However, you can connect an **Android** phone right now to any active SILENT VPN exit node:

1. Sign in to the **SILENT VPN** website on your Android phone (or desktop browser).
2. Open **Dashboard -> Devices & Keys -> Register New Device Key**.
3. Choose:
   - Platform: `android`
   - Transport: `vless-reality` (recommended against restrictive networks) or `shadowsocks-2022` or `wireguard`
   - Target Server: Any `Online` server allowed by your tier
4. Copy the generated `vless://...` / `ss://...` URI or download the WireGuard `.conf` profile:
   - For **VLESS + REALITY** / **Shadowsocks-2022**: Import the clipboard URI into **v2rayNG** or **NekoBox for Android**.
   - For **WireGuard Native**: Import the `.conf` into the official **WireGuard** Android app.

Private keys for WireGuard remain strictly on your device.
"""


def _resolve_desktop_dir() -> Path:
    candidates = [
        Path(__file__).resolve().parents[4] / "desktop",
        Path("/app/desktop"),
        Path.cwd() / "desktop",
        Path.cwd().parent / "desktop",
    ]
    for path in candidates:
        if (path / "silent_vpn_daemon.py").is_file():
            return path
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="SILENT VPN client source directory could not be located on the server.",
    )


def _write_zip_text(zf: zipfile.ZipFile, arcname: str, text: str, executable: bool = False) -> None:
    info = zipfile.ZipInfo(arcname)
    info.external_attr = ((0o100755 if executable else 0o100644) & 0xFFFF) << 16
    zf.writestr(info, text.encode("utf-8"))


def _write_desktop_or_text(
    zf: zipfile.ZipFile,
    desktop_dir: Path,
    filename: str,
    arcname: str,
    fallback_text: str,
    executable: bool = False,
) -> None:
    src = desktop_dir / filename
    content = src.read_text(encoding="utf-8") if src.is_file() else fallback_text
    _write_zip_text(zf, arcname, content, executable=executable)


def build_client_zip_bytes(
    platform: PlatformName,
    desktop_dir: Path | None = None,
) -> tuple[bytes, str]:
    """Builds an in-memory ZIP archive for the requested OS platform (or all)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if platform == "android":
            _write_zip_text(zf, "silent-vpn-android/ANDROID_SETUP.md", ANDROID_GUIDE)
            filename = "silent-vpn-android.zip"
        else:
            src_dir = desktop_dir or _resolve_desktop_dir()
            prefix = f"silent-vpn-{platform}" if platform != "all" else "silent-vpn-client"
            for rel_name in ("silent_vpn_daemon.py", "silent_vpn_cli.py", "requirements.txt"):
                src = src_dir / rel_name
                if src.is_file():
                    zf.write(src, arcname=f"{prefix}/{rel_name}")

            _write_desktop_or_text(zf, src_dir, "README.md", f"{prefix}/README.md", DESKTOP_README)
            _write_zip_text(zf, f"{prefix}/ANDROID_SETUP.md", ANDROID_GUIDE)

            if platform in ("windows", "all"):
                _write_desktop_or_text(
                    zf,
                    src_dir,
                    "Run-SilentVPN-Client.bat",
                    f"{prefix}/Run-SilentVPN-Client.bat",
                    WINDOWS_LAUNCHER,
                )
            if platform in ("macos", "all"):
                _write_desktop_or_text(
                    zf,
                    src_dir,
                    "Run-SilentVPN-macOS.command",
                    f"{prefix}/Run-SilentVPN-macOS.command",
                    MACOS_LAUNCHER,
                    executable=True,
                )
            if platform in ("linux", "all"):
                _write_desktop_or_text(
                    zf,
                    src_dir,
                    "run_silent_vpn_linux.sh",
                    f"{prefix}/run_silent_vpn_linux.sh",
                    LINUX_LAUNCHER,
                    executable=True,
                )

            filename = (
                "silent-vpn-all.zip"
                if platform == "all"
                else ("silent-vpn-mac.zip" if platform == "macos" else f"silent-vpn-{platform}.zip")
            )

    return buf.getvalue(), filename


def _stream_zip(payload: bytes, filename: str) -> StreamingResponse:
    return StreamingResponse(
        io.BytesIO(payload),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/client")
def download_desktop_client(
    platform: PlatformName = Query(default="all"),
) -> StreamingResponse:
    """Packages SILENT VPN client bundles dynamically for Windows, macOS, Linux, Android, or All."""
    payload, filename = build_client_zip_bytes(platform)
    return _stream_zip(payload, filename)


@router.get("/silent-vpn-{os_slug}.zip")
def download_desktop_client_clean_url(os_slug: str) -> StreamingResponse:
    """Clean human-readable download route (e.g. /downloads/silent-vpn-windows.zip, /downloads/silent-vpn-mac.zip)."""
    platform = CLEAN_FILENAME_MAP.get(os_slug.lower())
    if platform is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Unsupported SILENT VPN download package.",
        )
    payload, filename = build_client_zip_bytes(platform)
    return _stream_zip(payload, filename)
