import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  ipcMain,
  nativeImage,
  powerMonitor,
  safeStorage,
  shell
} from 'electron';
import {
  APP_FOLDER_NAME,
  APP_NAME,
  BACKUP_KEEP,
  LOCAL_HUB_URL,
  LOG_MAX_BYTES
} from '../src/constants.js';
import { HubSecureStore } from '../src/secure-store.js';
import { validateSiteGithubToken } from '../src/settings.js';
import { generateOwnerSetupCode, isOwnerSetupCodeFormat } from '../src/owner-format.js';
import {
  buildCloudflaredEnv,
  buildDataPaths,
  buildTunnelArgs
} from '../src/env.js';
import { checkHealth } from '../src/health.js';
import { HubRuntime } from '../src/hub-runtime.js';
import { ProcessSupervisor } from '../src/supervisor.js';
import { applyHubSettingsSave } from '../src/settings-save.js';
import { runBackup } from '../src/backup.js';
import { runHubSmokeTest } from './smoke.js';
import { requestsQuitExisting } from '../src/args.js';
import { trayTitle } from '../src/app-info.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconPath = path.join(__dirname, 'assets', 'icon.png');
const preloadPath = path.join(__dirname, 'preload.cjs');

const argValue = (flag) => {
  for (let index = 1; index < process.argv.length; index += 1) {
    const item = process.argv[index];
    if (item === flag && process.argv[index + 1]) return process.argv[index + 1];
    if (item.startsWith(`${flag}=`)) return item.slice(flag.length + 1);
  }
  return '';
};
const SMOKE_MODE = process.argv.includes('--smoke-test');
const QUIT_EXISTING = requestsQuitExisting(process.argv);
const SMOKE_REPORT = argValue('--smoke-report');
const SMOKE_ADDRESS = 'https://hub.nerdvark.com';

const smokeDir = SMOKE_MODE ? fs.mkdtempSync(path.join(os.tmpdir(), 'nerdvark-hub-smoke-')) : null;

