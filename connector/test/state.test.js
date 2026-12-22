import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadStateFile, saveStateFile } from '../src/state-file.js';
import { SecureStore } from '../electron/secure-store.js';
import { HubApi, HubApiError } from '../src/api.js';
import {
  aiKeyStatusFor,
  aiKeysForRequest,
  mergeAiKeyInput,
  mergeModelsInput,
  modelsForRequest,
  normalizeStoredAiKeys,
  normalizeStoredModels,
  validateAiKey
} from '../src/ai-keys.js';
import { generateDeviceKeys } from '../src/signer.js';

const GEMINI_KEY = 'AIzaSySecureStoreGeminiKey1234567890abcd';
const GEMINI_AUTH_KEY = 'AQ.Ab8RN6SecureStoreGeminiKey1234567890abcdefghij';
const GROQ_KEY = 'gsk_securestoregroqkey1234567890abcdef';
const OPENROUTER_KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`;
const ANTHROPIC_KEY = 'sk-ant-api03-SecureStoreAnthropicKey1234567890abcdef';
const TAVILY_KEY = 'tvly-securestoreTavilyKey1234567890abcdef';
// Built at runtime so secret scanning does not treat these fake test values as real keys.
const OPENAI_KEY = `${'sk'}-${'proj'}-SecureStoreOpenAIKey1234567890abcdef`;
const EXA_KEY = 'exa-securestore-key-1234567890';
const SERPER_KEY = 'ef'.repeat(20);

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

test('SecureStore keeps config in the clear and encrypts the private key, device token, pending pairing and AI keys', async (t) => {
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
    pendingPairing: { userCode: 'ABCD-EFGH', verificationUrl: 'https://hub.example.com/connect?code=ABCD-EFGH', expiresAt: 123 },
    aiKeys: { gemini: GEMINI_KEY, groq: GROQ_KEY, openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, exa: EXA_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY },
    models: { gemini: 'gemini-2.5-flash-lite', openai: 'gpt-6.2-sol' }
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
  assert.equal('aiKeys' in config, false);
  assert.equal(configRaw.includes(keys.privateKeyPem), false);
  assert.deepEqual(config.models, state.models);
  for (const key of [GEMINI_KEY, GROQ_KEY, OPENROUTER_KEY, ANTHROPIC_KEY, OPENAI_KEY, EXA_KEY, TAVILY_KEY, SERPER_KEY]) {
    assert.equal(configRaw.includes(key), false);
    assert.equal(secretsRaw.includes(key), false);
  }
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
  assert.deepEqual(loaded.aiKeys, state.aiKeys);
  assert.deepEqual(loaded.models, state.models);

  // A missing secrets file or corrupt ciphertext must not crash; only non-secret config comes back.
  await fs.writeFile(path.join(dir, 'secrets.json'), JSON.stringify({ version: 1, ciphertext: 'not-valid' }));
  const degraded = await store.load();
  assert.equal(degraded.hubUrl, state.hubUrl);
  assert.equal(degraded.deviceToken, undefined);
  assert.equal(degraded.privateKeyPem, undefined);
  assert.equal(degraded.aiKeys, undefined);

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

test('CLI state file never writes AI keys in plain text and strips any found on load', async (t) => {
  const dir = await makeTempDir(t);
  const file = path.join(dir, 'state.json');
  const keys = generateDeviceKeys();
  await saveStateFile(file, {
    hubUrl: 'http://localhost:8787',
    deviceName: 'Test PC',
    folder: '/tmp/docs',
    deviceId: 'device-1',
    deviceToken: 'token-value',
    publicKey: keys.publicKey,
    privateKeyPem: keys.privateKeyPem,
    aiKeys: { gemini: GEMINI_KEY, groq: GROQ_KEY }
  });
  const raw = await fs.readFile(file, 'utf8');
  assert.equal(raw.includes(GEMINI_KEY), false);
  assert.equal(raw.includes(GROQ_KEY), false);
  assert.equal(raw.includes('aiKeys'), false);
  const loaded = await loadStateFile(file);
  assert.equal(loaded.aiKeys, undefined);
  assert.equal(loaded.deviceId, 'device-1');

  // An edited file with a plain key is cleaned when loaded.
  await fs.writeFile(file, JSON.stringify({ ...loaded, aiKeys: { gemini: GEMINI_KEY } }));
  const cleaned = await loadStateFile(file);
  assert.equal(cleaned.aiKeys, undefined);
});

test('AI key validation accepts Gemini, Groq, OpenRouter, Anthropic and Tavily formats and rejects junk', () => {
  assert.equal(validateAiKey('gemini', GEMINI_KEY), true);
  assert.equal(validateAiKey('gemini', GEMINI_AUTH_KEY), true);
  assert.equal(validateAiKey('gemini', 'AQ.short'), false);
  assert.equal(validateAiKey('gemini', GROQ_KEY), false);
  assert.equal(validateAiKey('groq', GROQ_KEY), true);
  assert.equal(validateAiKey('groq', 'gsk_short'), false);
  assert.equal(validateAiKey('openrouter', OPENROUTER_KEY), true);
  assert.equal(validateAiKey('openrouter', 'sk-or-v1-short'), false);
  assert.equal(validateAiKey('openrouter', `sk-or-v1-${'A'.repeat(64)}`), false);
  assert.equal(validateAiKey('openrouter', GROQ_KEY), false);
  assert.equal(validateAiKey('anthropic', ANTHROPIC_KEY), true);
  assert.equal(validateAiKey('anthropic', 'sk-ant-admin01-AdminKey1234567890abcdefghij'), false);
  assert.equal(validateAiKey('anthropic', 'sk-ant-api03-short'), false);
  assert.equal(validateAiKey('tavily', TAVILY_KEY), true);
  assert.equal(validateAiKey('tavily', 'tvly-short'), false);
  assert.equal(validateAiKey('tavily', OPENROUTER_KEY), false);
  assert.equal(validateAiKey('openai', OPENAI_KEY), true);
  assert.equal(validateAiKey('openai', `${'sk'}-admin-AdminKey1234567890abcdefghij`), false);
  assert.equal(validateAiKey('openai', 'sk-short'), false);
  assert.equal(validateAiKey('openai', GROQ_KEY), false);
  assert.equal(validateAiKey('exa', EXA_KEY), true);
  assert.equal(validateAiKey('exa', 'short'), false);
  assert.equal(validateAiKey('serper', SERPER_KEY), true);
  assert.equal(validateAiKey('serper', 'not-hex'), false);
  assert.equal(validateAiKey('serper', 'a'.repeat(41)), false);
  assert.equal(validateAiKey('unknown', GEMINI_KEY), false);
  assert.deepEqual(mergeAiKeyInput({ gemini: GEMINI_KEY }, {}).keys, { gemini: GEMINI_KEY });
  assert.deepEqual(mergeAiKeyInput({ gemini: GEMINI_AUTH_KEY }, {}).keys, { gemini: GEMINI_AUTH_KEY });
  assert.deepEqual(mergeAiKeyInput({ gemini: '', groq: GROQ_KEY }, { gemini: GEMINI_KEY }).keys, { gemini: GEMINI_KEY, groq: GROQ_KEY });
  assert.deepEqual(mergeAiKeyInput({}, { gemini: GEMINI_KEY }).keys, { gemini: GEMINI_KEY });
  assert.deepEqual(mergeAiKeyInput({ openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, tavily: TAVILY_KEY }, {}).keys, { openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, tavily: TAVILY_KEY });
  assert.deepEqual(mergeAiKeyInput({ openai: OPENAI_KEY, exa: EXA_KEY, serper: SERPER_KEY }, {}).keys, { openai: OPENAI_KEY, exa: EXA_KEY, serper: SERPER_KEY });
  assert.match(mergeAiKeyInput({ openai: 'sk-short' }, {}).error, /OpenAI key does not look valid/);
  assert.match(mergeAiKeyInput({ serper: 'bad' }, {}).error, /Serper key does not look valid/);
  assert.match(mergeAiKeyInput({ exa: 'short' }, {}).error, /Exa key does not look valid/);
  assert.deepEqual(mergeAiKeyInput({ openrouter: '', tavily: TAVILY_KEY }, { anthropic: ANTHROPIC_KEY }).keys, { anthropic: ANTHROPIC_KEY, tavily: TAVILY_KEY });
  assert.match(mergeAiKeyInput({ gemini: 'bad' }, {}).error, /Gemini key does not look valid/);
  assert.match(mergeAiKeyInput({ openrouter: 'bad' }, {}).error, /OpenRouter key does not look valid.*sk-or-v1-/);
  assert.match(mergeAiKeyInput({ anthropic: 'sk-ant-admin01-AdminKey1234567890abcdefghij' }, {}).error, /Anthropic key does not look valid.*sk-ant-api/);
  assert.match(mergeAiKeyInput({ tavily: 'bad' }, {}).error, /Tavily key does not look valid.*tvly-/);
  assert.match(mergeAiKeyInput({}, {}).error, /at least one key/);
  assert.match(mergeAiKeyInput({ tavily: TAVILY_KEY }, {}).error, /at least one key/);
  assert.deepEqual(normalizeStoredAiKeys({ gemini: GEMINI_KEY, groq: 'bad', extra: 'x' }), { gemini: GEMINI_KEY });
  assert.deepEqual(normalizeStoredAiKeys({ gemini: GEMINI_KEY, openrouter: 'bad', anthropic: ANTHROPIC_KEY, extra: 'x' }), { gemini: GEMINI_KEY, anthropic: ANTHROPIC_KEY });
  assert.equal(aiKeysForRequest(null), null);
  assert.equal(aiKeysForRequest({ tavily: TAVILY_KEY }), null);
  assert.deepEqual(aiKeysForRequest({ groq: GROQ_KEY }), { groq: GROQ_KEY });
  assert.deepEqual(aiKeysForRequest({ anthropic: ANTHROPIC_KEY, tavily: TAVILY_KEY }), { anthropic: ANTHROPIC_KEY, tavily: TAVILY_KEY });
  assert.deepEqual(aiKeysForRequest({ openai: OPENAI_KEY, exa: EXA_KEY, serper: SERPER_KEY }), { openai: OPENAI_KEY, exa: EXA_KEY, serper: SERPER_KEY });
  assert.equal(aiKeysForRequest({ exa: EXA_KEY, serper: SERPER_KEY }), null);
  assert.deepEqual(aiKeyStatusFor({ gemini: GEMINI_KEY, tavily: TAVILY_KEY, openrouter: '' }), {
    gemini: true, groq: false, openrouter: false, anthropic: false, openai: false, exa: false, tavily: true, serper: false
  });
  assert.deepEqual(aiKeyStatusFor(null), { gemini: false, groq: false, openrouter: false, anthropic: false, openai: false, exa: false, tavily: false, serper: false });
});

test('model choices accept safe model names and drop or reject bad ones', () => {
  assert.deepEqual(normalizeStoredModels({ gemini: 'gemini-2.5-flash-lite', openai: ' gpt-6.2-sol ', bad: 'x', groq: 'bad model name', anthropic: 5 }), {
    gemini: 'gemini-2.5-flash-lite',
    openai: 'gpt-6.2-sol'
  });
  assert.deepEqual(mergeModelsInput({ openai: 'gpt-6.2-sol', gemini: '' }, { gemini: 'gemini-2.5-flash-lite' }), {
    models: { openai: 'gpt-6.2-sol' },
    error: ''
  });
  assert.match(mergeModelsInput({ gemini: '../etc' }, {}).error, /Model names/);
  assert.match(mergeModelsInput({ gemini: 'a'.repeat(101) }, {}).error, /Model names/);
  assert.match(mergeModelsInput({ gemini: 42 }, {}).error, /Model names/);
  assert.equal(modelsForRequest({}), null);
  assert.deepEqual(modelsForRequest({ gemini: 'gemini-2.5-flash-lite', bad: 'bad model' }), { gemini: 'gemini-2.5-flash-lite' });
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
