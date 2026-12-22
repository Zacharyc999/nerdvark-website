import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadStateFile, saveStateFile } from '../src/state-file.js';
import { SecureStore } from '../electron/secure-store.js';
import { HubApi, HubApiError } from '../src/api.js';
import { generateDeviceKeys } from '../src/signer.js';

const makeTempDir = async (t, prefix = 'nerdvark-state-') => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
};

test('CLI state file round-trips and uses owner-only permissions', async (t) => {
  const dir = await makeTempDir(t);
  const file = path.join(dir, 'nested', 'state.json');
  assert.equal(await loadStateFile(file), null);
  const keys = generateDeviceKeys();
  const state = {
    hubUrl: 'http://localhost:8787',
    deviceName: 'Test PC',
    folder: '/tmp/docs',
    deviceId: 'device-1',
    deviceToken: 'token-value',
    publicKey: keys.publicKey,
    privateKeyPem: keys.privateKeyPem
  };
  await saveStateFile(file, state);
  const loaded = await loadStateFile(file);
  assert.deepEqual(loaded, state);
  const stat = await fs.stat(file);
  if (process.platform !== 'win32') assert.equal(stat.mode & 0o777, 0o600);
  const leftovers = (await fs.readdir(path.dirname(file))).filter((name) => name.endsWith('.tmp'));
  assert.deepEqual(leftovers, []);
});

test('SecureStore keeps config in the clear and encrypts the private key, device token and pending pairing', async (t) => {
  const dir = await makeTempDir(t);
  const backend = {
    available: true,
    isAvailable() {
      return this.available;
    },
    encryptString(value) {
      return Buffer.from(`enc:${value}`, 'utf8').toString('base64');
    },
    decryptString(ciphertext) {
      const decoded = Buffer.from(ciphertext, 'base64').toString('utf8');
      if (!decoded.startsWith('enc:')) throw new Error('corrupt ciphertext');
      return decoded.slice(4);
    }
  };
  const store = new SecureStore({ directory: dir, backend });
  const keys = generateDeviceKeys();
  const state = {
    hubUrl: 'https://hub.example.com',
    deviceName: 'Office PC',
    folder: 'C:\\Users\\sam\\Documents\\Notes',
    deviceId: 'device-abc',
    publicKey: keys.publicKey,
    privateKeyPem: keys.privateKeyPem,
    deviceToken: 'secret-device-token-value',
    pendingPairing: { userCode: 'ABCD-EFGH', verificationUrl: 'https://hub.example.com/connect?code=ABCD-EFGH', expiresAt: 123 }
  };
  await store.save(state);
  const configRaw = await fs.readFile(path.join(dir, 'config.json'), 'utf8');
  const secretsRaw = await fs.readFile(path.join(dir, 'secrets.json'), 'utf8');
  const config = JSON.parse(configRaw);
  assert.equal(config.hubUrl, state.hubUrl);
  assert.equal(config.folder, state.folder);
  assert.equal('privateKeyPem' in config, false);
  assert.equal('deviceToken' in config, false);
  assert.equal('pendingPairing' in config, false);
  assert.equal(configRaw.includes(keys.privateKeyPem), false);
  assert.equal(secretsRaw.includes(keys.privateKeyPem), false);
  assert.equal(secretsRaw.includes('secret-device-token-value'), false);
  assert.equal(secretsRaw.includes('ABCD-EFGH'), false);
  assert.equal((await fs.readFile(path.join(dir, 'secrets.json'))).length > 0, true);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(path.join(dir, 'secrets.json'))).mode & 0o777, 0o600);
    assert.equal((await fs.stat(path.join(dir, 'config.json'))).mode & 0o777, 0o600);
  }

  const loaded = await store.load();
  assert.equal(loaded.hubUrl, state.hubUrl);
  assert.equal(loaded.folder, state.folder);
  assert.equal(loaded.privateKeyPem, state.privateKeyPem);
  assert.equal(loaded.deviceToken, state.deviceToken);
  assert.deepEqual(loaded.pendingPairing, state.pendingPairing);

  // A missing secrets file or corrupt ciphertext must not crash; only non-secret config comes back.
  await fs.writeFile(path.join(dir, 'secrets.json'), JSON.stringify({ version: 1, ciphertext: 'not-valid' }));
  const degraded = await store.load();
  assert.equal(degraded.hubUrl, state.hubUrl);
  assert.equal(degraded.deviceToken, undefined);
  assert.equal(degraded.privateKeyPem, undefined);

  // Without OS encryption the store refuses to save secrets instead of writing them in the clear.
  backend.available = false;
  assert.equal(await store.isAvailable(), false);
  await assert.rejects(() => store.save(state), /Operating system encryption is not available/);
  const stillOld = JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8'));
  assert.equal(stillOld.hubUrl, state.hubUrl);
  const missingDir = path.join(dir, 'fresh');
  const blockedStore = new SecureStore({ directory: missingDir, backend });
  await assert.rejects(() => blockedStore.save(state), /Operating system encryption/);
  await assert.rejects(() => fs.stat(missingDir));
});

test('Hub API validates the Hub address and reports friendly network errors', async () => {
  assert.throws(() => new HubApi({ hubUrl: 'ftp://example.com' }), /must start with https/);
  assert.throws(() => new HubApi({ hubUrl: 'not a url' }), /Enter the Hub address/);
  assert.throws(() => new HubApi({ hubUrl: 'https://user:pass@example.com' }), /Do not put a username or password/);
  const api = new HubApi({ hubUrl: 'https://hub.example.com/' });
  assert.equal(api.baseUrl, 'https://hub.example.com');

  const failing = new HubApi({ hubUrl: 'https://hub.example.com', fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(() => failing.health(), (error) => error instanceof HubApiError && error.status === 0 && error.code === 'network_error');

  const redirect = new HubApi({ hubUrl: 'https://hub.example.com', fetchImpl: async (_url, options) => { assert.equal(options.redirect, 'error'); return { ok: false, status: 302, json: async () => ({ error: 'No redirects please.', code: 'redirected' }) }; } });
  await assert.rejects(() => redirect.health(), (error) => error instanceof HubApiError && error.status === 302 && error.code === 'redirected');

  expectBearerRequirement();
  async function expectBearerRequirement() {
    const noToken = new HubApi({ hubUrl: 'https://hub.example.com' });
    await assert.rejects(() => noToken.poll(), (error) => error instanceof HubApiError && error.status === 401 && error.code === 'device_unauthenticated');
  }
});
