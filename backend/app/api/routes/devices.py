import base64
import json
import secrets
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.api.deps import get_current_user, record_audit_log
from app.api.routes.users import effective_max_devices, effective_plan_tier
from app.core.database import get_db
from app.models.entities import Device, User, VpnServer
from app.schemas.api import (
    DeviceCreateRequest,
    DevicePublic,
    TransportMode,
    WireGuardConfigResponse,
)
from app.services.ipam import allocate_tunnel_ip

router = APIRouter(prefix="/devices", tags=["devices"])


@router.get("", response_model=list[DevicePublic])
def list_my_devices(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DevicePublic]:
    rows = db.scalars(
        select(Device)
        .where(Device.user_id == current_user.id)
        .order_by(Device.created_at.desc())
    ).all()
    return [DevicePublic.model_validate(r) for r in rows]


@router.post("", response_model=DevicePublic, status_code=status.HTTP_201_CREATED)
def register_device(
    payload: DeviceCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DevicePublic:
    active_count = (
        db.scalar(
            select(func.count())
            .select_from(Device)
            .where(Device.user_id == current_user.id, Device.is_revoked.is_(False))
        )
        or 0
    )
    effective_tier = effective_plan_tier(current_user)
    max_allowed = effective_max_devices(current_user)
    if active_count >= max_allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Device limit reached ({max_allowed} device(s) on {effective_tier} plan).",
        )

    server = db.get(VpnServer, payload.server_id)
    if server is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target VPN server not found.")

    if effective_tier == "free" and server.tier != "free":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Pro subscription required for premium server locations.",
        )

    if effective_tier == "free" and payload.transport_mode == "wireguard-over-tls443":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Pro subscription required for dual-layer WireGuard-over-TCP443.",
        )

    duplicate_key = db.scalar(select(Device).where(Device.public_key == payload.public_key))
    if duplicate_key is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This WireGuard public key is already registered.",
        )

    assigned_ip = allocate_tunnel_ip(db, server.id, server.subnet_cidr)
    vless_uuid = str(uuid.uuid4())
    # Shadowsocks-2022 AEAD 256-bit user PSK (32 bytes base64)
    ss_user_psk = base64.b64encode(secrets.token_bytes(32)).decode("ascii")

    device = Device(
        user_id=current_user.id,
        server_id=server.id,
        device_name=payload.device_name.strip(),
        platform=payload.platform,
        transport_mode=payload.transport_mode,
        public_key=payload.public_key,
        vless_uuid=vless_uuid,
        ss_user_psk=ss_user_psk,
        assigned_ip=assigned_ip,
    )
    db.add(device)
    db.flush()

    record_audit_log(
        db,
        actor=current_user,
        action="DEVICE_REGISTERED",
        target_type="device",
        target_id=str(device.id),
        detail=f"server={server.id} ip={assigned_ip} transport={payload.transport_mode}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    db.refresh(device)
    return DevicePublic.model_validate(device)


DnsMode = Literal["standard", "malware", "adblock"]

DNS_PROFILES: dict[str, tuple[str, str]] = {
    "standard": ("", "https://1.1.1.1/dns-query"),
    "malware": ("1.1.1.2", "https://security.cloudflare-dns.com/dns-query"),
    "adblock": ("94.140.14.14", "https://dns.adguard-dns.com/dns-query"),
}


def _build_vless_reality_config(
    server: VpnServer,
    device: Device,
    include_wg_relay: bool = False,
    doh_server: str = "https://1.1.1.1/dns-query",
) -> tuple[str, str]:
    host = server.endpoint_host or "<SERVER_ENDPOINT_PENDING>"
    pbk = server.reality_public_key or "<REALITY_PUBLIC_KEY_PENDING>"
    sid = server.reality_short_id or "<SHORT_ID_PENDING>"
    sni = server.reality_sni or "www.cloudflare.com"
    port = server.reality_port or 443

    inbounds: list[dict] = [
        {
            "tag": "socks-in",
            "port": 10808,
            "listen": "127.0.0.1",
            "protocol": "socks",
            "settings": {"udp": True},
            "sniffing": {"enabled": True, "destOverride": ["http", "tls", "quic"]},
        },
        {
            "tag": "http-in",
            "port": 10809,
            "listen": "127.0.0.1",
            "protocol": "http",
            "settings": {},
        },
    ]

    if include_wg_relay:
        # Local UDP relay forwarding WireGuard traffic over TCP 443 REALITY to server's wg0
        inbounds.append(
            {
                "tag": "wg-tcp443-relay",
                "listen": "127.0.0.1",
                "port": server.listen_port,
                "protocol": "dokodemo-door",
                "settings": {
                    "address": "127.0.0.1",
                    "port": server.listen_port,
                    "network": "udp",
                },
            }
        )

    xray_client = {
        "log": {"loglevel": "warning"},
        "dns": {
            "servers": [doh_server],
            "queryStrategy": "UseIPv4",
        },
        "inbounds": inbounds,
        "outbounds": [
            {
                "tag": "silent-reality-443",
                "protocol": "vless",
                "settings": {
                    "vnext": [
                        {
                            "address": host,
                            "port": port,
                            "users": [
                                {
                                    "id": device.vless_uuid,
                                    "encryption": "none",
                                    "flow": "xtls-rprx-vision",
                                }
                            ],
                        }
                    ]
                },
                "streamSettings": {
                    "network": "tcp",
                    "security": "reality",
                    "realitySettings": {
                        "show": False,
                        "fingerprint": "chrome",
                        "serverName": sni,
                        "publicKey": pbk,
                        "shortId": sid,
                        "spiderX": "/",
                    },
                    "sockopt": {
                        "dialerProxy": "tls-fragment",
                        "tcpNoDelay": True,
                        "tcpKeepAliveIdle": 60,
                    },
                },
            },
            {
                "tag": "tls-fragment",
                "protocol": "freedom",
                "settings": {
                    "fragment": {
                        "packets": "tlshello",
                        "length": "10-50",
                        "interval": "10-20",
                    }
                },
                "streamSettings": {
                    "sockopt": {"tcpNoDelay": True},
                },
            },
            {
                "tag": "block-quic-leak",
                "protocol": "blackhole",
            },
        ],
        "routing": {
            "domainStrategy": "IPIfNonMatch",
            "rules": [
                {
                    "type": "field",
                    "network": "udp",
                    "port": "443",
                    "outboundTag": "block-quic-leak",
                },
                {
                    "type": "field",
                    "inboundTag": ["socks-in", "http-in"] + (["wg-tcp443-relay"] if include_wg_relay else []),
                    "outboundTag": "silent-reality-443",
                },
            ],
        },
    }

    share_uri = (
        f"vless://{device.vless_uuid}@{host}:{port}"
        f"?encryption=none&flow=xtls-rprx-vision&security=reality"
        f"&sni={sni}&fp=chrome&pbk={pbk}&sid={sid}&type=tcp#SILENT-{server.country_code}"
    )
    return json.dumps(xray_client, indent=2), share_uri


def _build_shadowsocks_2022_config(server: VpnServer, device: Device) -> tuple[str, str]:
    host = server.endpoint_host or "<SERVER_ENDPOINT_PENDING>"
    srv_psk = server.shadowsocks_server_psk or "<SS2022_SERVER_PSK_PENDING>"
    combined_psk = f"{srv_psk}:{device.ss_user_psk}"

    ss_client = {
        "server": host,
        "server_port": server.shadowsocks_port,
        "local_address": "127.0.0.1",
        "local_port": 10810,
        "method": server.shadowsocks_method,
        "password": combined_psk,
        "timeout": 300,
        "tcp_nodelay": True,
        "remark": f"SILENT VPN SS2022 ({server.id}) - 2022-blake3-aes-256-gcm AEAD",
    }
    return json.dumps(ss_client, indent=2), ""


@router.get("/{device_id}/config", response_model=WireGuardConfigResponse)
def get_device_wireguard_config(
    device_id: int,
    transport: TransportMode | None = Query(default=None),
    dns_mode: DnsMode = Query(default="standard"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WireGuardConfigResponse:
    device = db.get(Device, device_id)
    if device is None or device.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    if device.is_revoked:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Device key has been revoked.")

    server = db.get(VpnServer, device.server_id)
    if server is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assigned server not found.")

    active_transport: TransportMode = transport or device.transport_mode  # type: ignore[assignment]
    effective_tier = effective_plan_tier(current_user)
    if effective_tier == "free" and active_transport == "wireguard-over-tls443":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Pro subscription required for dual-layer WireGuard-over-TCP443.",
        )
    if effective_tier == "free" and dns_mode == "adblock":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Pro subscription required for Threat Shield Ad & Tracker DNS blocker.",
        )

    wg_override_dns, doh_url = DNS_PROFILES.get(dns_mode, DNS_PROFILES["standard"])
    effective_dns = wg_override_dns or server.dns_server
    server_pub = server.server_public_key or "<SERVER_PUBLIC_KEY_PENDING_DEPLOYMENT>"
    wg_endpoint = f"{server.endpoint_host}:{server.listen_port}" if server.endpoint_host else None

    if active_transport == "vless-reality":
        deployment_ready = bool(
            server.status == "online" and server.endpoint_host and server.reality_public_key
        )
        config_text, share_uri = _build_vless_reality_config(server, device, doh_server=doh_url)
        endpoint = f"{server.endpoint_host}:{server.reality_port}" if server.endpoint_host else None
        notice = (
            "VLESS + REALITY (TCP 443, xtls-rprx-vision, Chrome uTLS) ready for tunnel connection."
            if deployment_ready
            else "Node is PLANNED/OFFLINE. REALITY endpoint & x25519 pbk populate after running setup_obfuscation_stack.sh on your Ubuntu VPS."
        )
    elif active_transport == "shadowsocks-2022":
        deployment_ready = bool(
            server.status == "online" and server.endpoint_host and server.shadowsocks_server_psk
        )
        config_text, share_uri = _build_shadowsocks_2022_config(server, device)
        endpoint = f"{server.endpoint_host}:{server.shadowsocks_port}" if server.endpoint_host else None
        notice = (
            "Shadowsocks-2022 (2022-blake3-aes-256-gcm) config ready."
            if deployment_ready
            else "Node is PLANNED/OFFLINE. Shadowsocks-2022 server PSK populates after Ubuntu VPS deployment."
        )
    elif active_transport == "wireguard-over-tls443":
        deployment_ready = bool(
            server.status == "online"
            and server.endpoint_host
            and server.server_public_key
            and server.reality_public_key
        )
        xray_json, share_uri = _build_vless_reality_config(
            server, device, include_wg_relay=True, doh_server=doh_url
        )
        wg_conf = (
            f"[Interface]\n"
            f"PrivateKey = <INSERT_LOCAL_DEVICE_PRIVATE_KEY>\n"
            f"Address = {device.assigned_ip}\n"
            f"DNS = {effective_dns}\n"
            f"MTU = 1280\n\n"
            f"[Peer]\n"
            f"PublicKey = {server_pub}\n"
            f"Endpoint = 127.0.0.1:{server.listen_port}\n"
            f"AllowedIPs = 0.0.0.0/0\n"
            f"PersistentKeepalive = 25\n"
        )
        config_text = f"# === LAYER 1: WireGuard (routed locally through TCP 443 REALITY) ===\n{wg_conf}\n# === LAYER 2: Xray REALITY TCP-443 Carrier ===\n{xray_json}"
        endpoint = f"{server.endpoint_host}:{server.reality_port}" if server.endpoint_host else None
        notice = (
            "Dual-layer WireGuard-over-REALITY (TCP 443) ready."
            if deployment_ready
            else "Node is PLANNED/OFFLINE. Deploy VPS with setup_wireguard.sh + setup_obfuscation_stack.sh to activate."
        )
    else:
        deployment_ready = bool(
            server.status == "online" and server.endpoint_host and server.server_public_key
        )
        endpoint = wg_endpoint
        share_uri = None
        config_text = (
            f"[Interface]\n"
            f"# Client private key stays strictly on your device (never stored on server)\n"
            f"PrivateKey = <INSERT_LOCAL_DEVICE_PRIVATE_KEY>\n"
            f"Address = {device.assigned_ip}\n"
            f"DNS = {effective_dns}\n\n"
            f"[Peer]\n"
            f"PublicKey = {server_pub}\n"
            f"Endpoint = {wg_endpoint or '<SERVER_ENDPOINT_PENDING_DEPLOYMENT>'}\n"
            f"AllowedIPs = 0.0.0.0/0\n"
            f"PersistentKeepalive = 25\n"
        )
        notice = (
            "WireGuard UDP tunnel ready."
            if deployment_ready
            else "Server is currently PLANNED/OFFLINE. Endpoint & server public key populate once the Ubuntu node sends a verified heartbeat."
        )

    return WireGuardConfigResponse(
        device_id=device.id,
        server_id=server.id,
        server_status=server.status,
        transport_mode=active_transport,
        endpoint=endpoint,
        server_public_key=server.server_public_key,
        assigned_address=device.assigned_ip,
        dns=effective_dns,
        allowed_ips="0.0.0.0/0",
        config_text=config_text,
        share_uri=share_uri or None,
        deployment_ready=deployment_ready,
        notice=notice,
    )


@router.delete("/{device_id}", status_code=status.HTTP_200_OK)
def revoke_device(
    device_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    device = db.get(Device, device_id)
    if device is None or device.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")

    device.is_revoked = True
    record_audit_log(
        db,
        actor=current_user,
        action="DEVICE_REVOKED",
        target_type="device",
        target_id=str(device.id),
        detail=f"server={device.server_id}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    return {"status": "revoked", "device_id": device.id}
