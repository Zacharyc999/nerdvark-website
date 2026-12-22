import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  powerMonitor,
  safeStorage,
  shell
} from 'electron';
import { Connector } from '../src/connector.js';
import {
  AI_KEY_PROVIDERS,
  AI_MODEL_PROVIDERS,
  aiKeyLabel,
  aiKeyStatusFor,
  aiKeysForRequest,
  mergeAiKeyInput,
  mergeModelsInput,
  modelsForRequest,
  normalizeStoredAiKeys,
  normalizeStoredModels,
  validateAiKey
} from '../src/ai-keys.js';
import { testAiKey } from '../src/key-test.js';
import { checkOllamaModels, mergeLocalModelInput, normalizeLocalModel } from '../src/local-model.js';
import { ActivityLog } from '../src/activity-log.js';
import { checkForUpdates, isAllowedReleaseUrl } from '../src/updates.js';
import { createSampleFolder } from '../src/sample-folder.js';
import { resolveAllowedFolder } from '../src/search.js';
import { SecureStore } from './secure-store.js';
import { runElectronSmokeTest } from './smoke.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconPath = path.join(__dirname, 'assets', 'icon.png');
const preloadPath = path.join(__dirname, 'preload.cjs');

const SMOKE_MODE = process.argv.includes('--smoke-test');
const smokeUserData = SMOKE_MODE ? path.join(os.tmpdir(), `nerdvark-connector-smoke-${process.pid}`) : null;
if (smokeUserData) {
  // Keep the smoke test away from any real connector profile and its encrypted secrets.
  fs.mkdirSync(smokeUserData, { recursive: true });
  app.setPath('userData', smokeUserData);
}

let tray = null;
let statusWindow = null;
let approvalWindow = null;
let approvalResolve = null;
let connector = null;
let runController = null;
let runPromise = null;
let store = null;
let activityLog = null;
let state = {};
let quitting = false;
let updateState = null;

const finishSmoke = (code) => {
  quitting = true;
  if (smokeUserData) {
    try {
      fs.rmSync(smokeUserData, { recursive: true, force: true });
    } catch {
      // The OS will clean the temporary folder if Electron still holds a file handle.
    }
  }
  app.exit(code);
};

const uiState = {
  running: false,
  busy: false,
  error: '',
  lastEvent: 'Not started yet.',
  pairing: null
};

const folderLabelFor = (folder) => {
  if (typeof folder !== 'string' || !folder.trim()) return '';
  return (path.basename(path.resolve(folder)) || 'Folder').slice(0, 60);
};

const readableError = (error) => (error instanceof Error && error.message ? error.message : 'Something went wrong. Please try again.');

const autoStartEnabled = () => state.autoStart !== false;

const snapshot = () => ({
  hubUrl: state.hubUrl || '',
  deviceName: state.deviceName || '',
  folder: state.folder || '',
  folderLabel: folderLabelFor(state.folder),
  paired: Boolean(state.deviceId && state.deviceToken && state.privateKeyPem),
  aiKeyStatus: aiKeyStatusFor(state.aiKeys),
  models: modelsForRequest(state.models) || {},
  localModel: normalizeLocalModel(state.localModel),
  autoStart: autoStartEnabled(),
  update: updateState ? {
    ok: Boolean(updateState.ok),
    error: updateState.error || '',
    available: Boolean(updateState.available),
    currentVersion: updateState.currentVersion || '',
    latestVersion: updateState.latestVersion || '',
    downloadUrl: updateState.downloadUrl || '',
    releaseUrl: updateState.releaseUrl || '',
    message: updateState.ok ? updateState.message : updateState.error
  } : null,
  activityLog: activityLog ? activityLog.list() : [],
  pairing: uiState.pairing,
  running: uiState.running,
  busy: uiState.busy,
  error: uiState.error,
  lastEvent: uiState.lastEvent
});

function broadcast() {
  updateTrayMenu();
  if (!statusWindow || statusWindow.isDestroyed()) return;
  try {
    statusWindow.webContents.send('connector:state', snapshot());
  } catch {
    // Window is closing.
  }
}

