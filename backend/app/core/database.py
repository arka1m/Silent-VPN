from collections.abc import Generator
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from app.core.config import get_settings

settings = get_settings()


def normalize_database_url(url: str) -> str:
    """Ensure standard postgres:// or postgresql:// URLs use the installed psycopg v3 driver."""
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+" not in url.split("://", 1)[0]:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


DATABASE_URL = normalize_database_url(settings.database_url)
IS_SQLITE = DATABASE_URL.startswith("sqlite")

connect_args = {"check_same_thread": False} if IS_SQLITE else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True,
)

# Enforce foreign key constraints in SQLite just like PostgreSQL
if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _enable_sqlite_fk(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def ensure_schema_columns() -> None:
    """Safely adds newly introduced anti-DPI columns on existing SQLite/PostgreSQL databases."""
    alterations = [
        ("users", "token_version", "INTEGER NOT NULL DEFAULT 1"),
        ("vpn_servers", "supported_transports", "VARCHAR(255) NOT NULL DEFAULT 'wireguard,vless-reality,shadowsocks-2022,wireguard-over-tls443'"),
        ("vpn_servers", "reality_port", "INTEGER NOT NULL DEFAULT 443"),
        ("vpn_servers", "reality_public_key", "VARCHAR(128)"),
        ("vpn_servers", "reality_short_id", "VARCHAR(32)"),
        ("vpn_servers", "reality_sni", "VARCHAR(255) NOT NULL DEFAULT 'www.cloudflare.com'"),
        ("vpn_servers", "shadowsocks_port", "INTEGER NOT NULL DEFAULT 8443"),
        ("vpn_servers", "shadowsocks_method", "VARCHAR(64) NOT NULL DEFAULT '2022-blake3-aes-256-gcm'"),
        ("vpn_servers", "shadowsocks_server_psk", "VARCHAR(128)"),
        ("devices", "transport_mode", "VARCHAR(40) NOT NULL DEFAULT 'vless-reality'"),
        ("devices", "vless_uuid", "VARCHAR(64)"),
        ("devices", "ss_user_psk", "VARCHAR(128)"),
    ]
    with engine.begin() as conn:
        for table, col, ddl in alterations:
            if IS_SQLITE:
                cols = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()}
                if col not in cols:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}"))
            else:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {ddl}"))


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
