from datetime import datetime
from typing import Literal
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator
from app.core.security import validate_wireguard_public_key


def _validate_strong_password(value: str) -> str:
    if len(value) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if not any(ch.isupper() for ch in value):
        raise ValueError("Password must include at least one uppercase letter.")
    if not any(ch.islower() for ch in value):
        raise ValueError("Password must include at least one lowercase letter.")
    if not any(ch.isdigit() for ch in value):
        raise ValueError("Password must include at least one number.")
    if not any(not ch.isalnum() and not ch.isspace() for ch in value):
        raise ValueError("Password must include at least one special character.")
    return value


# --- Auth ---
class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    confirm_password: str | None = Field(default=None, min_length=1, max_length=128)
    accepted_terms: bool | None = None

    @field_validator("full_name")
    @classmethod
    def check_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Account Name / Alias must be at least 2 characters.")
        return cleaned

    @model_validator(mode="after")
    def check_registration_constraints(self) -> "RegisterRequest":
        if self.confirm_password is not None and self.password != self.confirm_password:
            raise ValueError("Passwords do not match.")
        if self.accepted_terms is not None and not self.accepted_terms:
            raise ValueError("You must agree to the Terms & Conditions and Privacy Policy.")
        return self


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=20)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class VerifyResetOtpRequest(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6)

    @field_validator("otp")
    @classmethod
    def check_six_digit_otp(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) != 6 or not cleaned.isdigit():
            raise ValueError("OTP must be a 6-digit numeric code.")
        return cleaned


