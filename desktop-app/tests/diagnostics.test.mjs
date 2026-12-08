import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { SilentDesktopEngine } = require('../electron/engine.cjs');
const {
  APP_COMPAT_TARGETS,
  checkIpv6State,
  runFullDiagnostics,
  sendStunBindingOnce,
  tcpConnectProbe,
} = require('../electron/diagnostics.cjs');

test('SING-BOX TUN config clamps MTU (1280..1480), configures dual-stack IPv6 leak block, and validates cleanly', () => {
  const engine = new SilentDesktopEngine();
  const cfgLow = engine._buildSingBoxTunConfig('malware', { mtu: 900, ipv6Mode: 'block_leak' });
  assert.equal(cfgLow.inbounds[0].mtu, 1280);
  assert.deepEqual(cfgLow.inbounds[0].address, ['172.19.0.1/30', 'fdfe:dcba:9876::1/126']);
  assert.equal(cfgLow.dns.strategy, 'ipv4_only');
  assert.ok(cfgLow.route.rules.some((r) => Array.isArray(r.ip_cidr) && r.ip_cidr.includes('::/0') && r.action === 'reject'));

  const cfgDual = engine._buildSingBoxTunConfig('standard', { mtu: 1400, ipv6Mode: 'dual' });
  assert.equal(cfgDual.inbounds[0].mtu, 1400);
  assert.equal(cfgDual.dns.strategy, 'prefer_ipv4');
  assert.ok(!cfgDual.route.rules.some((r) => r.action === 'reject'));

  const sb = path.join(os.homedir(), '.silentvpn', 'bin', process.platform === 'win32' ? 'sing-box.exe' : 'sing-box');
  if (fs.existsSync(sb)) {
    for (const cfg of [cfgLow, cfgDual]) {
      const tmp = path.join(os.tmpdir(), `svpn-diag-mtu-${Date.now()}-${Math.random()}.json`);
      try {
        fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
        execFileSync(sb, ['check', '-c', tmp], { stdio: 'pipe', windowsHide: true });
      } finally {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      }
    }
  }
});

test('APP_COMPAT_TARGETS includes required browsers, GitHub, messaging, conferencing, and gaming targets', () => {
  const ids = new Set(APP_COMPAT_TARGETS.map((t) => t.id));
  for (const requiredId of ['chrome', 'firefox', 'github', 'discord', 'steam', 'telegram', 'whatsapp', 'zoom', 'teams']) {
    assert.ok(ids.has(requiredId), `Missing app target: ${requiredId}`);
  }
  const discord = APP_COMPAT_TARGETS.find((t) => t.id === 'discord');
  assert.equal(discord.websocketUpgrade, true);
  assert.equal(discord.needsUdp, true);
});

test('sendStunBindingOnce parses RFC 5389 Binding Response with matching transaction ID', async () => {
  const srv = dgram.createSocket('udp4');
  await new Promise((resolve) => srv.bind(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  srv.on('message', (msg, rinfo) => {
    const resp = Buffer.alloc(20);
    resp.writeUInt16BE(0x0101, 0); // Binding Success Response
    resp.writeUInt16BE(0x0000, 2);
    resp.writeUInt32BE(0x2112a442, 4);
    msg.subarray(8, 20).copy(resp, 8);
    srv.send(resp, rinfo.port, rinfo.address);
  });

  try {
    const res = await sendStunBindingOnce('127.0.0.1', port, 1500);
    assert.equal(res.ok, true);
    assert.ok(res.latency_ms >= 0);

    // Closed port returns failure honestly
    const closedPort = port + 1;
    const fail = await sendStunBindingOnce('127.0.0.1', closedPort, 400);
    assert.equal(fail.ok, false);
  } finally {
    srv.close();
  }
});

test('tcpConnectProbe accurately detects open vs closed TCP endpoints', async () => {
  const server = http.createServer((_req, res) => res.end('ok'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const openPort = server.address().port;
  try {
    const ok = await tcpConnectProbe('127.0.0.1', openPort, 1000);
    assert.equal(ok.ok, true);
  } finally {
    server.close();
  }

  const closed = await tcpConnectProbe('127.0.0.1', openPort, 500);
  assert.equal(closed.ok, false);
});

test('checkIpv6State accurately reflects TUN shield vs unshielded state', () => {
  const shielded = checkIpv6State(true, true, 'block_leak');
  assert.equal(shielded.status, 'shielded');
  assert.equal(shielded.tunnel_ipv6_shield, true);

  const disconn = checkIpv6State(false, false, 'block_leak');
  assert.equal(disconn.tunnel_ipv6_shield, false);
});

test('runFullDiagnostics honestly flags PLANNED/offline VPN server as server_unavailable', async () => {
  const authSrv = http.createServer((req, res) => {
    if (req.url === '/api/v1/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ detail: 'Invalid or expired access token.' }));
  });
  await new Promise((resolve) => authSrv.listen(0, '127.0.0.1', resolve));
  const port = authSrv.address().port;

  try {
    const report = await runFullDiagnostics({
      apiBaseUrl: `http://127.0.0.1:${port}/api/v1`,
      accessToken: 'expired-token',
      engineStatus: { tunnel_state: 'disconnected', tun_active: false, mtu: 1280, ipv6_mode: 'block_leak' },
      serverEndpointHost: null,
      serverPort: 443,
      serverStatus: 'planned',
      serverId: 'in-bom-01',
    });
    assert.equal(report.checks.control_plane.status, 'auth_failure');
    assert.equal(report.checks.vpn_endpoint.status, 'server_unavailable');
    assert.ok(report.issues.some((i) => i.code === 'auth_failure'));
    assert.ok(report.applications.some((a) => a.id === 'online_games'));
    assert.equal(report.applications.length, 10);
  } finally {
    authSrv.close();
  }
});

test('runFullDiagnostics explains loopback self-test limitation when an app probe fails on local-dev-01', async () => {
  const closedPort = 65431;
  const report = await runFullDiagnostics({
    apiBaseUrl: 'http://127.0.0.1:65432/api/v1',
    accessToken: '',
    engineStatus: { tunnel_state: 'connected', tun_active: false, mtu: 1280, ipv6_mode: 'block_leak' },
    serverEndpointHost: '127.0.0.1',
    serverPort: closedPort,
    serverStatus: 'online',
    serverId: 'local-dev-01',
  });
  // Because no local proxy is listening on 10809, app probes report blocked_or_unreachable and loopback notice triggers cleanly
  assert.ok(report.issues.some((i) => i.code === 'local_self_test_exit'));
});
