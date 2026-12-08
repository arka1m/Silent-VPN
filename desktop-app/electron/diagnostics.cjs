const crypto = require('node:crypto');
const dgram = require('node:dgram');
const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const tls = require('node:tls');
const { execFile } = require('node:child_process');

const APP_COMPAT_TARGETS = [
  {
    id: 'chrome',
    name: 'Chrome (HTTPS)',
    category: 'Browser',
    host: 'www.google.com',
    port: 443,
    path: '/generate_204',
    needsUdp: false,
  },
  {
    id: 'firefox',
    name: 'Firefox (HTTPS)',
    category: 'Browser',
    host: 'detectportal.firefox.com',
    port: 443,
    path: '/success.txt',
    needsUdp: false,
  },
  {
    id: 'github',
    name: 'GitHub (Web & API)',
    category: 'Developer',
    host: 'api.github.com',
    port: 443,
    path: '/',
    needsUdp: false,
  },
  {
    id: 'discord',
    name: 'Discord (Gateway WS)',
    category: 'Chat / Voice',
    host: 'gateway.discord.gg',
    port: 443,
    path: '/?v=10&encoding=json',
    websocketUpgrade: true,
    needsUdp: true,
  },
  {
    id: 'steam',
    name: 'Steam (Store / Auth)',
    category: 'Gaming',
    host: 'store.steampowered.com',
    port: 443,
    path: '/',
    needsUdp: true,
  },
  {
    id: 'telegram',
    name: 'Telegram (Web / TLS)',
    category: 'Chat',
    host: 'web.telegram.org',
    port: 443,
    path: '/',
    needsUdp: false,
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp (Web / TLS)',
    category: 'Chat / Voice',
    host: 'web.whatsapp.com',
    port: 443,
    path: '/',
    needsUdp: true,
  },
  {
    id: 'zoom',
    name: 'Zoom (Meetings TLS)',
    category: 'Meetings',
    host: 'zoom.us',
    port: 443,
    path: '/',
    needsUdp: true,
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    category: 'Meetings',
    host: 'teams.microsoft.com',
    port: 443,
    path: '/',
    needsUdp: true,
  },
];

function tcpConnectProbe(host, port, timeoutMs = 3500) {
  return new Promise((resolve) => {
    const started = Date.now();
    let settled = false;
    const finish = (ok, error = null) => {
      if (settled) return;
      settled = true;
      resolve({ ok, latency_ms: Date.now() - started, error });
    };
    const sock = net.createConnection({ host, port });
    sock.setTimeout(timeoutMs);
    sock.on('connect', () => {
      sock.destroy();
      finish(true);
    });
    sock.on('timeout', () => {
      sock.destroy();
      finish(false, 'TCP handshake timed out');
    });
    sock.on('error', (err) => {
      sock.destroy();
      finish(false, err?.code || err?.message || 'TCP connection error');
    });
  });
}

