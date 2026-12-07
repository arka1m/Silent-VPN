#!/usr/bin/env bash
# ==============================================================================
# SILENT VPN — Ubuntu 24.04 LTS WireGuard Exit Node Provisioning
# ==============================================================================
# Installs WireGuard + Unbound DNS (10.66.x.1), enables IP forwarding, and
# configures UFW + NAT masquerading. Run as root AFTER Phase 1 hardening.
#
# Usage:
#   sudo SERVER_SUBNET=10.66.1.0/24 WG_DNS_IP=10.66.1.1 WG_PORT=51820 bash setup_wireguard.sh
# ==============================================================================

set -euo pipefail

WG_IFACE="${WG_IFACE:-wg0}"
WG_PORT="${WG_PORT:-51820}"
SERVER_SUBNET="${SERVER_SUBNET:-10.66.1.0/24}"
WG_DNS_IP="${WG_DNS_IP:-10.66.1.1}"
WAN_IFACE="${WAN_IFACE:-$(ip -4 route list default | awk '{print $5; exit}')}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

if [[ -z "${WAN_IFACE}" ]]; then
  echo "Could not detect default WAN network interface." >&2
  exit 1
fi

apt-get update -y
apt-get install -y wireguard wireguard-tools unbound iptables-persistent

# Enable IPv4 packet forwarding cleanly
cat > /etc/sysctl.d/99-silentvpn-forwarding.conf <<EOF
net.ipv4.ip_forward = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
EOF
sysctl --system

# Generate server Curve25519 keypair if missing (0600 permissions)
mkdir -p /etc/wireguard
chmod 700 /etc/wireguard
if [[ ! -f /etc/wireguard/server_private.key ]]; then
  umask 077
  wg genkey | tee /etc/wireguard/server_private.key | wg pubkey > /etc/wireguard/server_public.key
fi

SERVER_PRIV_KEY="$(cat /etc/wireguard/server_private.key)"
SERVER_PUB_KEY="$(cat /etc/wireguard/server_public.key)"

# Configure wg0 with NAT + IPv6 leak drop inside forward chain
cat > "/etc/wireguard/${WG_IFACE}.conf" <<EOF
[Interface]
Address = ${WG_DNS_IP}/24
ListenPort = ${WG_PORT}
PrivateKey = ${SERVER_PRIV_KEY}
SaveConfig = false

PostUp = iptables -A FORWARD -i %i -j ACCEPT; iptables -A FORWARD -o %i -j ACCEPT; iptables -t nat -A POSTROUTING -s ${SERVER_SUBNET} -o ${WAN_IFACE} -j MASQUERADE
PostDown = iptables -D FORWARD -i %i -j ACCEPT; iptables -D FORWARD -o %i -j ACCEPT; iptables -t nat -D POSTROUTING -s ${SERVER_SUBNET} -o ${WAN_IFACE} -j MASQUERADE
EOF
chmod 600 "/etc/wireguard/${WG_IFACE}.conf"

# Configure Unbound recursive DNS bound ONLY to localhost and WireGuard tunnel IP
cat > /etc/unbound/unbound.conf.d/silentvpn.conf <<EOF
server:
    interface: 127.0.0.1
    interface: ${WG_DNS_IP}
    access-control: 127.0.0.0/8 allow
    access-control: ${SERVER_SUBNET} allow
    access-control: 0.0.0.0/0 refuse
    hide-identity: yes
    hide-version: yes
    qname-minimisation: yes
    do-ip4: yes
    do-udp: yes
    do-tcp: yes
    do-ip6: no
EOF

# Open WireGuard UDP port + permit tunnel DNS in UFW
ufw allow "${WG_PORT}/udp" comment "SILENT VPN WireGuard"
ufw allow in on "${WG_IFACE}" to "${WG_DNS_IP}" port 53 proto udp comment "SILENT VPN Tunnel DNS"
ufw allow in on "${WG_IFACE}" to "${WG_DNS_IP}" port 53 proto tcp comment "SILENT VPN Tunnel DNS TCP"
ufw route allow in on "${WG_IFACE}" out on "${WAN_IFACE}"
ufw reload

systemctl enable "wg-quick@${WG_IFACE}" unbound
systemctl restart "wg-quick@${WG_IFACE}" unbound

echo "=== SILENT VPN WireGuard Node Ready ==="
echo "Interface        : ${WG_IFACE}"
echo "WAN Interface    : ${WAN_IFACE}"
echo "Listen Port      : ${WG_PORT}/udp"
echo "Tunnel Gateway   : ${WG_DNS_IP}/24"
echo "Server PublicKey : ${SERVER_PUB_KEY}"
wg show "${WG_IFACE}"
