# SILENT VPN Client Bundle (Windows, macOS & Linux)

## Quick Start (Zero Manual Config)
1. Start the Local Client Engine for your OS:
   - **Windows**: Double-click `Run-SilentVPN-Client.bat`
   - **macOS**: Double-click `Run-SilentVPN-macOS.command` (or run `chmod +x Run-SilentVPN-macOS.command && ./Run-SilentVPN-macOS.command`)
   - **Linux**: Run `chmod +x run_silent_vpn_linux.sh && ./run_silent_vpn_linux.sh`
2. Wait until you see `Uvicorn running on http://127.0.0.1:41990`.
3. Open the **SILENT VPN Website** (`https://arka1m.github.io/Silent-VPN/` or your hosted dashboard) and sign in.
4. Go to **Dashboard**:
   - If prompted once, click **Install Xray Engine (One-Click)** to download Xray-core into `~/.silentvpn/bin/`.
   - Click **Connect**: Free accounts automatically pick the fastest Free server and generate a local Curve25519 key in `~/.silentvpn/keys/`.
   - Pro & Admin accounts unlock Premium regions (`Germany`, `United States`, `United Kingdom`), dual-layer `wireguard-over-tls443`, and up to 10/25 devices.

## Optional Headless CLI Mode
```bash
python silent_vpn_cli.py --api http://127.0.0.1:8000/api/v1 --email you@example.com
```
