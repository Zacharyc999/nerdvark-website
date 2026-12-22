import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEST_AI_KEYS,
  TEST_ANTHROPIC_KEY,
  TEST_GEMINI_KEY,
  TEST_GROQ_KEY,
  TEST_OPENROUTER_KEY,
  TEST_TAVILY_KEY,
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

async function beginFlow(app, cookie, device, question, { aiKeys = TEST_AI_KEYS } = {}) {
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

async function submitResult(app, device, payload) {
  return app.inject({
    method: 'POST',
    url: '/api/connector/results',
    headers: deviceHeaders(device.deviceToken),
    payload
  });
}

test('an approved question sends only approved snippets to the AI, returns the answer, and never stores snippet text', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app, db } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');
  const secretText = 'The launch date was set to 14 March after the budget review.';

  const { askPromise, request } = await beginFlow(app, alice.cookie, alice.device, '  What did we decide about the launch date?  ');
  assert.equal(request.question, 'What did we decide about the launch date?');
  assert.ok(request.expiresAt > Date.now());
  assert.deepEqual(Object.keys(request).sort(), ['expiresAt', 'question', 'requestId']);

  const snippets = [{ file: 'notes/launch.md', text: secretText }];
  const payload = signedResult(alice.device, alice.device.deviceId, {
    requestId: request.requestId,
    decision: 'allow_once',
    snippets
  });
  const resultResponse = await submitResult(app, alice.device, payload);
  assert.equal(resultResponse.statusCode, 200, resultResponse.body);
  assert.deepEqual(resultResponse.json(), { ok: true });

  const askResponse = await askPromise;
  assert.equal(askResponse.statusCode, 200, askResponse.body);
  const answer = askResponse.json();
  assert.equal(answer.status, 'answered');
  assert.equal(answer.reply, 'Fake answer from 1 local snippet.');
  assert.equal(answer.snippetCount, 1);
  assert.equal(answer.device.name, 'alice PC');
  assert.equal(JSON.stringify(answer).includes(secretText), false, 'the answer must not echo snippet text');

  assert.equal(ai.calls.length, 1);
  assert.equal(ai.calls[0].question, 'What did we decide about the launch date?');
  assert.deepEqual(ai.calls[0].snippets, snippets);

  // Replaying the same result is rejected and does not call the AI again.
  const replay = await submitResult(app, alice.device, payload);
  assert.equal(replay.statusCode, 404);
  assert.equal(replay.json().code, 'request_not_found');
  assert.equal(ai.calls.length, 1);

  // Audit log records the request lifecycle without snippet text or question text.
  const audit = await app.inject({ method: 'GET', url: '/api/audit', headers: { cookie: alice.cookie } });
  const auditBody = audit.json();
  const types = auditBody.events.map((event) => event.type);
  assert.ok(types.includes('question.asked'));
  assert.ok(types.includes('question.approved'));
  assert.ok(types.includes('question.answered'));
  const approved = auditBody.events.find((event) => event.type === 'question.approved');
  assert.deepEqual(approved.meta, { snippetCount: 1 });
  const answered = auditBody.events.find((event) => event.type === 'question.answered');
  assert.deepEqual(answered.meta, { provider: 'fake', snippetCount: 1 });
  const auditText = JSON.stringify(auditBody);
  assert.equal(auditText.includes(secretText), false);
  assert.equal(auditText.includes('launch date'), false);
  assert.equal(auditText.includes('notes/launch.md'), false);
  assert.equal(auditText.includes(TEST_GEMINI_KEY), false);
  assert.equal(JSON.stringify(answer).includes(TEST_GEMINI_KEY), false);

  // No table in SQLite holds the snippet text, question, request ID or AI key after the answer.
  for (const table of ['audit_events', 'devices', 'users', 'sessions', 'passkeys', 'recovery_codes', 'device_pairings', 'webauthn_challenges']) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all();
    const dump = JSON.stringify(rows);
    assert.equal(dump.includes(secretText), false, `${table} must not contain snippet text`);
    assert.equal(dump.includes('launch date'), false, `${table} must not contain the question`);
    assert.equal(dump.includes(request.requestId), false, `${table} must not contain the request ID`);
    assert.equal(dump.includes(TEST_GEMINI_KEY), false, `${table} must not contain the AI key`);
  }
  assert.equal(app.hub.pendingRequests.size, 0, 'pending request must be removed from memory');
  await app.close();
});

