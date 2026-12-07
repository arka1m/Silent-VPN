#!/usr/bin/env bash
# ==============================================================================
# SILENT VPN — Phase 1: Ubuntu 24.04 LTS Server Preparation & Hardening
# ==============================================================================
# Purpose:
#   Prepares a fresh Ubuntu Cloud VPS (Control Plane or VPN Exit Node) with
#   production baseline security before installing WireGuard in Phase 2.
#
# Usage (run as root on a fresh Ubuntu 24.04 LTS VPS):
#   sudo ADMIN_USER=silentadmin SSH_PORT=22 bash 01_initial_hardening.sh
#
# IMPORTANT:
#   Ensure your SSH public key is already in /root/.ssh/authorized_keys
#   (most cloud providers add it automatically during VPS creation).
# ==============================================================================

set -euo pipefail

ADMIN_USER="${ADMIN_USER:-silentadmin}"
SSH_PORT="${SSH_PORT:-22}"
LOG_FILE="/var/log/silentvpn-phase1.log"

# Colors for readable terminal output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[INFO]${NC}  $*" | tee -a "$LOG_FILE"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*" | tee -a "$LOG_FILE"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*" | tee -a "$LOG_FILE" >&2; }

# 1. Must run as root
if [[ "$(id -u)" -ne 0 ]]; then
  log_error "This script must be run as root (e.g., sudo bash $0)."
  exit 1
fi

# 2. Verify Ubuntu OS
if [[ -f /etc/os-release ]]; then
  # shellcheck disable=SC1091
  source /etc/os-release
  log_info "Detected OS: ${PRETTY_NAME:-Unknown}"
  if [[ "${ID:-}" != "ubuntu" ]]; then
    log_warn "This script is designed for Ubuntu 24.04 LTS. Detected ID=${ID:-unknown}."
  fi
fi

# 3. Update system & install baseline packages
log_info "Updating package lists and upgrading installed packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y

log_info "Installing security and networking utilities..."
apt-get install -y \
  ufw \
  fail2ban \
  unattended-upgrades \
  apt-listchanges \
  ca-certificates \
  curl \
  gnupg \
  iproute2 \
  dnsutils \
  jq \
  htop \
  sudo

# 4. Configure UTC timezone and NTP time synchronization
log_info "Setting timezone to UTC and enabling NTP time sync..."
timedatectl set-timezone UTC
timedatectl set-ntp true

# 5. Create non-root administrative user
if id "$ADMIN_USER" &>/dev/null; then
  log_info "User '$ADMIN_USER' already exists. Ensuring sudo membership..."
  usermod -aG sudo "$ADMIN_USER"
else
  log_info "Creating administrative user '$ADMIN_USER'..."
  adduser --disabled-password --gecos "SILENT VPN Admin" "$ADMIN_USER"
  usermod -aG sudo "$ADMIN_USER"
fi

# Set a sudo password for the admin user if none is set yet (interactive)
if passwd -S "$ADMIN_USER" | awk '{print $2}' | grep -vq '^P$'; then
  if [[ -t 0 ]]; then
    log_warn "Set a strong sudo password for '$ADMIN_USER' (used only for sudo, NOT SSH login):"
    passwd "$ADMIN_USER"
  else
    log_warn "No interactive TTY; set a password manually later with: sudo passwd $ADMIN_USER"
  fi
fi

# 6. Copy SSH authorized_keys from root to ADMIN_USER
ADMIN_HOME="$(getent passwd "$ADMIN_USER" | cut -d: -f6)"
ADMIN_SSH_DIR="${ADMIN_HOME}/.ssh"
ADMIN_AUTH_KEYS="${ADMIN_SSH_DIR}/authorized_keys"

mkdir -p "$ADMIN_SSH_DIR"
chmod 700 "$ADMIN_SSH_DIR"

if [[ -s /root/.ssh/authorized_keys ]]; then
  if [[ ! -s "$ADMIN_AUTH_KEYS" ]]; then
    cp /root/.ssh/authorized_keys "$ADMIN_AUTH_KEYS"
    log_info "Copied /root/.ssh/authorized_keys to $ADMIN_AUTH_KEYS"
  else
    log_info "$ADMIN_AUTH_KEYS already exists and is non-empty; keeping existing keys."
  fi
fi

