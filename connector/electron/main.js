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
  safeStorage,
  shell
} from 'electron';
import { Connector } from '../src/connector.js';
import { aiKeysForRequest, mergeAiKeyInput, normalizeStoredAiKeys } from '../src/ai-keys.js';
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
let state = {};
let quitting = false;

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

const snapshot = () => ({
  hubUrl: state.hubUrl || '',
  deviceName: state.deviceName || '',
  folder: state.folder || '',
  folderLabel: folderLabelFor(state.folder),
  paired: Boolean(state.deviceId && state.deviceToken && state.privateKeyPem),
  aiKeyStatus: { gemini: Boolean(state.aiKeys && state.aiKeys.gemini), groq: Boolean(state.aiKeys && state.aiKeys.groq) },
  pairing: uiState.pairing,
  running: uiState.running,
  busy: uiState.busy,
  error: uiState.error,
  lastEvent: uiState.lastEvent
});

function broadcast() {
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
    width: 660,
    height: 760,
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

function createTray() {
  const trayIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(trayIcon.isEmpty() ? nativeImage.createEmpty() : trayIcon);
  tray.setToolTip('Nerdvark Connector');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Nerdvark Connector', click: () => showStatusWindow() },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        quitting = true;
        app.quit();
      }
    }
  ]));
  tray.on('click', () => showStatusWindow());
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
        uiState.lastEvent = `You chose Allow once. Sent ${event.snippetCount || 0} short snippet${event.snippetCount === 1 ? '' : 's'} and cleared them from memory.`;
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
  return { ok: true, aiKeyStatus: { gemini: Boolean(nextKeys.gemini), groq: Boolean(nextKeys.groq) } };
});

ipcMain.handle('connector:remove-ai-key', async (_event, provider) => {
  if (!['gemini', 'groq', 'all'].includes(provider)) return { ok: false, error: 'Unknown key.' };
  const nextKeys = normalizeStoredAiKeys(state.aiKeys || {});
  if (provider === 'all') {
    delete nextKeys.gemini;
    delete nextKeys.groq;
  } else {
    delete nextKeys[provider];
  }
  const nextState = { ...state };
  if (nextKeys.gemini || nextKeys.groq) nextState.aiKeys = nextKeys;
  else delete nextState.aiKeys;
  try {
    await store.save(nextState);
  } catch (error) {
    return { ok: false, error: readableError(error) };
  }
  state = nextState;
  if (connector) connector.setAiKeys(nextKeys);
  const label = provider === 'gemini' ? 'Gemini' : (provider === 'groq' ? 'Groq' : 'AI');
  uiState.lastEvent = provider === 'all'
    ? 'AI keys removed from this computer.'
    : `${label} key removed from this computer.`;
  broadcast();
  return { ok: true, aiKeyStatus: { gemini: Boolean(nextKeys.gemini), groq: Boolean(nextKeys.groq) } };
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
    try {
      state = (await store.load()) || {};
    } catch {
      state = {};
    }
    const storedAiKeys = aiKeysForRequest(state.aiKeys);
    if (storedAiKeys) state.aiKeys = storedAiKeys;
    else delete state.aiKeys;
    try {
      buildConnector();
    } catch (error) {
      connector = null;
      uiState.error = readableError(error);
      uiState.lastEvent = uiState.error;
    }
    createTray();
    showStatusWindow();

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
