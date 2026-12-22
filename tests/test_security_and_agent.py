"""
SILENT VPN — Security Configuration, Node Agent & Desktop Client Verification Tests
"""

import base64
import re
import sys
from pathlib import Path
from unittest.mock import patch

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "vpn-server"))
sys.path.insert(0, str(ROOT_DIR / "desktop"))

import node_agent  # noqa: E402
import silent_vpn_cli  # noqa: E402
import silent_vpn_daemon  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def test_no_secrets_or_private_keys_exposed_in_frontend_source():
    frontend_src = ROOT_DIR / "frontend" / "src"
    forbidden_patterns = [
        re.compile(r"-----BEGIN .*PRIVATE KEY-----"),
        re.compile(r"NODE_AGENT_SHARED_SECRET"),
        re.compile(r"JWT_SECRET_KEY"),
        re.compile(r"POSTGRES_PASSWORD"),
    ]
    for path in frontend_src.rglob("*"):
        if path.is_file():
            content = path.read_text(encoding="utf-8")
            for pat in forbidden_patterns:
                assert not pat.search(content), f"Forbidden secret pattern {pat.pattern} found in {path}"


def test_env_example_uses_placeholder_secrets_only():
    env_example = (ROOT_DIR / ".env.example").read_text(encoding="utf-8")
    assert "JWT_SECRET_KEY=CHANGE_ME" in env_example
    assert "POSTGRES_PASSWORD=CHANGE_ME" in env_example
    assert "NODE_AGENT_SHARED_SECRET=CHANGE_ME" in env_example
    for key in ("SMTP_HOST=", "SMTP_PORT=", "SMTP_USERNAME=", "SMTP_PASSWORD=", "SMTP_FROM_EMAIL="):
        assert key in env_example
    assert "smtp.gmail.com" not in env_example.lower()
    assert "@gmail.com" not in env_example.lower()


def test_forgot_password_never_exposes_dev_reset_token_or_recovery_key():
    forgot_src = (ROOT_DIR / "frontend" / "src" / "pages" / "ForgotPasswordPage.tsx").read_text(encoding="utf-8")
    reset_src = (ROOT_DIR / "frontend" / "src" / "pages" / "ResetPasswordPage.tsx").read_text(encoding="utf-8")
    flow_src = (ROOT_DIR / "frontend" / "src" / "components" / "ForgotPasswordFlow.tsx").read_text(encoding="utf-8")
    api_client_src = (ROOT_DIR / "frontend" / "src" / "services" / "apiClient.ts").read_text(encoding="utf-8")
    for text in (forgot_src, reset_src, flow_src, api_client_src):
        assert "dev_reset_token" not in text
        assert "Recovery Token" not in text


def test_desktop_cli_generates_valid_32byte_curve25519_keypair():
    priv_b64, pub_b64 = silent_vpn_cli.generate_local_keypair()
    assert len(priv_b64) == 44 and priv_b64.endswith("=")
    assert len(pub_b64) == 44 and pub_b64.endswith("=")
    assert len(base64.b64decode(priv_b64)) == 32
    assert len(base64.b64decode(pub_b64)) == 32
    assert priv_b64 != pub_b64


