import base64
import os
import secrets
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric import x25519
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient

# Point tests to an isolated temporary SQLite database before importing app
TEST_DB = Path("test_silent_vpn.db")
if TEST_DB.exists():
    TEST_DB.unlink()

os.environ["APP_ENV"] = "development"
os.environ["DATABASE_URL"] = f"sqlite:///./{TEST_DB}"
os.environ["NODE_AGENT_SHARED_SECRET"] = "test-node-agent-secret-value-0011223344"

from app.core.config import get_settings  # noqa: E402
from app.core.database import Base, SessionLocal, engine  # noqa: E402
from app.core.rate_limit import rate_limiter  # noqa: E402
from app.main import app  # noqa: E402
from app.models.entities import User  # noqa: E402
from app.services.seed import seed_initial_data  # noqa: E402


def gen_wg_public_key() -> str:
    priv = x25519.X25519PrivateKey.generate()
    pub_bytes = priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    return base64.b64encode(pub_bytes).decode("ascii")


@pytest.fixture(autouse=True)
def reset_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    rate_limiter.reset()
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield
    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()


client = TestClient(app)


def test_health_and_non_simulated_servers():
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["servers_total"] == 6
    assert body["servers_online"] == 0

    servers = client.get("/api/v1/servers").json()
    assert len(servers) == 6
    assert all(s["status"] == "planned" and s["endpoint_host"] is None for s in servers)

    fastest = client.get("/api/v1/servers/fastest")
    assert fastest.status_code == 503


def test_auth_lifecycle_register_login_refresh_and_reset(monkeypatch):
    sent_otps: list[dict] = []

    def _fake_send_otp(**kwargs):
        sent_otps.append(kwargs)

    monkeypatch.setenv("SMTP_HOST", "smtp.example.local")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_FROM_EMAIL", "no-reply@silentvpn.local")
    get_settings.cache_clear()
    monkeypatch.setattr("app.api.routes.auth.send_password_reset_otp_email", _fake_send_otp)

    try:
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Cyber Learner",
                "email": "learner@example.com",
                "password": "SuperStrong!Password2026",
            },
        )
        assert reg.status_code == 201
        tokens = reg.json()
        assert tokens["user"]["role"] == "user"
        assert tokens["user"]["plan_tier"] == "free"

        # Refresh token rotation
        ref = client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
        assert ref.status_code == 200
        rotated = ref.json()
        assert rotated["refresh_token"] != tokens["refresh_token"]

        # Reusing old refresh token fails
        reuse = client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
        assert reuse.status_code == 401

        # Forgot password dispatches 6-digit OTP via email (never exposes OTP in JSON) & revokes sessions upon reset
        forgot = client.post("/api/v1/auth/forgot-password", json={"email": "learner@example.com"})
        assert forgot.status_code == 200
        forgot_body = forgot.json()
        assert "dev_reset_token" not in forgot_body
        assert "token" not in forgot_body
        assert "otp" not in forgot_body
        assert len(sent_otps) == 1
        otp_code = sent_otps[0]["otp_code"]
        assert len(otp_code) == 6 and otp_code.isdigit()

        verified = client.post(
            "/api/v1/auth/verify-reset-otp",
            json={"email": "learner@example.com", "otp": otp_code},
        )
        assert verified.status_code == 200
        assert verified.json()["verified"] is True
        reset_tok = verified.json()["reset_token"]

        reset = client.post(
            "/api/v1/auth/reset-password",
            json={
                "reset_token": reset_tok,
                "new_password": "NewHardened!Password2026",
                "confirm_password": "NewHardened!Password2026",
            },
        )
        assert reset.status_code == 200

        # Active access & refresh tokens issued prior to reset must be rejected
        assert (
            client.get(
                "/api/v1/users/me",
                headers={"Authorization": f"Bearer {rotated['access_token']}"},
            ).status_code
            == 401
        )
        assert (
            client.post("/api/v1/auth/refresh", json={"refresh_token": rotated["refresh_token"]}).status_code
            == 401
        )

        old_login = client.post(
            "/api/v1/auth/login",
            json={"email": "learner@example.com", "password": "SuperStrong!Password2026"},
        )
        assert old_login.status_code == 401

        new_login = client.post(
            "/api/v1/auth/login",
            json={"email": "learner@example.com", "password": "NewHardened!Password2026"},
        )
        assert new_login.status_code == 200
        fresh_tokens = new_login.json()

        # Logout must still revoke refresh token cleanly even if access token is expired/invalid
        logout_res = client.post(
            "/api/v1/auth/logout",
            headers={"Authorization": "Bearer expired.or.invalid.jwt"},
            json={"refresh_token": fresh_tokens["refresh_token"]},
        )
        assert logout_res.status_code == 200
        after_logout_refresh = client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": fresh_tokens["refresh_token"]},
        )
        assert after_logout_refresh.status_code == 401
    finally:
        get_settings.cache_clear()


def test_expired_and_tampered_access_tokens_rejected():
    import time
    import jwt as pyjwt
    from app.core.config import get_settings

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Token Expiry Tester",
            "email": "tokexpiry@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    settings = get_settings()
    expired_jwt = pyjwt.encode(
        {
            "sub": str(reg["user"]["id"]),
            "email": "tokexpiry@example.com",
            "role": "user",
            "type": "access",
            "iat": int(time.time()) - 3600,
            "exp": int(time.time()) - 10,
        },
        settings.resolved_jwt_secret(),
        algorithm=settings.jwt_algorithm,
    )
    res = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {expired_jwt}"})
    assert res.status_code == 401
    assert "expired" in res.json()["detail"].lower()

    # Wrong token type (e.g. refresh claim) must be rejected
    wrong_type = pyjwt.encode(
        {
            "sub": str(reg["user"]["id"]),
            "type": "refresh",
            "exp": int(time.time()) + 300,
        },
        settings.resolved_jwt_secret(),
        algorithm=settings.jwt_algorithm,
    )
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {wrong_type}"}).status_code == 401

    # Valid refresh token restores access after expiry
    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": reg["refresh_token"]})
    assert ref.status_code == 200
    assert (
        client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {ref.json()['access_token']}"}).status_code
        == 200
    )


