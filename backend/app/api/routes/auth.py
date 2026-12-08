from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.api.deps import get_optional_current_user, record_audit_log
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import enforce_rate_limit
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    sha256_hex,
    verify_password,
)
from app.models.entities import PasswordResetToken, RefreshToken, User
from app.schemas.api import (
    AuthTokensResponse,
    ForgotPasswordRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserPublic,
)

router = APIRouter(prefix="/auth", tags=["authentication"])


def _issue_session(db: Session, user: User) -> AuthTokensResponse:
    settings = get_settings()
    access_token, expires_in = create_access_token(user.id, user.email, user.role)
    raw_refresh = generate_opaque_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=sha256_hex(raw_refresh),
            expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days),
        )
    )
    db.commit()
    return AuthTokensResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        user=UserPublic.model_validate(user),
    )


@router.post(
    "/register",
    response_model=AuthTokensResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_rate_limit("auth_register", limit=10, window_seconds=60))],
)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)) -> AuthTokensResponse:
    normalized_email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        full_name=payload.full_name.strip(),
        email=normalized_email,
        password_hash=hash_password(payload.password),
        role="user",
        plan_tier="free",
    )
    db.add(user)
    db.flush()

    record_audit_log(
        db,
        actor=user,
        action="USER_REGISTERED",
        target_type="user",
        target_id=str(user.id),
        detail="Self-service account creation",
        ip_address=request.client.host if request.client else "",
    )
    return _issue_session(db, user)


@router.post(
    "/login",
    response_model=AuthTokensResponse,
    dependencies=[Depends(enforce_rate_limit("auth_login", limit=15, window_seconds=60))],
)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> AuthTokensResponse:
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is suspended. Contact support.",
        )

    record_audit_log(
        db,
        actor=user,
        action="USER_LOGIN",
        target_type="user",
        target_id=str(user.id),
        detail="Password login succeeded",
        ip_address=request.client.host if request.client else "",
    )
    return _issue_session(db, user)


@router.post(
    "/refresh",
    response_model=AuthTokensResponse,
    dependencies=[Depends(enforce_rate_limit("auth_refresh", limit=30, window_seconds=60))],
)
def refresh_session(payload: RefreshRequest, db: Session = Depends(get_db)) -> AuthTokensResponse:
    token_row = db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == sha256_hex(payload.refresh_token))
    )
    now = datetime.now(timezone.utc)
    if token_row is None or token_row.revoked:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    exp = token_row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired.")

    user = db.get(User, token_row.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User unavailable.")

    # Rotate refresh token (single-use)
    token_row.revoked = True
    return _issue_session(db, user)


@router.post("/logout", status_code=status.HTTP_200_OK)
def logout(
    payload: RefreshRequest,
    current_user: User | None = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
) -> dict:
    filters = [RefreshToken.token_hash == sha256_hex(payload.refresh_token)]
    if current_user is not None:
        filters.append(RefreshToken.user_id == current_user.id)
    token_row = db.scalar(select(RefreshToken).where(*filters))
    if token_row and not token_row.revoked:
        token_row.revoked = True
        db.commit()
    return {"status": "logged_out"}


@router.post(
    "/forgot-password",
    dependencies=[Depends(enforce_rate_limit("auth_forgot", limit=6, window_seconds=60))],
)
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)) -> dict:
    settings = get_settings()
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))

    response: dict = {
        "message": "If an account exists for that email, a time-limited reset token has been generated."
    }

    if user is not None:
        raw_token = generate_opaque_token()
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=sha256_hex(raw_token),
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
            )
        )
        db.commit()
        if settings.app_env == "development":
            response["dev_reset_token"] = raw_token

    return response


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)) -> dict:
    token_row = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == sha256_hex(payload.token),
            PasswordResetToken.used.is_(False),
        )
    )
    now = datetime.now(timezone.utc)
    if token_row is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or used reset token.")

    exp = token_row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token has expired.")

    user = db.get(User, token_row.user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account no longer exists.")

    user.password_hash = hash_password(payload.new_password)
    token_row.used = True

    # Revoke all existing refresh tokens on password reset
    active_tokens = db.scalars(
        select(RefreshToken).where(RefreshToken.user_id == user.id, RefreshToken.revoked.is_(False))
    ).all()
    for t in active_tokens:
        t.revoked = True

    record_audit_log(
        db,
        actor=user,
        action="PASSWORD_RESET",
        target_type="user",
        target_id=str(user.id),
        detail="Password reset completed and sessions revoked",
    )
    db.commit()
    return {"status": "password_updated"}