function showStatusWindow() {
  if (statusWindow && !statusWindow.isDestroyed()) {
    statusWindow.show();
    statusWindow.focus();
    return;
  }
  statusWindow = new BrowserWindow({
    width: 700,
    height: 860,
    minWidth: 480,
    minHeight: 580,
    title: 'Nerdvark Connector',
    icon: iconPath,
    backgroundColor: '#f4f1e9',
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  statusWindow.setMenuBarVisibility(false);
  statusWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  statusWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  statusWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      statusWindow.hide();
    }
  });
  statusWindow.on('closed', () => {
    statusWindow = null;
  });
  statusWindow.once('ready-to-show', () => statusWindow.show());
  statusWindow.loadFile(path.join(__dirname, 'status.html')).catch(() => {});
}

function openUpdateUrl(rawUrl) {
  if (!isAllowedReleaseUrl(rawUrl)) return false;
  shell.openExternal(String(rawUrl)).catch(() => {});
  return true;
}

function applyAutoStart(enabled) {
  if (SMOKE_MODE) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      openAsHidden: true,
      args: process.platform === 'darwin' ? [] : ['--hidden']
    });
  } catch {
    // Some Linux desktops do not support login items. The rest of the app still works.
  }
}

async function setAutoStart(enabled) {
  const next = { ...state, autoStart: Boolean(enabled) };
  try {
    if (store) await store.save(next);
  } catch (error) {
    uiState.error = readableError(error);
    updateTrayMenu();
    broadcast();
    if (statusWindow && !statusWindow.isDestroyed()) {
      dialog.showMessageBox(statusWindow, { type: 'warning', title: 'Nerdvark Connector', message: uiState.error, buttons: ['OK'] }).catch(() => {});
    }
    return { ok: false, error: uiState.error };
  }
  state = next;
  applyAutoStart(enabled);
  uiState.error = '';
  uiState.lastEvent = enabled
    ? 'Nerdvark Connector will start when you sign in.'
    : 'Nerdvark Connector will not start when you sign in.';
  broadcast();
  return { ok: true, autoStart: Boolean(enabled) };
}

async function runUpdateCheck({ manual = false } = {}) {
  if (SMOKE_MODE) return { ok: false, error: 'Update checks are off in smoke mode.' };
  const result = await checkForUpdates({ currentVersion: app.getVersion() }).catch((error) => ({ ok: false, error: readableError(error) }));
  if (result.ok) updateState = result;
  if (manual) {
    const owner = statusWindow && !statusWindow.isDestroyed() ? statusWindow : undefined;
    if (!result.ok) {
      dialog.showMessageBox(owner, { type: 'warning', title: 'Nerdvark Connector', message: result.error || 'Could not check for updates.', buttons: ['OK'] }).catch(() => {});
    } else if (result.available) {
      const shown = await dialog.showMessageBox(owner, {
        type: 'info',
        title: 'Update ready',
        message: `Nerdvark Connector ${result.latestVersion} is ready. You have ${result.currentVersion}.`,
        detail: result.downloadUrl && result.downloadUrl !== result.releaseUrl
          ? 'Press Download to open the installer for this computer in your browser.'
          : 'Press Download to open the releases page in your browser.',
        buttons: ['Download', 'Later'],
        defaultId: 0,
        cancelId: 1
      }).catch(() => ({ response: 1 }));
      if (shown.response === 0) openUpdateUrl(result.downloadUrl || result.releaseUrl);
    } else {
      dialog.showMessageBox(owner, { type: 'info', title: 'Nerdvark Connector', message: result.message, buttons: ['OK'] }).catch(() => {});
    }
  } else if (result.ok && result.available) {
    uiState.lastEvent = `Update ${result.latestVersion} is ready. Open the tray menu to download it.`;
  }
  updateTrayMenu();
  if (statusWindow && !statusWindow.isDestroyed()) {
    try {
      statusWindow.webContents.send('connector:state', snapshot());
    } catch {
      // Window is closing.
    }
  }
  return result;
}