def test_device_key_validation_ipam_and_node_heartbeat():
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "VPN Tester",
            "email": "vpn@example.com",
            "password": "SuperStrong!Password2026",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Reject invalid WireGuard public key
    bad_dev = client.post(
        "/api/v1/devices",
        headers=headers,
        json={
            "device_name": "Bad Key Box",
            "platform": "linux",
            "server_id": "in-bom-01",
            "public_key": "not-a-valid-key",
        },
    )
    assert bad_dev.status_code == 422

    # Free user cannot pick premium server or Pro transport
    prem_deny = client.post(
        "/api/v1/devices",
        headers=headers,
        json={
            "device_name": "Work Laptop",
            "platform": "linux",
            "server_id": "de-fra-01",
            "public_key": gen_wg_public_key(),
        },
    )
    assert prem_deny.status_code == 403

    pro_transport_deny = client.post(
        "/api/v1/devices",
        headers=headers,
        json={
            "device_name": "Work Laptop",
            "platform": "linux",
            "transport_mode": "wireguard-over-tls443",
            "server_id": "in-bom-01",
            "public_key": gen_wg_public_key(),
        },
    )
    assert pro_transport_deny.status_code == 403

    # Valid device registration on free node with default vless-reality transport
    dev_res = client.post(
        "/api/v1/devices",
        headers=headers,
        json={
            "device_name": "Ubuntu Workstation",
            "platform": "linux",
            "transport_mode": "vless-reality",
            "server_id": "in-bom-01",
            "public_key": gen_wg_public_key(),
        },
    )
    assert dev_res.status_code == 201
    device = dev_res.json()
    assert device["assigned_ip"] == "10.66.1.2/32"
    assert device["transport_mode"] == "vless-reality"

    # Config before node deployment reports deployment_ready=False across transports
    cfg_before = client.get(f"/api/v1/devices/{device['id']}/config", headers=headers).json()
    assert cfg_before["deployment_ready"] is False
    assert cfg_before["transport_mode"] == "vless-reality"
    assert "xtls-rprx-vision" in cfg_before["config_text"]

    # Free plan allows only 1 active device
    second_dev = client.post(
        "/api/v1/devices",
        headers=headers,
        json={
            "device_name": "Second Phone",
            "platform": "android",
            "server_id": "in-bom-01",
            "public_key": gen_wg_public_key(),
        },
    )
    assert second_dev.status_code == 403

    # Unauthorized heartbeat fails
    bad_hb = client.post(
        "/api/v1/servers/heartbeat",
        headers={"X-Node-Secret": "wrong-secret"},
        json={
            "server_id": "in-bom-01",
            "endpoint_host": "203.0.113.10",
            "listen_port": 51820,
            "server_public_key": gen_wg_public_key(),
            "cpu_percent": 12.5,
            "ram_percent": 28.0,
            "load_percent": 5.0,
            "active_peers": 1,
            "rx_bytes": 1024,
            "tx_bytes": 2048,
        },
    )
    assert bad_hb.status_code == 401

    # Authorized Node Agent heartbeat brings server + REALITY TCP 443 + SS2022 online
    srv_pub = gen_wg_public_key()
    reality_pub = gen_wg_public_key()
    ss_srv_psk = gen_wg_public_key()
    good_hb = client.post(
        "/api/v1/servers/heartbeat",
        headers={"X-Node-Secret": os.environ["NODE_AGENT_SHARED_SECRET"]},
        json={
            "server_id": "in-bom-01",
            "endpoint_host": "203.0.113.10",
            "listen_port": 51820,
            "server_public_key": srv_pub,
            "reality_port": 443,
            "reality_public_key": reality_pub,
            "reality_short_id": "a1b2c3d4e5f60718",
            "reality_sni": "www.cloudflare.com",
            "shadowsocks_port": 8443,
            "shadowsocks_method": "2022-blake3-aes-256-gcm",
            "shadowsocks_server_psk": ss_srv_psk,
            "cpu_percent": 12.5,
            "ram_percent": 28.0,
            "load_percent": 5.0,
            "active_peers": 1,
            "rx_bytes": 1024,
            "tx_bytes": 2048,
            "peers": [
                {
                    "public_key": device["public_key"],
                    "rx_bytes": 1024,
                    "tx_bytes": 2048,
                    "latest_handshake_epoch": 1735689600,
                }
            ],
        },
    )
    assert good_hb.status_code == 200
    assert good_hb.json()["status"] == "online"

    # Node Agent peer sync endpoint returns WG + VLESS UUID + SS2022 user PSK
    peers_sync = client.get(
        "/api/v1/servers/in-bom-01/peers",
        headers={"X-Node-Secret": os.environ["NODE_AGENT_SHARED_SECRET"]},
    )
    assert peers_sync.status_code == 200
    synced = peers_sync.json()
    assert len(synced) == 1
    assert synced[0]["public_key"] == device["public_key"]
    assert synced[0]["assigned_ip"] == "10.66.1.2/32"
    assert len(synced[0]["vless_uuid"]) == 36
    assert len(synced[0]["ss_user_psk"]) == 44

    # Device traffic stats updated from heartbeat
    devs_after = client.get("/api/v1/devices", headers=headers).json()
    assert devs_after[0]["rx_bytes"] == 1024
    assert devs_after[0]["tx_bytes"] == 2048
    assert devs_after[0]["last_handshake_at"] is not None

    # Verify all 4 transport configs after node deployment
    cfg_reality = client.get(f"/api/v1/devices/{device['id']}/config?transport=vless-reality", headers=headers).json()
    assert cfg_reality["deployment_ready"] is True
    assert cfg_reality["endpoint"] == "203.0.113.10:443"
    assert reality_pub in cfg_reality["config_text"]
    assert "tls-fragment" in cfg_reality["config_text"]
    assert "block-quic-leak" in cfg_reality["config_text"]
    assert cfg_reality["share_uri"].startswith("vless://")

    cfg_ss = client.get(f"/api/v1/devices/{device['id']}/config?transport=shadowsocks-2022", headers=headers).json()
    assert cfg_ss["deployment_ready"] is True
    assert "2022-blake3-aes-256-gcm" in cfg_ss["config_text"]

    cfg_wg = client.get(f"/api/v1/devices/{device['id']}/config?transport=wireguard", headers=headers).json()
    assert cfg_wg["deployment_ready"] is True
    assert cfg_wg["endpoint"] == "203.0.113.10:51820"
    assert srv_pub in cfg_wg["config_text"]

    assert client.get(
        f"/api/v1/devices/{device['id']}/config?transport=wireguard-over-tls443", headers=headers
    ).status_code == 403

    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "vpn@example.com").first()
        u.plan_tier = "premium"
        db.commit()
    finally:
        db.close()

    cfg_dual = client.get(f"/api/v1/devices/{device['id']}/config?transport=wireguard-over-tls443", headers=headers).json()
    assert cfg_dual["deployment_ready"] is True
    assert "127.0.0.1:51820" in cfg_dual["config_text"]
    assert "wg-tcp443-relay" in cfg_dual["config_text"]