def test_node_agent_parses_wg_dump_and_reconciles_peers():
    sample_dump = (
        "server_priv\tserver_pub\t51820\toff\n"
        "peerA_pub=\t(none)\t1.2.3.4:5555\t10.66.1.2/32\t1735689600\t1200\t3400\t25\n"
        "stale_peer=\t(none)\t5.6.7.8:9999\t10.66.1.99/32\t0\t0\t0\t25\n"
    )
    current_peers, metrics = node_agent.parse_wg_dump_output(sample_dump)
    assert current_peers == {
        "peerA_pub=": "10.66.1.2/32",
        "stale_peer=": "10.66.1.99/32",
    }
    assert len(metrics) == 2
    assert metrics[0]["rx_bytes"] == 1200
    assert metrics[0]["tx_bytes"] == 3400

    desired_peers = [
        {"public_key": "peerA_pub=", "assigned_ip": "10.66.1.2/32"},
        {"public_key": "peerB_new=", "assigned_ip": "10.66.1.3/32"},
    ]

    with patch.object(node_agent.subprocess, "run") as mock_run:
        node_agent.reconcile_wireguard_peers("wg0", desired_peers, current_peers)
        calls = [c.args[0] for c in mock_run.call_args_list]
        assert ["wg", "set", "wg0", "peer", "peerB_new=", "allowed-ips", "10.66.1.3/32"] in calls
        assert ["wg", "set", "wg0", "peer", "stale_peer=", "remove"] in calls
        assert len(calls) == 2


def test_node_agent_updates_xray_vless_reality_and_ss2022_clients():
    base_cfg = {
        "inbounds": [
            {"tag": "vless-reality-443", "settings": {"clients": []}},
            {"tag": "ss2022-in", "settings": {"clients": []}},
        ]
    }
    desired = [
        {
            "public_key": "peer1=",
            "assigned_ip": "10.66.1.2/32",
            "vless_uuid": "11111111-1111-1111-1111-111111111111",
            "ss_user_psk": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        }
    ]
    updated, changed = node_agent.build_xray_updated_config(base_cfg, desired)
    assert changed is True
    assert updated["inbounds"][0]["settings"]["clients"] == [
        {"id": "11111111-1111-1111-1111-111111111111", "flow": "xtls-rprx-vision"}
    ]
    assert updated["inbounds"][1]["settings"]["clients"] == [
        {"password": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}
    ]
    # Second pass with identical peers reports changed=False (avoids unnecessary xray restart)
    _, changed_again = node_agent.build_xray_updated_config(updated, desired)
    assert changed_again is False


def test_local_vpn_daemon_status_and_local_keygen(tmp_path, monkeypatch):
    monkeypatch.setattr(silent_vpn_daemon, "KEYS_DIR", tmp_path)
    local_client = TestClient(silent_vpn_daemon.app)

    status_res = local_client.get("/local/status")
    assert status_res.status_code == 200
    body = status_res.json()
    assert body["daemon_online"] is True
    assert body["tunnel_state"] == "disconnected"

    kg_res = local_client.post("/local/keygen")
    assert kg_res.status_code == 200
    kg = kg_res.json()
    assert len(kg["public_key"]) == 44
    assert kg["key_stored_locally"] is True
    assert "private_key" not in kg
    saved_files = list(tmp_path.glob("*.key"))
    assert len(saved_files) == 1
    assert len(saved_files[0].read_text(encoding="utf-8").strip()) == 44


