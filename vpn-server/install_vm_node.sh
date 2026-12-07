#!/usr/bin/env bash
# ==============================================================================
# SILENT VPN — All-in-One Ubuntu 24.04 VM Exit Node Installer
# ==============================================================================
# Use this inside a local Ubuntu 24.04 LTS VM (VirtualBox / VMware / Hyper-V)
# instead of renting a cloud VPS.
#
# Installs & starts:
#   - WireGuard (wg0) + NAT + Unbound local DNS
#   - Xray-core (VLESS + REALITY on TCP 443 + Shadowsocks-2022)
#   - SILENT VPN Node Agent systemd service
#
# Usage inside your Ubuntu VM:
#   sudo CONTROL_PLANE_URL="http://192.168.1.50:8000/api/v1" \
#        NODE_AGENT_SHARED_SECRET="your-secret" \
#        SILENT_SERVER_ID="in-bom-01" \
#        SILENT_ENDPOINT_HOST="192.168.1.120" \
#        bash vpn-server/install_vm_node.sh
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root inside your Ubuntu VM: sudo bash $0" >&2
  exit 1
fi

: "${CONTROL_PLANE_URL:?Set CONTROL_PLANE_URL (e.g. http://HOST_PC_IP:8000/api/v1)}"
: "${NODE_AGENT_SHARED_SECRET:?Set NODE_AGENT_SHARED_SECRET}"

SILENT_SERVER_ID="${SILENT_SERVER_ID:-in-bom-01}"
SILENT_ENDPOINT_HOST="${SILENT_ENDPOINT_HOST:-$(hostname -I | awk '{print $1}')}"

echo "[1/4] Installing WireGuard + NAT + Unbound DNS..."
bash "${SCRIPT_DIR}/setup_wireguard.sh"

echo "[2/4] Installing Anti-DPI Stealth Stack (Xray VLESS-REALITY TCP 443 + SS2022)..."
bash "${SCRIPT_DIR}/setup_obfuscation_stack.sh"

echo "[3/4] Installing Node Agent dependencies..."
apt-get install -y python3-httpx

mkdir -p /opt/silentvpn/vpn-server /etc/silentvpn
cp "${SCRIPT_DIR}/node_agent.py" /opt/silentvpn/vpn-server/node_agent.py
chmod 755 /opt/silentvpn/vpn-server/node_agent.py

cat > /etc/silentvpn/node-agent.env <<EOF
CONTROL_PLANE_URL=${CONTROL_PLANE_URL}
NODE_AGENT_SHARED_SECRET=${NODE_AGENT_SHARED_SECRET}
SILENT_SERVER_ID=${SILENT_SERVER_ID}
SILENT_ENDPOINT_HOST=${SILENT_ENDPOINT_HOST}
WIREGUARD_INTERFACE=wg0
WIREGUARD_PORT=51820
REALITY_PORT=443
REALITY_SNI=www.cloudflare.com
SS_PORT=8443
EOF
chmod 600 /etc/silentvpn/node-agent.env

echo "[4/4] Enabling silentvpn-agent systemd service..."
cp "${SCRIPT_DIR}/silentvpn-agent.service" /etc/systemd/system/silentvpn-agent.service
systemctl daemon-reload
systemctl enable silentvpn-agent
systemctl restart silentvpn-agent

echo ""
echo "=== SILENT VPN Ubuntu VM Node Active ==="
echo "VM Endpoint IP    : ${SILENT_ENDPOINT_HOST}"
echo "Server ID         : ${SILENT_SERVER_ID}"
echo "Control Plane URL : ${CONTROL_PLANE_URL}"
systemctl status silentvpn-agent --no-pager -l | head -n 15
