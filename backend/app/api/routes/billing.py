import hashlib
import hmac
import json
from collections import defaultdict
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.api.deps import record_audit_log, require_admin
from app.core.config import get_settings
from app.core.database import get_db
from app.models.entities import BillingOrder, User
from app.schemas.api import (
    AdminBillingActivateRequest,
    BillingOrderPrivateRecord,
    PrivateLedgerResponse,
)

router = APIRouter(prefix="/billing", tags=["billing-private"])


@router.post("/activate-user", response_model=BillingOrderPrivateRecord)
def admin_record_payment_and_activate(
    payload: AdminBillingActivateRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> BillingOrderPrivateRecord:
    """
    Owner/Admin private billing endpoint: records a confirmed direct payment (Stripe link,
    Razorpay, UPI, PayPal, crypto, bank transfer) and unlocks Pro tier for the buyer.
    """
    existing = db.scalar(
        select(BillingOrder).where(BillingOrder.external_reference == payload.external_reference.strip())
    )
    if existing is not None:
        return BillingOrderPrivateRecord.model_validate(existing)

    target_user = db.scalar(select(User).where(User.email == payload.email.lower().strip()))
    if target_user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyer email not found.")

    order = BillingOrder(
        user_id=target_user.id,
        plan_tier=payload.plan_tier,
        amount_cents=payload.amount_cents,
        currency=payload.currency.upper(),
        payment_provider=payload.payment_provider.strip().lower(),
        external_reference=payload.external_reference.strip(),
        status="paid",
        notes=payload.notes.strip(),
    )
    target_user.plan_tier = payload.plan_tier
    db.add(order)
    record_audit_log(
        db,
        actor=admin,
        action="ADMIN_BILLING_ACTIVATION",
        target_type="user",
        target_id=str(target_user.id),
        detail=f"plan={payload.plan_tier} provider={order.payment_provider} ref={order.external_reference}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    db.refresh(order)
    return BillingOrderPrivateRecord.model_validate(order)


@router.post("/webhook")
async def process_payment_webhook(
    request: Request,
    x_billing_signature: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """
    Automated HMAC-SHA256 webhook receiver for Stripe / Razorpay / LemonSqueezy checkouts.
    Remains inactive (503) until PAYMENT_WEBHOOK_SECRET is configured in backend .env.
    """
    secret = get_settings().payment_webhook_secret.strip()
    if not secret or "CHANGE_ME" in secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Payment webhook integration is inactive until PAYMENT_WEBHOOK_SECRET is configured.",
        )

    raw_body = await request.body()
    expected_sig = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    provided_sig = (x_billing_signature or "").replace("sha256=", "").strip().lower()
    if not provided_sig or not hmac.compare_digest(expected_sig, provided_sig):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid billing webhook signature.")

    try:
        data = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON webhook payload.") from exc
    if not isinstance(data, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Webhook payload must be a JSON object.")
    if data.get("event") not in ("payment.succeeded", "checkout.completed"):
        return {"status": "ignored"}

    email = str(data.get("email", "")).lower().strip()
    ext_ref = str(data.get("external_reference", "")).strip()
    if not email or not ext_ref:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing email or external_reference.")

    existing = db.scalar(select(BillingOrder).where(BillingOrder.external_reference == ext_ref))
    if existing is not None:
        return {"status": "duplicate_ignored"}

    buyer = db.scalar(select(User).where(User.email == email))
    if buyer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account email not found.")

    order = BillingOrder(
        user_id=buyer.id,
        plan_tier="premium",
        amount_cents=max(0, int(data.get("amount_cents", 0))),
        currency=str(data.get("currency", "USD")).upper()[:12],
        payment_provider=str(data.get("provider", "webhook"))[:40],
        external_reference=ext_ref[:128],
        status="paid",
        notes="Activated automatically via signed webhook.",
    )
    buyer.plan_tier = "premium"
    db.add(order)
    record_audit_log(
        db,
        actor=buyer,
        action="WEBHOOK_PRO_ACTIVATED",
        target_type="user",
        target_id=str(buyer.id),
        detail=f"provider={order.payment_provider} ref={order.external_reference}",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    return {"status": "activated"}


@router.get("/private-ledger", response_model=PrivateLedgerResponse)
def get_private_owner_ledger(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> PrivateLedgerResponse:
    """
    Strictly Admin-only private billing ledger API. Not surfaced on any public website page.
    """
    orders = db.scalars(select(BillingOrder).order_by(BillingOrder.created_at.desc()).limit(200)).all()
    totals: dict[str, int] = defaultdict(int)
    paid_count = 0
    for o in orders:
        if o.status == "paid":
            paid_count += 1
            totals[o.currency] += o.amount_cents
    return PrivateLedgerResponse(
        total_paid_orders=paid_count,
        totals_by_currency_cents=dict(totals),
        orders=[BillingOrderPrivateRecord.model_validate(o) for o in orders],
    )