def test_rbac_admin_and_audit_logs():
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Regular User",
            "email": "user@example.com",
            "password": "SuperStrong!Password2026",
        },
    )
    user_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    assert client.get("/api/v1/admin/overview", headers=user_headers).status_code == 403

    # Promote to admin directly in DB (even keeping plan_tier='free', admin inherits full Pro)
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "user@example.com").first()
        u.role = "admin"
        db.commit()
    finally:
        db.close()

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "user@example.com", "password": "SuperStrong!Password2026"},
    )
    admin_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Admin inherits Pro privileges automatically without paying
    admin_sub = client.get("/api/v1/users/me/subscription", headers=admin_headers)
    assert admin_sub.status_code == 200
    assert admin_sub.json()["plan_tier"] == "premium"
    assert admin_sub.json()["max_devices"] == 25
    assert "premium" in admin_sub.json()["allowed_server_tiers"]

    admin_pro_dev = client.post(
        "/api/v1/devices",
        headers=admin_headers,
        json={
            "device_name": "Admin Pro Node",
            "platform": "linux",
            "transport_mode": "wireguard-over-tls443",
            "server_id": "de-fra-01",
            "public_key": gen_wg_public_key(),
        },
    )
    assert admin_pro_dev.status_code == 201

    overview = client.get("/api/v1/admin/overview", headers=admin_headers)
    assert overview.status_code == 200
    assert overview.json()["total_users"] == 1

    logs = client.get("/api/v1/admin/audit-logs", headers=admin_headers)
    assert logs.status_code == 200
    assert len(logs.json()) >= 2


def test_support_ticket_creation():
    res = client.post(
        "/api/v1/support/tickets",
        json={
            "email": "help@example.com",
            "topic": "Technical Support",
            "message": "Testing real FastAPI support ticket persistence.",
        },
    )
    assert res.status_code == 201
    assert res.json()["status"] == "open"


def test_admin_ticket_resolution():
    ticket = client.post(
        "/api/v1/support/tickets",
        json={
            "email": "triage@example.com",
            "topic": "Security Vulnerability Report",
            "message": "Confirming admin ticket triage workflow works.",
        },
    ).json()

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Sec Admin",
            "email": "secadmin@example.com",
            "password": "SuperStrong!Password2026",
        },
    )
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "secadmin@example.com").first()
        u.role = "admin"
        db.commit()
    finally:
        db.close()

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "secadmin@example.com", "password": "SuperStrong!Password2026"},
    )
    admin_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    tickets = client.get("/api/v1/admin/tickets", headers=admin_headers)
    assert tickets.status_code == 200
    assert len(tickets.json()) == 1

    resolved = client.post(
        f"/api/v1/admin/tickets/{ticket['id']}/status?ticket_status=resolved",
        headers=admin_headers,
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"

    vm_cmd = client.get("/api/v1/admin/vm-command?server_id=sg-sin-01", headers=admin_headers)
    assert vm_cmd.status_code == 200
    assert "SILENT_SERVER_ID=\"sg-sin-01\"" in vm_cmd.json()["command"]


def test_fastest_server_respects_user_tier_and_role():
    node_headers = {"X-Node-Secret": get_settings().resolved_node_secret()}

    # Free node (40% load) + Premium node (5% load) both online
    assert (
        client.post(
            "/api/v1/servers/heartbeat",
            headers=node_headers,
            json={
                "server_id": "sg-sin-01",
                "endpoint_host": "10.0.0.10",
                "listen_port": 51820,
                "server_public_key": gen_wg_public_key(),
                "cpu_percent": 15.0,
                "ram_percent": 20.0,
                "load_percent": 40.0,
                "active_peers": 1,
                "rx_bytes": 0,
                "tx_bytes": 0,
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/servers/heartbeat",
            headers=node_headers,
            json={
                "server_id": "de-fra-01",
                "endpoint_host": "10.0.0.20",
                "listen_port": 51820,
                "server_public_key": gen_wg_public_key(),
                "cpu_percent": 5.0,
                "ram_percent": 10.0,
                "load_percent": 5.0,
                "active_peers": 0,
                "rx_bytes": 0,
                "tx_bytes": 0,
            },
        ).status_code
        == 200
    )

    # Anonymous & Free users must strictly get the Free node
    anon_fastest = client.get("/api/v1/servers/fastest")
    assert anon_fastest.status_code == 200
    assert anon_fastest.json()["id"] == "sg-sin-01"

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Free Rider",
            "email": "freeuser@example.com",
            "password": "SuperStrong!Password2026",
        },
    )
    free_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    free_fastest = client.get("/api/v1/servers/fastest", headers=free_headers)
    assert free_fastest.status_code == 200
    assert free_fastest.json()["id"] == "sg-sin-01"

    # Promoting user to admin unlocks lowest-load Premium node automatically
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "freeuser@example.com").first()
        u.role = "admin"
        db.commit()
    finally:
        db.close()

    admin_fastest = client.get("/api/v1/servers/fastest", headers=free_headers)
    assert admin_fastest.status_code == 200
    assert admin_fastest.json()["id"] == "de-fra-01"


