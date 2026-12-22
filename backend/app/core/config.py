import secrets
from functools import lru_cache
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV_FILE = Path(__file__).resolve().parent.parent.parent.parent / ".env"
_DEV_ENV_FILE = Path(__file__).resolve().parent.parent.parent / ".env"


def _ensure_local_dev_env() -> None:
    """Creates a git-ignored local .env with random dev secrets if missing."""
    if _DEV_ENV_FILE.exists():
        return
    try:
        jwt_secret = secrets.token_hex(32)
        node_secret = secrets.token_hex(24)
        _DEV_ENV_FILE.write_text(
            f"APP_ENV=development\n"
            f"JWT_SECRET_KEY={jwt_secret}\n"
            f"NODE_AGENT_SHARED_SECRET={node_secret}\n",
            encoding="utf-8",
        )
    except OSError:
        pass


_ensure_local_dev_env()


class Settings(BaseSettings):
    """Application settings loaded from environment variables / .env."""

    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_ENV_FILE), str(_DEV_ENV_FILE)),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "SILENT VPN API"
    app_env: str = Field(default="development", alias="APP_ENV")
    api_v1_prefix: str = "/api/v1"

    database_url: str = Field(
        default="sqlite:///./silent_vpn.db",
        alias="DATABASE_URL",
    )
    redis_url: str | None = Field(default=None, alias="REDIS_URL")

    jwt_secret_key: str = Field(default="", alias="JWT_SECRET_KEY")
    jwt_algorithm: str = Field(default="HS256", alias="JWT_ALGORITHM")
    access_token_expire_minutes: int = Field(default=30, alias="ACCESS_TOKEN_EXPIRE_MINUTES")
    refresh_token_expire_days: int = Field(default=7, alias="REFRESH_TOKEN_EXPIRE_DAYS")

    node_agent_shared_secret: str = Field(default="", alias="NODE_AGENT_SHARED_SECRET")

    cors_origins: str = Field(
        default="http://127.0.0.1:5173,http://localhost:5173,https://arka1m.github.io",
        alias="CORS_ORIGINS",
    )
    frontend_base_url: str = Field(default="", alias="FRONTEND_BASE_URL")

    admin_bootstrap_email: str | None = Field(default=None, alias="ADMIN_BOOTSTRAP_EMAIL")
    admin_bootstrap_password: str | None = Field(default=None, alias="ADMIN_BOOTSTRAP_PASSWORD")
    payment_webhook_secret: str = Field(default="", alias="PAYMENT_WEBHOOK_SECRET")

    smtp_host: str = Field(default="", alias="SMTP_HOST")
    smtp_port: int = Field(default=587, alias="SMTP_PORT")
    smtp_username: str = Field(default="", alias="SMTP_USERNAME")
    smtp_password: str = Field(default="", alias="SMTP_PASSWORD")
    smtp_from_email: str = Field(default="", alias="SMTP_FROM_EMAIL")
    smtp_use_tls: bool = Field(default=True, alias="SMTP_USE_TLS")
    smtp_use_ssl: bool = Field(default=False, alias="SMTP_USE_SSL")
    smtp_timeout_seconds: int = Field(default=15, alias="SMTP_TIMEOUT_SECONDS")

    def resolved_smtp_password(self) -> str:
        raw = self.smtp_password.strip()
        if (len(raw) >= 2) and ((raw[0] == raw[-1] == '"') or (raw[0] == raw[-1] == "'")):
            raw = raw[1:-1].strip()
        # Google displays 16-character Gmail App Passwords in 4-character space-separated groups.
        if "gmail" in self.smtp_host.lower():
            compact = raw.replace(" ", "")
            if len(compact) == 16 and compact.isalnum():
                return compact
        return raw

    def is_smtp_configured(self) -> bool:
        host = self.smtp_host.strip()
        sender = self.resolved_smtp_from_email()
        if not host or not sender or int(self.smtp_port) <= 0:
            return False
        lowered_host = host.lower()
        lowered_sender = sender.lower()
        if "change_me" in lowered_host or "change_me" in lowered_sender:
            return False
        if self.smtp_username.strip():
            pwd = self.resolved_smtp_password()
            if not pwd or "CHANGE_ME" in pwd or "your_app_password" in pwd.lower():
                return False
        return True

    def resolved_smtp_from_email(self) -> str:
        return self.smtp_from_email.strip() or self.smtp_username.strip()

    def resolved_jwt_secret(self) -> str:
        if self.jwt_secret_key and "CHANGE_ME" not in self.jwt_secret_key:
            return self.jwt_secret_key
        if self.app_env == "production":
            raise RuntimeError("JWT_SECRET_KEY must be set to a strong secret in production.")
        return _DEV_EPHEMERAL_JWT_SECRET

    def resolved_node_secret(self) -> str:
        if self.node_agent_shared_secret and "CHANGE_ME" not in self.node_agent_shared_secret:
            return self.node_agent_shared_secret
        return _DEV_EPHEMERAL_NODE_SECRET

    def cors_origin_list(self) -> list[str]:
        return [origin.strip().rstrip("/") for origin in self.cors_origins.split(",") if origin.strip()]

    def resolve_frontend_base_url(self, request_origin: str | None = None) -> str:
        """Resolves a safe allowlisted frontend base URL without trusting arbitrary Host headers."""
        explicit = self.frontend_base_url.strip().rstrip("/")
        if explicit:
            return explicit
        if request_origin:
            candidate = request_origin.strip().rstrip("/")
            allowed = {origin.rstrip("/") for origin in self.cors_origin_list()}
            if candidate in allowed:
                if candidate == "https://arka1m.github.io":
                    return "https://arka1m.github.io/Silent-VPN"
                return candidate
        return "http://127.0.0.1:5173"


_DEV_EPHEMERAL_JWT_SECRET = secrets.token_hex(32)
_DEV_EPHEMERAL_NODE_SECRET = secrets.token_hex(32)


_LAST_ENV_SIGNATURE: tuple[int, int] | None = None


def _current_env_signature() -> tuple[int, int]:
    sig: list[int] = []
    for path in (_ROOT_ENV_FILE, _DEV_ENV_FILE):
        try:
            sig.append(path.stat().st_mtime_ns if path.is_file() else 0)
        except OSError:
            sig.append(0)
    return (sig[0], sig[1])


@lru_cache
def _cached_settings() -> Settings:
    return Settings()


def get_settings() -> Settings:
    """Returns cached settings and automatically reloads when .env changes on disk."""
    global _LAST_ENV_SIGNATURE
    sig = _current_env_signature()
    if _LAST_ENV_SIGNATURE is not None and sig != _LAST_ENV_SIGNATURE:
        _cached_settings.cache_clear()
    _LAST_ENV_SIGNATURE = sig
    return _cached_settings()


get_settings.cache_clear = _cached_settings.cache_clear  # type: ignore[attr-defined]
