#!/usr/bin/env python3
"""
SILENT VPN — Regional Node Agent Daemon
Runs on each Ubuntu VPN exit node to:
  1. Fetch active (non-revoked) peers from the Control Plane API and synchronize:
       - Kernel WireGuard peers (`wg set wg0 peer ...` / `remove`)
       - Xray-core VLESS + REALITY (`xtls-rprx-vision`, TCP 443) client UUIDs
       - Xray-core Shadowsocks-2022 user PSKs (`2022-blake3-aes-256-gcm`)
  2. Read real kernel WireGuard interface & per-peer metrics (`wg show wg0 dump`).
  3. Sample host CPU/RAM usage from /proc.
  4. Report full multi-transport heartbeat telemetry to FastAPI.
"""

import json
import os
import subprocess
import time
from pathlib import Path
import httpx

CONTROL_PLANE_URL = os.environ.get("CONTROL_PLANE_URL", "http://127.0.0.1:8000/api/v1")
NODE_SECRET = os.environ.get("NODE_AGENT_SHARED_SECRET", "")
SERVER_ID = os.environ.get("SILENT_SERVER_ID", "in-bom-01")
ENDPOINT_HOST = os.environ.get("SILENT_ENDPOINT_HOST", "")
WG_IFACE = os.environ.get("WIREGUARD_INTERFACE", "wg0")
WG_PORT = int(os.environ.get("WIREGUARD_PORT", "51820"))
PUBKEY_PATH = Path(os.environ.get("WG_PUBKEY_PATH", "/etc/wireguard/server_public.key"))
SILENT_DIR = Path(os.environ.get("SILENT_DIR", "/etc/silentvpn"))
XRAY_CONFIG_PATH = Path(os.environ.get("XRAY_CONFIG_PATH", "/usr/local/etc/xray/config.json"))
REALITY_PORT = int(os.environ.get("REALITY_PORT", "443"))
REALITY_SNI = os.environ.get("REALITY_SNI", "www.cloudflare.com")
SS_PORT = int(os.environ.get("SS_PORT", "8443"))


def read_optional_file(path: Path) -> str | None:
    if path.is_file():
        return path.read_text(encoding="utf-8").strip()
    return None


def read_cpu_percent() -> float:
    def _sample() -> tuple[int, int]:
        with open("/proc/stat", "r", encoding="utf-8") as fh:
            parts = fh.readline().split()[1:]
        vals = [int(x) for x in parts]
        idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
        return idle, sum(vals)

    idle1, tot1 = _sample()
    time.sleep(0.25)
    idle2, tot2 = _sample()
    dt = max(tot2 - tot1, 1)
    return round(100.0 * (1.0 - (idle2 - idle1) / dt), 2)


def read_ram_percent() -> float:
    meminfo: dict[str, int] = {}
    with open("/proc/meminfo", "r", encoding="utf-8") as fh:
        for line in fh:
            key, val = line.split(":", 1)
            meminfo[key] = int(val.strip().split()[0])
    total = max(meminfo.get("MemTotal", 1), 1)
    avail = meminfo.get("MemAvailable", 0)
    return round(100.0 * (1.0 - avail / total), 2)


def parse_wg_dump_output(dump_text: str) -> tuple[dict[str, str], list[dict]]:
    """
    Parses `wg show <iface> dump` stdout into:
      - current_peers: {public_key: allowed_ips}
      - peer_metrics: [{public_key, latest_handshake_epoch, rx_bytes, tx_bytes}]
    """
    lines = [ln for ln in dump_text.strip().splitlines() if ln]
    if len(lines) <= 1:
        return {}, []

    current_peers: dict[str, str] = {}
    peer_metrics: list[dict] = []
    for line in lines[1:]:
        cols = line.split("\t")
        if len(cols) >= 7:
            pubkey = cols[0]
            allowed_ips = cols[3]
            handshake_epoch = int(cols[4]) if cols[4].isdigit() else 0
            rx_bytes = int(cols[5]) if cols[5].isdigit() else 0
            tx_bytes = int(cols[6]) if cols[6].isdigit() else 0
            current_peers[pubkey] = allowed_ips
            peer_metrics.append(
                {
                    "public_key": pubkey,
                    "latest_handshake_epoch": handshake_epoch,
                    "rx_bytes": rx_bytes,
                    "tx_bytes": tx_bytes,
                }
            )
    return current_peers, peer_metrics


def read_wg_dump(iface: str) -> tuple[dict[str, str], list[dict]]:
    proc = subprocess.run(
        ["wg", "show", iface, "dump"],
        check=True,
        capture_output=True,
        text=True,
    )
    return parse_wg_dump_output(proc.stdout)