function checkCaptivePortal(timeoutMs = 3500) {
  return new Promise((resolve) => {
    const started = Date.now();
    const req = http.get(
      'http://connectivitycheck.gstatic.com/generate_204',
      { agent: false, timeout: timeoutMs, headers: { 'User-Agent': 'SILENT-VPN-Diag/1.0' } },
      (res) => {
        const latencyMs = Date.now() - started;
        let body = '';
        res.on('data', (chunk) => {
          if (body.length < 1024) body += chunk.toString('utf8');
        });
        res.on('end', () => {
          if (res.statusCode === 204) {
            resolve({
              status: 'clear',
              detected: false,
              latency_ms: latencyMs,
              detail: 'No captive portal detected (HTTP 204 received).',
            });
            return;
          }
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            resolve({
              status: 'captive_portal',
              detected: true,
              latency_ms: latencyMs,
              portal_url: res.headers.location,
              detail: `Captive portal redirect detected (${res.statusCode} -> ${res.headers.location}). Sign in via browser first.`,
            });
            return;
          }
          resolve({
            status: 'captive_portal',
            detected: true,
            latency_ms: latencyMs,
            detail: `Unexpected HTTP ${res.statusCode} intercept on connectivity probe; network login/captive portal may be active.`,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Captive portal check timed out'));
    });
    req.on('error', (err) => {
      resolve({
        status: 'unreachable',
        detected: false,
        latency_ms: Date.now() - started,
        detail: `Plain HTTP probe unreachable (${err?.code || err?.message || 'timeout'}).`,
      });
    });
  });
}

function sendStunBindingOnce(host, port = 19302, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const started = Date.now();
    const txId = crypto.randomBytes(12);
    const packet = Buffer.alloc(20);
    packet.writeUInt16BE(0x0001, 0); // Binding Request
    packet.writeUInt16BE(0x0000, 2); // Message length
    packet.writeUInt32BE(0x2112a442, 4); // Magic cookie RFC 5389
    txId.copy(packet, 8);

    const socket = dgram.createSocket('udp4');
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch {}
      resolve(result);
    };

    const timer = setTimeout(() => {
      done({
        ok: false,
        host,
        port,
        latency_ms: Date.now() - started,
        error: 'UDP STUN response timed out',
      });
    }, timeoutMs);

    socket.on('error', (err) => {
      done({
        ok: false,
        host,
        port,
        latency_ms: Date.now() - started,
        error: err?.code || err?.message || 'UDP socket error',
      });
    });

    socket.on('message', (msg) => {
      if (msg.length >= 20 && msg.readUInt16BE(0) === 0x0101 && msg.subarray(8, 20).equals(txId)) {
        done({
          ok: true,
          host,
          port,
          latency_ms: Date.now() - started,
          error: null,
        });
      }
    });

    socket.send(packet, port, host, (sendErr) => {
      if (sendErr) {
        done({
          ok: false,
          host,
          port,
          latency_ms: Date.now() - started,
          error: sendErr?.code || sendErr?.message || 'UDP send failed',
        });
      }
    });
  });
}

async function checkUdpAndStun(tunnelConnected = false) {
  // Always verify direct host UDP first to classify firewall vs tunnel behavior
  const directPrimary = await sendStunBindingOnce('stun.l.google.com', 19302, 2200);
  const direct = directPrimary.ok
    ? directPrimary
    : await sendStunBindingOnce('stun1.l.google.com', 19302, 2200);

  if (tunnelConnected) {
    const tunneledUdp = await sendSocks5UdpStunOnce('127.0.0.1', 10808, '74.125.250.129', 19302, 2800);
    if (tunneledUdp.ok) {
      return {
        status: 'ok',
        udp_supported: true,
        host_udp_supported: direct.ok,
        via: 'tunnel',
        server: '74.125.250.129:19302 (via SOCKS5 UDP)',
        latency_ms: tunneledUdp.latency_ms,
        detail: `Encrypted tunnel UDP forwarding verified (${tunneledUdp.latency_ms}ms) — Discord/Zoom/Teams voice & online game UDP active.`,
      };
    }
    return {
      status: 'udp_unavailable',
      udp_supported: false,
      host_udp_supported: direct.ok,
      via: 'tunnel',
      server: '74.125.250.129:19302 (via SOCKS5 UDP)',
      latency_ms: tunneledUdp.latency_ms,
      detail: `Tunnel UDP relay failed (${tunneledUdp.error})${direct.ok ? ' while host UDP works — exit node transport/firewall may block UDP' : ' and host UDP appears blocked by network policy'}.`,
    };
  }

  if (direct.ok) {
    return {
      status: 'ok',
      udp_supported: true,
      host_udp_supported: true,
      via: 'direct',
      server: `${direct.host}:${direct.port}`,
      latency_ms: direct.latency_ms,
      detail: `Host UDP STUN handshake succeeded (${direct.latency_ms}ms) — Discord/Zoom/Teams voice & online game UDP supported.`,
    };
  }
  return {
    status: 'udp_unavailable',
    udp_supported: false,
    host_udp_supported: false,
    via: 'direct',
    server: `${directPrimary.host}:${directPrimary.port}`,
    latency_ms: directPrimary.latency_ms,
    detail: `UDP STUN failed (${directPrimary.error}). Outbound UDP may be blocked by firewall/campus policy; TCP apps work, while real-time voice/games may require administrator authorization.`,
  };
}

