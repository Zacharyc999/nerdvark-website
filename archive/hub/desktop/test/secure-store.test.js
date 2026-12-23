import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HubSecureStore } from '../src/secure-store.js';

const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nerdvark-hub-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const fakeBackend = () => ({
  available: true,
  encryptCalls: 0,
  decryptCalls: 0,
  async isAvailable() { return this.available; },
  async encryptString(value) {
    this.encryptCalls += 1;
    return Buffer.from(`enc:${value}`, 'utf8').toString('base64');
  },
  async decryptString(ciphertext) {
    this.decryptCalls += 1;
    const text = Buffer.from(ciphertext, 'base64').toString('utf8');
    if (!text.startsWith('enc:')) throw new Error('bad ciphertext');
    return text.slice(4);
  }
});

test('HubSecureStore starts with safe defaults when files are missing', async (t) => {
  const directory = tempDir(t);
  const store = new HubSecureStore({ directory, backend: fakeBackend() });
  assert.deepEqual(await store.load(), {
    hubAddress: '',
    autoStart: true,
    tunnelToken: '',
    siteGithubToken: '',
    ownerSetupCode: ''
  });
});

test('HubSecureStore keeps settings in settings.json and secrets encrypted in secrets.json', async (t) => {
  const directory = tempDir(t);
  const backend = fakeBackend();
  const store = new HubSecureStore({ directory, backend });
  const secretToken = 'eyJhIjoiZmFrZS10dW5uZWwtdG9rZW4tZm9yLXRlc3RpbmcifQ==';
  const siteToken = `github_pat_${'A'.repeat(40)}`;
  const ownerCode = '0123456789abcdef'.repeat(3);
  await store.save({
    hubAddress: 'https://hub.nerdvark.com',
    autoStart: false,
    tunnelToken: secretToken,
    siteGithubToken: siteToken,
    ownerSetupCode: ownerCode
  });

  const settingsText = fs.readFileSync(path.join(directory, 'settings.json'), 'utf8');
  const secretsText = fs.readFileSync(path.join(directory, 'secrets.json'), 'utf8');
  const settings = JSON.parse(settingsText);
  const secrets = JSON.parse(secretsText);
  assert.equal(settings.hubAddress, 'https://hub.nerdvark.com');
  assert.equal(settings.autoStart, false);
  assert.equal(settingsText.includes(secretToken), false);
  assert.equal(settingsText.includes(ownerCode), false);
  assert.equal(settingsText.includes(siteToken), false);
  assert.equal(secretsText.includes(secretToken), false);
  assert.equal(secretsText.includes(siteToken), false);
  assert.equal(secretsText.includes(ownerCode), false);
  assert.equal(typeof secrets.ciphertext, 'string');
  assert.ok(secrets.ciphertext.length > 20);
  assert.equal(JSON.stringify(settings).includes('tunnelToken'), false);
  assert.equal(JSON.stringify(settings).includes('siteGithubToken'), false);
  assert.equal(JSON.stringify(settings).includes('ownerSetupCode'), false);

  const loaded = await store.load();
  assert.deepEqual(loaded, {
    hubAddress: 'https://hub.nerdvark.com',
    autoStart: false,
    tunnelToken: secretToken,
    siteGithubToken: siteToken,
    ownerSetupCode: ownerCode
  });
  assert.ok(backend.encryptCalls >= 1);
  assert.ok(backend.decryptCalls >= 1);

  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(directory, 'settings.json')).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.join(directory, 'secrets.json')).mode & 0o777, 0o600);
  }
  assert.deepEqual(fs.readdirSync(directory).filter((name) => name.endsWith('.tmp')), []);
});

test('HubSecureStore refuses to save secrets when OS encryption is unavailable', async (t) => {
  const directory = tempDir(t);
  const backend = fakeBackend();
  backend.available = false;
  const store = new HubSecureStore({ directory, backend });
  assert.equal(await store.isAvailable(), false);
  await assert.rejects(
    () => store.save({ hubAddress: 'https://hub.nerdvark.com', tunnelToken: 'x'.repeat(40), ownerSetupCode: 'a'.repeat(48) }),
    /encryption is not available/i
  );
  assert.equal(fs.existsSync(path.join(directory, 'settings.json')), false);
  assert.equal(fs.existsSync(path.join(directory, 'secrets.json')), false);
});

test('HubSecureStore tolerates corrupt files and failed decryption', async (t) => {
  const directory = tempDir(t);
  const backend = fakeBackend();
  const store = new HubSecureStore({ directory, backend });
  fs.writeFileSync(path.join(directory, 'settings.json'), '{not json');
  fs.writeFileSync(path.join(directory, 'secrets.json'), '{not json');
  assert.deepEqual(await store.load(), {
    hubAddress: '',
    autoStart: true,
    tunnelToken: '',
    siteGithubToken: '',
    ownerSetupCode: ''
  });

  fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({ hubAddress: 'https://hub.example.org', autoStart: true }));
  fs.writeFileSync(path.join(directory, 'secrets.json'), JSON.stringify({ version: 1, ciphertext: Buffer.from('wrong-prefix').toString('base64') }));
  const loaded = await store.load();
  assert.equal(loaded.hubAddress, 'https://hub.example.org');
  assert.equal(loaded.tunnelToken, '');
  assert.equal(loaded.siteGithubToken, '');
  assert.equal(loaded.ownerSetupCode, '');
});

test('HubSecureStore reports unavailable encryption without throwing from isAvailable', async (t) => {
  const directory = tempDir(t);
  const store = new HubSecureStore({
    directory,
    backend: {
      isAvailable: async () => { throw new Error('no keyring'); },
      encryptString: async () => '',
      decryptString: async () => ''
    }
  });
  assert.equal(await store.isAvailable(), false);
});
