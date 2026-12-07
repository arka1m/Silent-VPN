from sqlalchemy import select
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.core.security import hash_password
from app.models.entities import User, VpnServer

PLANNED_LAUNCH_SERVERS = [
    {
        "id": "local-dev-01",
        "country": "Local Host",
        "city": "Self-Test Node (127.0.0.1)",
        "country_code": "LO",
        "region_label": "Local Loopback",
        "tier": "free",
        "status": "planned",
        "reality_port": 19443,
        "shadowsocks_port": 19444,
        "subnet_cidr": "10.66.0.0/24",
        "dns_server": "10.66.0.1",
        "map_x": 190,
        "map_y": 330,
        "notes": "Real local Xray VLESS-REALITY + SS2022 self-test exit node (requires desktop/local_exit_node.py).",
    },
    {
        "id": "in-bom-01",
        "country": "India",
        "city": "Mumbai / Bengaluru",
        "country_code": "IN",
        "region_label": "South Asia",
        "tier": "free",
        "status": "planned",
        "subnet_cidr": "10.66.1.0/24",
        "dns_server": "10.66.1.1",
        "map_x": 695,
        "map_y": 255,
        "notes": "Planned launch exit node — awaiting Phase 3/4 Ubuntu VPS provisioning.",
    },
    {
        "id": "sg-sin-01",
        "country": "Singapore",
        "city": "Singapore",
        "country_code": "SG",
        "region_label": "Asia-Pacific",
        "tier": "free",
        "status": "planned",
        "subnet_cidr": "10.66.2.0/24",
        "dns_server": "10.66.2.1",
        "map_x": 760,
        "map_y": 300,
        "notes": "Planned APAC low-latency hub — awaiting Phase 3/4 Ubuntu VPS provisioning.",
    },
    {
        "id": "de-fra-01",
        "country": "Germany",
        "city": "Frankfurt",
        "country_code": "DE",
        "region_label": "Central Europe",
        "tier": "premium",
        "status": "planned",
        "subnet_cidr": "10.66.3.0/24",
        "dns_server": "10.66.3.1",
        "map_x": 520,
        "map_y": 162,
        "notes": "Planned EU core node — awaiting Phase 3/4 Ubuntu VPS provisioning.",
    },
    {
        "id": "us-nyc-01",
        "country": "United States",
        "city": "New York / Ashburn",
        "country_code": "US",
        "region_label": "North America East",
        "tier": "premium",
        "status": "planned",
        "subnet_cidr": "10.66.4.0/24",
        "dns_server": "10.66.4.1",
        "map_x": 280,
        "map_y": 185,
        "notes": "Planned US East gateway — awaiting Phase 3/4 Ubuntu VPS provisioning.",
    },
    {
        "id": "uk-lon-01",
        "country": "United Kingdom",
        "city": "London",
        "country_code": "GB",
        "region_label": "Western Europe",
        "tier": "premium",
        "status": "planned",
        "subnet_cidr": "10.66.5.0/24",
        "dns_server": "10.66.5.1",
        "map_x": 482,
        "map_y": 150,
        "notes": "Planned UK exit node — awaiting Phase 3/4 Ubuntu VPS provisioning.",
    },
]


def seed_initial_data(db: Session) -> None:
    """Seeds planned regional nodes (status='planned') and optional env-configured admin."""
    for srv_data in PLANNED_LAUNCH_SERVERS:
        existing = db.get(VpnServer, srv_data["id"])
        if existing is None:
            db.add(VpnServer(**srv_data))

    settings = get_settings()
    if settings.admin_bootstrap_email and settings.admin_bootstrap_password:
        existing_admin = db.scalar(
            select(User).where(User.email == settings.admin_bootstrap_email.lower())
        )
        if existing_admin is None:
            db.add(
                User(
                    full_name="SILENT VPN Administrator",
                    email=settings.admin_bootstrap_email.lower(),
                    password_hash=hash_password(settings.admin_bootstrap_password),
                    role="admin",
                    plan_tier="premium",
                )
            )
    db.commit()
