'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('connectorBridge', {
  getState: () => ipcRenderer.invoke('connector:get-state'),
  chooseFolder: () => ipcRenderer.invoke('connector:choose-folder'),
  startPairing: (input) => ipcRenderer.invoke('connector:start-pairing', input),
  saveAiKeys: (input) => ipcRenderer.invoke('connector:save-ai-keys', input),
  removeAiKey: (provider) => ipcRenderer.invoke('connector:remove-ai-key', provider),
  openExternal: (url) => ipcRenderer.invoke('connector:open-external', url),
  onState: (callback) => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('connector:state', listener);
    return () => ipcRenderer.removeListener('connector:state', listener);
  },
  onApproval: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('approval:request', listener);
    return () => ipcRenderer.removeListener('approval:request', listener);
  },
  respondApproval: (decision) => ipcRenderer.invoke('approval:respond', { decision })
});