def test_local_vpn_daemon_install_xray_extracts_zip(tmp_path, monkeypatch):
    import io
    import zipfile

    bin_dir = tmp_path / "bin"
    conf_dir = tmp_path / "configs"
    bin_dir.mkdir()
    conf_dir.mkdir()
    monkeypatch.setattr(silent_vpn_daemon, "BIN_DIR", bin_dir)
    monkeypatch.setattr(silent_vpn_daemon, "CONF_DIR", conf_dir)

    exe_name = "xray.exe" if silent_vpn_daemon.platform.system().lower().startswith("win") else "xray"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(exe_name, b"fake-binary-bytes")
    zip_bytes = buf.getvalue()

    class _FakeStreamResp:
        headers = {"content-length": str(len(zip_bytes))}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def raise_for_status(self):
            return None

        def iter_bytes(self, chunk_size=65536):
            yield zip_bytes

    class _FakeClient:
        def __init__(self, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def stream(self, _method, _url):
            return _FakeStreamResp()

    class _FakeProc:
        stdout = "Xray 25.0.0 (Xray, Penetrates Everything.)\n"

    monkeypatch.setattr(silent_vpn_daemon.httpx, "Client", _FakeClient)
    monkeypatch.setattr(silent_vpn_daemon.subprocess, "run", lambda *a, **kw: _FakeProc())
    monkeypatch.setitem(silent_vpn_daemon.engine_state.installer, "state", "idle")

    local_client = TestClient(silent_vpn_daemon.app)
    res = local_client.post("/local/install-xray")
    assert res.status_code == 200
    assert res.json()["status"] in ("started", "in_progress")

    # Wait briefly for daemon worker thread to extract mock zip
    import time

    for _ in range(30):
        st = local_client.get("/local/status").json()
        if st["installer"]["state"] == "ready":
            break
        time.sleep(0.05)

    assert (bin_dir / exe_name).is_file()
    final_status = local_client.get("/local/status").json()
    assert final_status["installer"]["state"] == "ready"
    assert final_status["installed_binaries"]["xray"] == str(bin_dir / exe_name)


def test_local_vpn_daemon_allows_github_pages_cors_and_private_network():
    local_client = TestClient(silent_vpn_daemon.app)
    preflight = local_client.options(
        "/local/status",
        headers={
            "Origin": "https://arka1m.github.io",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") in ("*", "https://arka1m.github.io")
    assert preflight.headers.get("access-control-allow-private-network") == "true"


def test_desktop_packaging_uses_least_privilege_and_release_signing_pipeline():
    import json

    pkg = json.loads((ROOT_DIR / "desktop-app" / "package.json").read_text(encoding="utf-8"))
    win_cfg = pkg["build"]["win"]
    assert win_cfg["requestedExecutionLevel"] == "asInvoker"
    assert win_cfg["signtoolOptions"]["signingHashAlgorithms"] == ["sha256"]
    assert win_cfg["signtoolOptions"]["rfc3161TimeStampServer"].startswith("http")
    targets = {t["target"] for t in win_cfg["target"]}
    assert {"nsis", "msi"}.issubset(targets)
    assert (ROOT_DIR / "desktop-app" / "build" / "icon.ico").is_file()
    assert (ROOT_DIR / "desktop-app" / "build" / "installer.nsh").is_file()
    assert (ROOT_DIR / "scripts" / "sign_windows.ps1").is_file()
    assert (ROOT_DIR / "scripts" / "verify_win_signature.ps1").is_file()
    assert (ROOT_DIR / "scripts" / "test_win_installer_lifecycle.ps1").is_file()

    wf_text = (ROOT_DIR / ".github" / "workflows" / "desktop-apps.yml").read_text(encoding="utf-8")
    assert "verify_win_signature.ps1" in wf_text
    assert "SHA256SUMS.txt" in wf_text
    assert "RequireSignature" in wf_text
    assert "AZURE_CODE_SIGNING_ACCOUNT" in wf_text
    assert "npx --prefix" not in wf_text
    assert "npm run typecheck" in wf_text
    assert "build-windows" in wf_text and "build-linux" in wf_text and "build-macos" in wf_text


def test_pages_workflow_gates_deployment_on_tests_and_secret_scan():
    pages_wf = (ROOT_DIR / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
    assert "test:" in pages_wf
    assert "needs: test" in pages_wf
    assert "needs: build" in pages_wf
    assert "pytest -v backend/tests/test_api.py tests/test_security_and_agent.py" in pages_wf
    assert "npm test" in pages_wf
    assert "git ls-files" in pages_wf


def test_render_blueprint_uses_safe_secret_placeholders():
    render_yaml = (ROOT_DIR / "render.yaml").read_text(encoding="utf-8")
    assert "healthCheckPath: /api/v1/health" in render_yaml
    assert "generateValue: true" in render_yaml
    assert "sync: false" in render_yaml
    assert "https://arka1m.github.io" in render_yaml
    assert "postgresql+psycopg://" not in render_yaml  # Provided via fromDatabase connectionString + normalized in database.py


