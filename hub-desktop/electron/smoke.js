import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, label, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const execute = (target, code) => {
  const webContents = target && target.webContents ? target.webContents : target;
  return webContents.executeJavaScript(code, true);
};

async function canConnect(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let finished = false;
    const done = (value) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export async function runHubSmokeTest({
  getStatusWindow,
  getSnapshot,
  getTrayLabels,
  backupNow,
  checkOwner,
  seedOwner,
  store,
  profileDir,
  paths,
  log
}) {
  log('[electron-smoke] starting');

  const statusWin = await waitFor(() => {
    const win = getStatusWindow();
    return win && !win.isDestroyed() && !win.webContents.isLoading() && win.isVisible() ? win : null;
  }, 'status window');

  await waitFor(() => {
    const snapshot = getSnapshot();
    return snapshot && snapshot.hub.ok === true && snapshot.ownerSetupCode;
  }, 'local Hub health and owner setup code');

  await waitFor(async () => {
    const ready = await execute(statusWin, `(() => {
      const hub = document.getElementById('hub-badge');
      const owner = document.getElementById('owner-code');
      return Boolean(
        document.title === 'Nerdvark Hub' &&
        hub && hub.textContent === 'Healthy' &&
        owner && /^[0-9a-f]{48}$/.test(owner.textContent || '') &&
        !document.getElementById('owner-panel')?.hidden &&
        typeof window.hubBridge === 'object'
      );
    })()`);
    return ready === true;
  }, 'status window content');

  const snapshot = getSnapshot();
  const ownerCode = snapshot.ownerSetupCode;
  assert(/^[0-9a-f]{48}$/.test(ownerCode), 'Owner setup code is not 48 hex characters.');
  assert(snapshot.hubAddress === 'https://hub.nerdvark.com', `Unexpected Hub address: ${snapshot.hubAddress}`);
  assert(snapshot.tunnel.label === 'Not set', `Unexpected tunnel state: ${snapshot.tunnel.label}`);
  assert(snapshot.publicUrl === 'https://hub.nerdvark.com', 'Public address was not set.');
  assert(snapshot.backup && snapshot.backup.busy === false, 'Backup state is not idle.');

  const statusUi = await execute(statusWin, `(() => ({
    title: document.title,
    hubBadge: document.getElementById('hub-badge')?.textContent || '',
    tunnelBadge: document.getElementById('tunnel-badge')?.textContent || '',
    addressValue: document.getElementById('hub-address')?.value || '',
    addressPlaceholder: document.getElementById('hub-address')?.placeholder || '',
    tokenPlaceholder: document.getElementById('tunnel-token')?.placeholder || '',
    tokenType: document.getElementById('tunnel-token')?.type || '',
    publicAddress: document.getElementById('public-address')?.textContent || '',
    ownerVisible: !document.getElementById('owner-panel')?.hidden,
    ownerCode: document.getElementById('owner-code')?.textContent || '',
    openDisabled: Boolean(document.getElementById('open-hub')?.disabled),
    copyDisabled: Boolean(document.getElementById('copy-address')?.disabled),
    siteUpdatesDisabled: Boolean(document.getElementById('open-site-updates')?.disabled),
    siteUpdatesBrowserDisabled: Boolean(document.getElementById('open-site-updates-browser')?.disabled),
    siteTokenType: document.getElementById('site-github-token')?.type || '',
    siteTokenPlaceholder: document.getElementById('site-github-token')?.placeholder || '',
    autoStartChecked: Boolean(document.getElementById('auto-start')?.checked),
    backupPath: document.getElementById('backup-path')?.textContent || '',
    bridgeOk: ['getState', 'saveSettings', 'setAutoStart', 'backupNow', 'openHub', 'openSiteUpdates', 'openSiteUpdatesInBrowser', 'saveSiteToken', 'clearSiteToken', 'copyAddress', 'copyOwnerCode', 'onState']
      .every((key) => typeof window.hubBridge?.[key] === 'function'),
    noNodeGlobals: typeof require === 'undefined' && typeof process === 'undefined' && typeof Buffer === 'undefined'
  }))()`);
  assert(statusUi.title === 'Nerdvark Hub', `Unexpected status window title: ${statusUi.title}`);
  assert(statusUi.hubBadge === 'Healthy', `Unexpected Hub badge: ${statusUi.hubBadge}`);
  assert(statusUi.tunnelBadge === 'Not set', `Unexpected tunnel badge: ${statusUi.tunnelBadge}`);
  assert(statusUi.addressValue === 'https://hub.nerdvark.com', 'Status window did not show the saved Hub address.');
  assert(statusUi.addressPlaceholder === 'https://hub.nerdvark.com', `Unexpected address hint: ${statusUi.addressPlaceholder}`);
  assert(statusUi.tokenType === 'password', 'Tunnel token field is not a password field.');
  assert(statusUi.tokenPlaceholder.includes('Paste the tunnel token'), 'Tunnel token placeholder is missing.');
  assert(statusUi.publicAddress === 'https://hub.nerdvark.com', 'Public address box is wrong.');
  assert(statusUi.ownerVisible && statusUi.ownerCode === ownerCode, 'Owner setup code was not shown in the status window.');
  assert(!statusUi.openDisabled && !statusUi.copyDisabled, 'Open Hub or Copy address should be enabled.');
  assert(!statusUi.siteUpdatesDisabled && !statusUi.siteUpdatesBrowserDisabled, 'Site Updates buttons should be enabled.');
  assert(statusUi.siteTokenType === 'password', 'GitHub token field is not a password field.');
  assert(statusUi.siteTokenPlaceholder.includes('GitHub'), 'GitHub token placeholder is missing.');
  assert(statusUi.autoStartChecked === false, 'Smoke profile should have Start with Windows off.');
  assert(statusUi.backupPath === paths.backupDir, 'Backup folder path is not shown.');
  assert(statusUi.bridgeOk && statusUi.noNodeGlobals, 'Preload bridge or renderer isolation check failed.');
  log('[electron-smoke] status window rendered with sandboxed preload bridge');

  const trayLabels = getTrayLabels();
  for (const required of ['Open Hub', 'Site Updates', 'Open Site Updates in browser', 'Copy address', 'Backup now', 'Start with Windows', 'Quit']) {
    assert(trayLabels.includes(required), `Tray menu item missing: ${required}`);
  }
  assert(trayLabels.some((label) => label.startsWith('Nerdvark Hub:')), 'Tray status line is missing.');
  log('[electron-smoke] tray menu has the required commands');

  const storageAvailable = await store.isAvailable();
  if (process.platform === 'win32') {
    assert(storageAvailable, 'Windows safeStorage (DPAPI) is not available.');
  }
  assert(storageAvailable, 'Operating system encryption is not available for the smoke test.');
  const settingsText = await fs.readFile(`${profileDir}/settings.json`, 'utf8');
  const secretsText = await fs.readFile(`${profileDir}/secrets.json`, 'utf8');
  const rawSecrets = JSON.parse(secretsText);
  assert(settingsText.includes('https://hub.nerdvark.com'), 'settings.json did not save the Hub address.');
  assert(!settingsText.includes(ownerCode), 'settings.json leaked the owner setup code.');
  assert(!secretsText.includes(ownerCode), 'secrets.json stored the owner setup code in plain text.');
  assert(typeof rawSecrets.ciphertext === 'string' && rawSecrets.ciphertext.length > 20, 'secrets.json has no ciphertext.');
  const loaded = await store.load();
  assert(loaded.hubAddress === 'https://hub.nerdvark.com', 'SecureStore did not restore the Hub address.');
  assert(loaded.ownerSetupCode === ownerCode, 'SecureStore did not restore the owner setup code.');
  assert(loaded.siteGithubToken === '', 'Fresh profile should have no GitHub token.');
  log('[electron-smoke] settings and encrypted secrets stored correctly');

  assert((await checkOwner()) === false, 'A fresh database should not have an owner yet.');
  const copyResult = await execute(statusWin, `window.hubBridge.copyOwnerCode()`);
  assert(copyResult && copyResult.ok === true, 'Owner setup code copy failed.');
  log('[electron-smoke] owner setup code is pending and copyable through the preload bridge');

  const rejectedAddress = await execute(statusWin, `window.hubBridge.saveSettings({ hubAddress: 'http://hub.nerdvark.com', tunnelToken: '' })`);
  assert(rejectedAddress && rejectedAddress.ok === false && rejectedAddress.field === 'address', 'Invalid Hub address was not rejected by the bridge.');
  const rejectedToken = await execute(statusWin, `window.hubBridge.saveSettings({ hubAddress: 'https://hub.nerdvark.com', tunnelToken: '' })`);
  assert(rejectedToken && rejectedToken.ok === false && rejectedToken.field === 'token', 'Missing tunnel token was not rejected by the bridge.');
  log('[electron-smoke] settings bridge rejects invalid addresses and missing tokens');

  const rejectedSiteToken = await execute(statusWin, `window.hubBridge.saveSiteToken({ token: 'not-a-github-token' })`);
  assert(rejectedSiteToken && rejectedSiteToken.ok === false && rejectedSiteToken.field === 'siteToken', 'Invalid GitHub token was not rejected by the bridge.');
  assert(getSnapshot().siteGithubTokenSaved === false, 'Invalid GitHub token changed the saved state.');
  assert(!('siteGithubToken' in getSnapshot()), 'Snapshot must expose only the saved flag, not the GitHub token.');

  const fakeSiteToken = 'github_pat_' + 'A'.repeat(40);
  const tokenGenerationBefore = getSnapshot().hub.generation;
  const savedSiteToken = await execute(statusWin, `window.hubBridge.saveSiteToken({ token: ${JSON.stringify(fakeSiteToken)} })`);
  assert(savedSiteToken && savedSiteToken.ok === true, 'Saving a valid GitHub token failed.');
  await waitFor(() => {
    const current = getSnapshot();
    return current.siteGithubTokenSaved === true
      && current.hub.generation > tokenGenerationBefore
      && current.hub.ok === true;
  }, 'GitHub token save and Hub restart', 30000);
  const tokenSnapshot = getSnapshot();
  assert(tokenSnapshot.siteGithubTokenSaved === true, 'GitHub token saved flag was not set.');
  assert(!('siteGithubToken' in tokenSnapshot), 'Snapshot leaked the GitHub token property.');
  assert(!JSON.stringify(tokenSnapshot).includes(fakeSiteToken), 'Snapshot leaked the GitHub token value.');
  const tokenUi = await execute(statusWin, `(() => ({ text: document.body.innerText, placeholder: document.getElementById('site-github-token')?.placeholder || '' }))()`);
  assert(!tokenUi.text.includes(fakeSiteToken), 'The GitHub token appeared in the status window text.');
  assert(tokenUi.placeholder.includes('Saved on this device only'), 'Saved GitHub token placeholder is missing.');
  const storedAfterSiteToken = await store.load();
  assert(storedAfterSiteToken.siteGithubToken === fakeSiteToken, 'SecureStore did not restore the GitHub token.');
  const secretsAfterSiteToken = await fs.readFile(`${profileDir}/secrets.json`, 'utf8');
  assert(!secretsAfterSiteToken.includes(fakeSiteToken), 'secrets.json stored the GitHub token in plain text.');
  log('[electron-smoke] GitHub token saved encrypted, hidden from the window and snapshot, and Hub restarted');

  const clearGenerationBefore = getSnapshot().hub.generation;
  const clearedSiteToken = await execute(statusWin, `window.hubBridge.clearSiteToken()`);
  assert(clearedSiteToken && clearedSiteToken.ok === true, 'Clearing the GitHub token failed.');
  await waitFor(() => {
    const current = getSnapshot();
    return current.siteGithubTokenSaved === false
      && current.hub.generation > clearGenerationBefore
      && current.hub.ok === true;
  }, 'GitHub token clear and Hub restart', 30000);
  assert((await store.load()).siteGithubToken === '', 'GitHub token was not removed from secrets.json.');
  log('[electron-smoke] GitHub token removed and Hub restarted without it');

  const backup = await backupNow();
  assert(backup && backup.ok === true, `Backup failed: ${backup && backup.error ? backup.error : 'unknown error'}`);
  const backupStats = await fs.stat(backup.file);
  assert(backupStats.size > 0, 'Backup file is empty.');
  assert(backup.file.startsWith(paths.backupDir), 'Backup was written outside the backups folder.');
  await waitFor(() => getSnapshot().backup.lastFile === backup.file && getSnapshot().backup.busy === false, 'backup status');
  log('[electron-smoke] Backup now created a valid backup file');

  const generationBefore = getSnapshot().hub.generation;
  await seedOwner();
  assert((await checkOwner()) === true, 'Seeded owner account was not detected.');
  await waitFor(() => {
    const current = getSnapshot();
    return current.hub.generation > generationBefore
      && current.ownerSetupCode === ''
      && current.ownerExists === true
      && current.hub.ok === true;
  }, 'owner detection, setup code clearing and Hub restart', 30000);
  const cleared = getSnapshot();
  assert(cleared.ownerSetupCode === '', 'Owner setup code was not cleared after the owner account appeared.');
  const secretsAfter = await store.load();
  assert(secretsAfter.ownerSetupCode === '', 'Cleared owner setup code is still stored in secrets.json.');
  const ownerUiAfter = await execute(statusWin, `({
    panelHidden: Boolean(document.getElementById('owner-panel')?.hidden),
    code: document.getElementById('owner-code')?.textContent || '',
    activity: document.getElementById('activity')?.textContent || ''
  })`);
  assert(ownerUiAfter.panelHidden === true && ownerUiAfter.code === '', 'Owner setup panel remained after the owner account appeared.');
  log('[electron-smoke] owner account detected; setup code cleared, Hub restarted without it');

  const lanAddresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry && entry.family === 'IPv4' && !entry.internal) lanAddresses.push(entry.address);
    }
  }
  for (const address of lanAddresses) {
    const connected = await canConnect(address, 8787);
    assert(!connected, `Hub should not be reachable on LAN address ${address}:8787.`);
  }
  log(lanAddresses.length > 0
    ? `[electron-smoke] LAN unreachable OK (${lanAddresses.length} address(es) checked)`
    : '[electron-smoke] LAN check skipped (no non-loopback IPv4 address)');

  return true;
}
