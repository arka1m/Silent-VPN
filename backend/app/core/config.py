import secrets
from functools import lru_cache
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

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
        env_file=str(_DEV_ENV_FILE),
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

    admin_bootstrap_email: str | None = Field(default=None, alias="ADMIN_BOOTSTRAP_EMAIL")
    admin_bootstrap_password: str | None = Field(default=None, alias="ADMIN_BOOTSTRAP_PASSWORD")
    payment_webhook_secret: str = Field(default="", alias="PAYMENT_WEBHOOK_SECRET")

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
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


_DEV_EPHEMERAL_JWT_SECRET = secrets.token_hex(32)
_DEV_EPHEMERAL_NODE_SECRET = secrets.token_hex(32)


@lru_cache
def get_settings() -> Settings:
    return Settings()