function sendSocks5UdpStunOnce(proxyHost, proxyPort, dstIpv4, dstPort, timeoutMs = 2800) {
  return new Promise((resolve) => {
    const started = Date.now();
    const txId = crypto.randomBytes(12);
    const stunPkt = Buffer.alloc(20);
    stunPkt.writeUInt16BE(0x0001, 0);
    stunPkt.writeUInt16BE(0x0000, 2);
    stunPkt.writeUInt32BE(0x2112a442, 4);
    txId.copy(stunPkt, 8);

    const tcpSock = net.createConnection({ host: proxyHost, port: proxyPort });
    let udpSock = null;
    let settled = false;
    let stage = 'greeting';

    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { udpSock?.close(); } catch {}
      try { tcpSock.destroy(); } catch {}
      resolve(result);
    };

    const timer = setTimeout(() => {
      done({ ok: false, latency_ms: Date.now() - started, error: 'Tunnel SOCKS5 UDP STUN timed out' });
    }, timeoutMs);

    tcpSock.on('error', (err) => {
      done({ ok: false, latency_ms: Date.now() - started, error: err?.code || err?.message || 'SOCKS5 TCP error' });
    });

    tcpSock.on('connect', () => {
      tcpSock.write(Buffer.from([0x05, 0x01, 0x00]));
    });

    tcpSock.on('data', (chunk) => {
      if (stage === 'greeting') {
        if (chunk.length < 2 || chunk[0] !== 0x05 || chunk[1] !== 0x00) {
          return done({ ok: false, latency_ms: Date.now() - started, error: 'SOCKS5 auth negotiation failed' });
        }
        stage = 'associate';
        tcpSock.write(Buffer.from([0x05, 0x03, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        return;
      }

      if (stage === 'associate') {
        if (chunk.length < 10 || chunk[0] !== 0x05 || chunk[1] !== 0x00) {
          return done({ ok: false, latency_ms: Date.now() - started, error: `SOCKS5 UDP ASSOCIATE rejected (${chunk[1]})` });
        }
        stage = 'udp';
        const atyp = chunk[3];
        let bndHost = proxyHost;
        let bndPort = 0;
        if (atyp === 0x01 && chunk.length >= 10) {
          const rawIp = `${chunk[4]}.${chunk[5]}.${chunk[6]}.${chunk[7]}`;
          bndHost = rawIp === '0.0.0.0' ? proxyHost : rawIp;
          bndPort = chunk.readUInt16BE(8);
        } else if (atyp === 0x04 && chunk.length >= 22) {
          bndPort = chunk.readUInt16BE(20);
        } else {
          return done({ ok: false, latency_ms: Date.now() - started, error: 'Unsupported SOCKS5 BND ATYP' });
        }

        const octets = dstIpv4.split('.').map((n) => parseInt(n, 10) & 0xff);
        const header = Buffer.from([
          0x00, 0x00, 0x00, 0x01,
          octets[0], octets[1], octets[2], octets[3],
          (dstPort >> 8) & 0xff, dstPort & 0xff,
        ]);
        const framed = Buffer.concat([header, stunPkt]);

        udpSock = dgram.createSocket('udp4');
        udpSock.on('error', (err) => {
          done({ ok: false, latency_ms: Date.now() - started, error: err?.code || err?.message });
        });
        udpSock.on('message', (msg) => {
          // Minimum SOCKS5 IPv4 UDP header (10 bytes) + 20 byte STUN header
          if (msg.length >= 30 && msg[3] === 0x01) {
            const payload = msg.subarray(10);
            if (payload.readUInt16BE(0) === 0x0101 && payload.subarray(8, 20).equals(txId)) {
              done({ ok: true, latency_ms: Date.now() - started, error: null });
            }
          }
        });
        udpSock.send(framed, bndPort, bndHost, (sendErr) => {
          if (sendErr) {
            done({ ok: false, latency_ms: Date.now() - started, error: sendErr?.code || sendErr?.message });
          }
        });
      }
    });
  });
}

function runPingOnce(args, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const cmd = process.platform === 'win32' ? 'ping.exe' : 'ping';
    execFile(cmd, args, { windowsHide: true, timeout: timeoutMs }, (err, stdout, stderr) => {
      const output = `${stdout || ''}\n${stderr || ''}`;
      resolve({ ok: !err, output });
    });
  });
}

