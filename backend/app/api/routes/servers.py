from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.api.deps import get_optional_current_user, verify_node_agent
from app.api.routes.users import effective_plan_tier
from app.core.database import get_db
from app.models.entities import Device, User, VpnServer
from app.schemas.api import PeerSyncItem, ServerHeartbeatRequest, ServerPublic

router = APIRouter(prefix="/servers", tags=["servers"])


def reconcile_stale_servers(db: Session, stale_after_seconds: int = 90) -> int:
    """
    Flip previously online VPN nodes to 'offline' when their signed agent heartbeat
    stops arriving within stale_after_seconds. Planned nodes are never altered.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=stale_after_seconds)
    online_nodes = db.scalars(select(VpnServer).where(VpnServer.status == "online")).all()
    changed = 0
    for node in online_nodes:
        hb = node.last_heartbeat_at
        if hb is None:
            continue
        if hb.tzinfo is None:
            hb = hb.replace(tzinfo=timezone.utc)
        if hb < cutoff:
            node.status = "offline"
            node.latency_ms = None
            node.load_percent = None
            node.active_peers = 0
            changed += 1
    if changed > 0:
        db.commit()
    return changed


@router.get("", response_model=list[ServerPublic])
def list_servers(db: Session = Depends(get_db)) -> list[ServerPublic]:
    reconcile_stale_servers(db)
    rows = db.scalars(select(VpnServer).order_by(VpnServer.country.asc())).all()
    return [ServerPublic.model_validate(r) for r in rows]


@router.get("/fastest", response_model=ServerPublic)
def get_fastest_online_server(
    current_user: User | None = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
) -> ServerPublic:
    """
    Selects the lowest-load verified online VPN server eligible for the caller's plan tier.
    Free/anonymous callers receive only Free-tier nodes; Pro and Admin callers can auto-select
    across both Free and Premium nodes. Returns 503 if zero eligible servers are actually online.
    """
    reconcile_stale_servers(db)
    query = select(VpnServer).where(
        VpnServer.status == "online",
        VpnServer.endpoint_host.is_not(None),
    )
    is_pro = current_user is not None and effective_plan_tier(current_user) == "premium"
    if not is_pro:
        query = query.where(VpnServer.tier == "free")

    node = db.scalar(query.order_by(VpnServer.load_percent.asc(), VpnServer.active_peers.asc()))
    if node is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="No eligible verified VPN servers are currently online for your plan.",
        )
    return ServerPublic.model_validate(node)


@router.get(
    "/{server_id}/peers",
    response_model=list[PeerSyncItem],
    dependencies=[Depends(verify_node_agent)],
)
def get_active_peers_for_node(server_id: str, db: Session = Depends(get_db)) -> list[PeerSyncItem]:
    """
    Returns active (non-revoked) peer public keys + assigned /32 IPs for a WireGuard node.
    Authenticated strictly via X-Node-Secret.
    """
    server = db.get(VpnServer, server_id)
    if server is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown server_id.")

    devices = db.scalars(
        select(Device).where(Device.server_id == server_id, Device.is_revoked.is_(False))
    ).all()
    return [
        PeerSyncItem(
            public_key=d.public_key,
            assigned_ip=d.assigned_ip,
            vless_uuid=d.vless_uuid,
            ss_user_psk=d.ss_user_psk,
            transport_mode=d.transport_mode,
        )
        for d in devices
    ]


@router.post("/heartbeat", response_model=ServerPublic, dependencies=[Depends(verify_node_agent)])
def ingest_node_heartbeat(payload: ServerHeartbeatRequest, db: Session = Depends(get_db)) -> ServerPublic:
    server = db.get(VpnServer, payload.server_id)
    if server is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown server_id.")

    now = datetime.now(timezone.utc)
    server.endpoint_host = payload.endpoint_host
    server.listen_port = payload.listen_port
    server.server_public_key = payload.server_public_key
    server.reality_port = payload.reality_port
    server.reality_public_key = payload.reality_public_key
    server.reality_short_id = payload.reality_short_id
    server.reality_sni = payload.reality_sni
    server.shadowsocks_port = payload.shadowsocks_port
    server.shadowsocks_method = payload.shadowsocks_method
    server.shadowsocks_server_psk = payload.shadowsocks_server_psk
    server.cpu_percent = payload.cpu_percent
    server.ram_percent = payload.ram_percent
    server.load_percent = payload.load_percent
    server.active_peers = payload.active_peers
    server.rx_bytes = payload.rx_bytes
    server.tx_bytes = payload.tx_bytes
    server.status = "online"
    server.last_heartbeat_at = now

    if payload.peers:
        metrics_by_key = {p.public_key: p for p in payload.peers}
        node_devices = db.scalars(
            select(Device).where(Device.server_id == payload.server_id, Device.is_revoked.is_(False))
        ).all()
        for dev in node_devices:
            metric = metrics_by_key.get(dev.public_key)
            if metric:
                dev.rx_bytes = metric.rx_bytes
                dev.tx_bytes = metric.tx_bytes
                if metric.latest_handshake_epoch > 0:
                    dev.last_handshake_at = datetime.fromtimestamp(
                        metric.latest_handshake_epoch, tz=timezone.utc
                    )

    db.commit()
    db.refresh(server)
    return ServerPublic.model_validate(server)
