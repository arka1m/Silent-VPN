const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage } = require('electron');
const path = require('node:path');
const { SilentDesktopEngine } = require('./engine.cjs');

const engine = new SilentDesktopEngine();
let mainWindow = null;
let tray = null;
let isQuitting = false;

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 780,
    minWidth: 980,
    minHeight: 660,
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
  const img = nativeImage.createFromPath(iconPath);
  tray = new Tray(img.resize({ width: 16, height: 16 }));
  tray.setToolTip('SILENT VPN — Stay Private. Stay Silent.');
  const menu = Menu.buildFromTemplate([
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
      click: () => {
        const st = engine.disconnect();
        mainWindow?.webContents.send('engine:status', st);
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
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  setupTray();

  ipcMain.handle('engine:status', () => engine.getStatus());
  ipcMain.handle('engine:keygen', () => engine.generateKeypair());
  ipcMain.handle('engine:hasKey', (_e, pubKey) => engine.hasLocalPrivateKey(pubKey));
  ipcMain.handle('engine:installXray', () =>
    engine.installXray((st) => mainWindow?.webContents.send('engine:status', st))
  );
  ipcMain.handle('engine:connect', (_e, payload) => engine.connect(payload));
  ipcMain.handle('engine:disconnect', () => engine.disconnect());
  ipcMain.handle('engine:publicIp', () => engine.checkPublicIp());
});

app.on('before-quit', () => {
  isQuitting = true;
  engine.disconnect();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