async function checkMtuAndPacketLoss(tcpBaselineOk) {
  if (process.platform !== 'win32') {
    const pingUnix = await runPingOnce(['-c', '3', '-W', '2', '1.1.1.1'], 5500);
    return {
      status: pingUnix.ok ? 'ok' : tcpBaselineOk ? 'icmp_blocked' : 'packet_loss',
      recommended_mtu: 1280,
      packet_loss_percent: pingUnix.ok ? 0 : null,
      avg_rtt_ms: null,
      detail: pingUnix.ok
        ? 'ICMP echo path healthy; MTU 1280 configured for campus compatibility.'
        : 'ICMP ping did not respond; keeping conservative MTU 1280.',
    };
  }

  // Probe 1280 IP MTU (1252 ICMP payload + 28 IP/ICMP headers) with Don't Fragment (-f)
  const smallPing = await runPingOnce(['-n', '3', '-f', '-l', '1252', '-w', '1500', '1.1.1.1'], 6000);
  const lossMatch = smallPing.output.match(/\((\d+)%\s+loss\)/i);
  const rttMatch = smallPing.output.match(/Average\s*=\s*(\d+)\s*ms/i);
  const lossPct = lossMatch ? parseInt(lossMatch[1], 10) : null;
  const avgRtt = rttMatch ? parseInt(rttMatch[1], 10) : null;

  if (lossPct === 100 || !smallPing.ok) {
    if (tcpBaselineOk) {
      return {
        status: 'icmp_blocked',
        recommended_mtu: 1280,
        packet_loss_percent: null,
        avg_rtt_ms: null,
        detail: 'ICMP ping appears filtered by network firewall while HTTPS TCP works; conservative TUN MTU 1280 selected.',
      };
    }
    return {
      status: 'packet_loss',
      recommended_mtu: 1280,
      packet_loss_percent: lossPct ?? 100,
      avg_rtt_ms: avgRtt,
      detail: 'ICMP path probe experienced 100% loss and TCP baseline failed — check Wi-Fi link or captive portal.',
    };
  }

  // Test standard 1500 MTU (1472 payload + 28 header) to detect reduced campus/tunnel MTU
  const bigPing = await runPingOnce(['-n', '1', '-f', '-l', '1472', '-w', '1500', '1.1.1.1'], 3500);
  const fragmented = /needs to be fragmented/i.test(bigPing.output) || !bigPing.ok;
  if (fragmented) {
    return {
      status: 'mtu_clamped',
      recommended_mtu: 1280,
      packet_loss_percent: lossPct ?? 0,
      avg_rtt_ms: avgRtt,
      detail: `Path MTU < 1500 detected (DF fragmentation at 1472B, avg ${avgRtt ?? '?'}ms, loss ${lossPct ?? 0}%). Recommended SilentVPN MTU: 1280.`,
    };
  }

  if ((lossPct ?? 0) > 0) {
    return {
      status: 'packet_loss',
      recommended_mtu: 1280,
      packet_loss_percent: lossPct,
      avg_rtt_ms: avgRtt,
      detail: `Measured ${lossPct}% packet loss (avg RTT ${avgRtt ?? '?'}ms). MTU 1280 enabled to reduce retransmission impact.`,
    };
  }

  return {
    status: 'ok',
    recommended_mtu: 1360,
    packet_loss_percent: 0,
    avg_rtt_ms: avgRtt,
    detail: `Path MTU >= 1500 clean (avg RTT ${avgRtt ?? '?'}ms, 0% packet loss).`,
  };
}

async function checkDnsHealth(tunnelConnected, tunActive) {
  const started = Date.now();
  try {
    const [a, b] = await Promise.all([
      dns.lookup('discord.com', { all: true }),
      dns.lookup('github.com', { all: true }),
    ]);
    return {
      status: 'ok',
      latency_ms: Date.now() - started,
      resolved_samples: {
        'discord.com': a.slice(0, 2).map((x) => x.address),
        'github.com': b.slice(0, 2).map((x) => x.address),
      },
      resolver_mode: tunActive
        ? 'Encrypted TCP DNS inside SilentVPN TUN'
        : tunnelConnected
          ? 'Proxy Remote DNS (browsers) / OS DNS (non-proxy apps)'
          : 'OS Local DNS Resolver',
      detail: `Resolved public domains cleanly in ${Date.now() - started}ms.`,
    };
  } catch (err) {
    return {
      status: 'dns_failure',
      latency_ms: Date.now() - started,
      resolved_samples: {},
      resolver_mode: 'Unresolved',
      detail: `DNS resolution failed (${err?.code || err?.message || 'timeout'}). Check DNS settings or captive portal sign-in.`,
    };
  }
}