def test_admin_can_promote_and_demote_selected_users():
    owner = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Site Owner",
            "email": "owner@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    alice = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Alice Ops",
            "email": "alice@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    bob = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Bob Free",
            "email": "bob@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()

    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "owner@example.com").first()
        u.role = "admin"
        db.commit()
    finally:
        db.close()

    owner_headers = {"Authorization": f"Bearer {owner['access_token']}"}
    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    owner_id = owner["user"]["id"]
    alice_id = alice["user"]["id"]
    bob_id = bob["user"]["id"]

    # Non-admin cannot promote anyone
    assert (
        client.post(f"/api/v1/admin/users/{bob_id}/role?role=admin", headers=alice_headers).status_code
        == 403
    )

    # Admin cannot self-demote
    assert (
        client.post(f"/api/v1/admin/users/{owner_id}/role?role=user", headers=owner_headers).status_code
        == 400
    )

    # Owner promotes Alice to admin -> inherits Pro & Admin Console access
    promo = client.post(f"/api/v1/admin/users/{alice_id}/role?role=admin", headers=owner_headers)
    assert promo.status_code == 200
    assert promo.json()["role"] == "admin"
    assert promo.json()["plan_tier"] == "premium"

    alice_ov = client.get("/api/v1/admin/overview", headers=alice_headers)
    assert alice_ov.status_code == 200
    assert alice_ov.json()["total_users"] == 3
    assert alice_ov.json()["admin_users"] == 2
    assert alice_ov.json()["free_users"] == 1

    alice_sub = client.get("/api/v1/users/me/subscription", headers=alice_headers)
    assert alice_sub.status_code == 200
    assert alice_sub.json()["plan_tier"] == "premium"
    assert alice_sub.json()["max_devices"] == 25

    # Owner revokes Alice's admin role -> admin endpoint immediately returns 403
    demote = client.post(f"/api/v1/admin/users/{alice_id}/role?role=user", headers=owner_headers)
    assert demote.status_code == 200
    assert demote.json()["role"] == "user"
    assert client.get("/api/v1/admin/overview", headers=alice_headers).status_code == 403


def test_download_client_archives_for_all_platforms():
    import io
    import zipfile

    expected = {
        "windows": "silent-vpn-windows/Run-SilentVPN-Client.bat",
        "macos": "silent-vpn-macos/Run-SilentVPN-macOS.command",
        "linux": "silent-vpn-linux/run_silent_vpn_linux.sh",
        "android": "silent-vpn-android/ANDROID_SETUP.md",
        "all": "silent-vpn-client/silent_vpn_daemon.py",
    }
    for plat, marker_file in expected.items():
        res = client.get(f"/api/v1/downloads/client?platform={plat}")
        assert res.status_code == 200
        assert res.headers["content-type"] == "application/zip"
        with zipfile.ZipFile(io.BytesIO(res.content), "r") as zf:
            names = zf.namelist()
            assert marker_file in names, f"{marker_file} missing from {plat} archive: {names}"

    clean_aliases = {
        "silent-vpn-windows.zip": "silent-vpn-windows/Run-SilentVPN-Client.bat",
        "silent-vpn-mac.zip": "silent-vpn-macos/Run-SilentVPN-macOS.command",
        "silent-vpn-linux.zip": "silent-vpn-linux/run_silent_vpn_linux.sh",
        "silent-vpn-android.zip": "silent-vpn-android/ANDROID_SETUP.md",
        "silent-vpn-all.zip": "silent-vpn-client/silent_vpn_daemon.py",
    }
    for alias, marker_file in clean_aliases.items():
        res = client.get(f"/api/v1/downloads/{alias}")
        assert res.status_code == 200
        assert res.headers["content-type"] == "application/zip"
        with zipfile.ZipFile(io.BytesIO(res.content), "r") as zf:
            assert marker_file in zf.namelist()


