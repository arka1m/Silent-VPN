#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "[SILENT VPN] Error: python3 is required (install via 'brew install python' or python.org)."
  exit 1
fi

if [ ! -x ".venv/bin/python" ]; then
  echo "[SILENT VPN] Initializing macOS client runtime..."
  python3 -m venv .venv
  .venv/bin/python -m pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
fi

echo "[SILENT VPN] Starting Local Client Engine on 127.0.0.1:41990 ..."
echo "[SILENT VPN] Open your SILENT VPN Dashboard in your browser and click Connect."
exec .venv/bin/python silent_vpn_daemon.py