function checkIpv6State(tunnelConnected, tunActive, ipv6Mode) {
  const ifaces = os.networkInterfaces();
  const globalIpv6Addrs = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    for (const entry of entries || []) {
      if (
        entry.family === 'IPv6' &&
        !entry.internal &&
        !/^fe80:/i.test(entry.address) &&
        !/^fd/i.test(entry.address)
      ) {
        globalIpv6Addrs.push({ iface: name, address: entry.address });
      }
    }
  }

  const protectedByTun = tunnelConnected && tunActive && ipv6Mode !== 'dual';
  return {
    status: protectedByTun ? 'shielded' : globalIpv6Addrs.length > 0 ? 'dual_stack' : 'ipv4_only',
    host_global_ipv6_count: globalIpv6Addrs.length,
    tunnel_ipv6_shield: protectedByTun,
    detail: protectedByTun
      ? 'IPv6 anti-leak shield active in SilentVPN TUN (host dual-stack leaks rejected).'
      : globalIpv6Addrs.length > 0
        ? `Host adapter has ${globalIpv6Addrs.length} public IPv6 address(es); enable Wi-Fi TUN Adapter to prevent dual-stack IPv6 leaks.`
        : 'Host adapter is IPv4-only (no public IPv6 interface detected).',
  };
}

function fetchHttpStatus(urlStr, accessToken, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const started = Date.now();
    const client = urlStr.startsWith('https:') ? https : http;
    const headers = { Accept: 'application/json', Connection: 'close' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const req = client.get(urlStr, { agent: false, timeout: timeoutMs, headers }, (res) => {
      let body = '';
      res.on('data', (c) => {
        if (body.length < 1024) body += c.toString('utf8');
      });
      res.on('end', () => {
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          latency_ms: Date.now() - started,
          error: res.statusCode >= 400 ? `HTTP ${res.statusCode}` : null,
        });
      });
    });
    req.on('timeout', () => req.destroy(new Error('HTTP request timed out')));
    req.on('error', (err) => {
      resolve({
        ok: false,
        status: 0,
        latency_ms: Date.now() - started,
        error: err?.code || err?.message || 'Connection failed',
      });
    });
  });
}

