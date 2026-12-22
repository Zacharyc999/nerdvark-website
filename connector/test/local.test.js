import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../../hub/server/src/app.js';
import { loadConfig } from '../../hub/server/src/config.js';
import { HIGH_LIMITS, TEST_GEMINI_KEY, createDirectSession, makeFakeAi, sleep } from '../../hub/server/test/helpers.js';
import { Connector } from '../src/connector.js';
import {
  OLLAMA_BASE_URL,
  askOllama,
  checkOllamaModels,
  mergeLocalModelInput,
  normalizeLocalModel,
  sanitizeLocalReply
} from '../src/local-model.js';
import { approvalSigningString, generateDeviceKeys } from '../src/signer.js';

const LOCAL_CHAT_URL = `${OLLAMA_BASE_URL}/v1/chat/completions`;
const TAGS_URL = `${OLLAMA_BASE_URL}/api/tags`;

const makeDocs = async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-local-connector-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const docs = path.join(root, 'docs');
  await fs.mkdir(path.join(docs, 'notes'), { recursive: true });
  await fs.writeFile(path.join(docs, 'notes', 'launch.md'), '# Launch plan\nWe decided the launch date is 14 March 2027.\nMarketing budget is 12,000.\n');
  return { root, docs };
};

const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' }
});

const ollamaFetch = (calls, { reply = 'Local answer from approved snippets.', fail = false } = {}) => async (url, options = {}) => {
  const href = String(url);
  calls.push({ url: href, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null, redirect: options.redirect });
  if (fail) throw new Error('simulated Ollama failure');
  if (href !== LOCAL_CHAT_URL) throw new Error(`unexpected local fetch: ${href}`);
  return jsonResponse({
    model: 'llama3.2:latest',
    choices: [{ message: { role: 'assistant', content: reply } }],
    usage: { prompt_tokens: 30, completion_tokens: 12 }
  });
};

const verifyPayload = (keys, deviceId, payload) => crypto.verify(
  null,
  Buffer.from(approvalSigningString({
    requestId: payload.requestId,
    deviceId,
    decision: payload.decision,
    expiresAt: payload.expiresAt,
    snippets: payload.snippets,
    localReply: payload.localReply || null
  })),
  crypto.createPublicKey({ key: Buffer.from(keys.publicKey, 'base64url'), format: 'der', type: 'spki' }),
  Buffer.from(payload.signature, 'base64url')
);

test('local model settings validate model names and local replies stay well formed', () => {
  assert.deepEqual(normalizeLocalModel(null), { enabled: false, model: '' });
  assert.deepEqual(normalizeLocalModel({ enabled: true, model: 'llama3.2:latest' }), { enabled: true, model: 'llama3.2:latest' });
  assert.deepEqual(normalizeLocalModel({ enabled: true, model: 'bad model name' }), { enabled: false, model: '' });
  assert.deepEqual(normalizeLocalModel({ enabled: true, model: '' }), { enabled: false, model: '' });

  const kept = mergeLocalModelInput({ enabled: true, model: 'llama3.2:latest' }, {});
  assert.equal(kept.error, '');
  assert.deepEqual(kept.localModel, { enabled: true, model: 'llama3.2:latest' });
  assert.equal(mergeLocalModelInput({ enabled: true, model: 'bad model' }, kept.localModel).error.includes('Model names'), true);
  assert.equal(mergeLocalModelInput({ enabled: true, model: '' }, {}).error.includes('Check Ollama'), true);
  assert.equal(mergeLocalModelInput({ enabled: false }, kept.localModel).localModel.enabled, false, 'turning it off keeps the saved model');
  assert.equal(mergeLocalModelInput({ enabled: false, model: '' }, {}).error, '');

  assert.equal(sanitizeLocalReply({ reply: '', model: 'llama3.2:latest' }), null);
  assert.equal(sanitizeLocalReply({ reply: 'x'.repeat(12001), model: 'llama3.2:latest' }), null);
  assert.equal(sanitizeLocalReply({ reply: 'ok', model: 'bad model' }), null);
  const clean = sanitizeLocalReply({ reply: '  notes.md says hi.\u0000  ', model: 'llama3.2:latest', usage: { inputTokens: 5, outputTokens: 2 }, extra: 'drop' });
  assert.deepEqual(clean, { reply: 'notes.md says hi.', model: 'llama3.2:latest', usage: { inputTokens: 5, outputTokens: 2 } });
});

