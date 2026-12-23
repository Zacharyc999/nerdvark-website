import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../../hub/server/src/app.js';
import { loadConfig } from '../../hub/server/src/config.js';
import { HIGH_LIMITS, TEST_ANTHROPIC_KEY, TEST_EXA_KEY, TEST_GEMINI_KEY, TEST_GROQ_KEY, TEST_OPENAI_KEY, TEST_OPENROUTER_KEY, TEST_SERPER_KEY, TEST_TAVILY_KEY, createDirectSession, makeFakeAi, sleep } from '../../hub/server/test/helpers.js';
import { Connector, ConnectorError } from '../src/connector.js';
import { HubApi, HubApiError } from '../src/api.js';
import { loadStateFile, saveStateFile } from '../src/state-file.js';
import { generateDeviceKeys, signApproval } from '../src/signer.js';

async function startHub({ ai = makeFakeAi() } = {}) {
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
  return { app, baseUrl, ai };
}

async function jsonRequest(url, { method = 'GET', cookie, token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'error'
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
}

async function makeDocs(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-connector-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const docs = path.join(root, 'docs');
  await fs.mkdir(path.join(docs, 'notes'), { recursive: true });
  await fs.writeFile(path.join(docs, 'notes', 'launch.md'), '# Launch plan\nWe decided the launch date is 14 March.\nMarketing budget is 12,000.\n');
  await fs.writeFile(path.join(docs, 'notes', 'launch-secret.md'), 'launch password = "hunter2-never-share"\n');
  await fs.writeFile(path.join(docs, 'notes', 'weather.txt'), 'It rained on Tuesday.\n');
  await fs.writeFile(path.join(docs, 'passwords.txt'), 'launch password = "blocked-file-secret"\n');
  await fs.mkdir(path.join(docs, 'secrets'), { recursive: true });
  await fs.writeFile(path.join(docs, 'secrets', 'keys.md'), 'launch password = "blocked-folder-secret"\n');
  return { root, docs };
}

async function pairWithLiveHub({ hub, cookie, docs, stateFile, deviceName = 'Test Laptop', pairPollMs = 15 }) {
  const connector = new Connector({
    hubUrl: hub.baseUrl,
    folder: docs,
    deviceName,
    persist: async (nextState) => saveStateFile(stateFile, nextState),
    approver: async () => 'deny',
    pairPollMs,
    onStatus: () => {}
  });
  let pairingInfo = null;
  let approvalError = null;
  let approvalPromise = null;
  const result = await connector.pair({
    onCode: (info) => {
      pairingInfo = info;
      approvalPromise = jsonRequest(`${hub.baseUrl}/api/devices/pair/approve`, {
        method: 'POST',
        cookie,
        body: { code: info.userCode }
      }).then((response) => {
        if (response.status !== 200) approvalError = new Error(`approval failed: ${response.status} ${JSON.stringify(response.data)}`);
      });
    }
  });
  if (approvalPromise) await approvalPromise;
  if (approvalError) throw approvalError;
  return { connector, pairingInfo, result };
}

test('connector pairs with a live Hub, searches locally, asks Allow once / Deny, and shares only approved snippets', async (t) => {
  const hub = await startHub();
  const { root, docs } = await makeDocs(t);
  t.after(() => hub.app.close());
  const { cookie } = createDirectSession(hub.app, 'alice');
  const stateFile = path.join(root, 'state', 'state.json');

  const paired = await pairWithLiveHub({ hub, cookie, docs, stateFile });
  const { connector, pairingInfo, result } = paired;
  assert.ok(pairingInfo);
  assert.match(pairingInfo.userCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(pairingInfo.verificationUrl.startsWith(`${hub.baseUrl}/connect?code=`));
  assert.equal(result.deviceName, 'Test Laptop');
  assert.equal(connector.paired, true);

  const saved = await loadStateFile(stateFile);
  assert.equal(saved.deviceId, connector.state.deviceId);
  assert.equal(saved.deviceToken, connector.state.deviceToken);
  assert.equal(saved.privateKeyPem, connector.state.privateKeyPem);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(stateFile)).mode & 0o777, 0o600);
  }
  const savedRaw = await fs.readFile(stateFile, 'utf8');
  assert.equal(savedRaw.includes('hunter2-never-share'), false);

  const listedBeforeRun = await jsonRequest(`${hub.baseUrl}/api/devices`, { cookie });
  assert.equal(listedBeforeRun.status, 200);
  assert.equal(listedBeforeRun.data.devices.length, 1);
  assert.equal(listedBeforeRun.data.devices[0].folderLabel, 'docs');

  // Run the connector with a scripted local approver for the test.
  const shown = [];
  const events = [];
  const approver = async ({ question, snippets }) => {
    shown.push({ question, snippets: snippets.map((snippet) => ({ file: snippet.file, text: snippet.text })) });
    if (question.startsWith('DENY')) return 'deny';
    if (question.startsWith('THROW')) throw new Error('simulated approval window crash');
    if (question.startsWith('ALWAYS')) return 'always';
    return 'allow_once';
  };
  const runner = new Connector({
    hubUrl: hub.baseUrl,
    folder: docs,
    deviceName: 'Test Laptop',
    state: { ...saved, aiKeys: { gemini: TEST_GEMINI_KEY } },
    persist: async (nextState) => saveStateFile(stateFile, nextState),
    approver,
    onStatus: (event) => events.push(event)
  });
  const controller = new AbortController();
  const runPromise = runner.run({ signal: controller.signal });
  runPromise.catch(() => {});
  await sleep(120);

  const listed = await jsonRequest(`${hub.baseUrl}/api/devices`, { cookie });
  assert.equal(listed.data.devices[0].online, true, 'heartbeat/poll should mark the connector online');
  assert.equal(listed.data.devices[0].folderLabel, 'docs');

  // 1. Allow once.
  const askAllow = await jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: saved.deviceId, question: 'When is the launch date?' }
  });
  assert.equal(askAllow.status, 200, JSON.stringify(askAllow.data));
  assert.equal(askAllow.data.status, 'answered');
  assert.equal(shown.length, 1);
  const localSnippets = shown[0].snippets;
  assert.ok(localSnippets.length >= 1 && localSnippets.length <= 4);
  assert.ok(localSnippets.some((snippet) => snippet.text.includes('14 March')));
  assert.ok(localSnippets.some((snippet) => snippet.text.includes('[redacted]')), 'password snippet should be redacted');
  assert.equal(localSnippets.reduce((sum, snippet) => sum + snippet.text.length, 0) <= 1500, true);
  assert.equal(localSnippets.every((snippet) => snippet.text.length <= 600 && !path.isAbsolute(snippet.file)), true);
  assert.equal(localSnippets.some((snippet) => snippet.text.includes('hunter2-never-share')), false);
  assert.equal(localSnippets.some((snippet) => snippet.text.includes('blocked-file-secret')), false);
  assert.equal(localSnippets.some((snippet) => snippet.text.includes('blocked-folder-secret')), false);
  assert.equal(localSnippets.some((snippet) => snippet.file.includes('passwords.txt') || snippet.file.includes('secrets/')), false);
  assert.equal(askAllow.data.snippetCount, localSnippets.length);
  assert.equal(askAllow.data.reply, `Fake answer from ${localSnippets.length} local snippet${localSnippets.length === 1 ? '' : 's'}.`);
  assert.equal(hub.ai.calls.length, 1);
  assert.deepEqual(hub.ai.calls[0].snippets, localSnippets, 'the AI must receive exactly the snippets shown for approval');
  assert.equal(hub.ai.calls[0].question, 'When is the launch date?');
  assert.deepEqual(hub.ai.calls[0].aiKeys, { gemini: TEST_GEMINI_KEY }, 'the AI must receive the key the connector stored encrypted');

  // Status events, state file and Hub audit never contain snippet text or the question.
  const eventText = JSON.stringify(events);
  assert.equal(eventText.includes('14 March'), false);
  assert.equal(eventText.includes('hunter2'), false);
  assert.equal(eventText.includes('launch'), false);
  assert.equal(eventText.includes(TEST_GEMINI_KEY), false);
  const stateRaw = await fs.readFile(stateFile, 'utf8');
  assert.equal(stateRaw.includes('14 March'), false);
  assert.equal(stateRaw.includes(TEST_GEMINI_KEY), false);
  assert.equal(stateRaw.includes('aiKeys'), false);
  const audit = await hub.app.inject({ method: 'GET', url: '/api/audit', headers: { cookie } });
  assert.equal(audit.body.includes('14 March'), false);
  assert.equal(audit.body.includes('hunter2'), false);
  assert.equal(audit.body.includes(TEST_GEMINI_KEY), false);
  assert.ok(audit.json().events.some((event) => event.type === 'question.answered'));

  // 2. Deny: snippets were found locally and shown to the approver, but nothing is sent.
  const askDeny = await jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: saved.deviceId, question: 'DENY the launch date?' }
  });
  assert.equal(askDeny.status, 200);
  assert.equal(askDeny.data.status, 'denied');
  assert.equal(shown.length, 2);
  assert.ok(shown[1].snippets.length >= 1, 'deny happens after local search found snippets');
  assert.equal(hub.ai.calls.length, 1, 'AI must not be called after Deny');

  // 3. No local match: the approver is not asked and the Hub says so.
  const askNoMatch = await jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: saved.deviceId, question: 'What is the capital of Ruritania?' }
  });
  assert.equal(askNoMatch.status, 200);
  assert.equal(askNoMatch.data.status, 'no_matches');
  assert.equal(shown.length, 2, 'no approval window for a question with no matches');
  assert.equal(hub.ai.calls.length, 1);

  // 4. Anything other than the exact string "allow_once" from the approver is a Deny.
  const askAlways = await jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: saved.deviceId, question: 'ALWAYS launch date' }
  });
  assert.equal(askAlways.data.status, 'denied');
  assert.equal(shown.length, 3);
  assert.equal(hub.ai.calls.length, 1);

  // 5. An approval window error is treated as Deny, never as Allow.
  const askThrow = await jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: saved.deviceId, question: 'THROW launch date' }
  });
  assert.equal(askThrow.data.status, 'denied');
  assert.equal(shown.length, 4);
  assert.equal(hub.ai.calls.length, 1);
  assert.ok(events.some((event) => event.type === 'approval_error'));

  // 6. Passwords are redacted before the preview and before anything is sent.
  const askSecret = await jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: saved.deviceId, question: 'What is the launch password?' }
  });
  assert.equal(askSecret.data.status, 'answered');
  assert.equal(hub.ai.calls.length, 2);
  const sentSecret = JSON.stringify(hub.ai.calls[1].snippets);
  assert.equal(sentSecret.includes('hunter2-never-share'), false);
  assert.equal(sentSecret.includes('blocked-file-secret'), false);
  assert.equal(sentSecret.includes('blocked-folder-secret'), false);
  assert.ok(sentSecret.includes('[redacted]'));

  // 7. Revoking the computer on the Hub stops the connector with a clear error.
  const revoke = await jsonRequest(`${hub.baseUrl}/api/devices/${saved.deviceId}`, { method: 'DELETE', cookie });
  assert.equal(revoke.status, 200);
  const outcome = await Promise.race([
    runPromise.then(() => ({ resolved: true }), (error) => ({ error })),
    sleep(3000).then(() => ({ timeout: true }))
  ]);
  assert.equal(outcome.timeout, undefined, 'connector should stop promptly after revocation');
  assert.equal(outcome.error?.code, 'device_unauthenticated');
  assert.ok(events.some((event) => event.type === 'unpaired'));
  const askAfterRevoke = await jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: saved.deviceId, question: 'When is the launch date?' }
  });
  assert.equal(askAfterRevoke.status, 404);
  assert.equal(askAfterRevoke.data.code, 'device_not_found');
  controller.abort();
});

