from fastapi import APIRouter, Depends
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.entities import VpnServer

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict:
    db.execute(text("SELECT 1"))
    total_servers = db.scalar(select(func.count()).select_from(VpnServer)) or 0
    online_servers = (
        db.scalar(
            select(func.count()).select_from(VpnServer).where(VpnServer.status == "online")
        )
        or 0
    )
    return {
        "status": "ok",
        "service": "SILENT VPN Control Plane",
        "database": "connected",
        "servers_total": int(total_servers),
        "servers_online": int(online_servers),
    }