test('deny and no_matches settle the request without snippets and never call the AI', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');

  const deniedFlow = await beginFlow(app, alice.cookie, alice.device, 'What did I decide about the launch?');
  const deny = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, {
    requestId: deniedFlow.request.requestId,
    decision: 'deny'
  }));
  assert.equal(deny.statusCode, 200);
  const deniedAnswer = (await deniedFlow.askPromise).json();
  assert.equal(deniedAnswer.status, 'denied');
  assert.match(deniedAnswer.message, /denied/i);

  const noMatchFlow = await beginFlow(app, alice.cookie, alice.device, 'What did I decide about the launch?');
  const noMatches = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, {
    requestId: noMatchFlow.request.requestId,
    decision: 'no_matches'
  }));
  assert.equal(noMatches.statusCode, 200);
  const noMatchAnswer = (await noMatchFlow.askPromise).json();
  assert.equal(noMatchAnswer.status, 'no_matches');
  assert.match(noMatchAnswer.message, /No matching text/i);

  assert.equal(ai.calls.length, 0);
  const audit = await app.inject({ method: 'GET', url: '/api/audit', headers: { cookie: alice.cookie } });
  const types = audit.json().events.map((event) => event.type);
  assert.ok(types.includes('question.denied'));
  assert.ok(types.includes('question.no_matches'));
  assert.equal(app.hub.pendingRequests.size, 0);
  await app.close();
});

test('tampered, wrongly signed, expired and foreign results are rejected, and valid retries still work', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app, db } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');
  const bob = await setupUserWithDevice(hub, 'bob');
  const snippets = [{ file: 'notes/todo.md', text: 'Renew the domain before 3 June.' }];

  const flow = await beginFlow(app, alice.cookie, alice.device, 'When should I renew the domain?');
  const requestId = flow.request.requestId;
  const good = signedResult(alice.device, alice.device.deviceId, { requestId, decision: 'allow_once', snippets });

  // Tampered snippet text, decision and expiry all break the signature.
  const tamperedText = { ...good, snippets: [{ file: 'notes/todo.md', text: 'Renew the domain before 30 December.' }] };
  const tamperedTextResponse = await submitResult(app, alice.device, tamperedText);
  assert.equal(tamperedTextResponse.statusCode, 403);
  assert.equal(tamperedTextResponse.json().code, 'bad_signature');

  const tamperedDecision = { ...good, decision: 'deny', snippets: [] };
  const tamperedDecisionResponse = await submitResult(app, alice.device, tamperedDecision);
  assert.equal(tamperedDecisionResponse.statusCode, 403);
  assert.equal(tamperedDecisionResponse.json().code, 'bad_signature');

  const tamperedExpiry = { ...good, expiresAt: good.expiresAt + 1000 };
  assert.equal((await submitResult(app, alice.device, tamperedExpiry)).statusCode, 403);

  const tamperedRequest = { ...good, requestId: 'another-request' };
  assert.equal((await submitResult(app, alice.device, tamperedRequest)).statusCode, 404);

  // A result signed by bob's device for alice's request is not found from bob's device.
  const bobSignedForAlice = signedResult(bob.device, bob.device.deviceId, { requestId, decision: 'allow_once', snippets });
  const foreign = await submitResult(app, bob.device, bobSignedForAlice);
  assert.equal(foreign.statusCode, 404);

  // Bob cannot authenticate with alice's device token.
  const wrongToken = await app.inject({
    method: 'POST',
    url: '/api/connector/results',
    headers: deviceHeaders(alice.device.deviceToken),
    payload: signedResult(bob.device, bob.device.deviceId, { requestId, decision: 'allow_once', snippets })
  });
  assert.equal(wrongToken.statusCode, 403);

  // A validly signed result with a past expiry is rejected without consuming the request.
  const expiredResult = signedResult(alice.device, alice.device.deviceId, { requestId, decision: 'allow_once', snippets, expiresAt: Date.now() - 1000 });
  const expiredResponse = await submitResult(app, alice.device, expiredResult);
  assert.equal(expiredResponse.statusCode, 400);
  assert.equal(expiredResponse.json().code, 'result_expired');

  // Missing or non-device authentication fails.
  const noAuth = await app.inject({ method: 'POST', url: '/api/connector/results', payload: good });
  assert.equal(noAuth.statusCode, 401);
  const cookieAuth = await app.inject({ method: 'POST', url: '/api/connector/results', headers: { cookie: alice.cookie }, payload: good });
  assert.equal(cookieAuth.statusCode, 401);

  // The request survived every rejected attempt; the genuine signed result now succeeds.
  const ok = await submitResult(app, alice.device, good);
  assert.equal(ok.statusCode, 200);
  const answered = (await flow.askPromise).json();
  assert.equal(answered.status, 'answered');
  assert.deepEqual(ai.calls[0].snippets, snippets);

  const rejectedAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_events WHERE event_type = 'question.result_rejected'").get().count;
  assert.ok(rejectedAudit >= 4, 'bad signatures should be recorded without snippet text');
  await app.close();
});