class ResetPasswordRequest(BaseModel):
    reset_token: str = Field(min_length=20, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def check_password_complexity(cls, value: str) -> str:
        return _validate_strong_password(value)

    @model_validator(mode="after")
    def check_confirmation_match(self) -> "ResetPasswordRequest":
        if self.new_password != self.confirm_password:
            raise ValueError("Confirmation password does not match the new password.")
        return self


class UserPublic(BaseModel):
    id: int
    full_name: str
    email: str
    role: str
    plan_tier: str
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class AdminUserSummary(UserPublic):
    active_sessions: int = 0
    device_count: int = 0
    last_login_at: datetime | None = None


class AuthTokensResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserPublic


# --- Servers ---
TransportMode = Literal[
    "wireguard",
    "vless-reality",
    "shadowsocks-2022",
    "wireguard-over-tls443",
]


class ServerPublic(BaseModel):
    id: str
    country: str
    city: str
    country_code: str
    region_label: str
    tier: str
    status: str
    protocol: str
    supported_transports: str
    endpoint_host: str | None
    listen_port: int
    reality_port: int
    reality_sni: str
    shadowsocks_port: int
    shadowsocks_method: str
    latency_ms: int | None
    load_percent: float | None
    cpu_percent: float | None
    ram_percent: float | None
    active_peers: int
    rx_bytes: int
    tx_bytes: int
    map_x: int
    map_y: int
    notes: str
    last_heartbeat_at: datetime | None

    model_config = {"from_attributes": True}


class PeerSyncItem(BaseModel):
    public_key: str
    assigned_ip: str
    vless_uuid: str
    ss_user_psk: str
    transport_mode: str


class PeerHeartbeatMetric(BaseModel):
    public_key: str
    rx_bytes: int = Field(ge=0)
    tx_bytes: int = Field(ge=0)
    latest_handshake_epoch: int = Field(default=0, ge=0)


class ServerHeartbeatRequest(BaseModel):
    server_id: str
    endpoint_host: str = Field(min_length=3, max_length=255)
    listen_port: int = Field(default=51820, ge=1, le=65535)
    server_public_key: str
    reality_port: int = Field(default=443, ge=1, le=65535)
    reality_public_key: str | None = None
    reality_short_id: str | None = None
    reality_sni: str = "www.cloudflare.com"
    shadowsocks_port: int = Field(default=8443, ge=1, le=65535)
    shadowsocks_method: str = "2022-blake3-aes-256-gcm"
    shadowsocks_server_psk: str | None = None
    cpu_percent: float = Field(ge=0.0, le=100.0)
    ram_percent: float = Field(ge=0.0, le=100.0)
    load_percent: float = Field(ge=0.0, le=100.0)
    active_peers: int = Field(ge=0)
    rx_bytes: int = Field(ge=0)
    tx_bytes: int = Field(ge=0)
    peers: list[PeerHeartbeatMetric] = Field(default_factory=list)

    @field_validator("server_public_key")
    @classmethod
    def check_wg_key(cls, v: str) -> str:
        if not validate_wireguard_public_key(v):
            raise ValueError("Invalid WireGuard Curve25519 Base64 public key.")
        return v.strip()


class AdminServerProvisionRequest(BaseModel):
    id: str = Field(min_length=3, max_length=64)
    country: str = Field(min_length=2, max_length=100)
    city: str = Field(min_length=2, max_length=120)
    country_code: str = Field(min_length=2, max_length=8)
    region_label: str = Field(min_length=2, max_length=100)
    tier: Literal["free", "premium"] = "free"
    subnet_cidr: str = "10.66.0.0/24"
    dns_server: str = "10.66.0.1"
    map_x: int = Field(default=500, ge=0, le=1000)
    map_y: int = Field(default=220, ge=0, le=460)
    notes: str = ""


# --- Devices ---
class DeviceCreateRequest(BaseModel):
    device_name: str = Field(min_length=2, max_length=100)
    platform: Literal["linux", "windows", "android", "macos", "other"] = "linux"
    transport_mode: TransportMode = "vless-reality"
    server_id: str = Field(min_length=3, max_length=64)
    public_key: str

    @field_validator("public_key")
    @classmethod
    def check_public_key(cls, v: str) -> str:
        if not validate_wireguard_public_key(v):
            raise ValueError(
                "Invalid WireGuard public key. Expected a 44-char Base64 Curve25519 public key."
            )
        return v.strip()


class DevicePublic(BaseModel):
    id: int
    user_id: int
    server_id: str
    device_name: str
    platform: str
    transport_mode: str
    public_key: str
    assigned_ip: str
    is_revoked: bool
    last_handshake_at: datetime | None
    rx_bytes: int
    tx_bytes: int
    created_at: datetime

    model_config = {"from_attributes": True}


class WireGuardConfigResponse(BaseModel):
    device_id: int
    server_id: str
    server_status: str
    transport_mode: TransportMode
    endpoint: str | None
    server_public_key: str | None
    assigned_address: str
    dns: str
    allowed_ips: str
    config_text: str
    share_uri: str | None = None
    deployment_ready: bool
    notice: str


# --- Subscription ---
class SubscriptionStatusResponse(BaseModel):
    plan_tier: str
    max_devices: int
    registered_devices: int
    allowed_server_tiers: list[str]
    payment_gateway_active: bool
    notice: str


# --- Support ---
class SupportTicketCreateRequest(BaseModel):
    email: EmailStr
    topic: str = Field(min_length=2, max_length=120)
    message: str = Field(min_length=15, max_length=4000)


class SupportTicketPublic(BaseModel):
    id: int
    email: str
    topic: str
    message: str
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Admin ---
class AdminOverviewResponse(BaseModel):
    total_users: int
    admin_users: int
    pro_users: int
    free_users: int
    active_devices: int
    online_servers: int
    total_servers: int
    avg_cpu_percent: float | None
    avg_ram_percent: float | None
    total_rx_bytes: int
    total_tx_bytes: int
    open_tickets: int
    total_downloads: int = 0
    downloads_by_platform: dict[str, int] = Field(default_factory=dict)


class DownloadTrackRequest(BaseModel):
    platform: Literal["windows", "macos", "linux", "android", "all"]


class AdminBillingActivateRequest(BaseModel):
    email: EmailStr
    plan_tier: Literal["free", "premium"] = "premium"
    amount_cents: int = Field(ge=0)
    currency: str = Field(default="USD", min_length=3, max_length=12)
    payment_provider: str = Field(default="manual", min_length=2, max_length=40)
    external_reference: str = Field(min_length=3, max_length=128)
    notes: str = Field(default="", max_length=500)


class BillingOrderPrivateRecord(BaseModel):
    id: int
    user_id: int
    plan_tier: str
    amount_cents: int
    currency: str
    payment_provider: str
    external_reference: str
    status: str
    notes: str
    created_at: datetime

    model_config = {"from_attributes": True}


class PrivateLedgerResponse(BaseModel):
    total_paid_orders: int
    totals_by_currency_cents: dict[str, int]
    orders: list[BillingOrderPrivateRecord]


class AuditLogPublic(BaseModel):
    id: int
    actor_user_id: int | None
    actor_email: str
    action: str
    target_type: str
    target_id: str
    detail: str
    ip_address: str
    created_at: datetime

    model_config = {"from_attributes": True}