test('connector sends AI keys only with an allow_once result, drops unknown fields, and never persists them to the CLI state file', async (t) => {
  const { root, docs } = await makeDocs(t);
  const sent = [];
  const api = {
    baseUrl: 'http://127.0.0.1',
    setDeviceToken() {},
    async submitResult(payload) {
      sent.push(payload);
      return { ok: true };
    }
  };
  const keys = generateDeviceKeys();
  const stateFile = path.join(root, 'state', 'state.json');
  const statuses = [];
  const connector = new Connector({
    hubUrl: 'http://127.0.0.1',
    folder: docs,
    deviceName: 'Key Test PC',
    state: {
      deviceId: 'dev_key_test',
      deviceToken: 'token_key_test',
      publicKey: keys.publicKey,
      privateKeyPem: keys.privateKeyPem,
      aiKeys: {
        gemini: TEST_GEMINI_KEY,
        groq: TEST_GROQ_KEY,
        openrouter: TEST_OPENROUTER_KEY,
        anthropic: TEST_ANTHROPIC_KEY,
        openai: TEST_OPENAI_KEY,
        exa: TEST_EXA_KEY,
        tavily: TEST_TAVILY_KEY,
        serper: TEST_SERPER_KEY
      }
    },
    api,
    persist: async (nextState) => saveStateFile(stateFile, nextState),
    approver: async ({ question }) => (question.startsWith('DENY') ? 'deny' : 'allow_once'),
    onStatus: (event) => statuses.push(event)
  });

  const allowed = await connector.handleRequest({ requestId: 'req-allow-1', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(allowed.decision, 'allow_once');
  const allKeys = { gemini: TEST_GEMINI_KEY, groq: TEST_GROQ_KEY, openrouter: TEST_OPENROUTER_KEY, anthropic: TEST_ANTHROPIC_KEY, openai: TEST_OPENAI_KEY, exa: TEST_EXA_KEY, tavily: TEST_TAVILY_KEY, serper: TEST_SERPER_KEY };
  assert.deepEqual(sent[0].aiKeys, allKeys);
  assert.equal('models' in sent[0], false, 'no model choice is sent before one is stored');

  const denied = await connector.handleRequest({ requestId: 'req-deny-1', question: 'DENY the launch date?', expiresAt: Date.now() + 60_000 });
  assert.equal(denied.decision, 'deny');
  assert.equal('aiKeys' in sent[1], false, 'deny results must never carry AI keys');

  connector.setAiKeys({ gemini: TEST_GEMINI_KEY, unknown: 'not-a-key' });
  connector.setModels({ gemini: 'gemini-2.5-flash-lite', openai: 'bad model' });
  await connector.handleRequest({ requestId: 'req-allow-2', question: 'Tell me the launch date.', expiresAt: Date.now() + 60_000 });
  assert.deepEqual(sent[2].aiKeys, { gemini: TEST_GEMINI_KEY });
  assert.deepEqual(sent[2].models, { gemini: 'gemini-2.5-flash-lite' });

  connector.setAiKeys({});
  await connector.handleRequest({ requestId: 'req-allow-3', question: 'Tell me the launch date again.', expiresAt: Date.now() + 60_000 });
  assert.equal('aiKeys' in sent[3], false, 'no key is sent when none is stored');

  await connector.persistState();
  const rawState = await fs.readFile(stateFile, 'utf8');
  for (const key of Object.values(allKeys)) {
    assert.equal(rawState.includes(key), false, 'the state file must never contain AI keys');
    assert.equal(JSON.stringify(statuses).includes(key), false, 'status events must never contain AI keys');
  }
  assert.equal(rawState.includes('aiKeys'), false);
});

test('signed decisions are verified over real HTTP: tampering is rejected and a valid result still answers', async (t) => {
  const hub = await startHub();
  const { root, docs } = await makeDocs(t);
  t.after(() => hub.app.close());
  const { cookie } = createDirectSession(hub.app, 'alice');
  const stateFile = path.join(root, 'state', 'state.json');
  const { connector } = await pairWithLiveHub({ hub, cookie, docs, stateFile });
  const state = await loadStateFile(stateFile);
  const api = new HubApi({ hubUrl: hub.baseUrl, deviceToken: state.deviceToken });

  const pollPromise = api.poll();
  await sleep(60);
  const askPromise = jsonRequest(`${hub.baseUrl}/api/computer/ask`, {
    method: 'POST',
    cookie,
    body: { deviceId: state.deviceId, question: 'When is the launch date?' }
  });
  const polled = await pollPromise;
  assert.ok(polled.request);
  assert.equal(polled.request.question, 'When is the launch date?');

  const snippets = [{ file: 'notes/launch.md', text: 'We decided the launch date is 14 March.' }];
  const expiresAt = Date.now() + 60_000;
  const sign = (decision, list) => signApproval({
    privateKeyPem: state.privateKeyPem,
    deviceId: state.deviceId,
    requestId: polled.request.requestId,
    decision,
    expiresAt,
    snippets: list
  });
  const good = {
    requestId: polled.request.requestId,
    decision: 'allow_once',
    expiresAt,
    snippets,
    aiKeys: { groq: TEST_GROQ_KEY },
    models: { gemini: 'gemini-2.5-flash-lite' },
    signature: sign('allow_once', snippets)
  };
  assert.equal(good.signature, connector.state ? good.signature : null);

  const tampered = { ...good, snippets: [{ file: snippets[0].file, text: `${snippets[0].text} extra` }] };
  await assert.rejects(
    () => api.submitResult(tampered),
    (error) => error instanceof HubApiError && error.status === 403 && error.code === 'bad_signature'
  );
  await assert.rejects(
    () => api.submitResult({ ...good, decision: 'deny', snippets: [] }),
    (error) => error instanceof HubApiError && error.status === 403
  );

  const accepted = await api.submitResult(good);
  assert.deepEqual(accepted, { ok: true });
  const asked = await askPromise;
  assert.equal(asked.status, 200);
  assert.equal(asked.data.status, 'answered');
  assert.equal(asked.data.snippetCount, 1);
  assert.equal(hub.ai.calls.length, 1);
  assert.deepEqual(hub.ai.calls[0].snippets, snippets);
  assert.deepEqual(hub.ai.calls[0].aiKeys, { groq: TEST_GROQ_KEY });
  assert.deepEqual(hub.ai.calls[0].models, { gemini: 'gemini-2.5-flash-lite' });
  assert.equal(JSON.stringify(asked.data).includes(TEST_GROQ_KEY), false);

  await assert.rejects(
    () => api.submitResult(good),
    (error) => error instanceof HubApiError && error.status === 404 && error.code === 'request_not_found'
  );
  assert.equal(hub.ai.calls.length, 1, 'a replayed result must not call the AI again');
});

test('pairing cancellation, bad folders, bad Hub addresses, unpaired runs and revoked tokens fail clearly', async (t) => {
  const hub = await startHub();
  const { root, docs } = await makeDocs(t);
  t.after(() => hub.app.close());
  const { cookie } = createDirectSession(hub.app, 'alice');

  assert.throws(() => new Connector({ hubUrl: 'ftp://example.com', folder: docs, deviceName: 'PC' }), /must start with https/);

  const unpaired = new Connector({ hubUrl: hub.baseUrl, folder: docs, deviceName: 'Unpaired PC' });
  await assert.rejects(() => unpaired.run(), (error) => error instanceof ConnectorError && error.code === 'not_paired');

  const badFolder = new Connector({ hubUrl: hub.baseUrl, folder: path.join(docs, 'does-not-exist'), deviceName: 'PC' });
  await assert.rejects(() => badFolder.pair(), /not found/);

  const missingName = new Connector({ hubUrl: hub.baseUrl, folder: docs, deviceName: '   ' });
  await assert.rejects(() => missingName.pair(), (error) => error instanceof ConnectorError && error.code === 'missing_device_name');

  const controller = new AbortController();
  const cancelled = new Connector({ hubUrl: hub.baseUrl, folder: docs, deviceName: 'Cancel PC', pairPollMs: 15 });
  await assert.rejects(
    () => cancelled.pair({ onCode: () => controller.abort(), signal: controller.signal }),
    (error) => error instanceof ConnectorError && error.code === 'pairing_cancelled'
  );
  assert.equal(cancelled.paired, false);

  // A connector holding a revoked device token stops on its first heartbeat.
  const stateFile = path.join(root, 'state', 'state.json');
  const { connector } = await pairWithLiveHub({ hub, cookie, docs, stateFile, deviceName: 'Revoked PC' });
  const revoke = await jsonRequest(`${hub.baseUrl}/api/devices/${connector.state.deviceId}`, { method: 'DELETE', cookie });
  assert.equal(revoke.status, 200);
  const statuses = [];
  const stale = new Connector({
    hubUrl: hub.baseUrl,
    folder: docs,
    deviceName: 'Revoked PC',
    state: connector.state,
    approver: async () => 'deny',
    onStatus: (event) => statuses.push(event)
  });
  await assert.rejects(
    () => stale.run({ signal: new AbortController().signal }),
    (error) => error instanceof ConnectorError && error.code === 'device_unauthenticated'
  );
  assert.ok(statuses.some((event) => event.type === 'unpaired'));
});
