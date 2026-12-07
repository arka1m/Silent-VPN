from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.rate_limit import enforce_rate_limit
from app.models.entities import SupportTicket, User
from app.schemas.api import SupportTicketCreateRequest, SupportTicketPublic

router = APIRouter(prefix="/support", tags=["support"])


@router.post(
    "/tickets",
    response_model=SupportTicketPublic,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_rate_limit("support_ticket", limit=5, window_seconds=60))],
)
def create_support_ticket(
    payload: SupportTicketCreateRequest,
    db: Session = Depends(get_db),
) -> SupportTicketPublic:
    ticket = SupportTicket(
        email=payload.email.strip().lower(),
        topic=payload.topic.strip(),
        message=payload.message.strip(),
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return SupportTicketPublic.model_validate(ticket)


@router.get("/tickets/me", response_model=list[SupportTicketPublic])
def list_my_tickets(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SupportTicketPublic]:
    rows = db.scalars(
        select(SupportTicket)
        .where(SupportTicket.email == current_user.email)
        .order_by(SupportTicket.created_at.desc())
    ).all()
    return [SupportTicketPublic.model_validate(r) for r in rows]
