#!/usr/bin/env bash
# ==============================================================================
# SILENT VPN — Ubuntu 24.04 Anti-DPI Stealth Transport Provisioning
# ==============================================================================
# Installs and configures:
#   1. Xray-core (VLESS + REALITY + xtls-rprx-vision on TCP 443)
#   2. Shadowsocks-2022 (2022-blake3-aes-256-gcm)
#   3. TCP BBR + FQ packet pacing to reduce burst timing signatures
#
# Run as root AFTER infra/phase1-server-prep/01_initial_hardening.sh
# and vpn-server/setup_wireguard.sh.
# ==============================================================================

set -euo pipefail

REALITY_PORT="${REALITY_PORT:-443}"
REALITY_SNI="${REALITY_SNI:-www.cloudflare.com}"
SS_PORT="${SS_PORT:-8443}"
SILENT_DIR="/etc/silentvpn"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

apt-get update -y
apt-get install -y curl unzip jq openssl

# 1. Enable TCP BBR + Fair Queue pacing
cat > /etc/sysctl.d/98-silentvpn-bbr.conf <<EOF
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
EOF
sysctl --system

# 2. Install Xray-core (VLESS + REALITY + Vision)
if ! command -v xray &>/dev/null; then
  bash -c "$(curl -fsSL https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install
fi

# 3. Generate REALITY x25519 keys, ShortID, and SS2022 Server PSK
mkdir -p "$SILENT_DIR" /usr/local/etc/xray
chmod 700 "$SILENT_DIR"

if [[ ! -f "${SILENT_DIR}/reality_private.key" ]]; then
  KEY_OUT="$(xray x25519)"
  PRIV_KEY="$(echo "$KEY_OUT" | awk '/Private/ {print $NF}')"
  PUB_KEY="$(echo "$KEY_OUT" | awk '/Public|Password/ {print $NF}' | head -n1)"
  echo "$PRIV_KEY" > "${SILENT_DIR}/reality_private.key"
  echo "$PUB_KEY"  > "${SILENT_DIR}/reality_public.key"
  chmod 600 "${SILENT_DIR}/reality_private.key"
fi

if [[ ! -f "${SILENT_DIR}/reality_short_id" ]]; then
  openssl rand -hex 8 > "${SILENT_DIR}/reality_short_id"
  chmod 600 "${SILENT_DIR}/reality_short_id"
fi

if [[ ! -f "${SILENT_DIR}/ss2022_server.psk" ]]; then
  openssl rand -base64 32 > "${SILENT_DIR}/ss2022_server.psk"
  chmod 600 "${SILENT_DIR}/ss2022_server.psk"
fi

REALITY_PRIV="$(cat "${SILENT_DIR}/reality_private.key")"
REALITY_PUB="$(cat "${SILENT_DIR}/reality_public.key")"
REALITY_SID="$(cat "${SILENT_DIR}/reality_short_id")"
SS2022_PSK="$(cat "${SILENT_DIR}/ss2022_server.psk")"

# 4. Write Xray VLESS + REALITY (TCP 443) + SS2022 base config
#    Node Agent dynamically populates .inbounds[0].settings.clients from FastAPI.
cat > /usr/local/etc/xray/config.json <<EOF
{
  "log": {
    "loglevel": "warning"
  },
  "inbounds": [
    {
      "tag": "vless-reality-443",
      "listen": "0.0.0.0",
      "port": ${REALITY_PORT},
      "protocol": "vless",
      "settings": {
        "clients": [],
        "decryption": "none"
      },
      "streamSettings": {
        "network": "tcp",
        "security": "reality",
        "realitySettings": {
          "show": false,
          "dest": "${REALITY_SNI}:443",
          "xver": 0,
          "serverNames": ["${REALITY_SNI}"],
          "privateKey": "${REALITY_PRIV}",
          "shortIds": ["${REALITY_SID}"]
        }
      },
      "sniffing": {
        "enabled": true,
        "destOverride": ["http", "tls", "quic"]
      }
    },
    {
      "tag": "ss2022-in",
      "listen": "0.0.0.0",
      "port": ${SS_PORT},
      "protocol": "shadowsocks",
      "settings": {
        "method": "2022-blake3-aes-256-gcm",
        "password": "${SS2022_PSK}",
        "network": "tcp,udp",
        "clients": []
      }
    }
  ],
  "outbounds": [
    {
      "tag": "direct",
      "protocol": "freedom"
    }
  ]
}
EOF
chmod 600 /usr/local/etc/xray/config.json

# 5. Open TCP 443 (HTTPS-mimicking REALITY) and SS2022 port in UFW
ufw allow "${REALITY_PORT}/tcp" comment "SILENT VPN VLESS-REALITY TCP 443"
ufw allow "${SS_PORT}/tcp" comment "SILENT VPN Shadowsocks-2022 TCP"
ufw allow "${SS_PORT}/udp" comment "SILENT VPN Shadowsocks-2022 UDP"
ufw reload

systemctl enable xray
systemctl restart xray

echo "=== SILENT VPN Anti-DPI Transport Stack Ready ==="
echo "TCP 443 Port      : ${REALITY_PORT}"
echo "REALITY SNI       : ${REALITY_SNI}"
echo "REALITY PublicKey : ${REALITY_PUB}"
echo "REALITY ShortID   : ${REALITY_SID}"
echo "SS2022 Port       : ${SS_PORT} (2022-blake3-aes-256-gcm)"