if [[ -f "$ADMIN_AUTH_KEYS" ]]; then
  chown -R "${ADMIN_USER}:${ADMIN_USER}" "$ADMIN_SSH_DIR"
  chmod 600 "$ADMIN_AUTH_KEYS"
fi

# 7. Harden OpenSSH (ONLY disable passwords if an SSH key actually exists!)
if [[ ! -s "$ADMIN_AUTH_KEYS" ]]; then
  log_error "No SSH public key found in $ADMIN_AUTH_KEYS!"
  log_error "Refusing to disable SSH password auth to prevent locking you out."
  log_error "Add your SSH public key to $ADMIN_AUTH_KEYS and re-run this script."
  exit 1
fi

# Note: OpenSSH uses FIRST-MATCH-WINS for directives. Using '00-' ensures our
# rules override cloud-init defaults like 50-cloud-init.conf on Ubuntu 24.04.
SSHD_HARDENING_FILE="/etc/ssh/sshd_config.d/00-silentvpn-hardening.conf"
log_info "Writing SSH hardening config to $SSHD_HARDENING_FILE..."

cat > "$SSHD_HARDENING_FILE" <<EOF
# SILENT VPN — Hardened SSH Configuration
Port ${SSH_PORT}
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
PermitEmptyPasswords no
X11Forwarding no
AllowTcpForwarding no
MaxAuthTries 3
LoginGraceTime 30
ClientAliveInterval 300
ClientAliveCountMax 2
AllowUsers ${ADMIN_USER}
EOF

chmod 644 "$SSHD_HARDENING_FILE"

log_info "Validating SSH daemon configuration (sshd -t)..."
sshd -t

if systemctl list-unit-files | grep -q '^ssh\.socket'; then
  # Ubuntu 24.04 uses socket-activated ssh by default; restart socket if port changed
  systemctl daemon-reload
  systemctl restart ssh.socket ssh.service || systemctl restart ssh
else
  systemctl restart ssh
fi
log_info "SSH daemon hardened and restarted."

# 8. Configure UFW Firewall (Default Deny Inbound)
log_info "Configuring UFW firewall..."
ufw default deny incoming
ufw default allow outgoing
ufw limit "${SSH_PORT}/tcp" comment "SILENT VPN SSH (rate-limited)"
ufw --force enable
log_info "UFW firewall enabled."

# 9. Configure Fail2Ban (using systemd backend for Ubuntu 24.04 compatibility)
FAIL2BAN_JAIL="/etc/fail2ban/jail.d/silentvpn-sshd.conf"
log_info "Configuring Fail2Ban SSH jail at $FAIL2BAN_JAIL..."

cat > "$FAIL2BAN_JAIL" <<EOF
[sshd]
enabled   = true
port      = ${SSH_PORT}
backend   = systemd
maxretry  = 5
findtime  = 10m
bantime   = 1h
banaction = ufw
EOF

systemctl enable fail2ban
systemctl restart fail2ban

# 10. Enable unattended security updates
log_info "Enabling unattended security upgrades..."
cat > /etc/apt/apt.conf.d/20auto-upgrades <<EOF
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable unattended-upgrades
systemctl restart unattended-upgrades

# 11. Verify WireGuard Kernel Module Support (prepared for Phase 2)
log_info "Checking kernel WireGuard module availability..."
if modprobe wireguard 2>/dev/null || [[ -d /sys/module/wireguard ]]; then
  log_info "Kernel WireGuard module is supported and loaded."
else
  log_warn "WireGuard kernel module did not load via modprobe. Check if VPS uses KVM (not OpenVZ)."
fi

# 12. Print Network Summary for Phase 2
PRIMARY_NIC="$(ip -4 route list default | awk '{print $5; exit}')"
PUBLIC_IPV4="$(curl -4 -fsS --max-time 5 https://api.ipify.org || echo 'Unavailable')"

echo ""
log_info "==================== PHASE 1 COMPLETE ===================="
log_info "Admin User        : ${ADMIN_USER}"
log_info "SSH Port          : ${SSH_PORT} (Key-only, Root login disabled)"
log_info "Primary WAN NIC   : ${PRIMARY_NIC:-Unknown}"
log_info "Server Public IP  : ${PUBLIC_IPV4}"
log_info "IMPORTANT: Open a NEW terminal and test: ssh -p ${SSH_PORT} ${ADMIN_USER}@${PUBLIC_IPV4}"
log_info "Do NOT close your current root session until the new SSH login succeeds!"