const desktopDir = path.resolve(__dirname, '..');
const hubRootDir = path.resolve(desktopDir, '..');
const packageVersion = JSON.parse(fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf8')).version;
const APP_VERSION = app.getVersion();
const profileDir = smokeDir || path.join(app.getPath('appData'), APP_FOLDER_NAME);
fs.mkdirSync(profileDir, { recursive: true });
// Electron needs the userData directory to exist before setPath, and this keeps
// Hub data under %APPDATA%\Nerdvark Hub instead of an Electron package-name folder.
app.setPath('userData', profileDir);
const paths = buildDataPaths(profileDir);

const hubDir = app.isPackaged ? path.join(process.resourcesPath, 'hub') : path.join(hubRootDir, 'server');
const nodeExe = app.isPackaged
  ? path.join(process.resourcesPath, 'bin', 'node.exe')
  : (process.env.NERDVARK_NODE_EXE || (process.platform === 'win32' ? 'node.exe' : 'node'));
const cloudflaredExe = app.isPackaged
  ? path.join(process.resourcesPath, 'bin', 'cloudflared.exe')
  : (process.env.NERDVARK_CLOUDFLARED_EXE || path.join(desktopDir, 'runtime', 'bin', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'));

let tray = null;
let trayTooltip = '';
let statusWindow = null;
let siteUpdatesWindow = null;
let store = null;
let state = { hubAddress: '', autoStart: true, tunnelToken: '', siteGithubToken: '', ownerSetupCode: '' };
let ownerExists = false;
let platformError = '';
let lastEvent = 'Starting…';
let quitting = false;
let shutdownComplete = false;
let shutdownPromise = null;
let tunnelSupervisor = null;
let hubProcess = { state: 'stopped', error: '' };
let tunnelProcess = { state: 'stopped', error: '' };
let hubHealth = { ok: false, error: '', checkedAt: null };
let tunnelHealth = { ok: false, error: '', checkedAt: null };
let backupState = { busy: false, lastFile: '', lastError: '', lastAt: null };
let hubPollBusy = false;
let tunnelPollBusy = false;
let ownerPollBusy = false;
let currentTrayLabels = [];
const timers = [];
const hubRuntime = new HubRuntime({
  nodeExe,
  hubDir,
  paths,
  spawnImpl: spawn,
  onLog: (line) => {
    appendLog('hub', line);
    if (/Hub failed to start/i.test(line)) {
      hubProcess = { ...hubProcess, error: line };
      broadcast();
    }
  },
  onState: handleHubState
});

const smokeLog = (line) => {
  const text = String(line ?? '');
  console.log(text);
  if (SMOKE_REPORT) {
    try {
      fs.mkdirSync(path.dirname(SMOKE_REPORT), { recursive: true });
      fs.appendFileSync(SMOKE_REPORT, `${text}\n`);
    } catch {
      // A report file is optional.
    }
  }
};

const readableError = (error) => (error instanceof Error && error.message ? error.message : 'Something went wrong. Please try again.');

const redact = (line) => {
  let out = String(line ?? '');
  for (const secret of [state.tunnelToken, state.siteGithubToken, state.ownerSetupCode]) {
    if (secret && secret.length >= 8) out = out.split(secret).join('[redacted]');
  }
  return out.replace(/eyJ[A-Za-z0-9_-]{24,}/g, '[redacted-token]');
};

function appendLog(kind, line) {
  try {
    fs.mkdirSync(paths.logDir, { recursive: true });
    const file = path.join(paths.logDir, `${kind}.log`);
    try {
      if (fs.statSync(file).size > LOG_MAX_BYTES) {
        fs.rmSync(`${file}.old`, { force: true });
        fs.renameSync(file, `${file}.old`);
      }
    } catch {
      // No log yet.
    }
    fs.appendFileSync(file, `${new Date().toISOString()} ${redact(line)}\n`);
  } catch {
    // Logging must never stop the Hub.
  }
}

const OWNER_CHECK_SCRIPT = `
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const dbPath = process.env.NERDVARK_OWNER_CHECK_DB || '';
let owner = false;
if (dbPath && fs.existsSync(dbPath)) {
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 2000;');
    owner = Boolean(
      db.prepare("SELECT 1 AS found FROM users WHERE role = 'owner' LIMIT 1").get()
      || db.prepare('SELECT 1 AS found FROM owner_setup_consumed LIMIT 1').get()
    );
  } catch {
    owner = false;
  } finally {
    try { if (db) db.close(); } catch {}
  }
}
process.stdout.write(JSON.stringify({ ownerExists: owner }));
`;

function runOwnerCheck() {
  return new Promise((resolve) => {
    execFile(nodeExe, ['--input-type=module', '-e', OWNER_CHECK_SCRIPT], {
      env: { ...process.env, NERDVARK_OWNER_CHECK_DB: paths.dbPath },
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 64 * 1024
    }, (error, stdout) => {
      if (error) {
        resolve(null);
        return;
      }
      try {
        const parsed = JSON.parse(String(stdout || '').trim());
        resolve(typeof parsed.ownerExists === 'boolean' ? parsed.ownerExists : null);
      } catch {
        resolve(null);
      }
    });
  });
}

const SMOKE_OWNER_SCRIPT = `
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.env.NERDVARK_OWNER_CHECK_DB);
try {
  db.exec('PRAGMA busy_timeout = 5000;');
  db.prepare("INSERT OR IGNORE INTO users (id, username, role, created_at) VALUES ('smoke-owner', 'smoke-owner', 'owner', ?)").run(Date.now());
} finally {
  db.close();
}
`;

function seedOwnerForSmoke() {
  return new Promise((resolve, reject) => {
    execFile(nodeExe, ['--input-type=module', '-e', SMOKE_OWNER_SCRIPT], {
      env: { ...process.env, NERDVARK_OWNER_CHECK_DB: paths.dbPath },
      windowsHide: true,
      timeout: 10000,
      maxBuffer: 64 * 1024
    }, (error, _stdout, stderr) => {
      if (error) {
        reject(new Error(`Could not seed the smoke owner account: ${String(stderr || error.message).trim()}`));
        return;
      }
      resolve(true);
    });
  });
}

const autoStartEnabled = () => state.autoStart !== false;

function buildSnapshot() {
  const configured = Boolean(state.hubAddress);
  const tokenSaved = Boolean(state.tunnelToken);
  const hubOk = Boolean(hubHealth.ok);
  const tunnelOk = Boolean(tunnelHealth.ok && tunnelSupervisor && tunnelSupervisor.isRunning());
  let overall = 'Setup needed';
  if (configured) {
    if (hubOk && tunnelOk) overall = 'Online';
    else if (hubOk) overall = tokenSaved ? 'Tunnel offline' : 'Tunnel not set';
    else overall = 'Hub not healthy';
  }
  const hubLabel = !configured
    ? 'Not set up'
    : hubOk
      ? 'Healthy'
      : hubProcess.state === 'restarting'
        ? 'Restarting'
        : hubProcess.state === 'running'
          ? 'Checking'
          : 'Stopped';
  const tunnelLabel = !configured || !tokenSaved
    ? 'Not set'
    : tunnelOk
      ? 'Online'
      : tunnelProcess.state === 'running'
        ? 'Checking'
        : tunnelProcess.state === 'restarting'
          ? 'Retrying'
          : 'Offline';
  const hubError = hubHealth.error || hubProcess.error || platformError || '';
  let tunnelError = tunnelHealth.error || tunnelProcess.error || '';
  if (!tokenSaved && configured) tunnelError = 'Add the Cloudflare Tunnel token to go online.';
  return {
    appName: APP_NAME,
    version: APP_VERSION,
    hubAddress: state.hubAddress || '',
    tunnelTokenSaved: tokenSaved,
    siteGithubTokenSaved: Boolean(state.siteGithubToken),
    autoStart: autoStartEnabled(),
    ownerSetupCode: state.ownerSetupCode || '',
    ownerExists,
    configured,
    publicUrl: state.hubAddress || '',
    localUrl: LOCAL_HUB_URL,
    overall,
    hub: { label: hubLabel, ok: hubOk, process: hubProcess.state, error: hubError, generation: hubRuntime.generation },
    tunnel: { label: tunnelLabel, ok: tunnelOk, process: tunnelProcess.state, error: tunnelError },
    backup: { ...backupState },
    paths: { dataDir: paths.dataDir, dbPath: paths.dbPath, backupDir: paths.backupDir },
    lastEvent,
    platformError
  };
}

function broadcast() {
  updateTrayMenu();
  if (!statusWindow || statusWindow.isDestroyed()) return;
  try {
    statusWindow.webContents.send('hub:state', buildSnapshot());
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
    width: 760,
    height: 920,
    minWidth: 520,
    minHeight: 620,
    title: APP_NAME,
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

function applyAutoStart(enabled) {
  if (SMOKE_MODE) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      openAsHidden: true,
      args: process.platform === 'darwin' ? [] : ['--hidden']
    });
  } catch {
    // Some systems do not support login items. The rest of the app still works.
  }
}

function updateTrayMenu() {
  if (!tray) return;
  const snapshot = buildSnapshot();
  const statusLine = snapshot.overall;
  const title = trayTitle({ appName: APP_NAME, version: APP_VERSION, status: statusLine });
  trayTooltip = title;
  tray.setToolTip(title);
  const template = [
    { label: title, enabled: false },
    { label: 'Open Nerdvark Hub', click: () => showStatusWindow() },
    {
      label: 'Open Hub',
      enabled: Boolean(state.hubAddress),
      click: () => { openHub(); }
    },
    {
      label: 'Site Updates',
      enabled: Boolean(state.hubAddress),
      click: () => { openSiteUpdates(); }
    },
    {
      label: 'Open Site Updates in browser',
      enabled: Boolean(state.hubAddress),
      click: () => { openSiteUpdates({ external: true }); }
    },
    {
      label: 'Copy address',
      enabled: Boolean(state.hubAddress),
      click: () => { copyAddress(); }
    },
    {
      label: backupState.busy ? 'Backup now (running…)' : 'Backup now',
      enabled: !backupState.busy && Boolean(state.hubAddress),
      click: () => { runBackupNow({ manual: true }).catch(() => {}); }
    },
    { type: 'separator' },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: autoStartEnabled(),
      click: (item) => { setAutoStart(Boolean(item.checked)).catch(() => {}); }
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
  currentTrayLabels = template.filter((item) => item.label).map((item) => item.label);
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  const trayIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(trayIcon.isEmpty() ? nativeImage.createEmpty() : trayIcon);
  tray.on('click', () => showStatusWindow());
  updateTrayMenu();
}

function openHub() {
  if (!state.hubAddress) return false;
  try {
    const url = new URL(state.hubAddress);
    if (url.protocol !== 'https:') return false;
    shell.openExternal(url.href).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

function openSiteUpdates({ external = false } = {}) {
  if (!state.hubAddress) return false;
  let targetUrl;
  try {
    const base = new URL(state.hubAddress);
    if (base.protocol !== 'https:') return false;
    targetUrl = new URL('/admin#site-updates', base.origin);
  } catch {
    return false;
  }
  if (external) {
    shell.openExternal(targetUrl.href).catch(() => {});
    lastEvent = 'Opened Site Updates in your browser.';
    broadcast();
    return true;
  }
  if (siteUpdatesWindow && !siteUpdatesWindow.isDestroyed()) {
    siteUpdatesWindow.show();
    siteUpdatesWindow.focus();
    if (siteUpdatesWindow.webContents.getURL() !== targetUrl.href) {
      siteUpdatesWindow.loadURL(targetUrl.href).catch(() => {});
    }
    return true;
  }
  siteUpdatesWindow = new BrowserWindow({
    width: 1080,
    height: 900,
    minWidth: 520,
    minHeight: 620,
    title: `Site Updates · ${APP_NAME}`,
    icon: iconPath,
    backgroundColor: '#f4f1e9',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  siteUpdatesWindow.setMenuBarVisibility(false);
  siteUpdatesWindow.webContents.setWindowOpenHandler(({ url: raw }) => {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') shell.openExternal(parsed.href).catch(() => {});
    } catch {
      // Ignore malformed links.
    }
    return { action: 'deny' };
  });
  siteUpdatesWindow.webContents.on('will-navigate', (event, raw) => {
    try {
      const parsed = new URL(raw);
      if (parsed.origin !== targetUrl.origin) {
        event.preventDefault();
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') shell.openExternal(parsed.href).catch(() => {});
      }
    } catch {
      event.preventDefault();
    }
  });
  siteUpdatesWindow.once('ready-to-show', () => siteUpdatesWindow.show());
  siteUpdatesWindow.on('closed', () => { siteUpdatesWindow = null; });
  siteUpdatesWindow.loadURL(targetUrl.href).catch(() => {
    lastEvent = 'Could not open Site Updates in the app window. Use Open in browser.';
    broadcast();
  });
  lastEvent = 'Opening Site Updates…';
  broadcast();
  return true;
}

function copyAddress() {
  if (!state.hubAddress) return { ok: false, error: 'Set up the Hub address first.' };
  clipboard.writeText(state.hubAddress);
  lastEvent = 'Hub address copied.';
  broadcast();
  return { ok: true, address: state.hubAddress };
}

async function persistState() {
  await store.save({
    hubAddress: state.hubAddress,
    autoStart: autoStartEnabled(),
    tunnelToken: state.tunnelToken,
    siteGithubToken: state.siteGithubToken,
    ownerSetupCode: state.ownerSetupCode
  });
}

async function saveStateOrReport() {
  try {
    await persistState();
    platformError = '';
    return '';
  } catch (error) {
    const message = readableError(error);
    platformError = message;
    lastEvent = message;
    broadcast();
    return message;
  }
}

async function setAutoStart(enabled) {
  const previous = state;
  state = { ...state, autoStart: Boolean(enabled) };
  const error = await saveStateOrReport();
  if (error) {
    state = previous;
    return { ok: false, error };
  }
  applyAutoStart(enabled);
  lastEvent = enabled
    ? `${APP_NAME} will start when you sign in.`
    : `${APP_NAME} will not start when you sign in.`;
  broadcast();
  return { ok: true, autoStart: Boolean(enabled) };
}

function handleHubState({ state: processState, error }) {
  const startupDetail = hubProcess.error && /Hub failed to start/i.test(hubProcess.error) ? hubProcess.error : '';
  hubProcess = {
    state: processState,
    error: processState === 'running' ? '' : (startupDetail || error || '')
  };
  if (processState !== 'running') {
    hubHealth = { ...hubHealth, ok: false };
  }
  if (processState === 'running') {
    lastEvent = 'Hub process started. Checking health…';
    scheduleSoon(() => pollHubHealth(), 400);
  } else if (processState === 'restarting') {
    lastEvent = `Hub stopped (${error || 'process exited'}). Restarting…`;
  } else if (processState === 'stopped') {
    lastEvent = 'Hub stopped.';
  }
  broadcast();
}

function handleTunnelState({ state: processState, error }) {
  tunnelProcess = { state: processState, error: error || '' };
  if (processState !== 'running') {
    tunnelHealth = { ...tunnelHealth, ok: false, error: error || tunnelHealth.error };
  }
  if (processState === 'running') {
    lastEvent = 'Tunnel process started. Checking the public address…';
    scheduleSoon(() => pollTunnelHealth(), 1500);
  } else if (processState === 'restarting') {
    lastEvent = `Tunnel stopped (${error || 'process exited'}). Retrying…`;
  } else if (processState === 'stopped' && state.tunnelToken) {
    lastEvent = 'Tunnel stopped.';
  }
  broadcast();
}

const soonTimers = new Set();
function scheduleSoon(fn, ms) {
  const timer = setTimeout(() => {
    soonTimers.delete(timer);
    Promise.resolve(fn()).catch(() => {});
  }, ms);
  if (timer.unref) timer.unref();
  soonTimers.add(timer);
}

function startHub() {
  if (!state.hubAddress) return;
  hubProcess = { state: 'starting', error: '' };
  const started = hubRuntime.start({
    hubAddress: state.hubAddress,
    ownerSetupCode: state.ownerSetupCode,
    siteGithubToken: state.siteGithubToken
  });
  if (!started.ok) {
    hubProcess = { state: 'stopped', error: started.error };
    lastEvent = started.error;
  }
}

function startTunnel() {
  if (SMOKE_MODE) return;
  if (!state.hubAddress || !state.tunnelToken || tunnelSupervisor) return;
  const env = buildCloudflaredEnv({ tunnelToken: state.tunnelToken });
  tunnelSupervisor = new ProcessSupervisor({
    name: 'Tunnel',
    command: cloudflaredExe,
    args: buildTunnelArgs(),
    cwd: profileDir,
    env,
    spawnImpl: spawn,
    onLog: (line) => {
      appendLog('tunnel', line);
      if (/ERR|error|failed/i.test(line)) {
        tunnelProcess = { ...tunnelProcess, error: line };
        broadcast();
      }
    },
    onState: handleTunnelState
  });
  tunnelProcess = { state: 'starting', error: '' };
  tunnelHealth = { ok: false, error: '', checkedAt: null };
  tunnelSupervisor.start();
  lastEvent = 'Starting the Cloudflare Tunnel…';
  broadcast();
}

async function stopHub() {
  const result = await hubRuntime.stop();
  hubProcess = result.stopped
    ? { state: 'stopped', error: '' }
    : { state: 'stopped', error: result.error || 'The old Hub process did not stop.' };
  return result.stopped;
}

async function stopTunnel() {
  const supervisor = tunnelSupervisor;
  tunnelSupervisor = null;
  if (supervisor) await supervisor.stop();
  tunnelProcess = { state: 'stopped', error: '' };
  tunnelHealth = { ok: false, error: '', checkedAt: null };
}

async function restartHubOnly() {
  const stopped = await stopHub();
  hubHealth = { ok: false, error: '', checkedAt: null };
  if (!stopped) {
    lastEvent = 'The old Hub process did not stop, so the Hub was not restarted. Close Nerdvark Hub fully and start it again.';
    broadcast();
    return { ok: false, error: lastEvent };
  }
  if (!state.hubAddress) {
    broadcast();
    return { ok: true };
  }
  startHub();
  scheduleSoon(() => pollHubHealth(), 400);
  broadcast();
  return { ok: true };
}

async function restartServices() {
  await stopTunnel();
  const stopped = await stopHub();
  hubHealth = { ok: false, error: '', checkedAt: null };
  tunnelHealth = { ok: false, error: '', checkedAt: null };
  if (!stopped) {
    lastEvent = 'The old Hub process did not stop, so the new Hub was not started. Close Nerdvark Hub fully and start it again.';
    broadcast();
    return { ok: false, error: lastEvent };
  }
  if (!state.hubAddress) {
    lastEvent = 'Enter the Hub address and Cloudflare Tunnel token, then save.';
    broadcast();
    return { ok: true };
  }
  startHub();
  lastEvent = 'Starting the Hub on 127.0.0.1:8787…';
  scheduleSoon(() => pollHubHealth(), 500);
  broadcast();
  return { ok: true };
}

async function pollHubHealth() {
  if (hubPollBusy) return;
  hubPollBusy = true;
  try {
    if (!state.hubAddress || !hubRuntime.isRunning()) {
      hubHealth = { ok: false, error: '', checkedAt: Date.now() };
    } else {
      const result = await checkHealth({ url: `${LOCAL_HUB_URL}/healthz`, timeoutMs: 2500 });
      hubHealth = { ok: result.ok, error: result.ok ? '' : result.error, checkedAt: Date.now() };
      if (result.ok && state.tunnelToken && !tunnelSupervisor) startTunnel();
    }
  } finally {
    hubPollBusy = false;
  }
  broadcast();
}

async function pollTunnelHealth() {
  if (tunnelPollBusy) return;
  tunnelPollBusy = true;
  try {
    if (!state.tunnelToken) {
      tunnelHealth = { ok: false, error: '', checkedAt: Date.now() };
    } else if (!tunnelSupervisor || !tunnelSupervisor.isRunning()) {
      tunnelHealth = { ok: false, error: tunnelProcess.error || '', checkedAt: Date.now() };
    } else if (state.hubAddress) {
      const result = await checkHealth({ url: `${state.hubAddress}/healthz`, timeoutMs: 6000 });
      tunnelHealth = { ok: result.ok, error: result.ok ? '' : result.error, checkedAt: Date.now() };
    }
  } finally {
    tunnelPollBusy = false;
  }
  broadcast();
}

async function pollOwnerStatus() {
  if (ownerPollBusy) return;
  ownerPollBusy = true;
  try {
    const detected = await runOwnerCheck();
    if (detected === null) return;
    if (detected !== ownerExists) {
      ownerExists = detected;
      broadcast();
    }
    if (detected && state.ownerSetupCode) {
      state = { ...state, ownerSetupCode: '' };
      await saveStateOrReport();
      lastEvent = 'Owner account created. The setup code was cleared and the Hub restarted.';
      const stopped = await stopHub();
      if (stopped && state.hubAddress) startHub();
      broadcast();
    }
  } finally {
    ownerPollBusy = false;
  }
}

async function prepareOwnerSetupCode() {
  const detected = await runOwnerCheck();
  ownerExists = detected === true;
  if (ownerExists) {
    if (state.ownerSetupCode) {
      state = { ...state, ownerSetupCode: '' };
      await saveStateOrReport();
    }
    return;
  }
  if (!isOwnerSetupCodeFormat(state.ownerSetupCode)) {
    state = { ...state, ownerSetupCode: generateOwnerSetupCode() };
    await saveStateOrReport();
  }
}

async function runBackupNow({ manual = false } = {}) {
  if (backupState.busy) return { ok: false, error: 'A backup is already running.' };
  if (!state.hubAddress) return { ok: false, error: 'Set up the Hub first.' };
  if (!fs.existsSync(paths.dbPath)) {
    return { ok: false, error: 'No Hub database exists yet. Create the owner account first.' };
  }
  backupState = { ...backupState, busy: true, lastError: '' };
  lastEvent = 'Making a backup…';
  broadcast();
  try {
    const result = await runBackup({
      nodeExe,
      hubDir,
      dbPath: paths.dbPath,
      backupDir: paths.backupDir,
      keep: BACKUP_KEEP
    });
    backupState = { busy: false, lastFile: result.file, lastError: '', lastAt: Date.now() };
    lastEvent = `Backup saved: ${path.basename(result.file)} (${result.size} bytes). Keeping the newest ${BACKUP_KEEP}.`;
    if (manual) appendLog('hub', `Backup saved: ${result.file} (${result.size} bytes)`);
    broadcast();
    return { ok: true, file: result.file, size: result.size, backupDir: paths.backupDir };
  } catch (error) {
    const message = readableError(error);
    backupState = { ...backupState, busy: false, lastError: message, lastAt: Date.now() };
    lastEvent = `Backup failed: ${message}`;
    appendLog('hub', `Backup failed: ${message}`);
    broadcast();
    return { ok: false, error: message };
  }
}

function addInterval(fn, ms) {
  const timer = setInterval(() => { Promise.resolve(fn()).catch(() => {}); }, ms);
  timers.push(timer);
  return timer;
}

function clearTimers() {
  for (const timer of timers.splice(0)) clearInterval(timer);
  for (const timer of soonTimers) clearTimeout(timer);
  soonTimers.clear();
}

async function shutdownServices() {
  clearTimers();
  await stopTunnel();
  await stopHub();
}

async function finishSmoke(code) {
  try {
    await shutdownServices();
  } finally {
    try {
      if (smokeDir) fs.rmSync(smokeDir, { recursive: true, force: true });
    } catch {
      // The OS will clean the temporary folder if a file handle is still open.
    }
    app.exit(code);
  }
}

ipcMain.handle('hub:get-state', () => buildSnapshot());

ipcMain.handle('hub:save-settings', async (_event, input) => {
  const result = await applyHubSettingsSave(input, {
    getState: () => state,
    setState: (next) => { state = next; },
    prepareState: (next) => {
      if (!next.ownerSetupCode && !ownerExists) return { ...next, ownerSetupCode: generateOwnerSetupCode() };
      return next;
    },
    persistState: async (next) => {
      try {
        await store.save({
          hubAddress: next.hubAddress,
          autoStart: autoStartEnabled(),
          tunnelToken: next.tunnelToken,
          siteGithubToken: next.siteGithubToken,
          ownerSetupCode: next.ownerSetupCode
        });
        platformError = '';
      } catch (error) {
        const message = readableError(error);
        platformError = message;
        lastEvent = message;
        broadcast();
        throw new Error(message);
      }
    },
    restartServices
  });
  broadcast();
  return result;
});

ipcMain.handle('hub:set-auto-start', async (_event, enabled) => setAutoStart(Boolean(enabled)));

ipcMain.handle('hub:backup-now', async () => runBackupNow({ manual: true }));

ipcMain.handle('hub:open-hub', () => ({ ok: openHub() }));

ipcMain.handle('hub:open-site-updates', () => ({ ok: openSiteUpdates() }));

ipcMain.handle('hub:open-site-updates-browser', () => ({ ok: openSiteUpdates({ external: true }) }));

ipcMain.handle('hub:save-site-token', async (_event, input) => {
  const checked = validateSiteGithubToken(input && input.token);
  if (!checked.ok) return { ok: false, error: checked.error, field: 'siteToken' };
  const previous = state;
  state = { ...state, siteGithubToken: checked.token };
  const error = await saveStateOrReport();
  if (error) {
    state = previous;
    return { ok: false, error };
  }
  lastEvent = 'GitHub token saved encrypted. Restarting the Hub with it…';
  broadcast();
  const restarted = await restartHubOnly();
  if (!restarted.ok) return { ok: false, error: restarted.error };
  return { ok: true };
});

ipcMain.handle('hub:clear-site-token', async () => {
  if (!state.siteGithubToken) return { ok: true };
  const previous = state;
  state = { ...state, siteGithubToken: '' };
  const error = await saveStateOrReport();
  if (error) {
    state = previous;
    return { ok: false, error };
  }
  lastEvent = 'GitHub token removed. Restarting the Hub without it…';
  broadcast();
  const restarted = await restartHubOnly();
  if (!restarted.ok) return { ok: false, error: restarted.error };
  return { ok: true };
});

ipcMain.handle('hub:copy-address', () => copyAddress());

ipcMain.handle('hub:copy-owner-code', () => {
  if (!state.ownerSetupCode) return { ok: false, error: 'There is no owner setup code to copy.' };
  clipboard.writeText(state.ownerSetupCode);
  lastEvent = 'Owner setup code copied. Paste it in the Owner setup code field on the Hub signup page.';
  broadcast();
  return { ok: true };
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else if (QUIT_EXISTING) {
  // The installer launches "Nerdvark Hub.exe --quit-existing" to stop a running
  // copy. If this process got the lock, no copy was running; just exit.
  app.exit(0);
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (requestsQuitExisting(commandLine)) {
      quitting = true;
      app.quit();
      return;
    }
    showStatusWindow();
  });

  app.whenReady().then(async () => {
    const encryptionBackend = {
      isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
      encryptString: async (value) => (await safeStorage.encryptStringAsync(String(value))).toString('base64'),
      decryptString: async (ciphertext) => {
        const decrypted = await safeStorage.decryptStringAsync(Buffer.from(String(ciphertext), 'base64'));
        return decrypted && typeof decrypted.result === 'string' ? decrypted.result : '';
      }
    };
    store = new HubSecureStore({ directory: profileDir, backend: encryptionBackend });
    if (SMOKE_MODE) {
      state = { hubAddress: SMOKE_ADDRESS, autoStart: false, tunnelToken: '', siteGithubToken: '', ownerSetupCode: '' };
      await prepareOwnerSetupCode();
    } else {
      try {
        state = await store.load();
      } catch {
        state = { hubAddress: '', autoStart: true, tunnelToken: '', siteGithubToken: '', ownerSetupCode: '' };
      }
      await prepareOwnerSetupCode();
    }
    applyAutoStart(autoStartEnabled());
    createTray();
    const startHidden = !SMOKE_MODE && process.argv.includes('--hidden');
    if (!startHidden) showStatusWindow();
    await restartServices();
    addInterval(pollHubHealth, 5000);
    addInterval(pollTunnelHealth, 15000);
    addInterval(pollOwnerStatus, 5000);
    broadcast();

    if (!SMOKE_MODE) {
      powerMonitor.on('suspend', () => {
        lastEvent = 'Computer went to sleep. The Hub is offline until it wakes.';
        broadcast();
      });
      powerMonitor.on('resume', () => {
        lastEvent = 'Computer woke up. Checking the Hub and tunnel…';
        pollHubHealth().catch(() => {});
        if (tunnelSupervisor) {
          stopTunnel().then(() => { pollHubHealth().catch(() => {}); }).catch(() => {});
        } else {
          pollTunnelHealth().catch(() => {});
        }
        broadcast();
      });
    }

    if (SMOKE_MODE) {
      try {
        await runHubSmokeTest({
          getStatusWindow: () => statusWindow,
          getSnapshot: buildSnapshot,
          getTrayLabels: () => currentTrayLabels,
          getTrayTooltip: () => trayTooltip,
          appVersion: APP_VERSION,
          packageVersion,
          getHubInfo: () => {
            const env = hubRuntime.env();
            return {
              pid: hubRuntime.pid(),
              generation: hubRuntime.generation,
              origin: env ? env.HUB_ORIGIN : '',
              rpId: env ? env.RP_ID : ''
            };
          },
          backupNow: () => runBackupNow({ manual: false }),
          checkOwner: runOwnerCheck,
          seedOwner: seedOwnerForSmoke,
          store,
          profileDir,
          paths,
          log: smokeLog
        });
        smokeLog('[electron-smoke] PASS');
        await finishSmoke(0);
      } catch (error) {
        smokeLog(`[electron-smoke] FAIL ${error instanceof Error ? error.stack || error.message : String(error)}`);
        await finishSmoke(1);
      }
    }
  }).catch((error) => {
    if (SMOKE_MODE) {
      smokeLog(`[electron-smoke] FAIL ${error instanceof Error ? error.stack || error.message : String(error)}`);
      finishSmoke(1).catch(() => app.exit(1));
    } else {
      console.error(error);
    }
  });

  app.on('activate', () => showStatusWindow());

  app.on('before-quit', (event) => {
    quitting = true;
    if (shutdownComplete || SMOKE_MODE) return;
    event.preventDefault();
    if (!shutdownPromise) {
      shutdownPromise = shutdownServices().finally(() => {
        shutdownComplete = true;
        app.quit();
      });
    }
  });

  app.on('window-all-closed', () => {
    // Stay in the tray until the user chooses Quit.
  });
}