def test_cors_and_private_network_access_for_github_pages():
    preflight = client.options(
        "/api/v1/health",
        headers={
            "Origin": "https://arka1m.github.io",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "https://arka1m.github.io"
    assert preflight.headers.get("access-control-allow-private-network") == "true"


def test_download_tracking_and_admin_counts():
    # Web tracking beacon + direct download route increment counts
    t1 = client.post("/api/v1/downloads/track", json={"platform": "windows"})
    assert t1.status_code == 200
    assert t1.json()["status"] == "recorded"

    t2 = client.post("/api/v1/downloads/track", json={"platform": "android"})
    assert t2.status_code == 200

    assert client.get("/api/v1/downloads/silent-vpn-mac.zip").status_code == 200

    # Create admin and verify overview exposes total_downloads & breakdown cleanly
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Downloads Admin",
            "email": "dladmin@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "dladmin@example.com").first()
        u.role = "admin"
        db.commit()
    finally:
        db.close()

    ov = client.get(
        "/api/v1/admin/overview",
        headers={"Authorization": f"Bearer {reg['access_token']}"},
    )
    assert ov.status_code == 200
    body = ov.json()
    assert body["total_downloads"] == 3
    assert body["downloads_by_platform"]["windows"] == 1
    assert body["downloads_by_platform"]["android"] == 1
    assert body["downloads_by_platform"]["macos"] == 1


def test_private_billing_admin_activation_and_webhook(monkeypatch):
    import hashlib
    import hmac
    import json

    owner = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Owner",
            "email": "ownerbilling@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    buyer = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Buyer One",
            "email": "buyer1@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    buyer2 = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Buyer Two",
            "email": "buyer2@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()

    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "ownerbilling@example.com").first()
        u.role = "admin"
        db.commit()
    finally:
        db.close()

    owner_headers = {"Authorization": f"Bearer {owner['access_token']}"}
    buyer_headers = {"Authorization": f"Bearer {buyer['access_token']}"}

    # Regular users are strictly blocked from private billing ledger & manual activation
    assert client.get("/api/v1/billing/private-ledger", headers=buyer_headers).status_code == 403
    assert (
        client.post(
            "/api/v1/billing/activate-user",
            headers=buyer_headers,
            json={
                "email": "buyer1@example.com",
                "amount_cents": 499,
                "currency": "USD",
                "payment_provider": "upi",
                "external_reference": "FAKE-1",
            },
        ).status_code
        == 403
    )

    # Admin records manual payment -> Buyer 1 becomes Pro
    act = client.post(
        "/api/v1/billing/activate-user",
        headers=owner_headers,
        json={
            "email": "buyer1@example.com",
            "plan_tier": "premium",
            "amount_cents": 499,
            "currency": "USD",
            "payment_provider": "upi",
            "external_reference": "UPI-TXN-2026-001",
            "notes": "Direct monthly Pro upgrade",
        },
    )
    assert act.status_code == 200
    assert act.json()["amount_cents"] == 499

    sub1 = client.get("/api/v1/users/me/subscription", headers=buyer_headers)
    assert sub1.json()["plan_tier"] == "premium"

    # Webhook rejects when unconfigured (503), then validates HMAC-SHA256 when configured
    assert client.post("/api/v1/billing/webhook", json={"event": "payment.succeeded"}).status_code == 503

    monkeypatch.setenv("PAYMENT_WEBHOOK_SECRET", "super-secret-webhook-signing-key-999")
    get_settings.cache_clear()
    try:
        payload_bytes = json.dumps(
            {
                "event": "payment.succeeded",
                "email": "buyer2@example.com",
                "amount_cents": 799,
                "currency": "USD",
                "provider": "stripe",
                "external_reference": "pi_3ABC123",
            }
        ).encode("utf-8")

        bad = client.post(
            "/api/v1/billing/webhook",
            content=payload_bytes,
            headers={"Content-Type": "application/json", "X-Billing-Signature": "deadbeef"},
        )
        assert bad.status_code == 401

        sig = hmac.new(b"super-secret-webhook-signing-key-999", payload_bytes, hashlib.sha256).hexdigest()
        ok = client.post(
            "/api/v1/billing/webhook",
            content=payload_bytes,
            headers={"Content-Type": "application/json", "X-Billing-Signature": sig},
        )
        assert ok.status_code == 200
        assert ok.json()["status"] == "activated"

        sub2 = client.get(
            "/api/v1/users/me/subscription",
            headers={"Authorization": f"Bearer {buyer2['access_token']}"},
        )
        assert sub2.json()["plan_tier"] == "premium"

        ledger = client.get("/api/v1/billing/private-ledger", headers=owner_headers)
        assert ledger.status_code == 200
        assert ledger.json()["total_paid_orders"] == 2
        assert ledger.json()["totals_by_currency_cents"]["USD"] == 1298
    finally:
        get_settings.cache_clear()


def test_threat_shield_dns_modes_and_pro_gating():
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "DNS Tester",
            "email": "dnstester@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    headers = {"Authorization": f"Bearer {reg['access_token']}"}
    dev = client.post(
        "/api/v1/devices",
        headers=headers,
        json={
            "device_name": "Pixel Test",
            "platform": "android",
            "transport_mode": "vless-reality",
            "server_id": "sg-sin-01",
            "public_key": gen_wg_public_key(),
        },
    ).json()

    # Free user gets Malware Shield (1.1.1.2) but is blocked from Pro AdBlock Shield & WG-over-TLS443
    mal = client.get(f"/api/v1/devices/{dev['id']}/config?dns_mode=malware", headers=headers)
    assert mal.status_code == 200
    assert mal.json()["dns"] == "1.1.1.2"
    assert "security.cloudflare-dns.com" in mal.json()["config_text"]

    ad_free = client.get(f"/api/v1/devices/{dev['id']}/config?dns_mode=adblock", headers=headers)
    assert ad_free.status_code == 403

    wg_pro = client.get(
        f"/api/v1/devices/{dev['id']}/config?transport=wireguard-over-tls443", headers=headers
    )
    assert wg_pro.status_code == 403

    # Upgrading user to Pro unlocks Ad & Tracker DNS Shield (94.140.14.14) automatically
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "dnstester@example.com").first()
        u.plan_tier = "premium"
        db.commit()
    finally:
        db.close()

    ad_pro = client.get(f"/api/v1/devices/{dev['id']}/config?dns_mode=adblock", headers=headers)
    assert ad_pro.status_code == 200
    assert ad_pro.json()["dns"] == "94.140.14.14"
    assert "dns.adguard-dns.com" in ad_pro.json()["config_text"]


def test_admin_delete_user_cleanup_and_active_session_visibility():
    admin_reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Boss Admin",
            "email": "bossadmin@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == "bossadmin@example.com").first()
        u.role = "admin"
        u.plan_tier = "premium"
        db.commit()
    finally:
        db.close()

    admin_headers = {"Authorization": f"Bearer {admin_reg['access_token']}"}

    # Register a regular user and a leftover e2e_ test account
    user_reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Mobile Friend",
            "email": "friend@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    e2e_reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "E2E Temp",
            "email": "e2e_9999@example.com",
            "password": "SuperStrong!Password2026",
        },
    ).json()
    assert user_reg["user"]["id"] and e2e_reg["user"]["id"]

    # Admin sees active_sessions >= 1 and last_login_at for logged-in accounts
    users_res = client.get("/api/v1/admin/users", headers=admin_headers)
    assert users_res.status_code == 200
    friend_row = next(r for r in users_res.json() if r["email"] == "friend@example.com")
    assert friend_row["active_sessions"] >= 1
    assert friend_row["last_login_at"] is not None

    # Admin cannot delete themselves
    self_del = client.delete(f"/api/v1/admin/users/{admin_reg['user']['id']}", headers=admin_headers)
    assert self_del.status_code == 400

    # Admin can delete individual user and bulk cleanup test accounts
    del_friend = client.delete(f"/api/v1/admin/users/{friend_row['id']}", headers=admin_headers)
    assert del_friend.status_code == 200
    assert del_friend.json()["status"] == "deleted"

    cleanup = client.post("/api/v1/admin/users/cleanup-test-accounts", headers=admin_headers)
    assert cleanup.status_code == 200
    assert cleanup.json()["deleted_users"] >= 1

    remaining_emails = {r["email"] for r in client.get("/api/v1/admin/users", headers=admin_headers).json()}
    assert "friend@example.com" not in remaining_emails
    assert "e2e_9999@example.com" not in remaining_emails


