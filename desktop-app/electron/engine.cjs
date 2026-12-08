const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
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
  return null;
}

class SilentDesktopEngine {
  constructor() {
    this.proc = null;
    this.state = 'disconnected';
    this.activeDeviceId = null;
    this.activeServerId = null;
    this.activeTransport = null;
    this.endpoint = null;
    this.assignedIp = null;
    this.connectedAt = null;
    this.systemProxyEnabled = false;
    this.savedWinProxy = null;
    this.installer = { state: 'idle', percent: 0, message: '' };
    this.lastError = null;
    this.logs = [];
  }

  log(line) {
    this.logs.push(line);
    if (this.logs.length > 50) this.logs.shift();
  }

  getStatus() {
    if (this.proc && this.proc.exitCode !== null) {
      this.log(`[engine] transport exited with code ${this.proc.exitCode}`);
      this.proc = null;
      this.state = 'disconnected';
      this.disableSystemProxy();
    }
    const xrayPath = findExecutable('xray');
    return {
      daemon_online: true,
      platform: process.platform,
      tunnel_state: this.state,
      active_device_id: this.activeDeviceId,
      active_server_id: this.activeServerId,
      active_transport: this.activeTransport,
      endpoint: this.endpoint,
      assigned_ip: this.assignedIp,
      uptime_seconds: this.state === 'connected' && this.connectedAt ? Math.floor((Date.now() - this.connectedAt) / 1000) : 0,
      socks_proxy: this.state === 'connected' && (this.activeTransport === 'vless-reality' || this.activeTransport === 'wireguard-over-tls443') ? '127.0.0.1:10808' : null,
      http_proxy: this.state === 'connected' && (this.activeTransport === 'vless-reality' || this.activeTransport === 'wireguard-over-tls443') ? '127.0.0.1:10809' : null,
      system_proxy_enabled: this.systemProxyEnabled,
      installed_binaries: { xray: xrayPath, sslocal: findExecutable('sslocal'), wg: findExecutable('wg') },
      installer: { ...this.installer },
      last_error: this.lastError,
      recent_logs: [...this.logs],
    };
  }