def reconcile_wireguard_peers(iface: str, desired_peers: list[dict], current_peers: dict[str, str]) -> None:
    """Adds new/updated peers and removes revoked peers from the live WireGuard interface."""
    desired_map = {p["public_key"]: p["assigned_ip"] for p in desired_peers}

    for pubkey, assigned_ip in desired_map.items():
        if current_peers.get(pubkey) != assigned_ip:
            subprocess.run(
                ["wg", "set", iface, "peer", pubkey, "allowed-ips", assigned_ip],
                check=True,
            )

    for existing_pubkey in current_peers:
        if existing_pubkey not in desired_map:
            subprocess.run(
                ["wg", "set", iface, "peer", existing_pubkey, "remove"],
                check=True,
            )


def build_xray_updated_config(config_data: dict, desired_peers: list[dict]) -> tuple[dict, bool]:
    """Updates Xray VLESS-REALITY and Shadowsocks-2022 client arrays in memory; returns (new_cfg, changed)."""
    vless_clients = [
        {"id": p["vless_uuid"], "flow": "xtls-rprx-vision"}
        for p in desired_peers
        if p.get("vless_uuid")
    ]
    ss_clients = [
        {"password": p["ss_user_psk"]}
        for p in desired_peers
        if p.get("ss_user_psk")
    ]

    changed = False
    for inbound in config_data.get("inbounds", []):
        if inbound.get("tag") == "vless-reality-443":
            if inbound.setdefault("settings", {}).get("clients") != vless_clients:
                inbound["settings"]["clients"] = vless_clients
                changed = True
        elif inbound.get("tag") == "ss2022-in":
            if inbound.setdefault("settings", {}).get("clients") != ss_clients:
                inbound["settings"]["clients"] = ss_clients
                changed = True
    return config_data, changed


def reconcile_xray_clients(config_path: Path, desired_peers: list[dict]) -> bool:
    """Synchronizes Xray config file and restarts xray service only if clients changed."""
    if not config_path.is_file():
        return False

    raw = json.loads(config_path.read_text(encoding="utf-8"))
    updated, changed = build_xray_updated_config(raw, desired_peers)
    if changed:
        config_path.write_text(json.dumps(updated, indent=2), encoding="utf-8")
        subprocess.run(["systemctl", "restart", "xray"], check=True)
    return changed


def sync_and_heartbeat() -> None:
    if not NODE_SECRET or not ENDPOINT_HOST:
        raise RuntimeError("NODE_AGENT_SHARED_SECRET and SILENT_ENDPOINT_HOST must be set.")

    server_pub = PUBKEY_PATH.read_text(encoding="utf-8").strip()
    reality_pub = read_optional_file(SILENT_DIR / "reality_public.key")
    reality_sid = read_optional_file(SILENT_DIR / "reality_short_id")
    ss_psk = read_optional_file(SILENT_DIR / "ss2022_server.psk")
    headers = {"X-Node-Secret": NODE_SECRET}

    with httpx.Client(timeout=10.0) as client:
        peers_resp = client.get(f"{CONTROL_PLANE_URL}/servers/{SERVER_ID}/peers", headers=headers)
        peers_resp.raise_for_status()
        desired_peers = peers_resp.json()

        current_peers, _ = read_wg_dump(WG_IFACE)
        reconcile_wireguard_peers(WG_IFACE, desired_peers, current_peers)
        reconcile_xray_clients(XRAY_CONFIG_PATH, desired_peers)

        _, peer_metrics = read_wg_dump(WG_IFACE)
        rx_total = sum(p["rx_bytes"] for p in peer_metrics)
        tx_total = sum(p["tx_bytes"] for p in peer_metrics)
        cpu = read_cpu_percent()
        ram = read_ram_percent()
        load_pct = round(min(100.0, (cpu * 0.6) + (len(peer_metrics) * 0.5)), 2)

        payload = {
            "server_id": SERVER_ID,
            "endpoint_host": ENDPOINT_HOST,
            "listen_port": WG_PORT,
            "server_public_key": server_pub,
            "reality_port": REALITY_PORT,
            "reality_public_key": reality_pub,
            "reality_short_id": reality_sid,
            "reality_sni": REALITY_SNI,
            "shadowsocks_port": SS_PORT,
            "shadowsocks_method": "2022-blake3-aes-256-gcm",
            "shadowsocks_server_psk": ss_psk,
            "cpu_percent": cpu,
            "ram_percent": ram,
            "load_percent": load_pct,
            "active_peers": len(peer_metrics),
            "rx_bytes": rx_total,
            "tx_bytes": tx_total,
            "peers": peer_metrics,
        }

        hb_resp = client.post(
            f"{CONTROL_PLANE_URL}/servers/heartbeat",
            headers=headers,
            json=payload,
        )
        hb_resp.raise_for_status()


def main() -> None:
    while True:
        try:
            sync_and_heartbeat()
        except Exception as exc:
            print(f"[node-agent] cycle error: {exc}", flush=True)
        time.sleep(15)


if __name__ == "__main__":
    main()