def test_stale_server_marked_offline_after_timeout():
    from datetime import datetime, timedelta, timezone
    from app.models.entities import VpnServer

    hb = client.post(
        "/api/v1/servers/heartbeat",
        headers={"X-Node-Secret": os.environ["NODE_AGENT_SHARED_SECRET"]},
        json={
            "server_id": "in-bom-01",
            "endpoint_host": "203.0.113.55",
            "listen_port": 51820,
            "server_public_key": gen_wg_public_key(),
            "reality_port": 443,
            "reality_public_key": gen_wg_public_key(),
            "reality_short_id": "a1b2c3d4e5f60718",
            "reality_sni": "www.cloudflare.com",
            "shadowsocks_port": 8443,
            "shadowsocks_method": "2022-blake3-aes-256-gcm",
            "shadowsocks_server_psk": gen_wg_public_key(),
            "latency_ms": 21,
            "load_percent": 15.0,
            "cpu_percent": 10.0,
            "ram_percent": 25.0,
            "active_peers": 0,
            "rx_bytes": 0,
            "tx_bytes": 0,
            "peers": [],
        },
    )
    assert hb.status_code == 200
    assert client.get("/api/v1/servers/fastest").status_code == 200
    assert client.get("/api/v1/health").json()["servers_online"] == 1

    # Simulate the exit node stopping without sending a clean offline heartbeat
    db = SessionLocal()
    try:
        node = db.query(VpnServer).filter(VpnServer.id == "in-bom-01").first()
        assert node is not None
        node.last_heartbeat_at = datetime.now(timezone.utc) - timedelta(seconds=180)
        db.commit()
    finally:
        db.close()

    servers = {s["id"]: s for s in client.get("/api/v1/servers").json()}
    assert servers["in-bom-01"]["status"] == "offline"
    assert servers["in-bom-01"]["latency_ms"] is None
    assert servers["sg-sin-01"]["status"] == "planned"
    assert client.get("/api/v1/servers/fastest").status_code == 503
    assert client.get("/api/v1/health").json()["servers_online"] == 0