function probeTlsAppTarget(target, useLocalProxy, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const started = Date.now();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({
        id: target.id,
        name: target.name,
        category: target.category,
        via: useLocalProxy ? 'tunnel' : 'direct',
        latency_ms: Date.now() - started,
        ...result,
      });
    };

    const runHttpOverTlsSocket = (tlsSocket) => {
      tlsSocket.setTimeout(timeoutMs);
      tlsSocket.on('timeout', () => {
        tlsSocket.destroy();
        finish({ status: 'blocked_or_unreachable', root_cause: 'third_party_or_timeout', detail: 'TLS read timed out' });
      });
      tlsSocket.on('error', (err) => {
        finish({
          status: 'blocked_or_unreachable',
          root_cause: /ENOTFOUND|EAI_AGAIN/i.test(String(err?.code)) ? 'dns_failure' : 'policy_or_firewall',
          detail: `TLS error: ${err?.code || err?.message || 'handshake failed'}`,
        });
      });

      const headers = target.websocketUpgrade
        ? {
            Host: target.host,
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Version': '13',
            'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
            'User-Agent': 'SILENT-VPN-Diag/1.0',
          }
        : {
            Host: target.host,
            Connection: 'close',
            'User-Agent': 'SILENT-VPN-Diag/1.0',
          };

      const req = https.request(
        {
          hostname: target.host,
          port: target.port,
          path: target.path,
          method: target.websocketUpgrade ? 'GET' : 'HEAD',
          headers,
          timeout: timeoutMs,
          createConnection: () => tlsSocket,
        },
        (res) => {
          res.resume();
          const code = res.statusCode || 0;
          if (code === 101 || (code >= 200 && code < 500)) {
            finish({
              status: 'ok',
              root_cause: 'ok',
              detail: `${target.websocketUpgrade ? 'WSS/HTTPS' : 'HTTPS'} reachable (HTTP ${code}, ${Date.now() - started}ms).`,
            });
          } else {
            finish({
              status: 'degraded',
              root_cause: 'third_party_or_timeout',
              detail: `Upstream returned HTTP ${code}.`,
            });
          }
        }
      );
      req.on('upgrade', (_res, sock) => {
        sock.destroy();
        finish({
          status: 'ok',
          root_cause: 'ok',
          detail: `WebSocket upgrade succeeded (HTTP 101, ${Date.now() - started}ms).`,
        });
      });
      req.on('timeout', () => {
        req.destroy(new Error('HTTPS probe timeout'));
      });
      req.on('error', (err) => {
        finish({
          status: 'blocked_or_unreachable',
          root_cause: /ENOTFOUND|EAI_AGAIN/i.test(String(err?.code)) ? 'dns_failure' : 'policy_or_firewall',
          detail: `HTTPS error: ${err?.code || err?.message}`,
        });
      });
      req.end();
    };

    if (useLocalProxy) {
      const proxyReq = http.request({
        host: '127.0.0.1',
        port: 10809,
        method: 'CONNECT',
        path: `${target.host}:${target.port}`,
        timeout: timeoutMs,
      });
      proxyReq.on('timeout', () => proxyReq.destroy(new Error('Proxy tunnel CONNECT timed out')));
      proxyReq.on('error', (err) => {
        finish({
          status: 'blocked_or_unreachable',
          root_cause: 'tunnel_disconnected',
          detail: `Local VPN proxy unavailable: ${err?.code || err?.message}`,
        });
      });
      proxyReq.on('connect', (res, sock) => {
        if (res.statusCode !== 200) {
          sock.destroy();
          return finish({
            status: 'blocked_or_unreachable',
            root_cause: 'policy_or_firewall',
            detail: `Tunnel CONNECT failed with HTTP ${res.statusCode}`,
          });
        }
        const tlsSock = tls.connect({ socket: sock, servername: target.host, timeout: timeoutMs });
        runHttpOverTlsSocket(tlsSock);
      });
      proxyReq.end();
    } else {
      const tlsSock = tls.connect({ host: target.host, port: target.port, servername: target.host, timeout: timeoutMs });
      runHttpOverTlsSocket(tlsSock);
    }
  });
}

