#!/usr/bin/env python3
"""
Creates or promotes a SILENT VPN administrator account in the configured database.
Usage:
  python scripts/create_admin.py --email admin@yourdomain.com --name "Admin User"
"""

import argparse
import getpass
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import select  # noqa: E402
from app.core.database import Base, SessionLocal, engine  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.entities import AuditLog, User  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Create or promote a SILENT VPN admin user.")
    parser.add_argument("--email", required=True, help="Admin email address")
    parser.add_argument("--name", default="SILENT VPN Admin", help="Full name")
    args = parser.parse_args()

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        email = args.email.strip().lower()
        existing = db.scalar(select(User).where(User.email == email))
        if existing:
            existing.role = "admin"
            existing.plan_tier = "premium"
            db.add(
                AuditLog(
                    actor_email="cli:create_admin",
                    action="CLI_PROMOTE_ADMIN",
                    target_type="user",
                    target_id=str(existing.id),
                    detail=f"Promoted {email} to admin",
                )
            )
            db.commit()
            print(f"Promoted existing user '{email}' to admin.")
            return

        pw = getpass.getpass("Enter strong admin password (min 12 chars): ")
        if len(pw) < 12:
            print("Error: password must be at least 12 characters.", file=sys.stderr)
            sys.exit(1)

        admin = User(
            full_name=args.name.strip(),
            email=email,
            password_hash=hash_password(pw),
            role="admin",
            plan_tier="premium",
        )
        db.add(admin)
        db.flush()
        db.add(
            AuditLog(
                actor_email="cli:create_admin",
                action="CLI_CREATE_ADMIN",
                target_type="user",
                target_id=str(admin.id),
                detail=f"Created admin {email}",
            )
        )
        db.commit()
        print(f"Created admin user '{email}'.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