def test_forgot_password_email_otp_security_suite(monkeypatch):
    import email
    import re
    import socket
    import threading
    from datetime import datetime, timedelta, timezone
    from app.core.security import generate_opaque_token
    from app.models.entities import AuditLog, PasswordResetOtp

    # Test Gmail App Password whitespace normalization (keeps 16-char grouped passwords clean)
    monkeypatch.setenv("SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setenv("SMTP_USERNAME", "sender@gmail.com")
    monkeypatch.setenv("SMTP_PASSWORD", "abcd efgh ijkl mnop")
    monkeypatch.setenv("SMTP_FROM_EMAIL", "sender@gmail.com")
    get_settings.cache_clear()
    assert get_settings().resolved_smtp_password() == "abcdefghijklmnop"
    assert get_settings().is_smtp_configured() is True

    # Loopback TCP SMTP sink solely for unit/API MIME formatting & state tests (not production Gmail)
    received_messages: list[bytes] = []
    srv_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv_sock.bind(("127.0.0.1", 0))
    srv_sock.listen(5)
    smtp_port = srv_sock.getsockname()[1]
    stop_event = threading.Event()

    def _smtp_loop():
        srv_sock.settimeout(0.2)
        while not stop_event.is_set():
            try:
                conn, _ = srv_sock.accept()
            except TimeoutError:
                continue
            except OSError:
                break
            with conn:
                conn.sendall(b"220 silentvpn.local ESMTP Ready\r\n")
                buf = b""
                in_data = False
                data_buf = bytearray()
                while True:
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    if in_data:
                        data_buf.extend(chunk)
                        if b"\r\n.\r\n" in data_buf:
                            payload_bytes = bytes(data_buf).split(b"\r\n.\r\n", 1)[0]
                            received_messages.append(payload_bytes)
                            conn.sendall(b"250 2.0.0 Queued\r\n")
                            in_data = False
                            data_buf.clear()
                        continue
                    buf += chunk
                    while b"\r\n" in buf:
                        line, buf = buf.split(b"\r\n", 1)
                        cmd = line.decode("utf-8", errors="replace").upper()
                        if cmd.startswith("EHLO") or cmd.startswith("HELO"):
                            conn.sendall(b"250-silentvpn.local\r\n250 OK\r\n")
                        elif cmd.startswith("MAIL FROM") or cmd.startswith("RCPT TO"):
                            conn.sendall(b"250 OK\r\n")
                        elif cmd == "DATA":
                            conn.sendall(b"354 End data with <CR><LF>.<CR><LF>\r\n")
                            in_data = True
                            if buf:
                                data_buf.extend(buf)
                                buf = b""
                            break
                        elif cmd == "QUIT":
                            conn.sendall(b"221 Bye\r\n")
                            break
                        else:
                            conn.sendall(b"250 OK\r\n")

    smtp_thread = threading.Thread(target=_smtp_loop, daemon=True)
    smtp_thread.start()

    def _extract_body_and_otp(raw_email: bytes) -> tuple[str, str, str]:
        msg = email.message_from_bytes(raw_email)
        text_part = ""
        html_part = ""
        for part in msg.walk():
            if part.is_multipart():
                continue
            raw_bytes = part.get_payload(decode=True)
            if raw_bytes is None:
                continue
            ctype = part.get_content_type()
            payload_str = raw_bytes.decode("utf-8", errors="replace")
            if ctype == "text/plain":
                text_part = payload_str
            elif ctype == "text/html":
                html_part = payload_str
        match = re.search(r"Your 6-digit Password Reset OTP Code:\s+(\d{6})", text_part)
        assert match is not None, f"6-digit OTP not found in email body: {text_part}"
        return text_part, html_part, match.group(1)

    try:
        # 0. Missing or incomplete SMTP fails closed uniformly
        monkeypatch.setenv("SMTP_HOST", "")
        monkeypatch.setenv("SMTP_FROM_EMAIL", "")
        get_settings.cache_clear()
        assert client.post("/api/v1/auth/forgot-password", json={"email": "missing@example.com"}).status_code == 503

        monkeypatch.setenv("SMTP_HOST", "smtp.gmail.com")
        monkeypatch.setenv("SMTP_USERNAME", "sender@example.com")
        monkeypatch.setenv("SMTP_PASSWORD", "")
        monkeypatch.setenv("SMTP_FROM_EMAIL", "sender@example.com")
        get_settings.cache_clear()
        assert client.post("/api/v1/auth/forgot-password", json={"email": "missing@example.com"}).status_code == 503
        monkeypatch.setenv("SMTP_USERNAME", "")

        # Connect local MIME test sink
        monkeypatch.setenv("SMTP_HOST", "127.0.0.1")
        monkeypatch.setenv("SMTP_PORT", str(smtp_port))
        monkeypatch.setenv("SMTP_FROM_EMAIL", "security@silentvpn.local")
        monkeypatch.setenv("SMTP_USE_TLS", "false")
        monkeypatch.setenv("SMTP_USE_SSL", "false")
        get_settings.cache_clear()

        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "OTP Reset User",
                "email": "otpuser@example.com",
                "password": "Initial!Password2026",
            },
        )
        assert reg.status_code == 201
        old_access = reg.json()["access_token"]
        old_refresh = reg.json()["refresh_token"]
        user_id = reg.json()["user"]["id"]

        # 1. Unregistered email receives generic 200 OK with zero emails sent & enforces same 60s cooldown
        unreg = client.post("/api/v1/auth/forgot-password", json={"email": "notregistered@example.com"})
        assert unreg.status_code == 200
        unreg_json = unreg.json()
        assert "dev_reset_token" not in unreg_json
        assert "otp" not in unreg_json
        assert len(received_messages) == 0
        assert (
            client.post("/api/v1/auth/forgot-password", json={"email": "notregistered@example.com"}).status_code
            == 429
        )

        # 2. Registered email receives branded SILENT VPN email with 5-min 6-digit OTP
        forgot = client.post("/api/v1/auth/forgot-password", json={"email": "otpuser@example.com"})
        assert forgot.status_code == 200
        assert forgot.json()["message"] == unreg_json["message"]
        assert "otp" not in forgot.json()
        assert len(received_messages) == 1

        text_part, html_part, first_otp = _extract_body_and_otp(received_messages[0])
        assert "5 minutes" in text_part
        assert "never changes your google account" in text_part.lower()
        assert "SILENT" in html_part
        assert first_otp in html_part

        # Verify only salted HMAC hash is stored in DB and plaintext OTP never appears in audit logs
        db = SessionLocal()
        try:
            otp_row = db.query(PasswordResetOtp).filter(PasswordResetOtp.user_id == user_id).first()
            assert otp_row is not None
            assert otp_row.otp_hash != first_otp
            assert first_otp not in otp_row.otp_hash
            ttl_seconds = (otp_row.expires_at.replace(tzinfo=timezone.utc) - datetime.now(timezone.utc)).total_seconds()
            assert 200 <= ttl_seconds <= 310
            logs = db.query(AuditLog).filter(AuditLog.actor_user_id == user_id).all()
            for log in logs:
                assert first_otp not in log.detail
        finally:
            db.close()

        # 3. Cooldown prevents immediate resend; after cooldown, resend invalidates previous OTP
        assert client.post("/api/v1/auth/forgot-password", json={"email": "otpuser@example.com"}).status_code == 429
        with rate_limiter._lock:
            rate_limiter._cooldowns.clear()

        resend = client.post("/api/v1/auth/forgot-password", json={"email": "otpuser@example.com"})
        assert resend.status_code == 200
        assert len(received_messages) == 2
        _, _, second_otp = _extract_body_and_otp(received_messages[1])

        assert (
            client.post("/api/v1/auth/verify-reset-otp", json={"email": "otpuser@example.com", "otp": first_otp})
            .status_code
            == 400
        )

        # 4. Expired OTP (> 5 minutes) is rejected
        db = SessionLocal()
        try:
            active_otp = (
                db.query(PasswordResetOtp)
                .filter(PasswordResetOtp.user_id == user_id, PasswordResetOtp.used.is_(False))
                .first()
            )
            assert active_otp is not None
            active_otp.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
            db.commit()
        finally:
            db.close()

        exp_res = client.post(
            "/api/v1/auth/verify-reset-otp",
            json={"email": "otpuser@example.com", "otp": second_otp},
        )
        assert exp_res.status_code == 400
        assert "expired" in exp_res.json()["detail"].lower()

        # 5. Fresh OTP rejects wrong codes (and locks after 5 failed attempts)
        with rate_limiter._lock:
            rate_limiter._cooldowns.clear()
        assert client.post("/api/v1/auth/forgot-password", json={"email": "otpuser@example.com"}).status_code == 200
        _, _, third_otp = _extract_body_and_otp(received_messages[2])
        wrong_otp = "000000" if third_otp != "000000" else "999999"
        for attempt in range(4):
            assert (
                client.post("/api/v1/auth/verify-reset-otp", json={"email": "otpuser@example.com", "otp": wrong_otp})
                .status_code
                == 400
            )
        assert (
            client.post("/api/v1/auth/verify-reset-otp", json={"email": "otpuser@example.com", "otp": wrong_otp})
            .status_code
            == 429
        )

        # 6. Fresh 4th OTP verifies cleanly, cannot be reused, and /reset-password cannot be bypassed
        with rate_limiter._lock:
            rate_limiter._cooldowns.clear()
            rate_limiter._buckets.clear()
        assert client.post("/api/v1/auth/forgot-password", json={"email": "otpuser@example.com"}).status_code == 200
        _, _, fourth_otp = _extract_body_and_otp(received_messages[3])

        # Direct API bypass without OTP verification fails
        assert (
            client.post(
                "/api/v1/auth/reset-password",
                json={
                    "reset_token": generate_opaque_token(),
                    "new_password": "Valid!Pass99",
                    "confirm_password": "Valid!Pass99",
                },
            ).status_code
            == 400
        )

        ver_ok = client.post(
            "/api/v1/auth/verify-reset-otp",
            json={"email": "otpuser@example.com", "otp": fourth_otp},
        )
        assert ver_ok.status_code == 200
        reset_tok = ver_ok.json()["reset_token"]

        # OTP cannot be verified a second time
        assert (
            client.post("/api/v1/auth/verify-reset-otp", json={"email": "otpuser@example.com", "otp": fourth_otp})
            .status_code
            == 400
        )

        # Weak password & confirmation mismatch rejected
        assert (
            client.post(
                "/api/v1/auth/reset-password",
                json={"reset_token": reset_tok, "new_password": "weak", "confirm_password": "weak"},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/v1/auth/reset-password",
                json={
                    "reset_token": reset_tok,
                    "new_password": "Valid!Pass99",
                    "confirm_password": "Mismatch!Pass99",
                },
            ).status_code
            == 422
        )

        # 7. Valid reset updates Argon2id password, invalidates token (single-use), revokes sessions
        reset_ok = client.post(
            "/api/v1/auth/reset-password",
            json={
                "reset_token": reset_tok,
                "new_password": "Valid!Pass99",
                "confirm_password": "Valid!Pass99",
            },
        )
        assert reset_ok.status_code == 200
        assert reset_ok.json()["status"] == "password_updated"

        # Single-use reset_token cannot be reused
        assert (
            client.post(
                "/api/v1/auth/reset-password",
                json={
                    "reset_token": reset_tok,
                    "new_password": "Another!Pass99",
                    "confirm_password": "Another!Pass99",
                },
            ).status_code
            == 400
        )

        # Old JWT access and refresh tokens rejected; old password rejected; new password logs in
        assert (
            client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {old_access}"}).status_code
            == 401
        )
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh}).status_code == 401
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"email": "otpuser@example.com", "password": "Initial!Password2026"},
            ).status_code
            == 401
        )
        login_ok = client.post(
            "/api/v1/auth/login",
            json={"email": "otpuser@example.com", "password": "Valid!Pass99"},
        )
        assert login_ok.status_code == 200
    finally:
        stop_event.set()
        srv_sock.close()
        smtp_thread.join(timeout=2)
        get_settings.cache_clear()


