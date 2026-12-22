import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.api.deps import get_optional_current_user, record_audit_log
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import enforce_rate_limit, get_client_ip, rate_limiter
from app.core.security import (
    create_access_token,
    generate_numeric_otp,
    generate_opaque_token,
    hash_otp_code,
    hash_password,
    sha256_hex,
    verify_otp_code,
    verify_password,
)
from app.models.entities import PasswordResetOtp, PasswordResetToken, RefreshToken, User
from app.schemas.api import (
    AuthTokensResponse,
    ForgotPasswordRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserPublic,
    VerifyResetOtpRequest,
)
from app.services.email_service import EmailDeliveryError, send_password_reset_otp_email

router = APIRouter(prefix="/auth", tags=["authentication"])

OTP_TTL_MINUTES = 5
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
RESET_SESSION_TTL_MINUTES = 5


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _issue_session(db: Session, user: User) -> AuthTokensResponse:
    settings = get_settings()
    access_token, expires_in = create_access_token(
        user.id,
        user.email,
        user.role,
        token_version=int(user.token_version),
    )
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


def _lookup_verified_reset_otp(db: Session, reset_token: str) -> tuple[PasswordResetOtp, User]:
    """Validates an OTP-verified, single-use reset authorization token."""
    cleaned = reset_token.strip()
    otp_row = db.scalar(
        select(PasswordResetOtp).where(
            PasswordResetOtp.reset_token_hash == sha256_hex(cleaned),
            PasswordResetOtp.used.is_(False),
            PasswordResetOtp.verified_at.is_not(None),
        )
    )
    now = datetime.now(timezone.utc)
    if otp_row is None or otp_row.reset_expires_at is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset session. Verify your OTP again.",
        )

    if _ensure_utc(otp_row.reset_expires_at) <= now:
        otp_row.used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password reset session expired. Please verify a new OTP.",
        )

    user = db.get(User, otp_row.user_id)
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account is unavailable for password reset.",
        )
    return otp_row, user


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
        ip_address=get_client_ip(request),
    )
    try:
        return _issue_session(db, user)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from exc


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
        ip_address=get_client_ip(request),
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

    exp = _ensure_utc(token_row.expires_at)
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
    dependencies=[Depends(enforce_rate_limit("auth_forgot", limit=10, window_seconds=300))],
)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    """Issues a 5-minute single-use 6-digit OTP via SMTP without exposing account existence or OTPs."""
    settings = get_settings()
    if not settings.is_smtp_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email delivery (SMTP) is not configured on the server. Set SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, and SMTP_FROM_EMAIL in backend/.env or production hosting env.",
        )

    normalized_email = payload.email.strip().lower()
    email_digest = sha256_hex(normalized_email)
    cooldown_key = f"reset_otp_cooldown:{email_digest}"
    remaining = rate_limiter.get_cooldown_remaining(cooldown_key)
    if remaining > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Please wait {remaining} seconds before requesting another OTP.",
            headers={"Retry-After": str(remaining)},
        )

    rate_limiter.check(f"reset_otp_email_hourly:{email_digest}", limit=5, window_seconds=3600)

    user = db.scalar(select(User).where(User.email == normalized_email))
    now = datetime.now(timezone.utc)
    client_ip = get_client_ip(request)

    if user is not None and user.is_active:
        db.execute(
            update(PasswordResetOtp)
            .where(PasswordResetOtp.user_id == user.id, PasswordResetOtp.used.is_(False))
            .values(used=True)
        )
        raw_otp = generate_numeric_otp(6)
        otp_salt = secrets.token_hex(16)
        db.add(
            PasswordResetOtp(
                user_id=user.id,
                email=normalized_email,
                otp_salt=otp_salt,
                otp_hash=hash_otp_code(normalized_email, otp_salt, raw_otp),
                attempts=0,
                max_attempts=OTP_MAX_ATTEMPTS,
                expires_at=now + timedelta(minutes=OTP_TTL_MINUTES),
            )
        )
        record_audit_log(
            db,
            actor=user,
            action="PASSWORD_RESET_OTP_REQUESTED",
            target_type="user",
            target_id=str(user.id),
            detail="6-digit email verification OTP queued for delivery",
            ip_address=client_ip,
        )
        db.flush()

        try:
            send_password_reset_otp_email(
                recipient_email=user.email,
                full_name=user.full_name,
                otp_code=raw_otp,
                expires_minutes=OTP_TTL_MINUTES,
            )
        except EmailDeliveryError as exc:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc

        db.commit()

    rate_limiter.start_cooldown(cooldown_key, OTP_RESEND_COOLDOWN_SECONDS)
    return {
        "message": "If an account exists for that email address, a 6-digit verification OTP has been sent.",
        "cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
        "expires_in_seconds": OTP_TTL_MINUTES * 60,
    }