async function runFullDiagnostics({
  apiBaseUrl,
  accessToken,
  engineStatus,
  serverEndpointHost,
  serverPort,
  serverStatus,
  serverId,
} = {}) {
  const tunnelConnected = engineStatus?.tunnel_state === 'connected';
  const tunActive = Boolean(engineStatus?.tun_active);
  // Route app compatibility probes through local Xray proxy whenever connected (both TUN and Proxy mode)
  // because SILENT VPN itself stays exempt from sing-box TUN routing to avoid control-plane loops.
  const useProxyForApps = Boolean(tunnelConnected);
  const ipv6Mode = engineStatus?.ipv6_mode || 'block_leak';

  const [captivePortal, dnsHealth, udpHealth, tcpBaseline, cpHealth, authCheck] = await Promise.all([
    checkCaptivePortal(3500),
    checkDnsHealth(tunnelConnected, tunActive),
    checkUdpAndStun(tunnelConnected),
    tcpConnectProbe('1.1.1.1', 443, 3500),
    apiBaseUrl
      ? fetchHttpStatus(`${apiBaseUrl.replace(/\/$/, '')}/health`, null, 4000)
      : Promise.resolve({ ok: false, status: 0, latency_ms: 0, error: 'No API URL configured' }),
    apiBaseUrl && accessToken
      ? fetchHttpStatus(`${apiBaseUrl.replace(/\/$/, '')}/users/me`, accessToken, 4000)
      : Promise.resolve(null),
  ]);

  const [mtuHealth, vpnPortProbe] = await Promise.all([
    checkMtuAndPacketLoss(tcpBaseline.ok),
    serverStatus === 'online' && serverEndpointHost && serverPort
      ? tcpConnectProbe(serverEndpointHost, Number(serverPort), 3500)
      : Promise.resolve(null),
  ]);

  const ipv4Ipv6 = checkIpv6State(tunnelConnected, tunActive, ipv6Mode);

  // Classify VPN Endpoint / Server Availability / Institutional Policy cleanly
  let vpnEndpointCheck;
  if (serverStatus && serverStatus !== 'online') {
    vpnEndpointCheck = {
      status: 'server_unavailable',
      detail: `Selected node (${serverId || 'server'}) is currently ${String(serverStatus).toUpperCase()} — no active exit server is listening.`,
    };
  } else if (!serverEndpointHost || !serverPort) {
    vpnEndpointCheck = {
      status: 'server_unavailable',
      detail: 'No target server endpoint selected or online.',
    };
  } else if (vpnPortProbe?.ok) {
    vpnEndpointCheck = {
      status: 'ok',
      latency_ms: vpnPortProbe.latency_ms,
      detail: `Target VPN endpoint ${serverEndpointHost}:${serverPort} accepted TCP handshake in ${vpnPortProbe.latency_ms}ms.`,
    };
  } else if (tcpBaseline.ok && !captivePortal.detected) {
    vpnEndpointCheck = {
      status: 'policy_blocked',
      detail: `Standard HTTPS (1.1.1.1:443) works, while VPN endpoint ${serverEndpointHost}:${serverPort} failed (${vpnPortProbe?.error}). Institutional firewall or network policy may restrict VPN traffic — contact your network administrator for authorization.`,
    };
  } else {
    vpnEndpointCheck = {
      status: 'tcp_failure',
      detail: `TCP reachability to ${serverEndpointHost}:${serverPort} failed (${vpnPortProbe?.error}).`,
    };
  }

  let controlPlaneCheck;
  if (!cpHealth.ok) {
    controlPlaneCheck = {
      status: 'server_unavailable',
      detail: `Control Plane unreachable (${cpHealth.error || 'offline'}). Start backend service or verify API URL.`,
    };
  } else if (authCheck && (authCheck.status === 401 || authCheck.status === 403)) {
    controlPlaneCheck = {
      status: 'auth_failure',
      detail: `Control Plane online, but access token was rejected (HTTP ${authCheck.status}). Auto-refresh or sign in again.`,
    };
  } else {
    controlPlaneCheck = {
      status: 'ok',
      latency_ms: cpHealth.latency_ms,
      detail: `Control Plane & session auth healthy (${cpHealth.latency_ms}ms).`,
    };
  }

  // Probe legitimate application targets cleanly (never fake success)
  const rawApps = await Promise.all(
    APP_COMPAT_TARGETS.map((target) => probeTlsAppTarget(target, useProxyForApps, 4500))
  );

  const applications = rawApps.map((appRes, idx) => {
    const target = APP_COMPAT_TARGETS[idx];
    const viaLabel = tunActive ? 'tun' : appRes.via;
    if (captivePortal.detected) {
      return {
        ...appRes,
        via: viaLabel,
        status: 'blocked_or_unreachable',
        root_cause: 'captive_portal',
        detail: 'Captive portal login required before app traffic can pass.',
      };
    }
    if (appRes.status === 'ok' && target.needsUdp && !udpHealth.udp_supported) {
      return {
        ...appRes,
        via: viaLabel,
        status: 'degraded',
        root_cause: 'udp_unavailable',
        detail: `Signaling/HTTPS OK (${appRes.latency_ms}ms), but UDP STUN unavailable — voice/video calls or real-time media may degrade unless UDP is permitted by the network administrator.`,
      };
    }
    return { ...appRes, via: viaLabel };
  });

  // Add explicit Online Games combined check
  applications.push({
    id: 'online_games',
    name: 'Online Games (UDP / NAT)',
    category: 'Gaming',
    via: tunActive ? 'tun' : useProxyForApps ? 'tunnel' : 'direct',
    latency_ms: udpHealth.latency_ms,
    status: captivePortal.detected
      ? 'blocked_or_unreachable'
      : udpHealth.udp_supported && tcpBaseline.ok
        ? 'ok'
        : 'blocked_or_unreachable',
    root_cause: captivePortal.detected
      ? 'captive_portal'
      : udpHealth.udp_supported
        ? 'ok'
        : 'udp_unavailable',
    detail: udpHealth.udp_supported
      ? `STUN UDP & HTTPS gaming ports reachable (${udpHealth.latency_ms}ms).`
      : 'UDP STUN blocked/timed out — online multiplayer and P2P voice require UDP access from the network administrator.',
  });

  const issues = [];
  if (captivePortal.detected) {
    issues.push({
      code: 'captive_portal',
      severity: 'blocker',
      title: 'Captive Portal Authentication Required',
      detail: captivePortal.detail,
    });
  }
  if (dnsHealth.status !== 'ok') {
    issues.push({
      code: 'dns_failure',
      severity: 'blocker',
      title: 'DNS Resolution Failure',
      detail: dnsHealth.detail,
    });
  }
  if (controlPlaneCheck.status === 'auth_failure') {
    issues.push({
      code: 'auth_failure',
      severity: 'blocker',
      title: 'Authentication Token Rejected',
      detail: controlPlaneCheck.detail,
    });
  } else if (controlPlaneCheck.status === 'server_unavailable') {
    issues.push({
      code: 'control_plane_unavailable',
      severity: 'warning',
      title: 'Control Plane Unreachable',
      detail: controlPlaneCheck.detail,
    });
  }
  const isLoopbackNode = /^(127\.0\.0\.1|localhost|::1)$/i.test(String(serverEndpointHost || '').trim());
  if (isLoopbackNode && applications.some((a) => a.status !== 'ok')) {
    issues.push({
      code: 'local_self_test_exit',
      severity: 'warning',
      title: 'Localhost Self-Test Node Uses Current Wi-Fi Egress',
      detail: `Node ${serverId || 'local-dev-01'} exits on this same PC (${serverEndpointHost}). Apps blocked or reset by your campus firewall (such as ${applications.filter((a) => a.status !== 'ok').map((a) => a.name).join(', ')}) cannot reach external services without a remote authorized VPN server or network administrator permission.`,
    });
  }
  if (vpnEndpointCheck.status === 'policy_blocked') {
    issues.push({
      code: 'policy_blocked',
      severity: 'blocker',
      title: 'VPN Endpoint Possibly Restricted by Network Policy',
      detail: vpnEndpointCheck.detail,
    });
  } else if (vpnEndpointCheck.status !== 'ok') {
    issues.push({
      code: vpnEndpointCheck.status,
      severity: vpnEndpointCheck.status === 'server_unavailable' ? 'warning' : 'blocker',
      title: vpnEndpointCheck.status === 'server_unavailable' ? 'VPN Server Unavailable / Planned' : 'VPN TCP Connection Failure',
      detail: vpnEndpointCheck.detail,
    });
  }
  if (!udpHealth.udp_supported) {
    issues.push({
      code: 'udp_unavailable',
      severity: 'warning',
      title: 'Outbound UDP Restricted',
      detail: `${udpHealth.detail} Contact your network administrator if real-time voice or gaming UDP is required.`,
    });
  }
  if (mtuHealth.status === 'mtu_clamped' || mtuHealth.status === 'packet_loss') {
    issues.push({
      code: 'mtu_issue',
      severity: 'warning',
      title: mtuHealth.status === 'mtu_clamped' ? 'Reduced Path MTU Detected' : 'Packet Loss Detected',
      detail: mtuHealth.detail,
    });
  }
  if (ipv4Ipv6.host_global_ipv6_count > 0 && !ipv4Ipv6.tunnel_ipv6_shield) {
    issues.push({
      code: 'ipv6_leak_risk',
      severity: 'warning',
      title: 'Dual-Stack IPv6 Leak Risk Outside TUN',
      detail: ipv4Ipv6.detail,
    });
  }

  return {
    timestamp: new Date().toISOString(),
    tunnel_context: {
      tunnel_state: engineStatus?.tunnel_state || 'disconnected',
      mode: tunActive ? 'tun' : useProxyForApps ? 'proxy' : 'direct',
      mtu: engineStatus?.mtu || 1280,
      ipv6_mode: ipv6Mode,
    },
    issues,
    checks: {
      captive_portal: captivePortal,
      dns: dnsHealth,
      control_plane: controlPlaneCheck,
      vpn_endpoint: vpnEndpointCheck,
      tcp_baseline: tcpBaseline,
      udp: udpHealth,
      mtu: mtuHealth,
      ipv4_ipv6: ipv4Ipv6,
    },
    applications,
  };
}

module.exports = {
  APP_COMPAT_TARGETS,
  checkCaptivePortal,
  checkDnsHealth,
  checkUdpAndStun,
  checkMtuAndPacketLoss,
  checkIpv6State,
  probeTlsAppTarget,
  runFullDiagnostics,
  sendStunBindingOnce,
  sendSocks5UdpStunOnce,
  tcpConnectProbe,
};
