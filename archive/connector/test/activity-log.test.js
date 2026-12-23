import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ActivityLog, ACTIVITY_KEY_NOTE, ACTIVITY_MAX_BYTES } from '../src/activity-log.js';
import { Connector } from '../src/connector.js';
import { OLLAMA_BASE_URL } from '../src/local-model.js';
import { generateDeviceKeys } from '../src/signer.js';
import { TEST_GEMINI_KEY } from '../../hub/server/test/helpers.js';

const makeTemp = async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-activity-log-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const docs = path.join(root, 'docs');
  await fs.mkdir(path.join(docs, 'notes'), { recursive: true });
  await fs.writeFile(path.join(docs, 'notes', 'launch.md'), '# Launch plan\nWe decided the launch date is 14 March 2027.\nlaunch password = "hunter2-never-share"\n');
  return { root, docs, logFile: path.join(root, 'profile', 'activity-log.json') };
};

const readLog = async (file) => {
  const raw = await fs.readFile(file, 'utf8');
  return { raw, parsed: JSON.parse(raw) };
};

const mockApi = (sent, { pairToken: tokenResult = null } = {}) => {
  const calls = [];
  return {
    calls,
    baseUrl: 'http://127.0.0.1',
    setDeviceToken() {},
    async pairStart(body) {
      calls.push({ method: 'pairStart', body });
      return { deviceCode: 'device-code-1', userCode: 'ABCD-EFGH', verificationUrl: 'http://127.0.0.1/connect?code=ABCD-EFGH', expiresAt: Date.now() + 60_000 };
    },
    async pairToken() {
      calls.push({ method: 'pairToken' });
      return tokenResult || { status: 'approved', token: 'secret-device-token-123456', deviceId: 'dev_local_1', deviceName: 'Log Test PC' };
    },
    async heartbeat(body) {
      calls.push({ method: 'heartbeat', body });
      return { ok: true };
    },
    async poll(body) {
      calls.push({ method: 'poll', body });
      return { request: null };
    },
    async submitResult(body) {
      calls.push({ method: 'submitResult', body });
      sent.push(body);
      return { ok: true };
    }
  };
};

test('pairing start is logged locally with exact body bytes and no private key or token', async (t) => {
  const { root, docs, logFile } = await makeTemp(t);
  const sent = [];
  const api = mockApi(sent);
  const now = 1766400000000;
  const log = new ActivityLog({ filePath: logFile, now: () => now });
  const connector = new Connector({
    hubUrl: 'http://127.0.0.1:1',
    folder: docs,
    deviceName: 'Log Test PC',
    api,
    activityLog: log,
    persist: async () => {},
    approver: async () => 'deny',
    pairPollMs: 10
  });
  await connector.pair();

  const pairCall = api.calls.find((call) => call.method === 'pairStart');
  assert.ok(pairCall, 'pair start was sent');
  assert.deepEqual(Object.keys(pairCall.body), ['deviceName', 'publicKey', 'folderLabel']);
  const { raw, parsed } = await readLog(logFile);
  assert.equal(parsed.rows.length, 1);
  const [row] = parsed.rows;
  assert.equal(row.kind, 'pairing');
  assert.equal(row.decision, 'pair_start');
  assert.equal(row.at, now);
  assert.equal(row.bodyBytes, Buffer.byteLength(JSON.stringify(pairCall.body), 'utf8'));
  assert.deepEqual(row.fields, {
    deviceName: 'Log Test PC',
    folderLabel: 'docs',
    publicKey: connector.state.publicKey
  });
  assert.deepEqual(row.files, []);
  assert.deepEqual(row.snippets, []);
  assert.equal('keyNote' in row, false);
  assert.equal(raw.includes(connector.state.privateKeyPem), false, 'private key is never in the log');
  assert.equal(raw.includes('BEGIN PRIVATE KEY'), false);
  assert.equal(raw.includes('secret-device-token-123456'), false, 'device token is never in the log');
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(logFile)).mode & 0o777, 0o600, 'log file is owner-only');
  }
  assert.equal(api.calls.some((call) => call.body && (('activityLog' in call.body) || ('rows' in call.body))), false, 'no log data is sent to the Hub');
});

