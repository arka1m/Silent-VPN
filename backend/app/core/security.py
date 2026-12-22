import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from app.core.config import get_settings

_ph = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def sha256_hex(raw_value: str) -> str:
    return hashlib.sha256(raw_value.encode("utf-8")).hexdigest()


def create_access_token(
    user_id: int,
    email: str,
    role: str,
    token_version: int = 1,
) -> tuple[str, int]:
    settings = get_settings()
    expires_seconds = settings.access_token_expire_minutes * 60
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "email": email,
        "role": role,
        "tv": token_version,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=expires_seconds)).timestamp()),
    }
    token = jwt.encode(payload, settings.resolved_jwt_secret(), algorithm=settings.jwt_algorithm)
    return token, expires_seconds


def decode_access_token(token: str) -> dict:
    settings = get_settings()
    payload = jwt.decode(
        token,
        settings.resolved_jwt_secret(),
        algorithms=[settings.jwt_algorithm],
    )
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Invalid token type")
    return payload


def generate_opaque_token() -> str:
    return secrets.token_urlsafe(48)


def generate_numeric_otp(digits: int = 6) -> str:
    """Generates a cryptographically secure zero-padded numeric OTP."""
    return f"{secrets.randbelow(10 ** digits):0{digits}d}"


def hash_otp_code(email: str, salt: str, otp: str) -> str:
    """Computes a keyed HMAC-SHA256 digest of a one-time verification code."""
    settings = get_settings()
    key = f"{settings.resolved_jwt_secret()}:{salt}".encode("utf-8")
    msg = f"{email.strip().lower()}:{otp.strip()}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def verify_otp_code(email: str, salt: str, otp: str, expected_hash: str) -> bool:
    computed = hash_otp_code(email, salt, otp)
    return hmac.compare_digest(computed, expected_hash)


def validate_wireguard_public_key(public_key: str) -> bool:
    """
    Validates that a string is a standard Base64-encoded 32-byte Curve25519 key
    and is not the all-zero invalid key.
    """
    cleaned = public_key.strip()
    if len(cleaned) != 44 or not cleaned.endswith("="):
        return False
    try:
        raw = base64.b64decode(cleaned, validate=True)
    except Exception:
        return False
    return len(raw) == 32 and raw != b"\x00" * 32


def verify_node_agent_secret(provided_secret: str) -> bool:
    settings = get_settings()
    expected = settings.resolved_node_secret()
    return hmac.compare_digest(provided_secret, expected)
