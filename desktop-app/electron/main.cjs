const { app, BrowserWindow, Menu, Notification, Tray, ipcMain, nativeImage, safeStorage } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SilentDesktopEngine } = require('./engine.cjs');
const { runFullDiagnostics } = require('./diagnostics.cjs');

const VAULT_FILE = path.join(os.homedir(), '.silentvpn', 'vault.json');
const MAIN_LOG_FILE = path.join(os.homedir(), '.silentvpn', 'logs', 'desktop-main.log');

function logMain(line) {
  try {
    fs.mkdirSync(path.dirname(MAIN_LOG_FILE), { recursive: true });
    fs.appendFileSync(MAIN_LOG_FILE, `${new Date().toISOString()} ${line}\n`, 'utf8');
  } catch {}
}

function readVaultRaw() {
  try {
    if (!fs.existsSync(VAULT_FILE)) return { autoLogin: true, lastEmail: '', accounts: [] };
    const parsed = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8'));
    return {
      autoLogin: parsed.autoLogin !== false,
      lastEmail: typeof parsed.lastEmail === 'string' ? parsed.lastEmail : '',
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
    };
  } catch {
    return { autoLogin: true, lastEmail: '', accounts: [] };
  }
}

function writeVaultRaw(data) {
  fs.mkdirSync(path.dirname(VAULT_FILE), { recursive: true });
  fs.writeFileSync(VAULT_FILE, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function loadDecryptedVault() {
  const raw = readVaultRaw();
  const canEncrypt = safeStorage.isEncryptionAvailable();
  const accounts = raw.accounts.map((acc) => {
    let password = '';
    if (canEncrypt && acc.cipherB64) {
      try {
        password = safeStorage.decryptString(Buffer.from(acc.cipherB64, 'base64'));
      } catch {
        password = '';
      }
    }
    return {
      fullName: acc.fullName || '',
      email: acc.email || '',
      planTier: acc.planTier || 'free',
      password,
    };
  });
  return { autoLogin: raw.autoLogin, lastEmail: raw.lastEmail, accounts };
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.silentvpn.desktop');
}

const engine = new SilentDesktopEngine();
let mainWindow = null;
let tray = null;
let trayIcon = null;
let isQuitting = false;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
logMain(`[startup] pid=${process.pid} singleInstanceLock=${gotSingleInstanceLock}`);
if (!gotSingleInstanceLock) {
  logMain('[startup] another instance holds lock; calling app.quit()');
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function showOsNotification(title, body) {
  try {
    const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
    if (Notification.isSupported()) {
      new Notification({ title, body, icon: iconPath, silent: false }).show();
    }
    if (process.platform === 'win32' && tray && trayIcon) {
      tray.displayBalloon({
        icon: trayIcon,
        iconType: 'custom',
        title,
        content: body,
      });
    }
  } catch {
    // Do not crash on restricted desktop notification environments
  }
}

function updateTray(st) {
  if (!tray) return;
  const connected = st?.tunnel_state === 'connected';
  const modeText = st?.tun_active ? 'Wi-Fi TUN (SilentVPN)' : 'System Proxy';
  tray.setToolTip(
    connected
      ? `SILENT VPN — Protected via ${st.active_server_id} (${modeText})`
      : 'SILENT VPN — Stay Private. Stay Silent.'
  );
  const menu = Menu.buildFromTemplate([
    {
      label: connected
        ? `Connected: ${st.active_server_id} (${modeText})`
        : 'Status: Disconnected',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Open SILENT VPN',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Disconnect Tunnel',
      enabled: connected,
      click: () => {
        const wasConnected = engine.getStatus().tunnel_state === 'connected';
        const next = engine.disconnect();
        updateTray(next);
        mainWindow?.webContents.send('engine:status', next);
        if (wasConnected) {
          showOsNotification(
            'SILENT VPN Disconnected',
            'Encrypted tunnel closed and network routes restored.'
          );
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit SILENT VPN',
      click: () => {
        isQuitting = true;
        engine.disconnect();
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 980,
    minHeight: 680,
    title: 'SILENT VPN',
    backgroundColor: '#040706',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.VITE_DEV_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist-renderer', 'index.html'));
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function setupTray() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(trayIcon);
  updateTray(engine.getStatus());
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  logMain('[startup] app.whenReady fired');
  Menu.setApplicationMenu(null);
  engine.recoverOrphanedWinProxy();
  createWindow();
  setupTray();
  logMain('[startup] window + tray initialized');

  engine.onStatusChange((st, reason) => {
    updateTray(st);
    mainWindow?.webContents.send('engine:status', st);
    if (reason === 'unexpected-disconnect') {
      showOsNotification(
        'SILENT VPN Tunnel Interrupted',
        st.last_error || 'VPN tunnel exited unexpectedly and network routes were safely restored.'
      );
    } else if (reason === 'reconnected') {
      showOsNotification(
        'SILENT VPN Reconnected',
        `Encrypted tunnel restored cleanly via ${st.active_server_id || 'VPN node'}.`
      );
    }
  });

  ipcMain.handle('engine:status', () => engine.getStatus());
  ipcMain.handle('engine:keygen', () => engine.generateKeypair());
  ipcMain.handle('engine:hasKey', (_e, pubKey) => engine.hasLocalPrivateKey(pubKey));
  ipcMain.handle('engine:installXray', () =>
    engine.installXray((st) => {
      mainWindow?.webContents.send('engine:status', st);
    })
  );
  ipcMain.handle('engine:installTun', () =>
    engine.installTun((st) => {
      mainWindow?.webContents.send('engine:status', st);
    })
  );
  ipcMain.handle('engine:relaunchAdmin', () => {
    if (process.platform !== 'win32') return false;
    engine.disconnect();
    // Release the single-instance lock before spawning the elevated process so it starts cleanly.
    app.releaseSingleInstanceLock();
    const psCmd = `Start-Process -FilePath '${process.execPath.replace(/'/g, "''")}' -Verb RunAs`;
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psCmd], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
    isQuitting = true;
    setTimeout(() => app.exit(0), 250);
    return true;
  });

  ipcMain.handle('engine:connect', async (_e, payload) => {
    try {
      const st = await engine.connect(payload);
      updateTray(st);
      mainWindow?.webContents.send('engine:status', st);
      const modeDesc = st.tun_active
        ? 'Wi-Fi TUN Adapter (SilentVPN) active'
        : st.system_proxy_enabled
          ? 'System HTTP Proxy (127.0.0.1:10809) active'
          : 'Local SOCKS5/HTTP tunnel active';
      showOsNotification(
        `SILENT VPN Connected • ${st.active_server_id}`,
        `${String(st.active_transport || '').toUpperCase()} • ${modeDesc}`
      );
      return st;
    } catch (err) {
      const st = engine.getStatus();
      updateTray(st);
      mainWindow?.webContents.send('engine:status', st);
      showOsNotification(
        'SILENT VPN Connection Notice',
        err instanceof Error ? err.message : String(err)
      );
      throw err;
    }
  });

  ipcMain.handle('engine:disconnect', () => {
    const wasConnected = engine.getStatus().tunnel_state === 'connected';
    const st = engine.disconnect();
    updateTray(st);
    mainWindow?.webContents.send('engine:status', st);
    if (wasConnected) {
      showOsNotification(
        'SILENT VPN Disconnected',
        'Encrypted tunnel stopped and network settings restored.'
      );
    }
    return st;
  });

  ipcMain.handle('engine:publicIp', () => engine.checkPublicIp());

  ipcMain.handle('engine:diagnose', (_e, payload) =>
    runFullDiagnostics({
      apiBaseUrl: payload?.apiBaseUrl,
      accessToken: payload?.accessToken,
      engineStatus: engine.getStatus(),
      serverEndpointHost: payload?.serverEndpointHost,
      serverPort: payload?.serverPort,
      serverStatus: payload?.serverStatus,
      serverId: payload?.serverId,
    })
  );

  ipcMain.handle('vault:load', () => loadDecryptedVault());
  ipcMain.handle('vault:save', (_e, payload) => {
    const email = String(payload?.email || '').trim().toLowerCase();
    if (!email) return loadDecryptedVault();
    const raw = readVaultRaw();
    const canEncrypt = safeStorage.isEncryptionAvailable();
    const password = String(payload?.password || '');
    let cipherB64 = '';
    if (password && canEncrypt) {
      cipherB64 = safeStorage.encryptString(password).toString('base64');
    } else {
      const existing = raw.accounts.find((a) => String(a.email).toLowerCase() === email);
      cipherB64 = existing?.cipherB64 || '';
    }
    const nextEntry = {
      fullName: String(payload?.fullName || ''),
      email,
      planTier: String(payload?.planTier || 'free'),
      cipherB64,
    };
    const filtered = raw.accounts.filter((a) => String(a.email).toLowerCase() !== email);
    const nextRaw = {
      autoLogin: payload?.autoLogin !== undefined ? Boolean(payload.autoLogin) : raw.autoLogin,
      lastEmail: email,
      accounts: [nextEntry, ...filtered].slice(0, 5),
    };
    writeVaultRaw(nextRaw);
    return loadDecryptedVault();
  });
  ipcMain.handle('vault:setAutoLogin', (_e, enabled) => {
    const raw = readVaultRaw();
    raw.autoLogin = Boolean(enabled);
    writeVaultRaw(raw);
    return loadDecryptedVault();
  });
  ipcMain.handle('vault:remove', (_e, targetEmail) => {
    const clean = String(targetEmail || '').trim().toLowerCase();
    const raw = readVaultRaw();
    raw.accounts = raw.accounts.filter((a) => String(a.email).toLowerCase() !== clean);
    if (raw.lastEmail === clean) raw.lastEmail = raw.accounts[0]?.email || '';
    writeVaultRaw(raw);
    return loadDecryptedVault();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  engine.disconnect();
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    isQuitting = true;
    engine.disconnect();
    app.quit();
  });
}

process.on('uncaughtException', (err) => {
  logMain(`[fatal] uncaughtException: ${err?.stack || err?.message || err}`);
  engine.log(`[main] fatal error: ${err?.message || err}`);
  engine.disconnect();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