@router.post(
    "/verify-reset-otp",
    dependencies=[Depends(enforce_rate_limit("auth_verify_otp", limit=15, window_seconds=300))],
)
def verify_reset_otp(
    payload: VerifyResetOtpRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    """Verifies a single-use 6-digit email OTP and issues a short-lived reset_token for password update."""
    normalized_email = payload.email.strip().lower()
    email_digest = sha256_hex(normalized_email)
    rate_limiter.check(f"verify_otp_email:{email_digest}", limit=10, window_seconds=300)

    otp_row = db.scalar(
        select(PasswordResetOtp)
        .where(
            PasswordResetOtp.email == normalized_email,
            PasswordResetOtp.used.is_(False),
        )
        .order_by(PasswordResetOtp.id.desc())
    )
    now = datetime.now(timezone.utc)
    if otp_row is None or otp_row.verified_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid, expired, or already used verification OTP.",
        )

    if _ensure_utc(otp_row.expires_at) <= now:
        otp_row.used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification OTP has expired. Please request a new code.",
        )

    if otp_row.attempts >= otp_row.max_attempts:
        otp_row.used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Maximum OTP verification attempts exceeded. Please request a new code.",
        )

    otp_row.attempts = int(otp_row.attempts) + 1
    if not verify_otp_code(normalized_email, otp_row.otp_salt, payload.otp, otp_row.otp_hash):
        exhausted = otp_row.attempts >= otp_row.max_attempts
        if exhausted:
            otp_row.used = True
        db.commit()
        if exhausted:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Maximum OTP verification attempts exceeded. Please request a new code.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid verification OTP.",
        )

    reset_token = generate_opaque_token()
    otp_row.verified_at = now
    otp_row.reset_token_hash = sha256_hex(reset_token)
    otp_row.reset_expires_at = now + timedelta(minutes=RESET_SESSION_TTL_MINUTES)

    user = db.get(User, otp_row.user_id)
    if user is not None:
        record_audit_log(
            db,
            actor=user,
            action="PASSWORD_RESET_OTP_VERIFIED",
            target_type="user",
            target_id=str(user.id),
            detail="Email OTP verified; temporary password reset session issued",
            ip_address=get_client_ip(request),
        )
    db.commit()
    return {
        "verified": True,
        "reset_token": reset_token,
        "expires_in_seconds": RESET_SESSION_TTL_MINUTES * 60,
    }


@router.post(
    "/reset-password",
    dependencies=[Depends(enforce_rate_limit("auth_reset_pw", limit=10, window_seconds=300))],
)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    otp_row, user = _lookup_verified_reset_otp(db, payload.reset_token)

    user.password_hash = hash_password(payload.new_password)
    user.token_version = int(user.token_version) + 1

    # Single-use: burn this verified OTP plus any prior OTPs, reset tokens, and refresh sessions
    otp_row.used = True
    db.execute(
        update(PasswordResetOtp)
        .where(PasswordResetOtp.user_id == user.id, PasswordResetOtp.used.is_(False))
        .values(used=True)
    )
    db.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used.is_(False))
        .values(used=True)
    )
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked.is_(False))
        .values(revoked=True)
    )

    record_audit_log(
        db,
        actor=user,
        action="PASSWORD_RESET",
        target_type="user",
        target_id=str(user.id),
        detail="Password reset completed via verified Email OTP and all sessions invalidated",
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"status": "password_updated"}