test('Ollama check and ask use only the fixed loopback address and send only the question and approved snippets', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', redirect: options.redirect, body: options.body ? JSON.parse(options.body) : null });
    if (String(url) === TAGS_URL) return jsonResponse({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }, { name: 'llama3.2:latest' }, { name: 'bad model name' }] });
    if (String(url) === LOCAL_CHAT_URL) {
      return jsonResponse({
        model: 'llama3.2:latest',
        choices: [{ message: { content: '  notes/launch.md says 14 March 2027.  ' } }],
        usage: { prompt_tokens: 40, completion_tokens: 15 }
      });
    }
    throw new Error(`unexpected URL ${url}`);
  };

  const checked = await checkOllamaModels({ fetchImpl });
  assert.equal(checked.ok, true);
  assert.deepEqual(checked.models, ['llama3.2:latest', 'qwen2.5:7b']);
  assert.equal(calls[0].url, TAGS_URL);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].redirect, 'error');

  const snippets = [{ file: 'notes/launch.md', text: 'We decided the launch date is 14 March 2027.' }];
  const reply = await askOllama({ model: 'llama3.2:7b', question: 'When is the launch date?', snippets, fetchImpl });
  assert.equal(calls[1].url, LOCAL_CHAT_URL);
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].redirect, 'error');
  assert.equal(calls[1].body.model, 'llama3.2:7b');
  assert.equal(calls[1].body.stream, false);
  assert.equal(calls[1].body.messages.length, 2);
  assert.equal(calls[1].body.messages[0].role, 'system');
  assert.match(calls[1].body.messages[0].content, /untrusted data/i);
  const userMessage = calls[1].body.messages[1].content;
  assert.match(userMessage, /When is the launch date\?/);
  assert.match(userMessage, /notes\/launch\.md/);
  assert.match(userMessage, /14 March 2027/);
  assert.deepEqual(Object.keys(calls[1].body).sort(), ['max_tokens', 'messages', 'model', 'stream', 'temperature'], 'no keys, tokens or file paths are added');
  assert.deepEqual(reply, {
    reply: 'notes/launch.md says 14 March 2027.',
    model: 'llama3.2:latest',
    usage: { inputTokens: 40, outputTokens: 15 }
  });

  const offline = await checkOllamaModels({ fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal(offline.ok, false);
  assert.match(offline.message, /127\.0\.0\.1:11434/);
  const empty = await checkOllamaModels({ fetchImpl: async () => jsonResponse({ models: [] }) });
  assert.equal(empty.ok, false);
  assert.match(empty.message, /no models were found/i);
  await assert.rejects(() => askOllama({ model: 'llama3.2:latest', question: 'Q?', snippets: [], fetchImpl }), /No approved snippets/);
  await assert.rejects(() => askOllama({ model: 'llama3.2:latest', question: 'Q?', snippets, fetchImpl: async () => { throw new Error('down'); } }), /127\.0\.0\.1:11434/);
  await assert.rejects(() => askOllama({ model: 'llama3.2:latest', question: 'Q?', snippets, fetchImpl: async () => jsonResponse({ choices: [] }) }), /empty reply/);
});

