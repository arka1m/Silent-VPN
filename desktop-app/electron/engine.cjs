const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { spawn, execFileSync } = require('node:child_process');
const AdmZip = require('adm-zip');

const HOME_DIR = path.join(os.homedir(), '.silentvpn');
const KEYS_DIR = path.join(HOME_DIR, 'keys');
const BIN_DIR = path.join(HOME_DIR, 'bin');
const CONF_DIR = path.join(HOME_DIR, 'configs');
const LOGS_DIR = path.join(HOME_DIR, 'logs');
for (const dir of [HOME_DIR, KEYS_DIR, BIN_DIR, CONF_DIR, LOGS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function keyFileForPub(publicKey) {
  const digest = crypto.createHash('sha256').update(publicKey.trim()).digest('hex').slice(0, 24);
  return path.join(KEYS_DIR, `${digest}.key`);
}

function findExecutable(name) {
  const isWin = process.platform === 'win32';
  const exe = isWin ? `${name}.exe` : name;
  const localBin = path.join(BIN_DIR, exe);
  if (fs.existsSync(localBin)) return localBin;
  const pathEnv = (process.env.PATH || '').split(path.delimiter);
  for (const dir of pathEnv) {
    if (!dir) continue;
    const candidate = path.join(dir, exe);
    if (fs.existsSync(candidate)) return candidate;
  }
  if (isWin && name === 'wireguard') {
    const pf = 'C:\\Program Files\\WireGuard\\wireguard.exe';
    if (fs.existsSync(pf)) return pf;
  }
  return null;
}

function hasWintunDll() {
  if (process.platform !== 'win32') return true;
  return fs.existsSync(path.join(BIN_DIR, 'wintun.dll'));
}

function isElevated() {
  try {
    if (process.platform === 'win32') {
      execFileSync('net.exe', ['session'], { stdio: 'ignore', windowsHide: true });
      return true;
    }
    return typeof process.getuid === 'function' && process.getuid() === 0;
  } catch {
    return false;
  }
}

function inspectWindowsInterfaces() {
  if (process.platform !== 'win32') {
    return { silentConnected: false, conflictingVpns: [] };
  }
  try {
    const out = execFileSync('netsh', ['interface', 'show', 'interface'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    let silentConnected = false;
    const conflictingVpns = [];
    for (const rawLine of out.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('Admin State') || line.startsWith('---')) continue;
      // Columns: Admin State | State | Type | Interface Name
      const m = line.match(/^(Enabled|Disabled)\s+(Connected|Disconnected)\s+\S+\s+(.+)$/i);
      if (!m) continue;
      const connected = m[2].toLowerCase() === 'connected';
      const iface = m[3].trim();
      if (!connected) continue;
      if (iface.toLowerCase() === 'silentvpn') {
        silentConnected = true;
      } else if (/amnezia|proton|nord|wireguard|openvpn|mullvad|windscribe|tailscale|clash|sing-box|nekoray/i.test(iface)) {
        conflictingVpns.push(iface);
      }
    }
    return { silentConnected, conflictingVpns };
  } catch {
    return { silentConnected: false, conflictingVpns: [] };
  }
}

function downloadFileWithProgress(srcUrl, dest, onBytes, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error('Too many redirects'));
    const client = srcUrl.startsWith('https:') ? https : http;
    const req = client.get(
      srcUrl,
      { headers: { 'User-Agent': 'SILENT-VPN-Desktop/1.2' }, timeout: 25000 },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, srcUrl).toString();
          return resolve(downloadFileWithProgress(nextUrl, dest, onBytes, redirects + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} downloading ${path.basename(dest)}`));
        }
        const total = parseInt(res.headers['content-length'] || '0', 10);
        let received = 0;
        const file = fs.createWriteStream(dest);
        res.on('data', (chunk) => {
          received += chunk.length;
          onBytes?.(received, total);
        });
        res.pipe(file);
        file.on('finish', () => file.close(resolve));
        file.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Download timed out'));
    });
    req.on('error', reject);
  });
}

function fetchJson(srcUrl) {
  return new Promise((resolve, reject) => {
    https
      .get(srcUrl, { headers: { 'User-Agent': 'SILENT-VPN-Desktop/1.2' }, timeout: 12000 }, (res) => {
        let data = '';
        res.on('data', (d) => (data += d));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

function sanitizeLogMessage(raw) {
  let msg = String(raw || '');
  msg = msg.replace(/(Bearer\s+)[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+/gi, '$1[REDACTED]');
  msg = msg.replace(/("(?:password|refresh_token|access_token|secret|psk)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2');
  msg = msg.replace(/((?:token|password|secret|psk)=)[^\s&]+/gi, '$1[REDACTED]');
  return msg;
}

class SilentDesktopEngine {
  constructor() {
    this.proc = null;
    this.tunProc = null;
    this.state = 'disconnected';
    this.activeDeviceId = null;
    this.activeServerId = null;
    this.activeTransport = null;
    this.endpoint = null;
    this.assignedIp = null;
    this.connectedAt = null;
    this.systemProxyEnabled = false;
    this.tunActive = false;
    this.activeMtu = 1280;
    this.activeIpv6Mode = 'block_leak';
    this.savedWinProxy = null;
    this.installer = { state: 'idle', percent: 0, message: '' };
    this.tunInstaller = { state: 'idle', percent: 0, message: '' };
    this.lastError = null;
    this.logs = [];
    this._statusListeners = new Set();
    this._intentionalStop = false;
  }

  onStatusChange(listener) {
    if (typeof listener !== 'function') return () => {};
    this._statusListeners.add(listener);
    return () => this._statusListeners.delete(listener);
  }

  _emitStatus(reason = 'update') {
    const snapshot = this.getStatus();
    for (const cb of this._statusListeners) {
      try {
        cb(snapshot, reason);
      } catch {}
    }
  }

  recoverOrphanedWinProxy() {
    if (process.platform !== 'win32' || this.state === 'connected') return;
    try {
      const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
      const outEn = execFileSync('reg.exe', ['query', key, '/v', 'ProxyEnable'], { encoding: 'utf8', windowsHide: true });
      const outSrv = execFileSync('reg.exe', ['query', key, '/v', 'ProxyServer'], { encoding: 'utf8', windowsHide: true });
      const enabled = /ProxyEnable\s+REG_DWORD\s+0x1\b/i.test(outEn);
      const isOurs = /ProxyServer\s+REG_SZ\s+127\.0\.0\.1:10809\b/i.test(outSrv);
      if (!enabled || !isOurs) return;
      const probe = net.createConnection({ host: '127.0.0.1', port: 10809 });
      probe.setTimeout(600);
      probe.on('connect', () => probe.destroy());
      probe.on('error', () => {
        try {
          execFileSync('reg.exe', ['add', key, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '0', '/f'], { windowsHide: true });
          this.log('[proxy] cleared orphaned 127.0.0.1:10809 system proxy from prior session');
        } catch {}
      });
      probe.on('timeout', () => probe.destroy(new Error('timeout')));
    } catch {}
  }

  _cleanupOrphanedClientCores() {
    if (process.platform !== 'win32') return;
    try {
      const ps = `Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'xray.exe' -or $_.Name -eq 'sing-box.exe') -and $_.CommandLine -like '*desktop-dev*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
      execFileSync('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { windowsHide: true, timeout: 4000 });
    } catch {}
  }

  log(line) {
    const clean = sanitizeLogMessage(line);
    this.logs.push(clean);
    if (this.logs.length > 60) this.logs.shift();
  }

  getStatus() {
    if (this.proc && this.proc.exitCode !== null) {
      this.log(`[engine] core transport exited with code ${this.proc.exitCode}`);
      this.proc = null;
      this.disconnect();
    }
    if (this.tunProc && this.tunProc.exitCode !== null) {
      this.log(`[tun] SilentVPN TUN exited with code ${this.tunProc.exitCode}`);
      this.tunProc = null;
      this.tunActive = false;
    }

    const xrayPath = findExecutable('xray');
    const singboxPath = findExecutable('sing-box');
    const wintunReady = hasWintunDll();
    const elevated = isElevated();
    const ifaces = inspectWindowsInterfaces();

    return {
      daemon_online: true,
      platform: process.platform,
      is_admin: elevated,
      tunnel_state: this.state,
      tun_active: this.tunActive,
      tun_interface_connected: ifaces.silentConnected,
      tun_available: Boolean(singboxPath && wintunReady && elevated),
      conflicting_vpns: ifaces.conflictingVpns,
      active_device_id: this.activeDeviceId,
      active_server_id: this.activeServerId,
      active_transport: this.activeTransport,
      endpoint: this.endpoint,
      assigned_ip: this.assignedIp,
      uptime_seconds: this.state === 'connected' && this.connectedAt ? Math.floor((Date.now() - this.connectedAt) / 1000) : 0,
      socks_proxy: this.state === 'connected' ? '127.0.0.1:10808' : null,
      http_proxy: this.state === 'connected' ? '127.0.0.1:10809' : null,
      system_proxy_enabled: this.systemProxyEnabled,
      mtu: this.activeMtu,
      ipv6_mode: this.activeIpv6Mode,
      installed_binaries: {
        xray: xrayPath,
        singbox: singboxPath,
        wintun: wintunReady,
        sslocal: findExecutable('sslocal'),
        wg: findExecutable('wg'),
      },
      installer: { ...this.installer },
      tun_installer: { ...this.tunInstaller },
      last_error: this.lastError,
      recent_logs: [...this.logs],
    };
  }

  generateKeypair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
    const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
    const pkcs8Der = privateKey.export({ type: 'pkcs8', format: 'der' });
    const rawPub = spkiDer.subarray(spkiDer.length - 32);
    const rawPriv = pkcs8Der.subarray(pkcs8Der.length - 32);
    const pubB64 = rawPub.toString('base64');
    const privB64 = rawPriv.toString('base64');

    const keyPath = keyFileForPub(pubB64);
    fs.writeFileSync(keyPath, privB64, { encoding: 'utf8', mode: 0o600 });
    this.log(`[keygen] saved local Curve25519 key in ${path.basename(keyPath)}`);
    return pubB64;
  }

  hasLocalPrivateKey(pubKey) {
    return Boolean(pubKey && fs.existsSync(keyFileForPub(pubKey)));
  }

  async installXray(onProgress) {
    if (this.installer.state === 'downloading' || this.installer.state === 'extracting') {
      return this.getStatus();
    }
    const isWin = process.platform === 'win32';
    const isMac = process.platform === 'darwin';
    const arch = process.arch;
    let asset = 'Xray-linux-64.zip';
    let exeName = 'xray';
    if (isWin) {
      asset = 'Xray-windows-64.zip';
      exeName = 'xray.exe';
    } else if (isMac) {
      asset = arch === 'arm64' ? 'Xray-macos-arm64-v8a.zip' : 'Xray-macos-64.zip';
    } else if (arch === 'arm64') {
      asset = 'Xray-linux-arm64-v8a.zip';
    }

    const url = `https://github.com/XTLS/Xray-core/releases/latest/download/${asset}`;
    const partPath = path.join(CONF_DIR, `${asset}.part`);
    const targetBin = path.join(BIN_DIR, exeName);

    this.installer = { state: 'downloading', percent: 5, message: `Downloading ${asset}...` };
    onProgress?.(this.getStatus());

    try {
      await downloadFileWithProgress(url, partPath, (received, total) => {
        const pct = total > 0 ? Math.min(92, Math.floor((received * 92) / total)) : 35;
        this.installer = {
          state: 'downloading',
          percent: pct,
          message: `Downloading ${asset} (${(received / 1048576).toFixed(1)} MB)...`,
        };
        onProgress?.(this.getStatus());
      });

      this.installer = { state: 'extracting', percent: 95, message: `Extracting ${exeName}...` };
      onProgress?.(this.getStatus());

      const zip = new AdmZip(partPath);
      const entry = zip.getEntries().find((e) => e.entryName.endsWith(`/${exeName}`) || e.entryName === exeName);
      if (!entry) throw new Error(`${exeName} not found inside archive`);
      fs.writeFileSync(targetBin, entry.getData());
      if (!isWin) fs.chmodSync(targetBin, 0o755);

      this.installer = { state: 'ready', percent: 100, message: `${exeName} ready` };
      this.log(`[installer] ready: ${targetBin}`);
    } catch (err) {
      this.installer = { state: 'error', percent: 0, message: err.message || String(err) };
      this.log(`[installer] error: ${this.installer.message}`);
    } finally {
      if (fs.existsSync(partPath)) {
        try { fs.unlinkSync(partPath); } catch {}
      }
      onProgress?.(this.getStatus());
    }
    return this.getStatus();
  }

  async installTun(onProgress) {
    if (this.tunInstaller.state === 'downloading' || this.tunInstaller.state === 'extracting') {
      return this.getStatus();
    }
    const isWin = process.platform === 'win32';
    const isMac = process.platform === 'darwin';
    const arch = process.arch;

    let tag = 'v1.14.8';
    try {
      const rel = await fetchJson('https://api.github.com/repos/SagerNet/sing-box/releases/latest');
      if (rel?.tag_name) tag = rel.tag_name;
    } catch {}
    const ver = tag.replace(/^v/, '');

    let asset = `sing-box-${ver}-linux-${arch === 'arm64' ? 'arm64' : 'amd64'}.tar.gz`;
    let exeName = 'sing-box';
    if (isWin) {
      asset = `sing-box-${ver}-windows-amd64.zip`;
      exeName = 'sing-box.exe';
    } else if (isMac) {
      asset = `sing-box-${ver}-darwin-${arch === 'arm64' ? 'arm64' : 'amd64'}.tar.gz`;
    }

    const url = `https://github.com/SagerNet/sing-box/releases/download/${tag}/${asset}`;
    const partPath = path.join(CONF_DIR, `${asset}.part`);
    const wintunPart = path.join(CONF_DIR, 'wintun-0.14.1.zip.part');
    const targetBin = path.join(BIN_DIR, exeName);

    this.tunInstaller = { state: 'downloading', percent: 5, message: `Downloading ${asset}...` };
    onProgress?.(this.getStatus());

    try {
      if (isWin && !hasWintunDll()) {
        this.tunInstaller = { state: 'downloading', percent: 10, message: 'Downloading Wintun driver DLL...' };
        onProgress?.(this.getStatus());
        await downloadFileWithProgress('https://www.wintun.net/builds/wintun-0.14.1.zip', wintunPart);
        const wzip = new AdmZip(wintunPart);
        const wentry = wzip.getEntries().find((e) => e.entryName === 'wintun/bin/amd64/wintun.dll');
        if (!wentry) throw new Error('wintun.dll not found in official Wintun zip');
        fs.writeFileSync(path.join(BIN_DIR, 'wintun.dll'), wentry.getData());
      }

      await downloadFileWithProgress(url, partPath, (received, total) => {
        const pct = total > 0 ? Math.min(92, 15 + Math.floor((received * 77) / total)) : 45;
        this.tunInstaller = {
          state: 'downloading',
          percent: pct,
          message: `Downloading ${asset} (${(received / 1048576).toFixed(1)} MB)...`,
        };
        onProgress?.(this.getStatus());
      });

      this.tunInstaller = { state: 'extracting', percent: 95, message: `Extracting ${exeName}...` };
      onProgress?.(this.getStatus());

      if (isWin) {
        const zip = new AdmZip(partPath);
        const entry = zip.getEntries().find((e) => e.entryName.endsWith(`/${exeName}`) || e.entryName === exeName);
        if (!entry) throw new Error(`${exeName} not found inside archive`);
        fs.writeFileSync(targetBin, entry.getData());
      } else {
        const extractDir = path.join(CONF_DIR, 'singbox-extract');
        fs.mkdirSync(extractDir, { recursive: true });
        execFileSync('tar', ['-xzf', partPath, '-C', extractDir]);
        const sub = fs.readdirSync(extractDir).find((d) => fs.existsSync(path.join(extractDir, d, 'sing-box')));
        if (!sub) throw new Error('sing-box binary missing after tar extraction');
        fs.copyFileSync(path.join(extractDir, sub, 'sing-box'), targetBin);
        fs.chmodSync(targetBin, 0o755);
        fs.rmSync(extractDir, { recursive: true, force: true });
      }

      this.tunInstaller = { state: 'ready', percent: 100, message: 'System Wi-Fi TUN engine ready' };
      this.log(`[tun-installer] ready: ${targetBin}`);
    } catch (err) {
      this.tunInstaller = { state: 'error', percent: 0, message: err.message || String(err) };
      this.log(`[tun-installer] error: ${this.tunInstaller.message}`);
    } finally {
      for (const tmp of [partPath, wintunPart]) {
        if (fs.existsSync(tmp)) {
          try { fs.unlinkSync(tmp); } catch {}
        }
      }
      onProgress?.(this.getStatus());
    }
    return this.getStatus();
  }

  enableSystemProxy() {
    if (process.platform === 'win32') {
      try {
        const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
        if (this.savedWinProxy === null) {
          let prevEnable = '0';
          let prevServer = '';
          let prevOverride = '';
          try {
            const out = execFileSync('reg.exe', ['query', key, '/v', 'ProxyEnable'], { encoding: 'utf8', windowsHide: true });
            const m = out.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/);
            if (m) prevEnable = String(parseInt(m[1], 16));
          } catch {}
          try {
            const out2 = execFileSync('reg.exe', ['query', key, '/v', 'ProxyServer'], { encoding: 'utf8', windowsHide: true });
            const m2 = out2.match(/ProxyServer\s+REG_SZ\s+(.+)/);
            if (m2) prevServer = m2[1].trim();
          } catch {}
          try {
            const out3 = execFileSync('reg.exe', ['query', key, '/v', 'ProxyOverride'], { encoding: 'utf8', windowsHide: true });
            const m3 = out3.match(/ProxyOverride\s+REG_SZ\s+(.+)/);
            if (m3) prevOverride = m3[1].trim();
          } catch {}
          this.savedWinProxy = { prevEnable, prevServer, prevOverride };
        }
        const bypassList =
          'localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;172.20.*;172.21.*;172.22.*;172.23.*;172.24.*;172.25.*;172.26.*;172.27.*;172.28.*;172.29.*;172.30.*;172.31.*;192.168.*;[::1];<local>';
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '1', '/f'], { windowsHide: true });
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', '127.0.0.1:10809', '/f'], { windowsHide: true });
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyOverride', '/t', 'REG_SZ', '/d', bypassList, '/f'], { windowsHide: true });
        this.systemProxyEnabled = true;
        this.log('[proxy] Windows system HTTP proxy routed through 127.0.0.1:10809');
      } catch (err) {
        this.log(`[proxy] Windows proxy warning: ${err.message}`);
      }
    }
  }

  disableSystemProxy() {
    if (process.platform === 'win32' && this.systemProxyEnabled) {
      try {
        const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
        const prev = this.savedWinProxy || { prevEnable: '0', prevServer: '', prevOverride: '' };
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', prev.prevEnable, '/f'], { windowsHide: true });
        if (prev.prevServer) {
          execFileSync('reg.exe', ['add', key, '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', prev.prevServer, '/f'], { windowsHide: true });
        }
        if (prev.prevOverride) {
          execFileSync('reg.exe', ['add', key, '/v', 'ProxyOverride', '/t', 'REG_SZ', '/d', prev.prevOverride, '/f'], { windowsHide: true });
        }
        this.log('[proxy] Windows system HTTP proxy restored cleanly');
      } catch {}
      this.systemProxyEnabled = false;
      this.savedWinProxy = null;
    }
  }

  _buildXrayConfigForTransport(transportMode, configText, dnsMode) {
    if (transportMode === 'vless-reality') {
      JSON.parse(configText);
      return configText;
    }

    if (transportMode === 'wireguard-over-tls443') {
      const marker = '# === LAYER 2:';
      const markerIdx = configText.indexOf(marker);
      const jsonIdx = markerIdx >= 0 ? configText.indexOf('{', markerIdx) : configText.indexOf('{');
      if (jsonIdx < 0) {
        throw new Error('Could not parse Layer-2 TCP 443 carrier JSON from config.');
      }
      const jsonSlice = configText.slice(jsonIdx).trim();
      JSON.parse(jsonSlice);
      return jsonSlice;
    }

    if (transportMode === 'shadowsocks-2022') {
      const ss = JSON.parse(configText);
      const dohMap = {
        standard: 'https://1.1.1.1/dns-query',
        malware: 'https://security.cloudflare-dns.com/dns-query',
        adblock: 'https://dns.adguard-dns.com/dns-query',
      };
      const xraySs = {
        log: { loglevel: 'warning' },
        dns: { servers: [dohMap[dnsMode] || dohMap.standard], queryStrategy: 'UseIPv4' },
        inbounds: [
          {
            tag: 'socks-in',
            port: 10808,
            listen: '127.0.0.1',
            protocol: 'socks',
            settings: { udp: true },
            sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] },
          },
          {
            tag: 'http-in',
            port: 10809,
            listen: '127.0.0.1',
            protocol: 'http',
            settings: {},
          },
        ],
        outbounds: [
          {
            tag: 'ss2022-out',
            protocol: 'shadowsocks',
            settings: {
              servers: [
                {
                  address: ss.server,
                  port: ss.server_port,
                  method: ss.method,
                  password: ss.password,
                },
              ],
            },
          },
        ],
        routing: {
          domainStrategy: 'IPIfNonMatch',
          rules: [
            { type: 'field', inboundTag: ['socks-in', 'http-in'], outboundTag: 'ss2022-out' },
          ],
        },
      };
      return JSON.stringify(xraySs, null, 2);
    }

    throw new Error(`Unsupported built-in desktop Xray transport '${transportMode}'.`);
  }

  _buildSingBoxTunConfig(dnsMode, options = {}) {
    const dnsIpMap = {
      standard: '1.1.1.1',
      malware: '1.1.1.2',
      adblock: '94.140.14.14',
    };
    const remoteDnsIp = dnsIpMap[dnsMode] || '1.1.1.1';
    const rawMtu = Number(options.mtu);
    const mtu = Number.isFinite(rawMtu) ? Math.max(1280, Math.min(1480, Math.round(rawMtu))) : 1280;
    const ipv6Mode = options.ipv6Mode === 'dual' ? 'dual' : 'block_leak';

    const rules = [
      { action: 'sniff' },
      { protocol: 'dns', action: 'hijack-dns' },
      { ip_is_private: true, action: 'route', outbound: 'direct-out' },
      {
        process_name: [
          'xray.exe',
          'xray',
          'sing-box.exe',
          'sing-box',
          'SILENT VPN.exe',
          'electron.exe',
          'python.exe',
          'uvicorn.exe',
        ],
        action: 'route',
        outbound: 'direct-out',
      },
    ];
    if (ipv6Mode !== 'dual') {
      // Prevent IPv6 dual-stack traffic leaks & Happy Eyeballs stalls on IPv4 exit servers
      rules.push({ ip_cidr: ['::/0'], action: 'reject' });
    }

    return {
      log: { level: 'warn' },
      dns: {
        servers: [
          {
            tag: 'remote-dns',
            type: 'tcp',
            server: remoteDnsIp,
            detour: 'socks-out',
          },
          {
            tag: 'local-dns',
            type: 'local',
          },
        ],
        strategy: ipv6Mode === 'dual' ? 'prefer_ipv4' : 'ipv4_only',
        final: 'remote-dns',
      },
      inbounds: [
        {
          type: 'tun',
          tag: 'tun-in',
          interface_name: 'SilentVPN',
          address: ['172.19.0.1/30', 'fdfe:dcba:9876::1/126'],
          mtu,
          auto_route: true,
          strict_route: false,
          stack: 'gvisor',
        },
      ],
      outbounds: [
        {
          type: 'socks',
          tag: 'socks-out',
          server: '127.0.0.1',
          server_port: 10808,
          version: '5',
        },
        {
          type: 'direct',
          tag: 'direct-out',
        },
      ],
      route: {
        auto_detect_interface: true,
        default_domain_resolver: 'local-dns',
        rules,
        final: 'socks-out',
      },
    };
  }

  _probeTunnelProxyOnce(host = 'api.ipify.org', reqPath = '/', servername = 'api.ipify.org', timeoutMs = 4500) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        fn(val);
      };

      const req = http.request({
        host: '127.0.0.1',
        port: 10809,
        method: 'CONNECT',
        path: `${host}:443`,
        timeout: timeoutMs,
      });

      req.on('timeout', () => {
        req.destroy(new Error(`Tunnel CONNECT timeout to ${host}`));
      });
      req.on('error', (err) => done(reject, err));
      req.on('connect', (res, socket) => {
        if (res.statusCode !== 200) {
          socket.destroy();
          return done(reject, new Error(`Tunnel CONNECT HTTP ${res.statusCode}`));
        }
        const tlsSocket = tls.connect({
          socket,
          servername: servername || host,
          timeout: timeoutMs,
        });
        tlsSocket.on('error', (err) => done(reject, err));
        const tlsReq = https.get(
          {
            hostname: host,
            path: reqPath,
            timeout: timeoutMs,
            createConnection: () => tlsSocket,
          },
          (ipRes) => {
            let body = '';
            ipRes.on('data', (d) => (body += d));
            ipRes.on('end', () => {
              if (ipRes.statusCode >= 200 && ipRes.statusCode < 400 && body.trim().length > 0) {
                done(resolve, { host, body: body.trim() });
              } else {
                done(reject, new Error(`Tunnel probe HTTP ${ipRes.statusCode}`));
              }
            });
          }
        );
        tlsReq.on('timeout', () => tlsReq.destroy(new Error(`Tunnel HTTPS probe timeout (${host})`)));
        tlsReq.on('error', (err) => done(reject, err));
      });
      req.end();
    });
  }

  async verifyTunnelConnectivity(maxAttempts = 3) {
    const backoffs = [400, 900, 1600];
    let lastErr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (this.proc && this.proc.exitCode !== null) {
        throw new Error(`Xray core terminated unexpectedly (code ${this.proc.exitCode}) during tunnel verification.`);
      }
      try {
        return await this._probeTunnelProxyOnce('api.ipify.org', '/', 'api.ipify.org', 4500);
      } catch (primaryErr) {
        lastErr = primaryErr;
        try {
          return await this._probeTunnelProxyOnce('1.1.1.1', '/cdn-cgi/trace', 'one.one.one.one', 4500);
        } catch (fallbackErr) {
          lastErr = fallbackErr;
        }
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, backoffs[attempt - 1] || 1500));
      }
    }
    throw new Error(
      `Fail-closed: encrypted tunnel did not pass traffic after ${maxAttempts} verification attempts (${lastErr?.message || 'unknown error'}).`
    );
  }

  async connect({
    apiBaseUrl,
    accessToken,
    deviceId,
    devicePublicKey,
    transportMode,
    dnsMode,
    routeSystemProxy,
    tunnelMode,
    mtu = 1280,
    ipv6Mode = 'block_leak',
  }) {
    this.disconnect();
    this._cleanupOrphanedClientCores();
    this._intentionalStop = false;
    this.lastError = null;
    const clampedMtu = Number.isFinite(Number(mtu)) ? Math.max(1280, Math.min(1480, Math.round(Number(mtu)))) : 1280;
    const resolvedIpv6 = ipv6Mode === 'dual' ? 'dual' : 'block_leak';
    this.activeMtu = clampedMtu;
    this.activeIpv6Mode = resolvedIpv6;

    if (transportMode === 'wireguard') {
      throw new Error(
        'Native WireGuard UDP (.conf) cannot auto-attach inside portable mode without WireGuard service; choose VLESS-REALITY (TCP 443) or WireGuard-TLS 443.'
      );
    }

    const wantTun = tunnelMode === 'tun';
    if (wantTun) {
      if (!isElevated()) {
        throw new Error(
          'Windows Wi-Fi TUN Adapter requires Administrator rights. Click "Enable Admin Wi-Fi TUN" above or switch to Browser Proxy mode.'
        );
      }
      const { conflictingVpns } = inspectWindowsInterfaces();
      if (conflictingVpns.length > 0) {
        this.log(`[tun] warning: active VPN adapter(s) detected: ${conflictingVpns.join(', ')}`);
      }
    }

    const url = `${apiBaseUrl.replace(/\/$/, '')}/devices/${deviceId}/config?transport=${encodeURIComponent(transportMode)}&dns_mode=${encodeURIComponent(dnsMode || 'standard')}`;
    const fetchCfgOnce = () =>
      new Promise((resolve, reject) => {
        const client = url.startsWith('https:') ? https : http;
        const req = client.get(
          url,
          {
            agent: false,
            headers: {
              Authorization: `Bearer ${accessToken}`,
              Accept: 'application/json',
              Connection: 'close',
            },
            timeout: 12000,
          },
          (res) => {
            let body = '';
            res.on('data', (d) => (body += d));
            res.on('end', () => {
              let parsed = {};
              try { parsed = body ? JSON.parse(body) : {}; } catch {}
              resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, cfg: parsed });
            });
          }
        );
        req.on('timeout', () => req.destroy(new Error('Config fetch timed out')));
        req.on('error', reject);
      });

    let cfgRes;
    try {
      cfgRes = await fetchCfgOnce();
    } catch (firstErr) {
      await new Promise((r) => setTimeout(r, 350));
      cfgRes = await fetchCfgOnce();
    }
    const { ok, status, cfg } = cfgRes;
    if (!ok) {
      const apiErr = new Error(cfg.detail || `Config fetch failed (${status})`);
      apiErr.status = status;
      throw apiErr;
    }
    if (!cfg.deployment_ready) {
      throw new Error(cfg.notice || 'Target server node is currently offline/planned.');
    }

    let configText = cfg.config_text || '';
    if (configText.includes('<INSERT_LOCAL_DEVICE_PRIVATE_KEY>')) {
      if (this.hasLocalPrivateKey(devicePublicKey)) {
        const priv = fs.readFileSync(keyFileForPub(devicePublicKey), 'utf8').trim();
        configText = configText.replace('<INSERT_LOCAL_DEVICE_PRIVATE_KEY>', priv);
      }
    }

    const xrayConfigJson = this._buildXrayConfigForTransport(transportMode, configText, dnsMode);
    const xrayBin = findExecutable('xray');
    if (!xrayBin) {
      throw new Error('Xray core binary is not installed yet. Click Install Xray Engine first.');
    }

    const confPath = path.join(CONF_DIR, `desktop-dev${deviceId}-${transportMode}.json`);
    fs.writeFileSync(confPath, xrayConfigJson, 'utf8');
    const logFd = fs.openSync(path.join(LOGS_DIR, 'desktop-xray.log'), 'w');

    const child = spawn(xrayBin, ['run', '-c', confPath], {
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    });
    fs.closeSync(logFd);

    this.proc = child;
    await new Promise((r) => setTimeout(r, 750));
    if (child.exitCode !== null) {
      this.disconnect();
      const errMsg = `Xray process exited early (code ${child.exitCode}). Check desktop-xray.log.`;
      this.lastError = errMsg;
      throw new Error(errMsg);
    }

    child.once('exit', (code) => {
      if (this._intentionalStop || this.proc !== child) return;
      const errMsg = `Encrypted core process exited unexpectedly (code ${code ?? 'unknown'}). Tunnel closed.`;
      this.lastError = errMsg;
      this.log(`[watchdog] ${errMsg}`);
      this.disconnect();
      this._emitStatus('unexpected-disconnect');
    });

    // Fail-closed connectivity check: verify encrypted traffic actually flows through 127.0.0.1:10809 before marking CONNECTED.
    try {
      const probe = await this.verifyTunnelConnectivity(3);
      this.log(`[verify] tunnel forwarding verified via ${probe.host} (${transportMode})`);
    } catch (verifyErr) {
      const errMsg = verifyErr instanceof Error ? verifyErr.message : String(verifyErr);
      this.lastError = errMsg;
      this.log(`[verify] ${errMsg}`);
      this.disconnect();
      throw new Error(errMsg);
    }

    if (wantTun) {
      const singboxBin = findExecutable('sing-box');
      if (!singboxBin || !hasWintunDll()) {
        this.disconnect();
        throw new Error('Wi-Fi TUN engine (sing-box + wintun.dll) is not installed yet. Click Install Wi-Fi TUN first.');
      }
      const tunCfgPath = path.join(CONF_DIR, `desktop-dev${deviceId}-tun.json`);
      fs.writeFileSync(
        tunCfgPath,
        JSON.stringify(
          this._buildSingBoxTunConfig(dnsMode, { mtu: clampedMtu, ipv6Mode: resolvedIpv6 }),
          null,
          2
        ),
        'utf8'
      );
      try {
        execFileSync(singboxBin, ['check', '-c', tunCfgPath], { cwd: BIN_DIR, windowsHide: true, timeout: 4000 });
      } catch (checkErr) {
        this.disconnect();
        const detail = checkErr?.stderr?.toString?.() || checkErr?.message || 'invalid config';
        throw new Error(`SilentVPN TUN configuration validation failed: ${detail}`);
      }

      const tunLogFd = fs.openSync(path.join(LOGS_DIR, 'desktop-tun.log'), 'w');
      const tunChild = spawn(singboxBin, ['run', '-c', tunCfgPath], {
        cwd: BIN_DIR,
        stdio: ['ignore', tunLogFd, tunLogFd],
        windowsHide: true,
      });
      fs.closeSync(tunLogFd);

      await new Promise((r) => setTimeout(r, 1200));
      if (tunChild.exitCode !== null) {
        const logTail = fs.readFileSync(path.join(LOGS_DIR, 'desktop-tun.log'), 'utf8').slice(-400);
        this.disconnect();
        const errMsg = `SilentVPN TUN adapter failed to start (code ${tunChild.exitCode}): ${logTail}`;
        this.lastError = errMsg;
        throw new Error(errMsg);
      }
      this.tunProc = tunChild;
      this.tunActive = true;
      tunChild.once('exit', (code) => {
        if (this._intentionalStop || this.tunProc !== tunChild) return;
        const errMsg = `SilentVPN TUN adapter exited unexpectedly (code ${code ?? 'unknown'}). Disconnecting tunnel to prevent unencrypted leaks.`;
        this.lastError = errMsg;
        this.log(`[watchdog] ${errMsg}`);
        this.disconnect();
        this._emitStatus('unexpected-disconnect');
      });
      this.log('[tun] SilentVPN Wintun virtual adapter started (TCP-tunneled DNS + full traffic routing)');
    } else if (routeSystemProxy) {
      this.enableSystemProxy();
    }

    this.state = 'connected';
    this.activeDeviceId = deviceId;
    this.activeServerId = cfg.server_id;
    this.activeTransport = transportMode;
    this.endpoint = cfg.endpoint;
    this.assignedIp = cfg.assigned_address;
    this.connectedAt = Date.now();
    this.log(`[connect] Xray core active & verified via ${cfg.server_id} (${transportMode})`);
    this._emitStatus('connected');

    return this.getStatus();
  }

  disconnect() {
    this._intentionalStop = true;
    const wasConnected = this.state === 'connected';
    this.disableSystemProxy();
    if (this.tunProc) {
      try {
        this.tunProc.kill('SIGTERM');
      } catch {}
      this.tunProc = null;
    }
    this.tunActive = false;

    if (this.proc) {
      try {
        this.proc.kill('SIGTERM');
      } catch {}
      this.proc = null;
    }
    this.state = 'disconnected';
    this.activeDeviceId = null;
    this.activeServerId = null;
    this.activeTransport = null;
    this.endpoint = null;
    this.assignedIp = null;
    this.connectedAt = null;
    if (wasConnected) {
      this.log('[disconnect] tunnel stopped');
    }
    return this.getStatus();
  }

  checkPublicIp() {
    const viaTunnel = this.state === 'connected';
    const viaTunOnly = viaTunnel && this.tunActive;

    return new Promise((resolve, reject) => {
      if (!viaTunnel || viaTunOnly) {
        const req = https.get('https://api.ipify.org', { timeout: 7000 }, (res) => {
          let data = '';
          res.on('data', (c) => (data += c));
          res.on('end', () => resolve({ public_ip: data.trim(), via_tunnel: viaTunOnly }));
        });
        req.on('timeout', () => req.destroy(new Error('Public IP lookup timed out')));
        req.on('error', reject);
        return;
      }

      const req = http.request({
        host: '127.0.0.1',
        port: 10809,
        method: 'CONNECT',
        path: 'api.ipify.org:443',
        timeout: 8000,
      });
      req.on('timeout', () => req.destroy(new Error('Tunnel public IP probe timed out')));
      req.on('connect', (res, socket) => {
        if (res.statusCode !== 200) {
          socket.destroy();
          return reject(new Error(`Proxy CONNECT HTTP ${res.statusCode}`));
        }
        const tlsSocket = tls.connect({ socket, servername: 'api.ipify.org', timeout: 8000 });
        tlsSocket.on('error', reject);
        const tlsReq = https.get(
          {
            hostname: 'api.ipify.org',
            path: '/',
            timeout: 8000,
            createConnection: () => tlsSocket,
          },
          (ipRes) => {
            let body = '';
            ipRes.on('data', (d) => (body += d));
            ipRes.on('end', () => resolve({ public_ip: body.trim(), via_tunnel: true }));
          }
        );
        tlsReq.on('timeout', () => tlsReq.destroy(new Error('Tunnel HTTPS IP lookup timed out')));
        tlsReq.on('error', reject);
      });
      req.on('error', reject);
      req.end();
    });
  }
}

module.exports = { SilentDesktopEngine };
