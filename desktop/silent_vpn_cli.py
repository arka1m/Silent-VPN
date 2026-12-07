#!/usr/bin/env python3
"""
SILENT VPN — Multi-Transport Desktop Client (Linux & Windows)
Supports zero-custody device provisioning and anti-DPI stealth transports:
  - vless-reality        : Xray VLESS + REALITY + xtls-rprx-vision over TCP 443 (Chrome uTLS)
  - shadowsocks-2022     : AEAD 2022-blake3-aes-256-gcm
  - wireguard            : Native Curve25519 UDP tunnel
  - wireguard-over-tls443: WireGuard encapsulated over TCP 443 REALITY carrier
"""

import argparse
import base64
import getpass
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric import x25519
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, PublicFormat
import httpx

DEFAULT_API = os.environ.get("SILENT_VPN_API", "http://127.0.0.1:8000/api/v1")


def generate_local_keypair() -> tuple[str, str]:
    priv = x25519.X25519PrivateKey.generate()
    priv_raw = priv.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
    pub_raw = priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    return (
        base64.b64encode(priv_raw).decode("ascii"),
        base64.b64encode(pub_raw).decode("ascii"),
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="SILENT VPN Multi-Transport Desktop Client")
    parser.add_argument("--api", default=DEFAULT_API, help="Control Plane API base URL")
    parser.add_argument("--email", required=True, help="Account email")
    parser.add_argument("--server", default="in-bom-01", help="Target server ID")
    parser.add_argument(
        "--transport",
        choices=["vless-reality", "shadowsocks-2022", "wireguard", "wireguard-over-tls443"],
        default="vless-reality",
        help="Transport / obfuscation mode (default: vless-reality over TCP 443)",
    )
    parser.add_argument("--device-name", default=platform.node() or "SilentDesktop")
    parser.add_argument("--out-dir", default=str(Path.home() / ".silentvpn"), help="Local config directory")
    parser.add_argument("--connect", action="store_true", help="Launch local transport runner")
    args = parser.parse_args()

    password = getpass.getpass("SILENT VPN Password: ")
    plat = "windows" if platform.system().lower().startswith("win") else "linux"

    with httpx.Client(base_url=args.api, timeout=15.0) as client:
        login = client.post("/auth/login", json={"email": args.email, "password": password})
        if login.status_code != 200:
            print(f"Login failed: {login.text}", file=sys.stderr)
            sys.exit(1)
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        priv_key, pub_key = generate_local_keypair()
        reg = client.post(
            "/devices",
            headers=headers,
            json={
                "device_name": args.device_name,
                "platform": plat,
                "transport_mode": args.transport,
                "server_id": args.server,
                "public_key": pub_key,
            },
        )
        if reg.status_code != 201:
            print(f"Device registration failed: {reg.text}", file=sys.stderr)
            sys.exit(1)
        device = reg.json()

        cfg_res = client.get(
            f"/devices/{device['id']}/config",
            params={"transport": args.transport},
            headers=headers,
        )
        cfg_res.raise_for_status()
        cfg = cfg_res.json()

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    ext = "json" if args.transport in ("vless-reality", "shadowsocks-2022") else "conf"
    out_path = out_dir / f"silentvpn-{args.server}-{args.transport}.{ext}"

    conf_text = cfg["config_text"].replace("<INSERT_LOCAL_DEVICE_PRIVATE_KEY>", priv_key)
    out_path.write_text(conf_text, encoding="utf-8")
    if plat == "linux":
        os.chmod(out_path, 0o600)

    print(f"Transport mode  : {cfg['transport_mode']}")
    print(f"Config written  : {out_path}")
    print(f"Assigned IP     : {cfg['assigned_address']}")
    if cfg.get("share_uri"):
        print(f"VLESS URI       : {cfg['share_uri']}")
    print(f"Node Status     : {cfg['notice']}")

    if args.connect:
        if not cfg["deployment_ready"]:
            print("Cannot start tunnel: target Ubuntu VPS node is not online yet.", file=sys.stderr)
            sys.exit(2)

        if args.transport == "vless-reality":
            xray_bin = shutil.which("xray")
            if not xray_bin:
                print("Install xray-core locally (or bundle xray binary) to start TCP 443 REALITY.", file=sys.stderr)
                sys.exit(3)
            subprocess.run([xray_bin, "run", "-c", str(out_path)], check=True)
        elif args.transport == "shadowsocks-2022":
            ss_bin = shutil.which("sslocal")
            if not ss_bin:
                print("Install shadowsocks-rust (sslocal) locally to start Shadowsocks-2022.", file=sys.stderr)
                sys.exit(3)
            subprocess.run([ss_bin, "-c", str(out_path)], check=True)
        elif args.transport == "wireguard" and plat == "linux":
            subprocess.run(["sudo", "wg-quick", "up", str(out_path)], check=True)
        else:
            print("Import the generated config into WireGuard / Xray desktop client.")


if __name__ == "__main__":
    main()