test('payload validation enforces snippet count, length, file label and decision rules before accepting a result', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');
  const flow = await beginFlow(app, alice.cookie, alice.device, 'Summarize the plan');
  const requestId = flow.request.requestId;
  const fakeSignature = { requestId, expiresAt: Date.now() + 60_000, signature: 'A'.repeat(43) };
  const cases = [
    [{ ...fakeSignature, decision: 'always_allow', snippets: [] }, 400, 'invalid_result'],
    [{ ...fakeSignature, decision: 'deny', snippets: 'none' }, 400, 'invalid_result'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'deny', snippets: [{ file: 'a.txt', text: 'x' }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'no_matches', snippets: [{ file: 'a.txt', text: 'x' }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: Array.from({ length: 5 }, (_, i) => ({ file: `f${i}.txt`, text: 'x' })) }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [{ file: 'a.txt', text: 'x'.repeat(601) }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [{ file: 'a.txt', text: '' }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [{ file: 'a.txt', text: 'x'.repeat(600) }, { file: 'b.txt', text: 'y'.repeat(600) }, { file: 'c.txt', text: 'z'.repeat(400) }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [{ file: '../secret.txt', text: 'x' }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [{ file: '/abs/path.txt', text: 'x' }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [{ file: 'C:\\notes\\a.txt', text: 'x' }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, decision: 'allow_once', snippets: [{ file: 'a.txt', text: 'bad\u0000text' }] }, 400, 'invalid_snippet'],
    [{ ...fakeSignature, requestId: 'x', decision: 'deny', expiresAt: 'tomorrow', snippets: [] }, 400, 'invalid_result'],
    [{ ...fakeSignature, decision: 'deny', expiresAt: Date.now() - 1000, snippets: [] }, 400, 'result_expired'],
    [{ requestId, decision: 'deny', expiresAt: Date.now() + 60_000, snippets: [], signature: 'too-short' }, 400, 'invalid_result']
  ];
  for (const [payload, status, code] of cases) {
    const response = await submitResult(app, alice.device, payload);
    assert.equal(response.statusCode, status, `${code}: ${response.body}`);
    assert.equal(response.json().code, code, response.body);
  }

  // Exactly at the caps is allowed when properly signed: 4 snippets, 600+400+400+100 = 1500 characters from 3 files.
  const boundary = [
    { file: 'notes/a.md', text: 'a'.repeat(600) },
    { file: 'notes/a.md', text: 'b'.repeat(400) },
    { file: 'notes/b.md', text: 'c'.repeat(400) },
    { file: 'sub/c.md', text: 'd'.repeat(100) }
  ];
  const valid = signedResult(alice.device, alice.device.deviceId, { requestId, decision: 'allow_once', snippets: boundary });
  const accepted = await submitResult(app, alice.device, valid);
  assert.equal(accepted.statusCode, 200, accepted.body);
  const answered = (await flow.askPromise).json();
  assert.equal(answered.status, 'answered');
  assert.equal(answered.snippetCount, 4);
  assert.equal(ai.calls[0].snippets.reduce((sum, snippet) => sum + snippet.text.length, 0), 1500);
  await app.close();
});

test('an unanswered request expires after the TTL, shares nothing, and cannot be answered late', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai, configOverrides: { requestTtlMs: 80, connectorPollMaxMs: 150 } });
  const { app } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');

  const flow = await beginFlow(app, alice.cookie, alice.device, 'Did I write down the wifi code?');
  const askResponse = await flow.askPromise;
  assert.equal(askResponse.statusCode, 200, askResponse.body);
  assert.equal(askResponse.json().status, 'expired');
  assert.match(askResponse.json().message, /No decision came back in time/i);

  const late = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, {
    requestId: flow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'notes/wifi.txt', text: 'secret wifi details' }]
  }));
  assert.equal(late.statusCode, 404);
  assert.equal(ai.calls.length, 0);
  const audit = await app.inject({ method: 'GET', url: '/api/audit', headers: { cookie: alice.cookie } });
  assert.ok(audit.json().events.some((event) => event.type === 'question.expired'));
  assert.equal(app.hub.pendingRequests.size, 0);
  await app.close();
});

