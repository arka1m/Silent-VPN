from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.entities import Device, User
from app.schemas.api import SubscriptionStatusResponse, UserPublic

router = APIRouter(prefix="/users", tags=["users"])

PLAN_MAX_DEVICES = {"free": 1, "premium": 10}


@router.get("/me", response_model=UserPublic)
def get_me(current_user: User = Depends(get_current_user)) -> UserPublic:
    return UserPublic.model_validate(current_user)


@router.get("/me/subscription", response_model=SubscriptionStatusResponse)
def get_subscription(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubscriptionStatusResponse:
    device_count = (
        db.scalar(
            select(func.count())
            .select_from(Device)
            .where(Device.user_id == current_user.id, Device.is_revoked.is_(False))
        )
        or 0
    )
    allowed_tiers = ["free"] if current_user.plan_tier == "free" else ["free", "premium"]
    return SubscriptionStatusResponse(
        plan_tier=current_user.plan_tier,
        max_devices=PLAN_MAX_DEVICES.get(current_user.plan_tier, 1),
        registered_devices=int(device_count),
        allowed_server_tiers=allowed_tiers,
        payment_gateway_active=False,
        notice=(
            "Payment checkout is intentionally disabled until billing credentials and "
            "explicit approval are provided."
        ),
    )
