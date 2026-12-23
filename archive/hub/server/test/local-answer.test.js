import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEST_AI_KEYS,
  VirtualAuthenticator,
  createTestHub,
  deviceHeaders,
  makeFakeAi,
  pairDevice,
  registerUser,
  signedResult,
  sleep
} from './helpers.js';

async function setupUserWithDevice(hub, username = 'alice') {
  const auth = new VirtualAuthenticator();
  const signup = await registerUser(hub.app, auth, username);
  const device = await pairDevice(hub.app, {
    cookie: signup.cookie,
    deviceName: `${username} PC`,
    folderLabel: 'Notes'
  });
  return { ...signup, device };
}

async function beginFlow(app, cookie, device, question, { aiKeys = null } = {}) {
  const pollPromise = app.inject({
    method: 'POST',
    url: '/api/devices/poll',
    headers: deviceHeaders(device.deviceToken),
    payload: {}
  });
  await sleep(15);
  const askPromise = app.inject({
    method: 'POST',
    url: '/api/computer/ask',
    headers: { cookie },
    payload: { deviceId: device.deviceId, question, ...(aiKeys ? { aiKeys } : {}) }
  });
  const pollResponse = await pollPromise;
  assert.equal(pollResponse.statusCode, 200, pollResponse.body);
  const polled = pollResponse.json();
  assert.ok(polled.request, 'connector should receive a request');
  return { askPromise, request: polled.request };
}

const submitResult = (app, device, payload) => app.inject({
  method: 'POST',
  url: '/api/connector/results',
  headers: deviceHeaders(device.deviceToken),
  payload
});

const LOCAL_REPLY = {
  reply: 'notes/launch.md says the launch date is 14 March 2027.',
  model: 'llama3.2:latest',
  usage: { inputTokens: 42, outputTokens: 18 }
};

test('a signed local answer is returned as Ollama at $0.00 without calling a keyed AI or needing a key', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app } = hub;
  const alice = await setupUserWithDevice(hub);

  const { askPromise, request } = await beginFlow(app, alice.cookie, alice.device, 'When is the launch date?');
  const snippets = [{ file: 'notes/launch.md', text: 'The launch date is 14 March 2027.' }];
  const payload = signedResult(alice.device, alice.device.deviceId, {
    requestId: request.requestId,
    decision: 'allow_once',
    snippets,
    localReply: LOCAL_REPLY
  });
  const result = await submitResult(app, alice.device, payload);
  assert.equal(result.statusCode, 200, result.body);
  assert.deepEqual(result.json(), { ok: true });

  const response = await askPromise;
  assert.equal(response.statusCode, 200, response.body);
  const answer = response.json();
  assert.equal(answer.status, 'answered');
  assert.equal(answer.reply, LOCAL_REPLY.reply);
  assert.equal(answer.provider, 'ollama');
  assert.equal(answer.model, 'llama3.2:latest');
  assert.equal(answer.costUsd, 0);
  assert.equal(answer.local, true);
  assert.deepEqual(answer.usage, LOCAL_REPLY.usage);
  assert.equal(answer.snippetCount, 1);
  assert.equal(ai.calls.length, 0, 'the keyed AI must not be called for a local answer');

  const audit = await app.inject({ method: 'GET', url: '/api/audit', headers: { cookie: alice.cookie } });
  const events = audit.json().events;
  const answered = events.find((event) => event.type === 'question.answered' && event.meta?.mode === 'local');
  assert.ok(answered, 'the local answer is recorded in the audit log');
  assert.equal(answered.meta.provider, 'ollama');
  assert.equal(JSON.stringify(events).includes('14 March 2027'), false, 'snippet text never reaches the audit log');

  const replay = await submitResult(app, alice.device, payload);
  assert.equal(replay.statusCode, 404, 'a used local answer cannot be replayed');
});

test('tampering with a local answer or attaching one without a matching signature is rejected', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app } = hub;
  const alice = await setupUserWithDevice(hub);
  const snippets = [{ file: 'notes/launch.md', text: 'The launch date is 14 March 2027.' }];

  const { askPromise, request } = await beginFlow(app, alice.cookie, alice.device, 'When is the launch date?', { aiKeys: TEST_AI_KEYS });
  const valid = signedResult(alice.device, alice.device.deviceId, {
    requestId: request.requestId,
    decision: 'allow_once',
    snippets,
    localReply: LOCAL_REPLY
  });

  const tamperedReply = { ...valid, localReply: { ...valid.localReply, reply: 'A made-up launch date.' } };
  const badReply = await submitResult(app, alice.device, tamperedReply);
  assert.equal(badReply.statusCode, 403);
  assert.equal(badReply.json().code, 'bad_signature');

  const tamperedModel = { ...valid, localReply: { ...valid.localReply, model: 'other-model' } };
  const badModel = await submitResult(app, alice.device, tamperedModel);
  assert.equal(badModel.statusCode, 403);
  assert.equal(badModel.json().code, 'bad_signature');

  const noSignatureForLocal = signedResult(alice.device, alice.device.deviceId, {
    requestId: request.requestId,
    decision: 'allow_once',
    snippets
  });
  const attached = { ...noSignatureForLocal, localReply: LOCAL_REPLY };
  const unsigned = await submitResult(app, alice.device, attached);
  assert.equal(unsigned.statusCode, 403);
  assert.equal(unsigned.json().code, 'bad_signature');

  assert.equal(ai.calls.length, 0, 'rejected results never answer');
  const fallback = signedResult(alice.device, alice.device.deviceId, {
    requestId: request.requestId,
    decision: 'allow_once',
    snippets
  });
  const ok = await submitResult(app, alice.device, fallback);
  assert.equal(ok.statusCode, 200, ok.body);
  const response = await askPromise;
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().provider, 'fake');
  assert.equal(ai.calls.length, 1, 'a valid approval without a local answer falls back to the keyed path');
});

test('malformed local answers and local answers on non-approvals are rejected', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app } = hub;
  const alice = await setupUserWithDevice(hub);
  const snippets = [{ file: 'notes/launch.md', text: 'The launch date is 14 March 2027.' }];

  const { askPromise, request } = await beginFlow(app, alice.cookie, alice.device, 'When is the launch date?', { aiKeys: TEST_AI_KEYS });
  const base = { requestId: request.requestId, decision: 'allow_once', snippets };

  for (const bad of [
    { reply: '', model: 'llama3.2:latest' },
    { reply: 'x'.repeat(12001), model: 'llama3.2:latest' },
    { reply: 'A fine answer.', model: 'model with spaces' },
    { reply: 42, model: 'llama3.2:latest' },
    { reply: 'A fine answer.', model: '' }
  ]) {
    const result = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, { ...base, localReply: bad }));
    assert.equal(result.statusCode, 400, `rejected ${JSON.stringify(bad).slice(0, 80)}`);
    assert.equal(result.json().code, 'invalid_local_reply');
  }

  const denyWithLocal = signedResult(alice.device, alice.device.deviceId, {
    requestId: request.requestId,
    decision: 'deny',
    snippets: [],
    localReply: LOCAL_REPLY
  });
  const denied = await submitResult(app, alice.device, denyWithLocal);
  assert.equal(denied.statusCode, 400);
  assert.equal(denied.json().code, 'invalid_local_reply');
  assert.equal(ai.calls.length, 0);

  const settled = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, base));
  assert.equal(settled.statusCode, 200, settled.body);
  const response = await askPromise;
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(ai.calls.length, 1);
});