def test_database_url_normalization_supports_cloud_postgres_and_sqlite() -> None:
    from app.core.database import normalize_database_url

    assert normalize_database_url("sqlite:///./silent_vpn.db") == "sqlite:///./silent_vpn.db"
    assert (
        normalize_database_url("postgres://user:pass@host:5432/silent_vpn")
        == "postgresql+psycopg://user:pass@host:5432/silent_vpn"
    )
    assert (
        normalize_database_url("postgresql://user:pass@host:5432/silent_vpn")
        == "postgresql+psycopg://user:pass@host:5432/silent_vpn"
    )
    assert (
        normalize_database_url("postgresql+psycopg://user:pass@host:5432/silent_vpn")
        == "postgresql+psycopg://user:pass@host:5432/silent_vpn"
    )


def test_registration_validation_argon2id_duplicate_protection_and_login() -> None:
    # 1. Missing / whitespace full_name rejected
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "   ",
                "email": "valid1@example.com",
                "password": "StrongPass!2026",
                "confirm_password": "StrongPass!2026",
                "accepted_terms": True,
            },
        ).status_code
        == 422
    )

    # 2. Invalid email rejected
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Alice",
                "email": "bad-email",
                "password": "StrongPass!2026",
                "confirm_password": "StrongPass!2026",
                "accepted_terms": True,
            },
        ).status_code
        == 422
    )

    # 3. Short password (< 12 chars) rejected
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Alice",
                "email": "valid1@example.com",
                "password": "Short!23",
                "confirm_password": "Short!23",
                "accepted_terms": True,
            },
        ).status_code
        == 422
    )

    # 4. Mismatched password & confirm_password rejected
    mismatch = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Alice",
            "email": "valid1@example.com",
            "password": "StrongPass!2026",
            "confirm_password": "OtherPass!2026",
            "accepted_terms": True,
        },
    )
    assert mismatch.status_code == 422

    # 5. Unchecked accepted_terms rejected
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Alice",
                "email": "valid1@example.com",
                "password": "StrongPass!2026",
                "confirm_password": "StrongPass!2026",
                "accepted_terms": False,
            },
        ).status_code
        == 422
    )

    # 6. Valid registration persists Argon2id hash in DB and blocks case-variant duplicates
    ok = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Alice Cyber",
            "email": "Alice.Cyber@Example.COM",
            "password": "StrongPass!2026",
            "confirm_password": "StrongPass!2026",
            "accepted_terms": True,
        },
    )
    assert ok.status_code == 201
    assert ok.json()["user"]["email"] == "alice.cyber@example.com"

    db = SessionLocal()
    try:
        saved = db.query(User).filter(User.email == "alice.cyber@example.com").first()
        assert saved is not None
        assert saved.password_hash.startswith("$argon2id$")
    finally:
        db.close()

    dup = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Alice Duplicate",
            "email": "alice.cyber@example.com",
            "password": "StrongPass!2026",
            "confirm_password": "StrongPass!2026",
            "accepted_terms": True,
        },
    )
    assert dup.status_code == 409

    # 7. Newly registered user logs in cleanly
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "alice.cyber@example.com", "password": "StrongPass!2026"},
    )
    assert login.status_code == 200
    assert login.json()["user"]["full_name"] == "Alice Cyber"
