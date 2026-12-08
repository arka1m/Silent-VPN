const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('silentDesktop', {
  getStatus: () => ipcRenderer.invoke('engine:status'),
  keygen: () => ipcRenderer.invoke('engine:keygen'),
  hasKey: (pubKey) => ipcRenderer.invoke('engine:hasKey', pubKey),
  installXray: () => ipcRenderer.invoke('engine:installXray'),
  installTun: () => ipcRenderer.invoke('engine:installTun'),
  relaunchAdmin: () => ipcRenderer.invoke('engine:relaunchAdmin'),
  connect: (payload) => ipcRenderer.invoke('engine:connect', payload),
  disconnect: () => ipcRenderer.invoke('engine:disconnect'),
  publicIp: () => ipcRenderer.invoke('engine:publicIp'),
  diagnose: (payload) => ipcRenderer.invoke('engine:diagnose', payload),
  loadVault: () => ipcRenderer.invoke('vault:load'),
  saveVault: (payload) => ipcRenderer.invoke('vault:save', payload),
  setAutoLogin: (enabled) => ipcRenderer.invoke('vault:setAutoLogin', enabled),
  removeVaultAccount: (email) => ipcRenderer.invoke('vault:remove', email),
  onStatus: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('engine:status', handler);
    return () => ipcRenderer.removeListener('engine:status', handler);
  },
});
