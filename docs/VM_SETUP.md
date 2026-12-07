# SILENT VPN — Zero-Cost Ubuntu VM Setup Guide (No Cloud VPS Required)

Run the entire SILENT VPN stack locally using your Windows PC (Control Plane + Web App + Local Client Engine) and an **Ubuntu 24.04 LTS VM** (VirtualBox, VMware Workstation Player, or Hyper-V) acting as the VPN Exit Node.

---

## 1. VM Configuration

- **OS:** Ubuntu 24.04 LTS Server (2 vCPU, 2 GB RAM, 20 GB Disk)
- **Networking Mode:** Set the VM network adapter to **Bridged Adapter** (recommended) so your VM gets its own LAN IP (e.g., `192.168.1.120`) reachable on TCP `443`, TCP/UDP `8443`, and UDP `51820` directly from your Windows host.
- **Note on Internet Egress inside VM:** Ensure the VM can reach the internet (for REALITY TLS 1.3 handshake validation and client traffic forwarding).

---

## 2. Start SILENT VPN Services on Your Host PC (Windows)

Generate a shared node secret (e.g. `openssl rand -hex 32` or PowerShell `[Convert]::ToHexString((1..32|%{Get-Random -Max 256}))`) and export it when starting the Control Plane so the VM can authenticate:

```powershell
# Terminal 1: FastAPI Control Plane (listen on LAN/VM bridge so the VM can reach port 8000)
$env:NODE_AGENT_SHARED_SECRET="REPLACE_WITH_YOUR_RANDOM_HEX_SECRET"
cd "d:\Silent VPN\backend"
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000

# Terminal 2: Local In-App VPN Engine Daemon (loopback-only 127.0.0.1:41990)
cd "d:\Silent VPN\desktop"
..\backend\.venv\Scripts\python.exe silent_vpn_daemon.py

# Terminal 3: React Web Application (127.0.0.1:5173)
$env:Path = "$env:LOCALAPPDATA\Programs\nodejs;$env:Path"
cd "d:\Silent VPN\frontend"
npm.cmd run dev
```

*(Note: Place `xray.exe` and/or `sslocal.exe` into `%USERPROFILE%\.silentvpn\bin\` if you want one-click in-app launching of VLESS-REALITY TCP 443 or Shadowsocks-2022 directly from the Dashboard.)*

---

## 3. Provision the Ubuntu 24.04 VM Node

Copy the repository `vpn-server/` folder into your Ubuntu VM and run the one-step installer:

```bash
chmod +x vpn-server/*.sh
sudo CONTROL_PLANE_URL="http://<YOUR_WINDOWS_LAN_IP>:8000/api/v1" \
     NODE_AGENT_SHARED_SECRET="REPLACE_WITH_YOUR_RANDOM_HEX_SECRET" \
     SILENT_SERVER_ID="in-bom-01" \
     bash vpn-server/install_vm_node.sh
```

Within 15 seconds, the VM Node Agent posts a signed heartbeat to your FastAPI Control Plane:
1. Open `http://127.0.0.1:5173/dashboard` — `India (in-bom-01)` automatically switches from **`PLANNED`** to **`ONLINE`**.
2. Register your device under **Devices & Keys** (choosing **VLESS + REALITY (TCP 443)**, **Shadowsocks-2022**, **WireGuard over TCP 443**, or **WireGuard**).
3. Click **Connect** directly inside the SILENT VPN Dashboard!
