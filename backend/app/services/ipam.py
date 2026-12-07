import ipaddress
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models.entities import Device


def allocate_tunnel_ip(db: Session, server_id: str, subnet_cidr: str) -> str:
    """
    Allocates the lowest unused /32 host address from the server's WireGuard subnet.
    Reserves the network address and .1 (server gateway / Unbound DNS interface).
    """
    network = ipaddress.ip_network(subnet_cidr, strict=False)
    existing_ips = set(
        db.scalars(
            select(Device.assigned_ip).where(Device.server_id == server_id)
        ).all()
    )

    hosts = list(network.hosts())
    if len(hosts) < 2:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Server subnet CIDR has insufficient host capacity.",
        )

    # hosts[0] (e.g. 10.66.0.1) is reserved for the WireGuard server wg0 interface & DNS
    for candidate in hosts[1:]:
        candidate_cidr = f"{candidate}/32"
        if candidate_cidr not in existing_ips:
            return candidate_cidr

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="No available tunnel IP addresses remain on this VPN node.",
    )