test('disconnecting a computer cancels its waiting question and wakes a waiting poll immediately', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');

  // Idle long-poll returns quickly with 401 when the device is revoked.
  const idlePoll = app.inject({
    method: 'POST',
    url: '/api/devices/poll',
    headers: deviceHeaders(alice.device.deviceToken),
    payload: {}
  });
  await sleep(30);
  const startedAt = Date.now();
  const revoke = await app.inject({ method: 'DELETE', url: `/api/devices/${alice.device.deviceId}`, headers: { cookie: alice.cookie } });
  assert.equal(revoke.statusCode, 200);
  const idleResponse = await idlePoll;
  assert.equal(idleResponse.statusCode, 401);
  assert.equal(idleResponse.json().code, 'device_revoked');
  assert.ok(Date.now() - startedAt < 1000, 'revocation should wake the long poll without waiting for the timeout');

  // Pending question is cancelled when the device is revoked after delivery.
  const alice2 = await setupUserWithDevice(hub, 'alice2');
  const flow = await beginFlow(app, alice2.cookie, alice2.device, 'What is in my notes?');
  const revoke2 = await app.inject({ method: 'DELETE', url: `/api/devices/${alice2.device.deviceId}`, headers: { cookie: alice2.cookie } });
  assert.equal(revoke2.statusCode, 200);
  const askResponse = await flow.askPromise;
  assert.equal(askResponse.statusCode, 200);
  assert.equal(askResponse.json().status, 'cancelled');
  const late = await submitResult(app, alice2.device, signedResult(alice2.device, alice2.device.deviceId, {
    requestId: flow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'a.txt', text: 'text' }]
  }));
  assert.equal(late.statusCode, 401);
  assert.equal(ai.calls.length, 0);
  assert.equal(app.hub.pendingRequests.size, 0);
  await app.close();
});

test('ask validates the question, device ownership and AI key format', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app, db } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');
  const bob = await setupUserWithDevice(hub, 'bob');

  const cases = [
    [{ deviceId: alice.device.deviceId, question: '   ' }, alice.cookie, 400, 'invalid_question'],
    [{ deviceId: alice.device.deviceId, question: 'x'.repeat(1001) }, alice.cookie, 400, 'invalid_question'],
    [{ deviceId: alice.device.deviceId, question: 'bad\u0000char' }, alice.cookie, 400, 'invalid_question'],
    [{ deviceId: 'nope', question: 'What is in my notes?' }, alice.cookie, 404, 'device_not_found'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?' }, bob.cookie, 404, 'device_not_found'], // bob using alice's device id
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { gemini: 'not-a-key' } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { gemini: 'AQ.short' } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { groq: TEST_GEMINI_KEY } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { openrouter: 'sk-or-v1-short' } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { openrouter: `sk-or-v1-${'A'.repeat(64)}` } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { anthropic: 'sk-ant-admin01-AdminKey1234567890abcdefghij' } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { anthropic: 'sk-ant-api03-short' } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { tavily: 'tvly-short' } }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: { tavily: TEST_TAVILY_KEY } }, alice.cookie, 400, 'missing_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: TEST_GEMINI_KEY }, alice.cookie, 400, 'invalid_ai_key'],
    [{ deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: {} }, alice.cookie, 400, 'missing_ai_key']
  ];
  for (const [payload, cookie, status, code] of cases) {
    const response = await app.inject({ method: 'POST', url: '/api/computer/ask', headers: { cookie }, payload });
    assert.equal(response.statusCode, status, `${code}: ${response.body}`);
    assert.equal(response.json().code, code);
  }
  const withoutSession = await app.inject({ method: 'POST', url: '/api/computer/ask', payload: { deviceId: alice.device.deviceId, question: 'Hi?', aiKeys: TEST_AI_KEYS } });
  assert.equal(withoutSession.statusCode, 401);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM audit_events WHERE event_type = 'question.asked'").get().count, 0);
  assert.equal(app.hub.pendingRequests.size, 0);

  // Revoked device cannot be asked.
  await app.inject({ method: 'DELETE', url: `/api/devices/${alice.device.deviceId}`, headers: { cookie: alice.cookie } });
  const revoked = await app.inject({ method: 'POST', url: '/api/computer/ask', headers: { cookie: alice.cookie }, payload: { deviceId: alice.device.deviceId, question: 'What is in my notes?', aiKeys: TEST_AI_KEYS } });
  assert.equal(revoked.statusCode, 404);
  await app.close();
});

