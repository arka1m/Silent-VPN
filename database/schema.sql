-- SILENT VPN — PostgreSQL 16 Production Schema (with Anti-DPI Stealth Transports)
-- Matches SQLAlchemy models in backend/app/models/entities.py

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    plan_tier VARCHAR(20) NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'premium')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    token_version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_otps (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    otp_salt VARCHAR(64) NOT NULL,
    otp_hash VARCHAR(64) NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    expires_at TIMESTAMPTZ NOT NULL,
    verified_at TIMESTAMPTZ,
    reset_token_hash VARCHAR(64) UNIQUE,
    reset_expires_at TIMESTAMPTZ,
    used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email ON password_reset_otps(email);

CREATE TABLE IF NOT EXISTS vpn_servers (
    id VARCHAR(64) PRIMARY KEY,
    country VARCHAR(100) NOT NULL,
    city VARCHAR(120) NOT NULL,
    country_code VARCHAR(8) NOT NULL,
    region_label VARCHAR(100) NOT NULL,
    tier VARCHAR(20) NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'premium')),
    status VARCHAR(20) NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'offline', 'online')),
    protocol VARCHAR(64) NOT NULL DEFAULT 'WireGuard + VLESS-REALITY + SS2022',
    supported_transports VARCHAR(255) NOT NULL DEFAULT 'wireguard,vless-reality,shadowsocks-2022,wireguard-over-tls443',
    endpoint_host VARCHAR(255),
    listen_port INTEGER NOT NULL DEFAULT 51820,
    server_public_key VARCHAR(64),
    reality_port INTEGER NOT NULL DEFAULT 443,
    reality_public_key VARCHAR(128),
    reality_short_id VARCHAR(32),
    reality_sni VARCHAR(255) NOT NULL DEFAULT 'www.cloudflare.com',
    shadowsocks_port INTEGER NOT NULL DEFAULT 8443,
    shadowsocks_method VARCHAR(64) NOT NULL DEFAULT '2022-blake3-aes-256-gcm',
    shadowsocks_server_psk VARCHAR(128),
    subnet_cidr VARCHAR(32) NOT NULL DEFAULT '10.66.0.0/24',
    dns_server VARCHAR(64) NOT NULL DEFAULT '10.66.0.1',
    latency_ms INTEGER,
    load_percent DOUBLE PRECISION,
    cpu_percent DOUBLE PRECISION,
    ram_percent DOUBLE PRECISION,
    active_peers INTEGER NOT NULL DEFAULT 0,
    rx_bytes BIGINT NOT NULL DEFAULT 0,
    tx_bytes BIGINT NOT NULL DEFAULT 0,
    map_x INTEGER NOT NULL DEFAULT 500,
    map_y INTEGER NOT NULL DEFAULT 220,
    notes TEXT NOT NULL DEFAULT '',
    last_heartbeat_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devices (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    server_id VARCHAR(64) NOT NULL REFERENCES vpn_servers(id) ON DELETE CASCADE,
    device_name VARCHAR(100) NOT NULL,
    platform VARCHAR(32) NOT NULL DEFAULT 'linux',
    transport_mode VARCHAR(40) NOT NULL DEFAULT 'vless-reality',
    public_key VARCHAR(64) NOT NULL UNIQUE,
    vless_uuid VARCHAR(64) NOT NULL UNIQUE,
    ss_user_psk VARCHAR(128) NOT NULL,
    assigned_ip VARCHAR(32) NOT NULL,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    last_handshake_at TIMESTAMPTZ,
    rx_bytes BIGINT NOT NULL DEFAULT 0,
    tx_bytes BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (server_id, assigned_ip)
);

CREATE TABLE IF NOT EXISTS support_tickets (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    email VARCHAR(255) NOT NULL,
    topic VARCHAR(120) NOT NULL,
    message TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id SERIAL PRIMARY KEY,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_email VARCHAR(255) NOT NULL DEFAULT 'system',
    action VARCHAR(120) NOT NULL,
    target_type VARCHAR(64) NOT NULL,
    target_id VARCHAR(128) NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    ip_address VARCHAR(64) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS download_events (
    id SERIAL PRIMARY KEY,
    platform VARCHAR(32) NOT NULL,
    source VARCHAR(32) NOT NULL DEFAULT 'api',
    client_ip_hash VARCHAR(64) NOT NULL DEFAULT '',
    user_agent VARCHAR(255) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS billing_orders (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_tier VARCHAR(20) NOT NULL DEFAULT 'premium' CHECK (plan_tier IN ('free', 'premium')),
    amount_cents INTEGER NOT NULL DEFAULT 0,
    currency VARCHAR(12) NOT NULL DEFAULT 'USD',
    payment_provider VARCHAR(40) NOT NULL DEFAULT 'manual',
    external_reference VARCHAR(128) NOT NULL UNIQUE,
    status VARCHAR(24) NOT NULL DEFAULT 'paid',
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices(user_id);
CREATE INDEX IF NOT EXISTS idx_devices_server_id ON devices(server_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_download_events_platform ON download_events(platform);
CREATE INDEX IF NOT EXISTS idx_billing_orders_user_id ON billing_orders(user_id);
