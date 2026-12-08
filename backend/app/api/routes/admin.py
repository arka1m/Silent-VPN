from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session
from app.api.deps import record_audit_log, require_admin
from app.core.config import get_settings
from app.core.database import get_db
from app.models.entities import AuditLog, Device, DownloadEvent, RefreshToken, SupportTicket, User, VpnServer
from app.schemas.api import (
    AdminOverviewResponse,
    AdminServerProvisionRequest,
    AdminUserSummary,
    AuditLogPublic,
    DevicePublic,
    ServerPublic,
    SupportTicketPublic,
    UserPublic,
)

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/overview", response_model=AdminOverviewResponse)
def admin_overview(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminOverviewResponse:
    total_users = db.scalar(select(func.count()).select_from(User)) or 0
    admin_users = db.scalar(select(func.count()).select_from(User).where(User.role == "admin")) or 0
    pro_users = (
        db.scalar(
            select(func.count())
            .select_from(User)
            .where(and_(User.role != "admin", User.plan_tier == "premium"))
        )
        or 0
    )
    free_users = (
        db.scalar(
            select(func.count())
            .select_from(User)
            .where(and_(User.role != "admin", User.plan_tier == "free"))
        )
        or 0
    )
    active_devices = (
        db.scalar(select(func.count()).select_from(Device).where(Device.is_revoked.is_(False))) or 0
    )
    total_servers = db.scalar(select(func.count()).select_from(VpnServer)) or 0
    online_servers = (
        db.scalar(select(func.count()).select_from(VpnServer).where(VpnServer.status == "online")) or 0
    )
    avg_cpu = db.scalar(select(func.avg(VpnServer.cpu_percent)).where(VpnServer.status == "online"))
    avg_ram = db.scalar(select(func.avg(VpnServer.ram_percent)).where(VpnServer.status == "online"))
    total_rx = db.scalar(select(func.coalesce(func.sum(VpnServer.rx_bytes), 0))) or 0
    total_tx = db.scalar(select(func.coalesce(func.sum(VpnServer.tx_bytes), 0))) or 0
    open_tickets = (
        db.scalar(select(func.count()).select_from(SupportTicket).where(SupportTicket.status == "open"))
        or 0
    )

    dl_rows = db.execute(
        select(DownloadEvent.platform, func.count()).group_by(DownloadEvent.platform)
    ).all()
    downloads_by_platform: dict[str, int] = {
        "windows": 0,
        "macos": 0,
        "linux": 0,
        "android": 0,
        "all": 0,
    }
    total_downloads = 0
    for plat, cnt in dl_rows:
        count_val = int(cnt or 0)
        total_downloads += count_val
        key = str(plat or "all")
        downloads_by_platform[key] = downloads_by_platform.get(key, 0) + count_val

    return AdminOverviewResponse(
        total_users=int(total_users),
        admin_users=int(admin_users),
        pro_users=int(pro_users),
        free_users=int(free_users),
        active_devices=int(active_devices),
        online_servers=int(online_servers),
        total_servers=int(total_servers),
        avg_cpu_percent=round(float(avg_cpu), 2) if avg_cpu is not None else None,
        avg_ram_percent=round(float(avg_ram), 2) if avg_ram is not None else None,
        total_rx_bytes=int(total_rx),
        total_tx_bytes=int(total_tx),
        open_tickets=int(open_tickets),
        total_downloads=total_downloads,
        downloads_by_platform=downloads_by_platform,
    )


@router.get("/users", response_model=list[AdminUserSummary])
def admin_list_users(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AdminUserSummary]:
    now = datetime.now(timezone.utc)
    rows = db.scalars(select(User).order_by(User.created_at.desc())).all()

    tok_rows = db.execute(
        select(RefreshToken.user_id, RefreshToken.expires_at, RefreshToken.created_at).where(
            RefreshToken.revoked.is_(False)
        )
    ).all()
    sess_map: dict[int, tuple[int, datetime | None]] = {}
    for uid, exp, created in tok_rows:
        exp_utc = exp if exp.tzinfo is not None else exp.replace(tzinfo=timezone.utc)
        created_utc = created if (created is None or created.tzinfo is not None) else created.replace(tzinfo=timezone.utc)
        cnt, prev_dt = sess_map.get(int(uid), (0, None))
        if exp_utc > now:
            cnt += 1
        if created_utc is not None and (prev_dt is None or created_utc > prev_dt):
            prev_dt = created_utc
        sess_map[int(uid)] = (cnt, prev_dt)

    dev_rows = db.execute(
        select(Device.user_id, func.count())
        .where(Device.is_revoked.is_(False))
        .group_by(Device.user_id)
    ).all()
    dev_map = {int(uid): int(cnt or 0) for uid, cnt in dev_rows}

    summaries: list[AdminUserSummary] = []
    for u in rows:
        active_sess, last_dt = sess_map.get(u.id, (0, None))
        base = UserPublic.model_validate(u).model_dump()
        summaries.append(
            AdminUserSummary(
                **base,
                active_sessions=active_sess,
                device_count=dev_map.get(u.id, 0),
                last_login_at=last_dt,
            )
        )
    return summaries


@router.delete("/users/{user_id}", status_code=status.HTTP_200_OK)
def admin_delete_user(
    user_id: int,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id == admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete your own active administrator account.",
        )

    deleted_email = user.email
    db.delete(user)
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_DELETE_USER",
        target_type="user",
        target_id=str(user_id),
        detail=f"email={deleted_email}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    return {"status": "deleted", "user_id": user_id, "email": deleted_email}


@router.post("/users/cleanup-test-accounts", status_code=status.HTTP_200_OK)
def admin_cleanup_test_accounts(
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    candidates = db.scalars(
        select(User).where(
            and_(
                User.id != admin.id,
                User.role != "admin",
                or_(
                    User.email.like("e2e_%@example.com"),
                    User.email.like("tunnel_%@example.com"),
                ),
            )
        )
    ).all()
    count = len(candidates)
    for u in candidates:
        db.delete(u)
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_CLEANUP_TEST_USERS",
        target_type="user",
        target_id="bulk",
        detail=f"deleted={count}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    return {"deleted_users": count}


@router.post("/users/{user_id}/plan", response_model=UserPublic)
def admin_set_user_plan(
    user_id: int,
    plan_tier: str,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserPublic:
    if plan_tier not in ("free", "premium"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid plan_tier.")
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.plan_tier = plan_tier
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_UPDATE_USER_PLAN",
        target_type="user",
        target_id=str(user.id),
        detail=f"plan_tier={plan_tier}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    db.refresh(user)
    return UserPublic.model_validate(user)


@router.post("/users/{user_id}/role", response_model=UserPublic)
def admin_set_user_role(
    user_id: int,
    role: str,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserPublic:
    if role not in ("user", "admin"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role.")
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id == admin.id and role != "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot demote your own active administrator account.",
        )

    user.role = role
    if role == "admin":
        user.plan_tier = "premium"
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_UPDATE_USER_ROLE",
        target_type="user",
        target_id=str(user.id),
        detail=f"role={role}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    db.refresh(user)
    return UserPublic.model_validate(user)


@router.get("/devices", response_model=list[DevicePublic])
def admin_list_devices(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[DevicePublic]:
    rows = db.scalars(select(Device).order_by(Device.created_at.desc())).all()
    return [DevicePublic.model_validate(r) for r in rows]


@router.post("/devices/{device_id}/revoke", response_model=DevicePublic)
def admin_revoke_device(
    device_id: int,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DevicePublic:
    device = db.get(Device, device_id)
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    device.is_revoked = True
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_REVOKE_DEVICE",
        target_type="device",
        target_id=str(device.id),
        detail=f"user_id={device.user_id} server={device.server_id}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    db.refresh(device)
    return DevicePublic.model_validate(device)


@router.post("/servers", response_model=ServerPublic, status_code=status.HTTP_201_CREATED)
def admin_register_server(
    payload: AdminServerProvisionRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ServerPublic:
    existing = db.get(VpnServer, payload.id)
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Server ID already exists.")

    server = VpnServer(
        id=payload.id,
        country=payload.country,
        city=payload.city,
        country_code=payload.country_code.upper(),
        region_label=payload.region_label,
        tier=payload.tier,
        status="planned",
        subnet_cidr=payload.subnet_cidr,
        dns_server=payload.dns_server,
        map_x=payload.map_x,
        map_y=payload.map_y,
        notes=payload.notes,
    )
    db.add(server)
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_ADD_SERVER_BLUEPRINT",
        target_type="vpn_server",
        target_id=payload.id,
        detail=f"{payload.country} ({payload.city})",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    db.refresh(server)
    return ServerPublic.model_validate(server)


@router.get("/audit-logs", response_model=list[AuditLogPublic])
def admin_list_audit_logs(
    limit: int = 50,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AuditLogPublic]:
    bounded = max(1, min(limit, 200))
    rows = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(bounded)).all()
    return [AuditLogPublic.model_validate(r) for r in rows]


@router.get("/tickets", response_model=list[SupportTicketPublic])
def admin_list_tickets(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[SupportTicketPublic]:
    rows = db.scalars(select(SupportTicket).order_by(SupportTicket.created_at.desc())).all()
    return [SupportTicketPublic.model_validate(r) for r in rows]


@router.post("/tickets/{ticket_id}/status", response_model=SupportTicketPublic)
def admin_update_ticket_status(
    ticket_id: int,
    ticket_status: str,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SupportTicketPublic:
    if ticket_status not in ("open", "in_progress", "resolved"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid ticket status.")
    ticket = db.get(SupportTicket, ticket_id)
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    ticket.status = ticket_status
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_UPDATE_TICKET",
        target_type="support_ticket",
        target_id=str(ticket.id),
        detail=f"status={ticket_status}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    db.refresh(ticket)
    return SupportTicketPublic.model_validate(ticket)


@router.get("/vm-command")
def admin_get_vm_setup_command(
    server_id: str = "sg-sin-01",
    control_plane_host: str = "192.168.56.1",
    _admin: User = Depends(require_admin),
) -> dict:
    """Returns the Ubuntu VM provisioning command using the active node secret (Admin RBAC only)."""
    settings = get_settings()
    secret = settings.resolved_node_secret()
    cmd = (
        f'sudo CONTROL_PLANE_URL="http://{control_plane_host}:8000/api/v1" '
        f'NODE_AGENT_SHARED_SECRET="{secret}" '
        f'SILENT_SERVER_ID="{server_id}" '
        f'bash vpn-server/install_vm_node.sh'
    )
    return {"server_id": server_id, "command": cmd}