test('AI keys come from the device with the request, stay in memory only, and never reach responses, audit or SQLite', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app, db } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');
  const secretText = 'The launch date is 14 March.';
  const connectorKey = {
    gemini: 'AQ.Ab8RN6ConnectorGeminiKey1234567890abcdefghij',
    groq: TEST_GROQ_KEY,
    openrouter: TEST_OPENROUTER_KEY,
    anthropic: TEST_ANTHROPIC_KEY,
    tavily: TEST_TAVILY_KEY
  };

  // A browser-provided key goes to the AI for that one call and is never stored or echoed.
  const browserFlow = await beginFlow(app, alice.cookie, alice.device, 'When is the launch date?');
  const browserPayload = signedResult(alice.device, alice.device.deviceId, {
    requestId: browserFlow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'notes/launch.md', text: secretText }]
  });
  assert.equal((await submitResult(app, alice.device, browserPayload)).statusCode, 200);
  const browserAnswer = await browserFlow.askPromise;
  assert.equal(browserAnswer.statusCode, 200, browserAnswer.body);
  assert.deepEqual(ai.calls[0].aiKeys, TEST_AI_KEYS);
  assert.equal(browserAnswer.body.includes(TEST_GEMINI_KEY), false);
  assert.equal(app.hub.pendingRequests.size, 0);

  // A connector-provided key is used when the browser sent none.
  const connectorFlow = await beginFlow(app, alice.cookie, alice.device, 'Summarize my notes.', { aiKeys: null });
  const connectorPayload = signedResult(alice.device, alice.device.deviceId, {
    requestId: connectorFlow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'notes/launch.md', text: secretText }]
  });
  connectorPayload.aiKeys = connectorKey;
  assert.equal((await submitResult(app, alice.device, connectorPayload)).statusCode, 200);
  const connectorAnswer = await connectorFlow.askPromise;
  assert.equal(connectorAnswer.statusCode, 200, connectorAnswer.body);
  assert.deepEqual(ai.calls[1].aiKeys, connectorKey);
  assert.equal(connectorAnswer.body.includes(TEST_GROQ_KEY), false);
  assert.equal(connectorAnswer.body.includes(connectorKey.gemini), false);

  // A connector key wins for the same provider and keeps the other key the browser sent.
  const mixedFlow = await beginFlow(app, alice.cookie, alice.device, 'And the budget?');
  const mixedPayload = signedResult(alice.device, alice.device.deviceId, {
    requestId: mixedFlow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'notes/launch.md', text: secretText }]
  });
  mixedPayload.aiKeys = { groq: TEST_GROQ_KEY };
  assert.equal((await submitResult(app, alice.device, mixedPayload)).statusCode, 200);
  assert.equal((await mixedFlow.askPromise).statusCode, 200);
  assert.deepEqual(ai.calls[2].aiKeys, { gemini: TEST_GEMINI_KEY, groq: TEST_GROQ_KEY });

  // No key from either device: the request is cleared, snippets are dropped and no AI call is made.
  const noKeyFlow = await beginFlow(app, alice.cookie, alice.device, 'Any key at all?', { aiKeys: null });
  const noKeyResult = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, {
    requestId: noKeyFlow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'notes/launch.md', text: secretText }]
  }));
  assert.equal(noKeyResult.statusCode, 200);
  const noKeyResponse = await noKeyFlow.askPromise;
  assert.equal(noKeyResponse.statusCode, 400, noKeyResponse.body);
  assert.equal(noKeyResponse.json().code, 'missing_ai_key');
  assert.match(noKeyResponse.json().error, /cleared/i);
  assert.equal(noKeyResponse.body.includes(secretText), false);
  assert.equal(ai.calls.length, 3);
  assert.equal(app.hub.pendingRequests.size, 0);

  // An invalid key on a signed result is rejected without consuming the pending request.
  const badKeyFlow = await beginFlow(app, alice.cookie, alice.device, 'Bad key test?', { aiKeys: null });
  const badPayload = signedResult(alice.device, alice.device.deviceId, {
    requestId: badKeyFlow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'notes/launch.md', text: secretText }]
  });
  badPayload.aiKeys = { gemini: 'plainly-not-valid' };
  const badResponse = await submitResult(app, alice.device, badPayload);
  assert.equal(badResponse.statusCode, 400);
  assert.equal(badResponse.json().code, 'invalid_ai_key');
  assert.equal(app.hub.pendingRequests.size, 1);
  const retry = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, {
    requestId: badKeyFlow.request.requestId,
    decision: 'deny'
  }));
  assert.equal(retry.statusCode, 200);
  assert.equal((await badKeyFlow.askPromise).json().status, 'denied');
  assert.equal(app.hub.pendingRequests.size, 0);
  assert.equal(ai.calls.length, 3);

  // Keys never appear in the audit log, any SQLite table, or pending memory after the answer.
  const audit = await app.inject({ method: 'GET', url: '/api/audit', headers: { cookie: alice.cookie } });
  const allKeys = [TEST_GEMINI_KEY, TEST_GROQ_KEY, TEST_OPENROUTER_KEY, TEST_ANTHROPIC_KEY, TEST_TAVILY_KEY, connectorKey.gemini, connectorKey.groq];
  for (const key of allKeys) assert.equal(audit.body.includes(key), false, 'audit must not contain AI keys');
  for (const table of ['audit_events', 'devices', 'users', 'sessions', 'passkeys', 'recovery_codes', 'device_pairings', 'webauthn_challenges']) {
    const dump = JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all());
    for (const key of allKeys) assert.equal(dump.includes(key), false, `${table} must not contain AI keys`);
  }
  await app.close();
});