function updateTrayMenu() {
  if (!tray) return;
  const statusLine = connector && connector.paired
    ? (uiState.running ? 'Waiting for questions' : 'Paired, paused')
    : 'Not paired yet';
  tray.setToolTip(`Nerdvark Connector: ${statusLine}`);
  const template = [
    { label: `Nerdvark Connector: ${statusLine}`, enabled: false },
    { label: 'Open Nerdvark Connector', click: () => showStatusWindow() },
    {
      label: 'Open Hub',
      enabled: Boolean(state.hubUrl),
      click: () => {
        if (!state.hubUrl) return;
        try {
          const url = new URL(state.hubUrl);
          if (url.protocol === 'https:' || url.protocol === 'http:') shell.openExternal(url.href).catch(() => {});
        } catch {
          // Ignore a bad saved URL.
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Start when I sign in',
      type: 'checkbox',
      checked: autoStartEnabled(),
      click: (item) => { setAutoStart(Boolean(item.checked)).catch(() => {}); }
    },
    {
      label: updateState && updateState.ok && updateState.available
        ? `Download update (v${updateState.latestVersion})`
        : 'Check for updates',
      click: () => {
        if (updateState && updateState.ok && updateState.available) {
          openUpdateUrl(updateState.downloadUrl || updateState.releaseUrl);
        } else {
          runUpdateCheck({ manual: true }).catch(() => {});
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        quitting = true;
        app.quit();
      }
    }
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  const trayIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(trayIcon.isEmpty() ? nativeImage.createEmpty() : trayIcon);
  tray.on('click', () => showStatusWindow());
  updateTrayMenu();
}

function resolveApproval(decision) {
  const win = approvalWindow;
  const resolve = approvalResolve;
  approvalWindow = null;
  approvalResolve = null;
  if (resolve) resolve(decision === 'allow_once' ? 'allow_once' : 'deny');
  if (win && !win.isDestroyed()) win.close();
}

function requestApproval(payload) {
  if (quitting) return Promise.resolve('deny');
  if (approvalWindow && !approvalWindow.isDestroyed()) {
    // Only one approval window can exist at a time. Any unexpected second request is denied, never auto-approved.
    return Promise.resolve('deny');
  }
  return new Promise((resolve) => {
    approvalResolve = resolve;
    const win = new BrowserWindow({
      width: 640,
      height: 720,
      minWidth: 460,
      minHeight: 520,
      title: 'Nerdvark Connector: Allow once?',
      icon: iconPath,
      backgroundColor: '#f4f1e9',
      show: false,
      alwaysOnTop: true,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false
      }
    });
    approvalWindow = win;
    win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => {
      if (approvalWindow === win) approvalWindow = null;
      if (approvalResolve) {
        const pendingResolve = approvalResolve;
        approvalResolve = null;
        pendingResolve('deny');
      }
    });
    win.webContents.once('did-finish-load', () => {
      if (win.isDestroyed()) return;
      win.webContents.send('approval:request', {
        requestId: payload.requestId,
        question: payload.question,
        deviceName: payload.deviceName,
        folderLabel: payload.folderLabel,
        expiresAt: payload.expiresAt,
        snippets: payload.snippets.map((snippet) => ({ file: snippet.file, text: snippet.text }))
      });
    });
    win.loadFile(path.join(__dirname, 'approval.html')).catch(() => {
      if (approvalWindow === win) resolveApproval('deny');
    });
  });
}

function handleStatus(event) {
  if (!event || typeof event !== 'object') return;
  switch (event.type) {
    case 'request':
      uiState.lastEvent = 'A question arrived. Searching the allowed folder on this computer.';
      break;
    case 'result':
      if (event.decision === 'allow_once') {
        uiState.lastEvent = event.local
          ? `You chose Allow once. The local Ollama model answered from the approved snippets on this computer. Nothing was sent to a cloud AI.`
          : `You chose Allow once. Sent ${event.snippetCount || 0} short snippet${event.snippetCount === 1 ? '' : 's'} and cleared them from memory.`;
      } else if (event.decision === 'deny') {
        uiState.lastEvent = 'You chose Deny. Nothing was sent.';
      } else {
        uiState.lastEvent = 'No matching text was found. Nothing was sent.';
      }
      break;
    case 'result_failed':
      uiState.lastEvent = `Could not send the result: ${event.message || 'connection problem'}`;
      break;
    case 'approval_error':
      uiState.lastEvent = 'The approval window did not finish. That request was denied.';
      break;
    case 'local_fallback':
      uiState.lastEvent = 'Ollama did not answer, so the connector fell back to your AI key path for that request.';
      break;
    case 'expired':
      uiState.lastEvent = 'A request had already expired and was ignored.';
      break;
    case 'error':
      uiState.lastEvent = `Connection problem: ${event.message || 'unknown error'}. Retrying.`;
      break;
    case 'unpaired':
      uiState.lastEvent = 'Disconnected from the Hub. Pair this computer again.';
      break;
    default:
      break;
  }
  broadcast();
}

function buildConnector() {
  if (!state.hubUrl) {
    connector = null;
    return null;
  }
  try {
    connector = new Connector({
      hubUrl: state.hubUrl,
      folder: state.folder || '',
      deviceName: state.deviceName || '',
      state: { ...state },
      localModel: normalizeLocalModel(state.localModel),
      activityLog,
      persist: async (nextState) => {
        state = { ...nextState };
        await store.save(state);
      },
      approver: requestApproval,
      onStatus: handleStatus
    });
    return connector;
  } catch (error) {
    connector = null;
    throw error;
  }
}

async function stopRunning() {
  if (runController) runController.abort();
  if (approvalResolve) resolveApproval('deny');
  if (runPromise) {
    try {
      await runPromise;
    } catch {
      // Already reported through handleStatus / catch below.
    }
    runPromise = null;
  }
  runController = null;
  uiState.running = false;
  broadcast();
}

function startRunning() {
  if (!connector || !connector.paired || runController) return;
  const current = connector;
  runController = new AbortController();
  uiState.running = true;
  uiState.error = '';
  uiState.lastEvent = 'Connector is running. Waiting for questions from the Hub.';
  broadcast();
  runPromise = current.run({ signal: runController.signal }).then(() => {
    if (connector !== current) return;
    runController = null;
    runPromise = null;
    uiState.running = false;
    broadcast();
  }).catch(async (error) => {
    if (connector !== current) return;
    runController = null;
    runPromise = null;
    uiState.running = false;
    if (error && (error.code === 'device_unauthenticated' || error.status === 401)) {
      const nextState = { ...state };
      delete nextState.deviceId;
      delete nextState.deviceToken;
      delete nextState.pendingPairing;
      state = nextState;
      try {
        await store.save(state);
      } catch {
        // The next pairing retries the save.
      }
      uiState.error = 'This computer was disconnected from the Hub. Pair it again to reconnect.';
      uiState.lastEvent = uiState.error;
      showStatusWindow();
    } else {
      uiState.error = readableError(error);
      uiState.lastEvent = uiState.error;
    }
    broadcast();
  });
}

const isHubVerificationUrl = (rawUrl) => {
  try {
    const target = new URL(String(rawUrl));
    const hubUrl = state.hubUrl || (connector && connector.api && connector.api.baseUrl) || '';
    const hub = new URL(hubUrl);
    return target.origin === hub.origin && (target.protocol === 'https:' || target.protocol === 'http:');
  } catch {
    return false;
  }
};

function openVerificationUrl(rawUrl) {
  if (!isHubVerificationUrl(rawUrl)) return false;
  shell.openExternal(String(rawUrl)).catch(() => {});
  return true;
}

ipcMain.handle('connector:get-state', () => snapshot());

ipcMain.handle('connector:choose-folder', async () => {
  if (uiState.busy) return { ok: false, error: 'Wait for the current pairing step to finish.' };
  const owner = statusWindow && !statusWindow.isDestroyed() ? statusWindow : undefined;
  const picked = await dialog.showOpenDialog(owner, {
    title: 'Choose one folder for Nerdvark Connector (read-only)',
    buttonLabel: 'Allow this folder (read-only)',
    properties: ['openDirectory'],
    defaultPath: state.folder || undefined
  });
  if (picked.canceled || picked.filePaths.length === 0) return { ok: false, canceled: true };
  try {
    const folder = await resolveAllowedFolder(picked.filePaths[0]);
    await stopRunning();
    state = { ...state, folder };
    await store.save(state);
    buildConnector();
    uiState.error = '';
    uiState.lastEvent = 'Folder chosen. The connector only reads plain-text files in this folder.';
    if (connector && connector.paired) startRunning();
    broadcast();
    return { ok: true, folder };
  } catch (error) {
    uiState.error = readableError(error);
    broadcast();
    return { ok: false, error: uiState.error };
  }
});

ipcMain.handle('connector:create-sample-folder', async () => {
  if (uiState.busy) return { ok: false, error: 'Wait for the current pairing step to finish.' };
  try {
    let baseDir;
    if (SMOKE_MODE) {
      baseDir = app.getPath('userData');
    } else {
      try {
        baseDir = app.getPath('documents');
      } catch {
        baseDir = app.getPath('home');
      }
    }
    const samplePath = await createSampleFolder(baseDir);
    const folder = await resolveAllowedFolder(samplePath);
    await stopRunning();
    state = { ...state, folder };
    await store.save(state);
    buildConnector();
    uiState.error = '';
    uiState.lastEvent = `Sample folder ready: ${folder}. Try asking "What is the launch date?"`;
    if (connector && connector.paired) startRunning();
    broadcast();
    return { ok: true, folder };
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }
});

ipcMain.handle('connector:start-pairing', async (_event, input) => {
  if (uiState.busy) return { ok: false, error: 'Pairing is already in progress.' };
  const hubUrl = String(input && input.hubUrl ? input.hubUrl : '').trim();
  const deviceName = String(input && input.deviceName ? input.deviceName : '').trim();
  if (!deviceName) return { ok: false, error: 'Give this computer a name first.' };
  if (deviceName.length > 60) return { ok: false, error: 'Use 60 characters or fewer for the computer name.' };
  if (!state.folder) return { ok: false, error: 'Choose one allowed folder first.' };
  try {
    await resolveAllowedFolder(state.folder);
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }

  try {
    await stopRunning();
  } catch {
    // Ignore stop issues; pairing restarts the loop.
  }
  uiState.busy = true;
  uiState.error = '';
  uiState.pairing = null;
  uiState.lastEvent = 'Contacting the Hub to start pairing…';
  const nextState = { ...state, hubUrl, deviceName };
  // A new pairing always uses a fresh device key. The old computer is removed on the Hub separately.
  delete nextState.deviceId;
  delete nextState.deviceToken;
  delete nextState.publicKey;
  delete nextState.privateKeyPem;
  delete nextState.pendingPairing;
  state = nextState;
  broadcast();

  try {
    buildConnector();
    const result = await connector.pair({
      onCode: (info) => {
        uiState.pairing = info;
        uiState.lastEvent = 'Pairing code ready. Approve this computer in your browser.';
        broadcast();
        openVerificationUrl(info.verificationUrl);
      }
    });
    state = { ...connector.state };
    await store.save(state);
    uiState.pairing = null;
    uiState.busy = false;
    uiState.error = '';
    uiState.lastEvent = `Paired as "${result.deviceName}". Connector is running.`;
    broadcast();
    startRunning();
    return { ok: true };
  } catch (error) {
    uiState.pairing = null;
    uiState.busy = false;
    uiState.error = readableError(error);
    uiState.lastEvent = uiState.error;
    broadcast();
    return { ok: false, error: uiState.error };
  }
});

ipcMain.handle('connector:save-ai-keys', async (_event, input) => {
  const merged = mergeAiKeyInput(input, state.aiKeys || {});
  if (merged.error) return { ok: false, error: merged.error };
  const nextKeys = merged.keys;
  const nextState = { ...state, aiKeys: nextKeys };
  try {
    await store.save(nextState);
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }
  state = nextState;
  if (connector) connector.setAiKeys(nextKeys);
  uiState.lastEvent = 'AI keys saved encrypted on this computer only. They are sent only when you press Allow once.';
  broadcast();
  return { ok: true, aiKeyStatus: aiKeyStatusFor(nextKeys) };
});

ipcMain.handle('connector:save-models', async (_event, input) => {
  const merged = mergeModelsInput(input && typeof input === 'object' ? input : {}, state.models || {});
  if (merged.error) return { ok: false, error: merged.error };
  const nextModels = merged.models;
  const nextState = { ...state };
  if (Object.keys(nextModels).length) nextState.models = nextModels;
  else delete nextState.models;
  try {
    await store.save(nextState);
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }
  state = nextState;
  if (connector) connector.setModels(nextModels);
  broadcast();
  return { ok: true, models: nextModels };
});

ipcMain.handle('connector:get-activity-log', async () => {
  if (!activityLog) return { ok: true, rows: [] };
  try {
    const rows = await activityLog.reload();
    return { ok: true, rows };
  } catch (error) {
    return { ok: false, error: readableError(error), rows: activityLog.list() };
  }
});

ipcMain.handle('connector:clear-activity-log', async () => {
  if (!activityLog) return { ok: true, cleared: 0, rows: [] };
  try {
    const result = await activityLog.clear();
    uiState.lastEvent = 'Receipt log cleared on this computer.';
    broadcast();
    return { ok: true, cleared: result.cleared, rows: [] };
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }
});

ipcMain.handle('connector:local-check', async () => checkOllamaModels());

ipcMain.handle('connector:save-local-model', async (_event, input) => {
  const merged = mergeLocalModelInput(input, state.localModel || {});
  if (merged.error) return { ok: false, error: merged.error };
  const nextLocal = merged.localModel;
  const nextState = { ...state };
  if (nextLocal.model) nextState.localModel = nextLocal;
  else delete nextState.localModel;
  try {
    await store.save(nextState);
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }
  state = nextState;
  if (connector) connector.setLocalModel(nextLocal);
  uiState.lastEvent = nextLocal.enabled
    ? 'Ollama on this computer is on. After you press Allow once, the connector asks Ollama before using a cloud AI key.'
    : 'Ollama on this computer is off. Answers use your AI keys.';
  broadcast();
  return { ok: true, localModel: nextLocal };
});

ipcMain.handle('connector:remove-ai-key', async (_event, provider) => {
  if (![...AI_KEY_PROVIDERS, 'all'].includes(provider)) return { ok: false, error: 'Unknown key.' };
  const nextKeys = normalizeStoredAiKeys(state.aiKeys || {});
  if (provider === 'all') {
    for (const name of AI_KEY_PROVIDERS) delete nextKeys[name];
  } else {
    delete nextKeys[provider];
  }
  const nextState = { ...state };
  if (AI_KEY_PROVIDERS.some((name) => nextKeys[name])) nextState.aiKeys = nextKeys;
  else delete nextState.aiKeys;
  try {
    await store.save(nextState);
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }
  state = nextState;
  if (connector) connector.setAiKeys(nextKeys);
  uiState.lastEvent = provider === 'all'
    ? 'AI keys removed from this computer.'
    : `${aiKeyLabel(provider)} key removed from this computer.`;
  broadcast();
  return { ok: true, aiKeyStatus: aiKeyStatusFor(nextKeys) };
});

ipcMain.handle('connector:test-ai-key', async (_event, input) => {
  const provider = typeof input?.provider === 'string' ? input.provider : '';
  if (!AI_KEY_PROVIDERS.includes(provider)) return { ok: false, message: 'Choose a key type first.' };
  const label = aiKeyLabel(provider);
  let key = typeof input?.key === 'string' ? input.key.trim() : '';
  if (!key) key = state.aiKeys && state.aiKeys[provider] ? state.aiKeys[provider] : '';
  if (!key) return { ok: false, message: `Paste or save a ${label} key first, then press Test.` };
  if (!validateAiKey(provider, key)) return { ok: false, message: `That ${label} key does not look valid. Check it and try again.` };
  let model = '';
  if (AI_MODEL_PROVIDERS.includes(provider) && typeof input?.model === 'string' && input.model.trim()) {
    const checked = mergeModelsInput({ [provider]: input.model }, {});
    if (checked.error) return { ok: false, message: checked.error };
    model = checked.models[provider] || '';
  }
  return testAiKey(provider, key, model);
});

ipcMain.handle('connector:check-updates', async () => {
  if (SMOKE_MODE) return { ok: false, error: 'Update checks are off in smoke mode.' };
  const result = await runUpdateCheck({ manual: false });
  return result;
});

ipcMain.handle('connector:open-update', (_event, rawUrl) => {
  const fallback = updateState && updateState.releaseUrl ? updateState.releaseUrl : '';
  const target = isAllowedReleaseUrl(rawUrl) ? rawUrl : fallback;
  return openUpdateUrl(target);
});

ipcMain.handle('connector:open-external', (_event, rawUrl) => {
  if (!isHubVerificationUrl(rawUrl)) return false;
  return openVerificationUrl(rawUrl);
});

ipcMain.handle('approval:respond', (event, input) => {
  if (!approvalWindow || event.sender !== approvalWindow.webContents) return { ok: false };
  resolveApproval(input && input.decision);
  return { ok: true };
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showStatusWindow());

  app.whenReady().then(async () => {
    const encryptionBackend = {
      isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
      encryptString: async (value) => (await safeStorage.encryptStringAsync(String(value))).toString('base64'),
      decryptString: async (ciphertext) => {
        const decrypted = await safeStorage.decryptStringAsync(Buffer.from(String(ciphertext), 'base64'));
        return decrypted && typeof decrypted.result === 'string' ? decrypted.result : '';
      }
    };
    store = new SecureStore({ directory: app.getPath('userData'), backend: encryptionBackend });
    activityLog = new ActivityLog({ filePath: path.join(app.getPath('userData'), 'activity-log.json') });
    try {
      await activityLog.reload();
    } catch {
      // A damaged local receipt log starts empty and never blocks the connector.
    }
    try {
      state = (await store.load()) || {};
    } catch {
      state = {};
    }
    const storedAiKeys = aiKeysForRequest(state.aiKeys);
    if (storedAiKeys) state.aiKeys = storedAiKeys;
    else delete state.aiKeys;
    const storedModels = normalizeStoredModels(state.models);
    if (Object.keys(storedModels).length) state.models = storedModels;
    else delete state.models;
    const storedLocalModel = normalizeLocalModel(state.localModel);
    if (storedLocalModel.model) state.localModel = storedLocalModel;
    else delete state.localModel;
    try {
      buildConnector();
    } catch (error) {
      connector = null;
      uiState.error = readableError(error);
      uiState.lastEvent = uiState.error;
    }
    applyAutoStart(autoStartEnabled());
    createTray();
    const startHidden = !SMOKE_MODE && process.argv.includes('--hidden');
    if (!startHidden) showStatusWindow();

    if (connector && connector.paired) {
      try {
        await resolveAllowedFolder(state.folder || '');
        startRunning();
      } catch {
        uiState.error = 'The allowed folder is missing or cannot be read. Choose it again.';
        uiState.lastEvent = uiState.error;
      }
    } else if (!uiState.error) {
      uiState.lastEvent = 'Not paired yet. Choose one folder, then pair with your Hub account.';
    }
    broadcast();

    if (!SMOKE_MODE) {
      powerMonitor.on('suspend', () => {
        uiState.lastEvent = 'Computer went to sleep. Connector paused until it wakes.';
        stopRunning().catch(() => {});
        broadcast();
      });
      powerMonitor.on('resume', () => {
        if (connector && connector.paired) {
          uiState.lastEvent = 'Computer woke up. Reconnecting to the Hub.';
          startRunning();
        }
        broadcast();
      });
      const updateTimer = setTimeout(() => {
        runUpdateCheck({ manual: false }).catch(() => {});
      }, 8000);
      if (updateTimer.unref) updateTimer.unref();
    }

    if (SMOKE_MODE) {
      try {
        await runElectronSmokeTest({
          store,
          requestApproval,
          getStatusWindow: () => statusWindow,
          getApprovalWindow: () => approvalWindow,
          userDataDir: smokeUserData
        });
        console.log('[electron-smoke] PASS');
        finishSmoke(0);
      } catch (error) {
        console.error('[electron-smoke] FAIL', error instanceof Error ? error.stack || error.message : String(error));
        finishSmoke(1);
      }
    }
  }).catch((error) => {
    if (SMOKE_MODE) {
      console.error('[electron-smoke] FAIL', error instanceof Error ? error.stack || error.message : String(error));
      finishSmoke(1);
    } else {
      console.error(error);
    }
  });

  app.on('activate', () => showStatusWindow());

  app.on('before-quit', () => {
    quitting = true;
    if (runController) runController.abort();
    if (approvalResolve) resolveApproval('deny');
  });

  app.on('window-all-closed', () => {
    // Stay in the tray until the user chooses Quit.
  });
}
