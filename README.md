# SILENT VPN

> **Stay Private. Stay Silent.**

[![Website](https://img.shields.io/badge/Website-arka1m.github.io%2FSilent--VPN-00ff88?style=for-the-badge)](https://arka1m.github.io/Silent-VPN/)
[![Downloads](https://img.shields.io/badge/Download-Win%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-10b981?style=for-the-badge)](https://arka1m.github.io/Silent-VPN/download)

- **Official Website:** https://arka1m.github.io/Silent-VPN/
- **Download Center:** https://arka1m.github.io/Silent-VPN/download
- **Direct App Downloads:** [Windows (.exe)](https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Windows.exe) · [macOS (.dmg)](https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-macOS.dmg) · [Linux (.AppImage)](https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Linux.AppImage) · [Android (.apk)](https://github.com/arka1m/Silent-VPN/releases/download/android-latest/silent-vpn-android.apk)
- **Portable CLI Bundles (.zip):** [Windows CLI](https://arka1m.github.io/Silent-VPN/downloads/silent-vpn-windows.zip) · [macOS CLI](https://arka1m.github.io/Silent-VPN/downloads/silent-vpn-mac.zip) · [Linux CLI](https://arka1m.github.io/Silent-VPN/downloads/silent-vpn-linux.zip) · [Android Guide](https://arka1m.github.io/Silent-VPN/downloads/silent-vpn-android.zip) · [All Platforms](https://arka1m.github.io/Silent-VPN/downloads/silent-vpn-all.zip)

---

## Website & App Screenshots

| Landing & Hero Showcase | Cross-Platform Download Center |
| :---: | :---: |
| ![SILENT VPN Landing Page](docs/screenshots/home-hero.png) | ![SILENT VPN Download Center](docs/screenshots/download-center.png) |

| Live Tunnel Command Center & Topology Map |
| :---: |
| ![SILENT VPN Live Dashboard](docs/screenshots/live-dashboard.png) |

A production-oriented, multi-transport VPN platform powered by **WireGuard**, **VLESS + REALITY (TCP 443)**, and **Shadowsocks-2022**, featuring a decoupled **FastAPI** Control Plane, **PostgreSQL / SQLite + Redis** backend, **React + TypeScript + Tailwind CSS** User & Admin dashboards, a local in-app desktop daemon, and **Ubuntu 24.04** VM/VPS exit-node automation.

---

## Key Features

### Multi-Transport & Anti-DPI Stack
- **VLESS + REALITY (TCP 443):** Uses `Xray-core` with Chrome uTLS ClientHello mimicry, `xtls-rprx-vision` flow control, randomized TLS ClientHello fragmentation (`10–50 bytes`), and transparent decoy TLS fallback (no custom server TLS certificate).
- **Shadowsocks-2022 (`2022-blake3-aes-256-gcm`):** Modern AEAD cipher with replay protection and per-device PSKs.
- **WireGuard & WireGuard-over-TCP-443:** Kernel Curve25519 + ChaCha20-Poly1305 tunneling with optional TCP-443 REALITY encapsulation for UDP-restricted networks.
- **Leak Defense:** Tunnel-bound `Unbound` local DNS resolver, QUIC UDP/443 blackhole routing, and OS-level Kill Switch / IPv6 leak blueprints.

### Full-Stack Platform
- **Web Platform, Download Center & Dashboards (`frontend/`):** 17-route dark cybersecurity website (React 19, TypeScript, Vite, Tailwind CSS) including interactive SVG world map, cross-platform Download Center (`/download` for Windows, macOS, Linux & Android setup), 1-Click Auto-Connect Dashboard, 1-Tap Android QR + `v2rayNG` URI provisioning, Stealth Transport selector, Device Key manager, Support center, and RBAC-protected Admin Console with user role promotion (`Make Admin` / `Revoke Admin`) and client download telemetry.
- **Control Plane API (`backend/`):** FastAPI with **Argon2id** password hashing, short-lived JWTs + single-use rotating refresh tokens, sliding-window rate limiting, `/32` IPAM IP allocation, Curve25519 public-key validation, tier-aware `/servers/fastest` selection, download count tracking, private admin billing/webhook handlers, support ticket persistence, and immutable admin audit logs.
- **Native Android App (`android/`):** Kotlin Material3 `VpnService` client (`MainActivity.kt` + `SilentVpnTunnelService.kt`) with on-device BouncyCastle X25519 keygen, 1-Click Auto-Connect, `v2rayNG` URI sharing, and automated GitHub Actions `.apk` CI workflow (`.github/workflows/android-apk.yml`).
- **Local In-App Engine (`desktop/`):** Loopback daemon (`127.0.0.1:41990`) providing local Curve25519 key storage (`~/.silentvpn/keys/`), one-click `Xray-core` installer (Windows, macOS Apple Silicon/Intel, Linux x64/ARM64) with live progress, real process-based tunnel control, and live public IP verification.
- **Exit Node Automation (`vpn-server/`, `infra/`):** Hardening scripts (`ufw`, `fail2ban`, `sshd`), WireGuard + `Unbound` setup, anti-DPI stack installer, and `node_agent.py` syncing WireGuard peers + Xray/SS2022 credentials with live CPU/RAM/bandwidth telemetry.

---

## Repository Structure

```text
silent-vpn/
├── frontend/                  # React + TypeScript + Vite + Tailwind CSS web app & dashboards
├── backend/                   # FastAPI Control Plane API (Auth, JWT, IPAM, Devices, Admin)
├── desktop-app/               # Standalone Electron desktop application (.exe / .dmg / .AppImage)
├── desktop/                   # Portable CLI client & loopback daemon (127.0.0.1:41990)
├── vpn-server/                # Ubuntu 24.04 WireGuard, VLESS-REALITY & SS2022 provisioning + Node Agent
├── infra/                     # Ubuntu initial server hardening & security audit scripts
├── android/                   # Native Kotlin Android VpnService app & Gradle APK project
├── database/                  # PostgreSQL 16 schema (schema.sql)
├── docker/                    # Backend & Frontend Dockerfiles
├── nginx/                     # Reverse proxy & SPA/API routing config
├── scripts/                   # Admin promotion CLI, release packager & verification suite
├── tests/                     # Security, local daemon, and Node Agent integration tests
├── docs/                      # Architecture, VM setup, Private Monetization & site screenshots
├── docker-compose.yml         # PostgreSQL 16 + Redis 7 + FastAPI + Nginx stack
├── Start-SilentVPN.bat        # One-click Windows local stack launcher
├── .env.example               # Safe environment variable template
└── README.md
```

---

## Quick Start (Local Development)

### Option 1 — One-Click Windows Launcher
Double-click `Start-SilentVPN.bat` to start the Control Plane (`:8000`), Local App Engine (`:41990`), and Web UI (`:5173`) and open `http://127.0.0.1:5173/dashboard`.

### Option 2 — Manual Setup (Windows / Linux / macOS)

1. **Backend Control Plane (`http://127.0.0.1:8000`)**
   ```bash
   cd backend
   python -m venv .venv
   # Windows: .venv\Scripts\pip install -r requirements.txt
   # Linux/macOS: source .venv/bin/activate && pip install -r requirements.txt
   uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
   ```

2. **Local In-App VPN Engine (`http://127.0.0.1:41990`)**
   ```bash
   cd desktop
   python silent_vpn_daemon.py
   ```

3. **Frontend (`http://127.0.0.1:5173`)**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

4. **Optional — Local Ubuntu 24.04 VM Exit Node (No Cloud VPS Required)**
   Follow [docs/VM_SETUP.md](docs/VM_SETUP.md) to run `vpn-server/install_vm_node.sh` inside a local VirtualBox / VMware / Hyper-V Ubuntu 24.04 VM.

5. **Production Docker Stack**
   ```bash
   cp .env.example .env   # Set strong passwords, JWT_SECRET_KEY, NODE_AGENT_SHARED_SECRET
   docker compose up -d --build
   ```

---

## Running Tests

Run the full backend, security, daemon, and frontend checks on Windows:
```powershell
powershell -ExecutionPolicy Bypass -File "scripts\verify_all.ps1"
```

Or run individually:
```bash
# Backend, Node Agent, Local Daemon & Security tests
pytest -v backend/tests/test_api.py tests/test_security_and_agent.py

# Frontend build & component tests
cd frontend && npm run build && npm test
```

---

## Security & Transparency Principles

- **Zero Server-Side Private Keys:** Client Curve25519 private keys are generated locally and never transmitted to or stored on the Control Plane.
- **No Simulated Connections:** Server regions (`IN`, `SG`, `DE`, `US`, `UK`) remain `PLANNED` until an authenticated exit node reports a verified heartbeat; connect controls reflect genuine engine/process state.
- **No Unverified Claims:** Data collection is minimized by design; independent third-party audit is required before any "zero-logs" certification claim.
- **RBAC & Audit Trail:** Administrative endpoints enforce `role: admin` JWT verification and log actions in `audit_logs`.

---

## License

Licensed under the [MIT License](LICENSE).