test('signed results log exact sent snippets, local replies, hidden AI keys and hidden signatures', async (t) => {
  const { docs, logFile } = await makeTemp(t);
  const sent = [];
  const api = mockApi(sent);
  const keys = generateDeviceKeys();
  const log = new ActivityLog({ filePath: logFile });
  const baseState = {
    deviceId: 'dev_log_result',
    deviceToken: 'secret-device-token-abcdef',
    publicKey: keys.publicKey,
    privateKeyPem: keys.privateKeyPem,
    aiKeys: { gemini: TEST_GEMINI_KEY }
  };
  const statuses = [];
  const connectorOpts = {
    hubUrl: 'http://127.0.0.1',
    folder: docs,
    deviceName: 'Log Test PC',
    api,
    activityLog: log,
    persist: async () => {},
    onStatus: (event) => statuses.push(event)
  };

  // 1. Local Ollama answer: signed local reply is logged, no AI key is sent or noted.
  const localConnector = new Connector({
    ...connectorOpts,
    state: baseState,
    localModel: { enabled: true, model: 'llama3.2:latest' },
    localFetchImpl: async (url) => {
      assert.equal(String(url), `${OLLAMA_BASE_URL}/v1/chat/completions`);
      return new Response(JSON.stringify({
        model: 'llama3.2:latest',
        choices: [{ message: { content: 'notes/launch.md says the launch date is 14 March 2027.' } }],
        usage: { prompt_tokens: 41, completion_tokens: 19 }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
    approver: async () => 'allow_once'
  });
  await localConnector.handleRequest({ requestId: 'req-log-local', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  const localBody = sent[0];
  assert.equal(localBody.decision, 'allow_once');
  assert.equal('aiKeys' in localBody, false);
  let { raw, parsed } = await readLog(logFile);
  let row = parsed.rows[0];
  assert.equal(row.kind, 'result');
  assert.equal(row.decision, 'allow_once');
  assert.equal(row.bodyBytes, Buffer.byteLength(JSON.stringify(localBody), 'utf8'));
  assert.deepEqual(row.files, ['notes/launch.md']);
  assert.deepEqual(row.snippets, localBody.snippets, 'exact snippet text sent is kept in the local log');
  assert.ok(row.snippets[0].text.includes('14 March 2027'));
  assert.equal(JSON.stringify(row).includes('hunter2-never-share'), false);
  assert.deepEqual(row.fields.localReply, {
    reply: 'notes/launch.md says the launch date is 14 March 2027.',
    model: 'llama3.2:latest',
    usage: { inputTokens: 41, outputTokens: 19 }
  });
  assert.equal(row.fields.signature, '[hidden]');
  assert.equal('aiKeys' in row.fields, false);
  assert.equal('keyNote' in row, false);

  // 2. Keyed fallback: the marker replaces keys; no key, token, private key or signature value is written.
  const keyConnector = new Connector({
    ...connectorOpts,
    state: baseState,
    localModel: { enabled: true, model: 'llama3.2:latest' },
    localFetchImpl: async () => { throw new Error('Ollama is off'); },
    approver: async () => 'allow_once'
  });
  await keyConnector.handleRequest({ requestId: 'req-log-key', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  const keyBody = sent[1];
  assert.equal(keyBody.aiKeys.gemini, TEST_GEMINI_KEY);
  ({ raw, parsed } = await readLog(logFile));
  row = parsed.rows[1];
  assert.equal(row.decision, 'allow_once');
  assert.equal(row.bodyBytes, Buffer.byteLength(JSON.stringify(keyBody), 'utf8'));
  assert.equal(row.keyNote, ACTIVITY_KEY_NOTE);
  assert.equal(row.keyNote, 'AI key sent — hidden');
  assert.equal(row.fields.aiKeys, ACTIVITY_KEY_NOTE);
  assert.equal(row.fields.signature, '[hidden]');
  assert.ok(statuses.some((event) => event.type === 'local_fallback'));
  for (const secret of [TEST_GEMINI_KEY, keyBody.signature, baseState.privateKeyPem, baseState.deviceToken, 'BEGIN PRIVATE KEY']) {
    assert.equal(raw.includes(secret), false, 'secret value must not appear in the log');
  }
  assert.equal(raw.includes('notes/launch.md'), true);
  assert.equal(row.snippets.some((snippet) => snippet.text.includes('14 March 2027')), true);

  // 3. Deny: no snippets, no key; still a signed-result receipt.
  const denyConnector = new Connector({ ...connectorOpts, state: baseState, approver: async () => 'deny' });
  await denyConnector.handleRequest({ requestId: 'req-log-deny', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 });
  const denyBody = sent[2];
  ({ raw, parsed } = await readLog(logFile));
  row = parsed.rows[2];
  assert.equal(row.decision, 'deny');
  assert.equal(row.bodyBytes, Buffer.byteLength(JSON.stringify(denyBody), 'utf8'));
  assert.deepEqual(row.files, []);
  assert.deepEqual(row.snippets, []);
  assert.equal('keyNote' in row, false);
  assert.equal(raw.includes(denyBody.signature), false);

  // 4. No matches: signed result with no snippets and no approval window.
  let approverCalls = 0;
  const noMatchConnector = new Connector({
    ...connectorOpts,
    state: baseState,
    approver: async () => {
      approverCalls += 1;
      return 'allow_once';
    }
  });
  const noMatch = await noMatchConnector.handleRequest({ requestId: 'req-log-none', question: 'zzzz qqqq xxxx', expiresAt: Date.now() + 60_000 });
  assert.equal(noMatch.decision, 'no_matches');
  assert.equal(approverCalls, 0);
  const noMatchBody = sent[3];
  assert.equal(noMatchBody.decision, 'no_matches');
  ({ raw, parsed } = await readLog(logFile));
  row = parsed.rows[3];
  assert.equal(row.decision, 'no_matches');
  assert.equal(row.bodyBytes, Buffer.byteLength(JSON.stringify(noMatchBody), 'utf8'));
  assert.deepEqual(row.files, []);
  assert.deepEqual(row.snippets, []);
  assert.equal(raw.includes(noMatchBody.signature), false);
  assert.equal(raw.includes(denyBody.signature), false);
  assert.equal(raw.includes(keyBody.signature), false);
  assert.equal(raw.includes(localBody.signature), false);

  // Protocol bodies never carry log rows or log fields.
  for (const call of api.calls) {
    if (!call.body) continue;
    assert.equal('activityLog' in call.body, false);
    assert.equal('rows' in call.body, false);
  }
});

test('background polls and heartbeats share one rolling row; a real result stays a separate row', async (t) => {
  const { root, docs, logFile } = await makeTemp(t);
  const directLog = new ActivityLog({ filePath: path.join(root, 'direct-log.json') });
  for (let index = 0; index < 5; index += 1) await directLog.recordBackground({ endpoint: 'poll', body: {} });
  for (let index = 0; index < 3; index += 1) await directLog.recordBackground({ endpoint: 'heartbeat', body: { folderLabel: 'docs' } });
  const directRows = await directLog.reload();
  assert.equal(directRows.length, 1, 'many background events stay one row');
  assert.equal(directRows[0].kind, 'background');
  assert.equal(directRows[0].count, 8);
  assert.equal(directRows[0].bodyBytes, 5 * 2 + 3 * Buffer.byteLength(JSON.stringify({ folderLabel: 'docs' }), 'utf8'));
  assert.equal(directRows[0].fields.lastEndpoint, 'heartbeat');

  const log = new ActivityLog({ filePath: logFile });
  const sent = [];
  const keys = generateDeviceKeys();
  const api = mockApi(sent);
  let pollCount = 0;
  api.poll = async (body) => {
    api.calls.push({ method: 'poll', body });
    pollCount += 1;
    return { request: { requestId: 'req-loop-1', question: 'When is the launch date?', expiresAt: Date.now() + 60_000 } };
  };
  let connector = null;
  const statuses = [];
  connector = new Connector({
    hubUrl: 'http://127.0.0.1',
    folder: docs,
    deviceName: 'Log Test PC',
    state: {
      deviceId: 'dev_loop',
      deviceToken: 'secret-loop-token-123456',
      publicKey: keys.publicKey,
      privateKeyPem: keys.privateKeyPem
    },
    api,
    activityLog: log,
    persist: async () => {},
    approver: async () => 'deny',
    onStatus: (event) => {
      statuses.push(event);
      if (event.type === 'result') connector.stop();
    }
  });
  await connector.run();
  assert.equal(pollCount, 1);
  const { raw, parsed } = await readLog(logFile);
  assert.equal(parsed.rows.length, 2, 'one background row plus one deny receipt');
  const background = parsed.rows.find((row) => row.kind === 'background');
  const result = parsed.rows.find((row) => row.kind === 'result');
  assert.ok(background && result);
  assert.equal(background.count, 2, 'first heartbeat and first poll share the rolling row');
  assert.equal(background.fields.lastEndpoint, 'poll');
  assert.equal(background.bodyBytes, Buffer.byteLength(JSON.stringify({ folderLabel: 'docs' }), 'utf8') + 2);
  assert.equal(result.decision, 'deny');
  assert.equal(raw.includes('secret-loop-token-123456'), false);
  assert.equal(raw.includes('BEGIN PRIVATE KEY'), false);
  assert.equal(raw.includes(sent[0].signature), false);
});

test('log keeps at most 200 rows and 256 KB, drops oldest rows, reloads, clears and survives a damaged file', async (t) => {
  const { root } = await makeTemp(t);
  const nowFile = path.join(root, 'rows-log.json');
  let clock = 1000;
  const nowLog = new ActivityLog({ filePath: nowFile, now: () => (clock += 1) });
  for (let index = 0; index < 205; index += 1) {
    await nowLog.recordPairing({ deviceName: `PC ${index}`, folderLabel: 'docs', publicKey: 'pk-test' });
  }
  let { raw, parsed } = await readLog(nowFile);
  assert.equal(parsed.rows.length, 200);
  assert.equal(parsed.rows[0].fields.deviceName, 'PC 5', 'oldest five rows were dropped');
  assert.equal(parsed.rows[199].fields.deviceName, 'PC 204');
  const reloaded = new ActivityLog({ filePath: nowFile });
  const loadedRows = await reloaded.reload();
  assert.equal(loadedRows.length, 200);
  assert.equal(loadedRows[0].fields.deviceName, 'PC 5');

  const byteFile = path.join(root, 'bytes-log.json');
  const byteLog = new ActivityLog({ filePath: byteFile });
  const bigReply = 'r'.repeat(12000);
  for (let index = 0; index < 40; index += 1) {
    await byteLog.recordResult({
      requestId: `req-${index}`,
      decision: 'allow_once',
      expiresAt: 123,
      snippets: [],
      localReply: { reply: bigReply, model: 'llama3.2:latest', usage: { inputTokens: 1, outputTokens: 2 } },
      signature: 'signature-value-never-store'
    });
  }
  const byteStat = await fs.stat(byteFile);
  assert.ok(byteStat.size <= ACTIVITY_MAX_BYTES, `log size ${byteStat.size} must stay within 256 KB`);
  ({ raw, parsed } = await readLog(byteFile));
  assert.ok(parsed.rows.length < 40 && parsed.rows.length > 0, 'oldest large rows were dropped to stay under 256 KB');
  assert.equal(parsed.rows.at(-1).fields.requestId, 'req-39', 'newest receipt is kept');
  assert.equal(parsed.rows.some((row) => row.fields.requestId === 'req-0'), false);
  assert.equal(raw.includes('signature-value-never-store'), false);
  for (const row of parsed.rows) assert.equal(row.fields.signature, '[hidden]');

  const cleared = await byteLog.clear();
  assert.equal(cleared.cleared, parsed.rows.length);
  ({ parsed } = await readLog(byteFile));
  assert.deepEqual(parsed.rows, []);
  assert.deepEqual(await byteLog.reload(), []);
  assert.equal((await byteLog.clear()).cleared, 0);

  const damagedFile = path.join(root, 'damaged-log.json');
  await fs.writeFile(damagedFile, 'not a json log');
  const damagedLog = new ActivityLog({ filePath: damagedFile });
  assert.deepEqual(await damagedLog.reload(), []);
  await damagedLog.recordPairing({ deviceName: 'After damage', folderLabel: 'docs', publicKey: 'pk' });
  ({ parsed } = await readLog(damagedFile));
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].fields.deviceName, 'After damage');
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(damagedFile)).mode & 0o777, 0o600);
  }
});

test('the logger hides secrets even when a caller passes them directly', async (t) => {
  const { root } = await makeTemp(t);
  const file = path.join(root, 'redact-log.json');
  const log = new ActivityLog({ filePath: file });
  await log.recordResult({
    requestId: 'req-redact',
    decision: 'allow_once',
    expiresAt: 999,
    snippets: [{ file: 'notes/private.md', text: 'password = "hunter2-direct-secret" and api_key: sk-abcdefghijklmnopqrstuvwx' }],
    aiKeys: { gemini: TEST_GEMINI_KEY, openai: 'sk-directsecret1234567890abcdef' },
    signature: 'signature-that-must-not-be-stored-1234567890',
    models: { gemini: 'gemini-3.5-flash-lite' },
    localReply: { reply: 'token: "my-secret-token-value" is hidden', model: 'llama3.2:latest', usage: null },
    extra: 'unknown fields are dropped'
  });
  const { raw, parsed } = await readLog(file);
  const [row] = parsed.rows;
  assert.equal(row.keyNote, 'AI key sent — hidden');
  assert.equal(row.fields.aiKeys, 'AI key sent — hidden');
  assert.equal(row.fields.signature, '[hidden]');
  assert.equal(row.snippets[0].text.includes('hunter2-direct-secret'), false);
  assert.equal(row.snippets[0].text.includes('sk-abcdefghijklmnopqrstuvwx'), false);
  assert.ok(row.snippets[0].text.includes('[redacted]'));
  assert.equal(row.fields.localReply.reply.includes('my-secret-token-value'), false);
  assert.ok(row.fields.localReply.reply.includes('[redacted]'));
  assert.equal('extra' in row.fields, false);
  for (const secret of [TEST_GEMINI_KEY, 'sk-directsecret1234567890abcdef', 'signature-that-must-not-be-stored-1234567890', 'my-secret-token-value', 'hunter2-direct-secret']) {
    assert.equal(raw.includes(secret), false, 'secret value leaked into the log file');
  }
});
