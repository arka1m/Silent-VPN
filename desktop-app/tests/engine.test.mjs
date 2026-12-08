import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { SilentDesktopEngine } = require('../electron/engine.cjs');

test('log sanitization redacts JWT bearer tokens and credentials', () => {
  const engine = new SilentDesktopEngine();
  engine.log('Header Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig12345 failed');
  engine.log('Payload {"access_token":"secretAccess99","refresh_token":"secretRefresh88","password":"MyPass!1"}');
  engine.log('URL https://example.com?token=abc123def&other=ok');

  for (const line of engine.logs) {
    assert.ok(!line.includes('eyJhbGciOi'), `JWT leaked in log: ${line}`);
    assert.ok(!line.includes('secretAccess99'), `access_token leaked in log: ${line}`);
    assert.ok(!line.includes('secretRefresh88'), `refresh_token leaked in log: ${line}`);
    assert.ok(!line.includes('MyPass!1'), `password leaked in log: ${line}`);
    assert.ok(!line.includes('abc123def'), `query token leaked in log: ${line}`);
  }
});

test('sing-box TUN config routes DNS strictly via TCP through socks-out and passes binary check if installed', () => {
  const engine = new SilentDesktopEngine();
  for (const mode of ['standard', 'malware', 'adblock']) {
    const cfg = engine._buildSingBoxTunConfig(mode);
    const remoteDns = cfg.dns.servers.find((s) => s.tag === 'remote-dns');
    assert.ok(remoteDns, `Missing remote-dns for ${mode}`);
    assert.equal(remoteDns.type, 'tcp');
    assert.equal(remoteDns.detour, 'socks-out');
    assert.equal(cfg.route.final, 'socks-out');
  }

  const singboxPath = path.join(os.homedir(), '.silentvpn', 'bin', process.platform === 'win32' ? 'sing-box.exe' : 'sing-box');
  if (fs.existsSync(singboxPath)) {
    const tmpCfg = path.join(os.tmpdir(), `silentvpn-tun-schema-${Date.now()}.json`);
    try {
      fs.writeFileSync(tmpCfg, JSON.stringify(engine._buildSingBoxTunConfig('malware'), null, 2), 'utf8');
      execFileSync(singboxPath, ['check', '-c', tmpCfg], { stdio: 'pipe', windowsHide: true });
    } finally {
      if (fs.existsSync(tmpCfg)) fs.unlinkSync(tmpCfg);
    }
  }
});

test('verifyTunnelConnectivity fails closed when tunnel proxy cannot pass encrypted traffic', async () => {
  const engine = new SilentDesktopEngine();
  let calls = 0;
  engine._probeTunnelProxyOnce = async () => {
    calls += 1;
    throw new Error('ECONNREFUSED 127.0.0.1:10809');
  };

  await assert.rejects(
    () => engine.verifyTunnelConnectivity(2),
    /Fail-closed: encrypted tunnel did not pass traffic after 2 verification attempts/
  );
  // 2 attempts x (primary + fallback probe) = 4 probe calls
  assert.equal(calls, 4);
  assert.equal(engine.state, 'disconnected');
});

test('verifyTunnelConnectivity recovers on transient first-attempt error with bounded retry', async () => {
  const engine = new SilentDesktopEngine();
  let calls = 0;
  engine._probeTunnelProxyOnce = async () => {
    calls += 1;
    if (calls <= 2) {
      throw new Error('transient TLS handshake hiccup');
    }
    return { host: 'api.ipify.org', body: '203.0.113.42' };
  };

  const result = await engine.verifyTunnelConnectivity(3);
  assert.equal(result.host, 'api.ipify.org');
  assert.equal(result.body, '203.0.113.42');
  assert.equal(calls, 3);
});

test('disconnect clears active tunnel metadata cleanly', () => {
  const engine = new SilentDesktopEngine();
  engine.state = 'connected';
  engine.activeDeviceId = 99;
  engine.activeServerId = 'local-dev-01';
  engine.activeTransport = 'vless-reality';
  engine.endpoint = '127.0.0.1:19443';
  engine.assignedIp = '10.66.0.2/32';
  engine.connectedAt = Date.now() - 5000;

  const st = engine.disconnect();
  assert.equal(st.tunnel_state, 'disconnected');
  assert.equal(st.active_device_id, null);
  assert.equal(st.active_server_id, null);
  assert.equal(st.socks_proxy, null);
  assert.equal(st.http_proxy, null);
  assert.equal(st.uptime_seconds, 0);
});
