#!/usr/bin/env bash
# ==============================================================================
# SILENT VPN — Phase 1: Security & Readiness Verification Script
# ==============================================================================
# Run after 01_initial_hardening.sh to audit server security posture before
# proceeding to Phase 2 (WireGuard installation).
#
# Usage:
#   sudo bash 02_verify_phase1.sh
# ==============================================================================

set -euo pipefail

PASS=0
FAIL=0

check_pass() { echo -e "\033[0;32m[PASS]\033[0m $1"; PASS=$((PASS + 1)); }
check_fail() { echo -e "\033[0;31m[FAIL]\033[0m $1"; FAIL=$((FAIL + 1)); }

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run with sudo: sudo bash $0"
  exit 1
fi

echo "=== SILENT VPN Phase 1 Security Audit ==="

# 1. Kernel version >= 5.6 (native WireGuard)
KVER="$(uname -r)"
KMAJOR="$(echo "$KVER" | cut -d. -f1)"
KMINOR="$(echo "$KVER" | cut -d. -f2)"
if [[ "$KMAJOR" -gt 5 ]] || { [[ "$KMAJOR" -eq 5 ]] && [[ "$KMINOR" -ge 6 ]]; }; then
  check_pass "Linux kernel $KVER supports native in-kernel WireGuard (>= 5.6)"
else
  check_fail "Linux kernel $KVER is older than 5.6; WireGuard DKMS or kernel upgrade needed"
fi

# 2. WireGuard kernel module loaded
if [[ -d /sys/module/wireguard ]] || modprobe wireguard 2>/dev/null; then
  check_pass "WireGuard kernel module is available"
else
  check_fail "WireGuard kernel module unavailable (check virtualization type)"
fi

# 3. SSH effective configuration via sshd -T
SSHD_EFFECTIVE="$(sshd -T 2>/dev/null || true)"
if echo "$SSHD_EFFECTIVE" | grep -q '^permitrootlogin no$'; then
  check_pass "SSH PermitRootLogin is disabled"
else
  check_fail "SSH PermitRootLogin is NOT disabled"
fi

if echo "$SSHD_EFFECTIVE" | grep -q '^passwordauthentication no$'; then
  check_pass "SSH PasswordAuthentication is disabled"
else
  check_fail "SSH PasswordAuthentication is still enabled"
fi

if echo "$SSHD_EFFECTIVE" | grep -q '^pubkeyauthentication yes$'; then
  check_pass "SSH PubkeyAuthentication is enabled"
else
  check_fail "SSH PubkeyAuthentication is NOT enabled"
fi

# 4. UFW active and default deny
UFW_STATUS="$(ufw status verbose 2>/dev/null || true)"
if echo "$UFW_STATUS" | grep -q 'Status: active' && echo "$UFW_STATUS" | grep -q 'deny (incoming)'; then
  check_pass "UFW firewall is active with default-deny incoming policy"
else
  check_fail "UFW is inactive or missing default-deny incoming policy"
fi

# 5. Fail2Ban running
if systemctl is-active --quiet fail2ban && fail2ban-client status sshd &>/dev/null; then
  check_pass "Fail2Ban is active and protecting sshd"
else
  check_fail "Fail2Ban or sshd jail is not active"
fi

# 6. Show open listening sockets
echo ""
echo "--- Listening Network Ports (ss -tulnp) ---"
ss -tulnp

echo ""
echo "--- System Resources & Network ---"
echo "CPU Cores : $(nproc)"
echo "Memory    : $(free -h | awk '/^Mem:/ {print $2}')"
echo "WAN NIC   : $(ip -4 route list default | awk '{print $5; exit}')"
echo "Public IP : $(curl -4 -fsS --max-time 5 https://api.ipify.org || echo 'Unavailable')"

echo ""
echo "=== Audit Summary: ${PASS} passed, ${FAIL} failed ==="
[[ "$FAIL" -eq 0 ]]
