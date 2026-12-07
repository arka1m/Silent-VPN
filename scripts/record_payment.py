"""
Private Owner CLI for recording Pro subscription payments and reading private revenue ledger.
Keeps all money/earnings strictly in the private database/CLI — never exposed on the public website.
"""

import argparse
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "backend"))

from app.core.database import Base, SessionLocal, engine  # noqa: E402
from app.models.entities import AuditLog, BillingOrder, User  # noqa: E402


def cmd_activate(args: argparse.Namespace) -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        buyer = db.query(User).filter(User.email == args.email.lower().strip()).first()
        if buyer is None:
            print(f"Error: User '{args.email}' not found.")
            sys.exit(1)

        amount_cents = int(round(float(args.amount) * 100))
        existing = (
            db.query(BillingOrder)
            .filter(BillingOrder.external_reference == args.ref.strip())
            .first()
        )
        if existing is not None:
            print(f"Order '{args.ref}' already recorded (id={existing.id}).")
            return

        order = BillingOrder(
            user_id=buyer.id,
            plan_tier="premium",
            amount_cents=amount_cents,
            currency=args.currency.upper(),
            payment_provider=args.provider.lower(),
            external_reference=args.ref.strip(),
            status="paid",
            notes=args.notes,
        )
        buyer.plan_tier = "premium"
        db.add(order)
        db.add(
            AuditLog(
                actor_email="owner-cli",
                action="CLI_BILLING_ACTIVATION",
                target_type="user",
                target_id=str(buyer.id),
                detail=f"plan=premium provider={order.payment_provider} ref={order.external_reference}",
            )
        )
        db.commit()
        print(f"Activated SILENT Pro for {buyer.email} (ref={order.external_reference}, {args.amount} {order.currency}).")
    finally:
        db.close()


def cmd_ledger(_args: argparse.Namespace) -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        orders = db.query(BillingOrder).order_by(BillingOrder.created_at.desc()).all()
        if not orders:
            print("No paid orders recorded yet.")
            return
        totals: dict[str, int] = {}
        for o in orders:
            if o.status == "paid":
                totals[o.currency] = totals.get(o.currency, 0) + o.amount_cents
            print(
                f"#{o.id} user_id={o.user_id} {o.plan_tier} "
                f"{o.amount_cents / 100:.2f} {o.currency} via {o.payment_provider} [{o.external_reference}]"
            )
        print("Totals:", {cur: f"{cents / 100:.2f}" for cur, cents in totals.items()})
    finally:
        db.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Private Owner Billing & Ledger Tool")
    sub = parser.add_subparsers(dest="cmd", required=True)

    act = sub.add_parser("activate", help="Record private payment & unlock Pro for a buyer")
    act.add_argument("--email", required=True)
    act.add_argument("--amount", required=True, type=float)
    act.add_argument("--currency", default="USD")
    act.add_argument("--provider", default="manual")
    act.add_argument("--ref", required=True)
    act.add_argument("--notes", default="")

    sub.add_parser("ledger", help="Print private owner revenue ledger in terminal")

    args = parser.parse_args()
    if args.cmd == "activate":
        cmd_activate(args)
    else:
        cmd_ledger(args)


if __name__ == "__main__":
    main()