  generateKeypair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
    const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
    const pkcs8Der = privateKey.export({ type: 'pkcs8', format: 'der' });
    // Raw 32-byte keys sit at the tail of X25519 SPKI (44 bytes -> last 32) and PKCS8 (48 bytes -> last 32)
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
      exeName = 'xray';
    } else if (arch === 'arm64') {
      asset = 'Xray-linux-arm64-v8a.zip';
    }

    const url = `https://github.com/XTLS/Xray-core/releases/latest/download/${asset}`;
    const partPath = path.join(CONF_DIR, `${asset}.part`);
    const targetBin = path.join(BIN_DIR, exeName);

    this.installer = { state: 'downloading', percent: 5, message: `Downloading ${asset}...` };
    onProgress?.(this.getStatus());

    const downloadTo = (srcUrl, dest, redirects = 0) =>
      new Promise((resolve, reject) => {
        if (redirects > 5) return reject(new Error('Too many redirects'));
        https
          .get(srcUrl, { headers: { 'User-Agent': 'SILENT-VPN-Desktop/1.1' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              res.resume();
              return resolve(downloadTo(res.headers.location, dest, redirects + 1));
            }
            if (res.statusCode !== 200) {
              res.resume();
              return reject(new Error(`HTTP ${res.statusCode} downloading Xray`));
            }
            const total = parseInt(res.headers['content-length'] || '0', 10);
            let received = 0;
            const file = fs.createWriteStream(dest);
            res.on('data', (chunk) => {
              received += chunk.length;
              const pct = total > 0 ? Math.min(92, Math.floor((received * 92) / total)) : 35;
              this.installer = {
                state: 'downloading',
                percent: pct,
                message: `Downloading ${asset} (${(received / 1048576).toFixed(1)} MB)...`,
              };
              onProgress?.(this.getStatus());
            });
            res.pipe(file);
            file.on('finish', () => file.close(resolve));
            file.on('error', reject);
          })
          .on('error', reject);
      });

    try {
      await downloadTo(url, partPath);
      this.installer = { state: 'extracting', percent: 95, message: `Extracting ${exeName}...` };
      onProgress?.(this.getStatus());

      const zip = new AdmZip(partPath);
      const entry = zip.getEntries().find((e) => e.entryName.endsWith(`/${exeName}`) || e.entryName === exeName);
      if (!entry) throw new Error(`${exeName} not found inside archive`);
      fs.writeFileSync(targetBin, entry.getData());
      if (!isWin) fs.chmodSync(targetBin, 0o755);

      this.installer = { state: 'ready', percent: 100, message: `${exeName} installed cleanly` };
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

  enableSystemProxy() {
    if (process.platform === 'win32') {
      try {
        const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
        if (this.savedWinProxy === null) {
          let prevEnable = '0';
          let prevServer = '';
          try {
            const out = execFileSync('reg.exe', ['query', key, '/v', 'ProxyEnable'], { encoding: 'utf8' });
            const m = out.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/);
            if (m) prevEnable = String(parseInt(m[1], 16));
          } catch {}
          try {
            const out2 = execFileSync('reg.exe', ['query', key, '/v', 'ProxyServer'], { encoding: 'utf8' });
            const m2 = out2.match(/ProxyServer\s+REG_SZ\s+(.+)/);
            if (m2) prevServer = m2[1].trim();
          } catch {}
          this.savedWinProxy = { prevEnable, prevServer };
        }
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '1', '/f']);
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', '127.0.0.1:10809', '/f']);
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyOverride', '/t', 'REG_SZ', '/d', 'localhost;127.*;10.*;192.168.*;<local>', '/f']);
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
        const prev = this.savedWinProxy || { prevEnable: '0', prevServer: '' };
        execFileSync('reg.exe', ['add', key, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', prev.prevEnable, '/f']);
        if (prev.prevServer) {
          execFileSync('reg.exe', ['add', key, '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', prev.prevServer, '/f']);
        }
        this.log('[proxy] Windows system HTTP proxy restored cleanly');
      } catch {}
      this.systemProxyEnabled = false;
      this.savedWinProxy = null;
    }
  }

  async connect({ apiBaseUrl, accessToken, deviceId, devicePublicKey, transportMode, dnsMode, routeSystemProxy }) {
    this.disconnect();
    this.lastError = null;

    const url = `${apiBaseUrl.replace(/\/$/, '')}/devices/${deviceId}/config?transport=${encodeURIComponent(transportMode)}&dns_mode=${encodeURIComponent(dnsMode || 'standard')}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    const cfg = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(cfg.detail || `Config fetch failed (${res.status})`);
    }
    if (!cfg.deployment_ready) {
      throw new Error(cfg.notice || 'Target server node is currently offline/planned.');
    }

    let configText = cfg.config_text || '';
    if (configText.includes('<INSERT_LOCAL_DEVICE_PRIVATE_KEY>')) {
      if (!this.hasLocalPrivateKey(devicePublicKey)) {
        throw new Error('Local private key missing for this device. Auto-provisioning a new key.');
      }
      const priv = fs.readFileSync(keyFileForPub(devicePublicKey), 'utf8').trim();
      configText = configText.replace('<INSERT_LOCAL_DEVICE_PRIVATE_KEY>', priv);
    }

    if (transportMode !== 'vless-reality') {
      throw new Error(`Built-in desktop tunnel currently launches Xray VLESS-REALITY directly; selected '${transportMode}' config can be exported.`);
    }

    const xrayBin = findExecutable('xray');
    if (!xrayBin) {
      throw new Error('Xray core binary is not installed yet. Click Install Xray Engine first.');
    }

    const confPath = path.join(CONF_DIR, `desktop-dev${deviceId}-vless-reality.json`);
    fs.writeFileSync(confPath, configText, 'utf8');
    const logFd = fs.openSync(path.join(LOGS_DIR, 'desktop-xray.log'), 'w');

    const child = spawn(xrayBin, ['run', '-c', confPath], {
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    });
    fs.closeSync(logFd);

    await new Promise((r) => setTimeout(r, 700));
    if (child.exitCode !== null) {
      throw new Error(`Xray process exited early (code ${child.exitCode}). Check desktop-xray.log.`);
    }

    this.proc = child;
    this.state = 'connected';
    this.activeDeviceId = deviceId;
    this.activeServerId = cfg.server_id;
    this.activeTransport = transportMode;
    this.endpoint = cfg.endpoint;
    this.assignedIp = cfg.assigned_address;
    this.connectedAt = Date.now();
    this.log(`[connect] connected via ${cfg.server_id} (${transportMode})`);

    if (routeSystemProxy) {
      this.enableSystemProxy();
    }
    return this.getStatus();
  }

  disconnect() {
    this.disableSystemProxy();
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
    this.log('[disconnect] tunnel stopped');
    return this.getStatus();
  }

  checkPublicIp() {
    const viaTunnel = this.state === 'connected' && this.activeTransport === 'vless-reality';
    return new Promise((resolve, reject) => {
      if (!viaTunnel) {
        https
          .get('https://api.ipify.org', { timeout: 6000 }, (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve({ public_ip: data.trim(), via_tunnel: false }));
          })
          .on('error', reject);
        return;
      }

      // Connect through local Xray HTTP CONNECT proxy 127.0.0.1:10809
      const req = http.request({
        host: '127.0.0.1',
        port: 10809,
        method: 'CONNECT',
        path: 'api.ipify.org:443',
        timeout: 7000,
      });
      req.on('connect', (res, socket) => {
        if (res.statusCode !== 200) {
          socket.destroy();
          return reject(new Error(`Proxy CONNECT HTTP ${res.statusCode}`));
        }
        const tlsSocket = tls.connect({ socket, servername: 'api.ipify.org' });
        const tlsReq = https.get(
          {
            hostname: 'api.ipify.org',
            path: '/',
            createConnection: () => tlsSocket,
          },
          (ipRes) => {
            let body = '';
            ipRes.on('data', (d) => (body += d));
            ipRes.on('end', () => resolve({ public_ip: body.trim(), via_tunnel: true }));
          }
        );
        tlsReq.on('error', reject);
      });
      req.on('error', reject);
      req.end();
    });
  }
}

module.exports = { SilentDesktopEngine };