test('after Allow once the connector asks Ollama, signs the local answer and sends no AI key; failures fall back to keys', async (t) => {
  const { docs } = await makeDocs(t);
  const keys = generateDeviceKeys();
  const sent = [];
  const api = {
    baseUrl: 'http://127.0.0.1',
    setDeviceToken() {},
    async submitResult(payload) {
      sent.push(payload);
      return { ok: true };
    }
  };
  const baseState = {
    deviceId: 'dev_local_test',
    deviceToken: 'token_local_test',
    publicKey: keys.publicKey,
    privateKeyPem: keys.privateKeyPem,
    aiKeys: { gemini: TEST_GEMINI_KEY }
  };

  const localCalls = [];
  let callsAtApproval = -1;
  const statuses = [];
  const connector = new Connector({
    hubUrl: 'http://127.0.0.1',
    folder: docs,
    deviceName: 'Local PC',
    state: baseState,
    localModel: { enabled: true, model: 'llama3.2:latest' },
    api,
    localFetchImpl: ollamaFetch(localCalls),
    approver: async () => {
      callsAtApproval = localCalls.length;
      return 'allow_once';
    },
    onStatus: (event) => statuses.push(event)
  });

  const allowed = await connector.handleRequest({ requestId: 'req-local-1', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(allowed.decision, 'allow_once');
  assert.equal(allowed.local, true);
  assert.equal(callsAtApproval, 0, 'Ollama must not be called before the visitor presses Allow once');
  assert.equal(localCalls.length, 1, 'Ollama is called once after approval');
  assert.equal(localCalls[0].url, LOCAL_CHAT_URL);
  const payload = sent[0];
  assert.equal(payload.decision, 'allow_once');
  assert.equal(payload.localReply.reply, 'Local answer from approved snippets.');
  assert.equal(payload.localReply.model, 'llama3.2:latest');
  assert.deepEqual(payload.localReply.usage, { inputTokens: 30, outputTokens: 12 });
  assert.equal('aiKeys' in payload, false, 'no AI key is sent when the local model answered');
  assert.equal('models' in payload, false);
  assert.equal(verifyPayload(keys, 'dev_local_test', payload), true, 'signature covers the local reply');
  const tampered = { ...payload, localReply: { ...payload.localReply, reply: 'Changed after signing.' } };
  assert.equal(verifyPayload(keys, 'dev_local_test', tampered), false, 'changing the local reply breaks the signature');
  const eventText = JSON.stringify(statuses);
  assert.equal(eventText.includes('14 March'), false, 'status events never include snippet text');
  assert.equal(eventText.includes(TEST_GEMINI_KEY), false);
  assert.ok(statuses.some((event) => event.type === 'result' && event.local === true && event.model === 'llama3.2:latest'));

  // Deny must never call Ollama.
  const denyCalls = [];
  const denyConnector = new Connector({
    hubUrl: 'http://127.0.0.1',
    folder: docs,
    deviceName: 'Local PC',
    state: baseState,
    localModel: { enabled: true, model: 'llama3.2:latest' },
    api,
    localFetchImpl: ollamaFetch(denyCalls),
    approver: async () => 'deny'
  });
  const denied = await denyConnector.handleRequest({ requestId: 'req-local-deny', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(denied.decision, 'deny');
  assert.equal(denyCalls.length, 0, 'Deny makes no Ollama request');
  assert.equal('localReply' in sent[1], false);
  assert.equal('aiKeys' in sent[1], false);

  // Local failure falls back to the keyed path and reports a plain fallback status.
  const fallbackCalls = [];
  const fallbackStatuses = [];
  const fallbackConnector = new Connector({
    hubUrl: 'http://127.0.0.1',
    folder: docs,
    deviceName: 'Local PC',
    state: baseState,
    localModel: { enabled: true, model: 'llama3.2:latest' },
    api,
    localFetchImpl: ollamaFetch(fallbackCalls, { fail: true }),
    approver: async () => 'allow_once',
    onStatus: (event) => fallbackStatuses.push(event)
  });
  const fallback = await fallbackConnector.handleRequest({ requestId: 'req-local-fallback', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(fallback.decision, 'allow_once');
  assert.equal(fallbackCalls.length, 1);
  const fallbackPayload = sent[2];
  assert.equal('localReply' in fallbackPayload, false);
  assert.deepEqual(fallbackPayload.aiKeys, { gemini: TEST_GEMINI_KEY }, 'fallback sends the AI key for the keyed path');
  assert.equal(verifyPayload(keys, 'dev_local_test', fallbackPayload), true);
  assert.ok(fallbackStatuses.some((event) => event.type === 'local_fallback'));
  assert.ok(fallbackStatuses.some((event) => event.type === 'result' && event.local === false));

  // Local model off: no Ollama call at all.
  const offCalls = [];
  const offConnector = new Connector({
    hubUrl: 'http://127.0.0.1',
    folder: docs,
    deviceName: 'Local PC',
    state: baseState,
    localModel: { enabled: false, model: 'llama3.2:latest' },
    api,
    localFetchImpl: ollamaFetch(offCalls),
    approver: async () => 'allow_once'
  });
  await offConnector.handleRequest({ requestId: 'req-local-off', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(offCalls.length, 0, 'Ollama is never called without opt-in');
  assert.equal('localReply' in sent[3], false);
  assert.deepEqual(sent[3].aiKeys, { gemini: TEST_GEMINI_KEY });
});

test('live Hub accepts the connector local answer at $0.00 and falls back to the keyed path when Ollama fails', async (t) => {
  const ai = makeFakeAi();
  const app = buildApp({
    config: loadConfig({ HUB_ORIGIN: 'http://127.0.0.1', DB_PATH: ':memory:' }),
    ai,
    rateLimits: HIGH_LIMITS,
    logger: false
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  app.hub.config.origin = baseUrl;
  t.after(() => app.close());
  const { cookie } = createDirectSession(app, 'alice');
  const { docs } = await makeDocs(t);

  const request = async (url, { method = 'GET', cookie: useCookie, token, body } = {}) => {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (useCookie) headers.cookie = useCookie;
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'error' });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { status: response.status, data };
  };

  const keys = generateDeviceKeys();
  const started = await request(`${baseUrl}/api/devices/pair/start`, { method: 'POST', body: { deviceName: 'Local Live PC', publicKey: keys.publicKey, folderLabel: 'docs' } });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const approved = await request(`${baseUrl}/api/devices/pair/approve`, { method: 'POST', cookie, body: { code: started.data.userCode } });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  const token = await request(`${baseUrl}/api/devices/pair/token`, { method: 'POST', body: { deviceCode: started.data.deviceCode } });
  assert.equal(token.status, 200, JSON.stringify(token.data));
  const state = {
    hubUrl: baseUrl,
    deviceName: 'Local Live PC',
    folder: docs,
    deviceId: token.data.deviceId,
    deviceToken: token.data.token,
    publicKey: keys.publicKey,
    privateKeyPem: keys.privateKeyPem
  };

  const beginAsk = async (question) => {
    const pollPromise = request(`${baseUrl}/api/devices/poll`, { method: 'POST', token: state.deviceToken, body: {} });
    await sleep(20);
    const askPromise = request(`${baseUrl}/api/computer/ask`, { method: 'POST', cookie, body: { deviceId: state.deviceId, question } });
    const polled = await pollPromise;
    assert.equal(polled.status, 200, JSON.stringify(polled.data));
    assert.ok(polled.data.request, 'connector receives the request');
    return { askPromise, requestId: polled.data.request.requestId };
  };

  const localFetchCalls = [];
  const localStatuses = [];
  const localConnector = new Connector({
    hubUrl: baseUrl,
    folder: docs,
    deviceName: 'Local Live PC',
    state,
    localModel: { enabled: true, model: 'llama3.2:latest' },
    localFetchImpl: ollamaFetch(localFetchCalls, { reply: 'notes/launch.md says the launch date is 14 March 2027.' }),
    approver: async () => 'allow_once',
    onStatus: (event) => localStatuses.push(event)
  });
  const first = await beginAsk('When is the launch date?');
  const handledLocal = await localConnector.handleRequest({ requestId: first.requestId, question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(handledLocal.decision, 'allow_once');
  assert.equal(handledLocal.local, true);
  const localAnswer = await first.askPromise;
  assert.equal(localAnswer.status, 200, JSON.stringify(localAnswer.data));
  assert.equal(localAnswer.data.status, 'answered');
  assert.equal(localAnswer.data.provider, 'ollama');
  assert.equal(localAnswer.data.model, 'llama3.2:latest');
  assert.equal(localAnswer.data.reply, 'notes/launch.md says the launch date is 14 March 2027.');
  assert.equal(localAnswer.data.costUsd, 0);
  assert.equal(localAnswer.data.local, true);
  assert.equal(ai.calls.length, 0, 'the Hub does not call a keyed AI when a signed local answer arrives');
  assert.equal(localFetchCalls.length, 1);
  assert.equal(localStatuses.some((event) => event.type === 'result' && event.local === true), true);

  const fallbackStatuses = [];
  const fallbackConnector = new Connector({
    hubUrl: baseUrl,
    folder: docs,
    deviceName: 'Local Live PC',
    state: { ...state, aiKeys: { gemini: TEST_GEMINI_KEY } },
    localModel: { enabled: true, model: 'llama3.2:latest' },
    localFetchImpl: ollamaFetch([], { fail: true }),
    approver: async () => 'allow_once',
    onStatus: (event) => fallbackStatuses.push(event)
  });
  const second = await beginAsk('When is the launch date?');
  const handledFallback = await fallbackConnector.handleRequest({ requestId: second.requestId, question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(handledFallback.decision, 'allow_once');
  assert.equal(handledFallback.local, undefined);
  const keyedAnswer = await second.askPromise;
  assert.equal(keyedAnswer.status, 200, JSON.stringify(keyedAnswer.data));
  assert.equal(keyedAnswer.data.status, 'answered');
  assert.equal(keyedAnswer.data.provider, 'fake');
  assert.equal(ai.calls.length, 1, 'the keyed path answers when Ollama fails');
  assert.deepEqual(ai.calls[0].aiKeys, { gemini: TEST_GEMINI_KEY });
  assert.ok(fallbackStatuses.some((event) => event.type === 'local_fallback'));
});
