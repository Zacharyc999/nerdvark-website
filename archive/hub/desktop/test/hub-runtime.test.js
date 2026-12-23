import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HubRuntime } from '../src/hub-runtime.js';
import { HubSecureStore } from '../src/secure-store.js';
import { applyHubSettingsSave } from '../src/settings-save.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(testDir, 'fixtures', 'fake-hub-server.js');
const TOKEN = 'eyJhIjoiZmFrZS10dW5uZWwtdG9rZW4tZm9yLXRlc3RzIn0=';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const canBind = (port) => new Promise((resolve) => {
  const server = net.createServer();
  server.once('error', () => resolve(false));
  server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
});

const isAlive = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const fakeBackend = () => ({
  async isAvailable() { return true; },
  async encryptString(value) { return Buffer.from(`enc:${value}`, 'utf8').toString('base64'); },
  async decryptString(ciphertext) {
    const text = Buffer.from(ciphertext, 'base64').toString('utf8');
    if (!text.startsWith('enc:')) throw new Error('bad ciphertext');
    return text.slice(4);
  }
});

async function waitFor(check, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(50);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

const health = async (port) => {
  const response = await fetch(`http://127.0.0.1:${port}/healthz`);
  if (!response.ok) throw new Error(`health status ${response.status}`);
  return response.json();
};

test('saving a different Hub address keeps the saved token, stops the old Hub first and starts the new one with the new HUB_ORIGIN and RP_ID', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nerdvark-hub-runtime-'));
  const port = await freePort();
  const store = new HubSecureStore({ directory: dir, backend: fakeBackend() });
  let state = { hubAddress: '', autoStart: true, tunnelToken: '', siteGithubToken: '', ownerSetupCode: '' };

  const events = [];
  let oldPid = null;
  let oldPidAliveAtNewSpawn = null;
  const spawnImpl = (command, args, options) => {
    const origin = options.env && options.env.HUB_ORIGIN;
    const rpId = options.env && options.env.RP_ID;
    if (origin === 'https://hub.nerdvark.com' && oldPid !== null) {
      oldPidAliveAtNewSpawn = isAlive(oldPid);
    }
    events.push({ type: 'spawn', origin, rpId });
    const child = spawn(command, args, options);
    child.once('exit', () => events.push({ type: 'exit', origin, rpId, pid: child.pid }));
    return child;
  };

  const runtime = new HubRuntime({
    nodeExe: process.execPath,
    hubDir: dir,
    paths: {
      dataDir: path.join(dir, 'data'),
      dbPath: path.join(dir, 'data', 'hub.sqlite'),
      backupDir: path.join(dir, 'backups'),
      logDir: path.join(dir, 'logs')
    },
    port,
    spawnImpl,
    buildArgs: () => [fixture]
  });
  t.after(async () => {
    await runtime.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const restartServices = async () => {
    const stopped = await runtime.stop();
    if (!stopped.stopped) return { ok: false, error: stopped.error };
    if (!state.hubAddress) return { ok: true };
    const started = runtime.start({
      hubAddress: state.hubAddress,
      ownerSetupCode: state.ownerSetupCode,
      siteGithubToken: state.siteGithubToken
    });
    return started.ok ? { ok: true } : { ok: false, error: started.error };
  };
  const save = (input) => applyHubSettingsSave(input, {
    getState: () => state,
    setState: (next) => { state = next; },
    persistState: (next) => store.save(next),
    restartServices
  });

  // First setup with the old address and a saved tunnel token.
  const first = await save({ hubAddress: 'https://www.nerdvark.com', tunnelToken: TOKEN });
  assert.equal(first.ok, true);
  assert.equal(first.addressChanged, false);
  const firstHealth = await waitFor(async () => {
    const body = await health(port);
    return body && body.origin === 'https://www.nerdvark.com' ? body : null;
  }, 'first Hub health');
  assert.equal(firstHealth.rpId, 'www.nerdvark.com');
  oldPid = runtime.pid();
  assert.equal(firstHealth.pid, oldPid);
  const generationBefore = runtime.generation;
  assert.deepEqual(await store.load(), {
    hubAddress: 'https://www.nerdvark.com',
    autoStart: true,
    tunnelToken: TOKEN,
    siteGithubToken: '',
    ownerSetupCode: ''
  });

  // Cancel (no confirm flag): nothing changes and the old Hub keeps running.
  const canceled = await save({ hubAddress: 'hub.nerdvark.com', tunnelToken: '' });
  assert.equal(canceled.ok, false);
  assert.equal(canceled.needsConfirm, true);
  assert.equal(canceled.from, 'https://www.nerdvark.com');
  assert.equal(canceled.to, 'https://hub.nerdvark.com');
  assert.equal(state.hubAddress, 'https://www.nerdvark.com');
  assert.equal(state.tunnelToken, TOKEN);
  assert.equal(runtime.generation, generationBefore);
  assert.equal(runtime.pid(), oldPid);
  assert.equal(isAlive(oldPid), true);
  assert.equal((await store.load()).hubAddress, 'https://www.nerdvark.com');
  assert.equal((await health(port)).origin, 'https://www.nerdvark.com');

  // Wrong token: rejected before any change.
  const wrongToken = await save({ hubAddress: 'hub.nerdvark.com', tunnelToken: 'not a valid tunnel token with spaces', confirmAddressChange: true });
  assert.equal(wrongToken.ok, false);
  assert.equal(wrongToken.field, 'token');
  assert.equal(state.hubAddress, 'https://www.nerdvark.com');
  assert.equal(runtime.generation, generationBefore);
  assert.equal(runtime.pid(), oldPid);

  // Confirm with a blank token box: the saved token stays and the Hub restarts with the new origin and rpId.
  const changed = await save({ hubAddress: 'hub.nerdvark.com', tunnelToken: '', confirmAddressChange: true });
  assert.equal(changed.ok, true);
  assert.equal(changed.origin, 'https://hub.nerdvark.com');
  assert.equal(changed.addressChanged, true);
  assert.equal(state.tunnelToken, TOKEN);
  assert.equal(oldPidAliveAtNewSpawn, false, 'the old Hub process must be gone before the new Hub spawns');

  const newHealth = await waitFor(async () => {
    const body = await health(port);
    return body && body.origin === 'https://hub.nerdvark.com' ? body : null;
  }, 'new Hub health');
  assert.equal(newHealth.rpId, 'hub.nerdvark.com');
  const newPid = runtime.pid();
  assert.notEqual(newPid, oldPid);
  assert.equal(newHealth.pid, newPid);
  assert.equal(isAlive(newPid), true);
  await waitFor(() => !isAlive(oldPid), 'old Hub process exit');
  assert.equal(runtime.generation, generationBefore + 1);
  assert.equal(runtime.env().HUB_ORIGIN, 'https://hub.nerdvark.com');
  assert.equal(runtime.env().RP_ID, 'hub.nerdvark.com');
  assert.deepEqual(await store.load(), {
    hubAddress: 'https://hub.nerdvark.com',
    autoStart: true,
    tunnelToken: TOKEN,
    siteGithubToken: '',
    ownerSetupCode: ''
  });

  const exitIndex = events.findIndex((event) => event.type === 'exit' && event.origin === 'https://www.nerdvark.com');
  const spawnIndex = events.findIndex((event) => event.type === 'spawn' && event.origin === 'https://hub.nerdvark.com');
  assert.ok(exitIndex >= 0 && spawnIndex > exitIndex, 'the old Hub must exit before the new Hub starts');

  const stopped = await runtime.stop();
  assert.equal(stopped.stopped, true);
  assert.equal(isAlive(newPid), false);
  assert.equal(await canBind(port), true, 'the port must be free after the Hub stops');
});
