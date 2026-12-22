'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hubBridge', {
  getState: () => ipcRenderer.invoke('hub:get-state'),
  saveSettings: (input) => ipcRenderer.invoke('hub:save-settings', input),
  setAutoStart: (enabled) => ipcRenderer.invoke('hub:set-auto-start', enabled),
  backupNow: () => ipcRenderer.invoke('hub:backup-now'),
  openHub: () => ipcRenderer.invoke('hub:open-hub'),
  openSiteUpdates: () => ipcRenderer.invoke('hub:open-site-updates'),
  openSiteUpdatesInBrowser: () => ipcRenderer.invoke('hub:open-site-updates-browser'),
  saveSiteToken: (input) => ipcRenderer.invoke('hub:save-site-token', input),
  clearSiteToken: () => ipcRenderer.invoke('hub:clear-site-token'),
  copyAddress: () => ipcRenderer.invoke('hub:copy-address'),
  copyOwnerCode: () => ipcRenderer.invoke('hub:copy-owner-code'),
  onState: (callback) => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('hub:state', listener);
    return () => ipcRenderer.removeListener('hub:state', listener);
  }
});
