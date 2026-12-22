import jwt
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import decode_access_token, verify_node_agent_secret
from app.models.entities import AuditLog, User

bearer_scheme = HTTPBearer(auto_error=False)


def _resolve_active_user(token: str, db: Session) -> User | None:
    """Validates JWT access token signature, expiry, active status, and token_version."""
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
        token_ver = int(payload.get("tv", 1))
    except (jwt.InvalidTokenError, KeyError, ValueError):
        return None

    user = db.get(User, user_id)
    if user is None or not user.is_active or int(user.token_version) != token_ver:
        return None
    return user


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )
    user = _resolve_active_user(credentials.credentials, db)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        )
    return user


def get_optional_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    if credentials is None or not credentials.credentials:
        return None
    return _resolve_active_user(credentials.credentials, db)


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator role required.",
        )
    return current_user


def verify_node_agent(x_node_secret: str | None = Header(default=None)) -> None:
    if not x_node_secret or not verify_node_agent_secret(x_node_secret):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Node Agent authentication secret.",
        )


def record_audit_log(
    db: Session,
    *,
    actor: User | None,
    action: str,
    target_type: str,
    target_id: str,
    detail: str = "",
    ip_address: str = "",
) -> None:
    db.add(
        AuditLog(
            actor_user_id=actor.id if actor else None,
            actor_email=actor.email if actor else "system",
            action=action,
            target_type=target_type,
            target_id=target_id,
            detail=detail,
            ip_address=ip_address,
        )
    )