test('AI failure after Allow once returns 502, clears snippets, and records no snippet text', async () => {
  const ai = makeFakeAi({ fail: true });
  const hub = await createTestHub({ ai });
  const { app, db } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');
  const snippetText = 'Confidential launch checklist item seven.';
  const flow = await beginFlow(app, alice.cookie, alice.device, 'What is on the launch checklist?');
  const result = await submitResult(app, alice.device, signedResult(alice.device, alice.device.deviceId, {
    requestId: flow.request.requestId,
    decision: 'allow_once',
    snippets: [{ file: 'notes/checklist.md', text: snippetText }]
  }));
  assert.equal(result.statusCode, 200);
  const askResponse = await flow.askPromise;
  assert.equal(askResponse.statusCode, 502);
  assert.equal(askResponse.json().code, 'ai_failed');
  assert.match(askResponse.json().error, /snippets were cleared/i);
  assert.equal(JSON.stringify(askResponse.json()).includes(snippetText), false);
  assert.equal(ai.calls.length, 1);
  assert.equal(app.hub.pendingRequests.size, 0);
  const rows = db.prepare('SELECT * FROM audit_events').all();
  assert.equal(JSON.stringify(rows).includes(snippetText), false);
  const types = rows.map((row) => row.event_type);
  assert.ok(types.includes('question.ai_failed'));
  await app.close();
});

test('deleting the account cancels a waiting question and removes its devices immediately', async () => {
  const ai = makeFakeAi();
  const hub = await createTestHub({ ai });
  const { app, db } = hub;
  const alice = await setupUserWithDevice(hub, 'alice');
  const flow = await beginFlow(app, alice.cookie, alice.device, 'What is in my notes?');
  const deleted = await app.inject({ method: 'POST', url: '/api/account/delete', headers: { cookie: alice.cookie }, payload: { confirm: 'alice' } });
  assert.equal(deleted.statusCode, 200);
  const askResponse = await flow.askPromise;
  assert.equal(askResponse.statusCode, 200);
  assert.equal(askResponse.json().status, 'cancelled');
  assert.equal(app.hub.pendingRequests.size, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM audit_events').get().count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM devices').get().count, 0);
  assert.equal(ai.calls.length, 0);
  await app.close();
});
