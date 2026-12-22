'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('connectorBridge', {
  getState: () => ipcRenderer.invoke('connector:get-state'),
  chooseFolder: () => ipcRenderer.invoke('connector:choose-folder'),
  createSampleFolder: () => ipcRenderer.invoke('connector:create-sample-folder'),
  startPairing: (input) => ipcRenderer.invoke('connector:start-pairing', input),
  saveAiKeys: (input) => ipcRenderer.invoke('connector:save-ai-keys', input),
  saveModels: (input) => ipcRenderer.invoke('connector:save-models', input),
  getActivityLog: () => ipcRenderer.invoke('connector:get-activity-log'),
  clearActivityLog: () => ipcRenderer.invoke('connector:clear-activity-log'),
  checkOllama: () => ipcRenderer.invoke('connector:local-check'),
  saveLocalModel: (input) => ipcRenderer.invoke('connector:save-local-model', input),
  removeAiKey: (provider) => ipcRenderer.invoke('connector:remove-ai-key', provider),
  testAiKey: (input) => ipcRenderer.invoke('connector:test-ai-key', input),
  checkUpdates: () => ipcRenderer.invoke('connector:check-updates'),
  openUpdate: (url) => ipcRenderer.invoke('connector:open-update', url),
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
