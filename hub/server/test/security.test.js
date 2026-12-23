import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { sha256Hex } from '../src/crypto.js';
import {
  VirtualAuthenticator,
  createTestHub,
  deviceHeaders,
  generateDeviceKeys,
  pairDevice,
  registerUser
} from './helpers.js';

test('cross-origin state changes are blocked, while same-origin and non-browser API clients work', async () => {
  const { app } = await createTestHub();
  const evilOrigin = await app.inject({
    method: 'POST',
    url: '/api/auth/register/options',
    headers: { origin: 'https://evil.example' },
    payload: { username: 'alice' }
  });
  assert.equal(evilOrigin.statusCode, 403);
  assert.equal(evilOrigin.json().code, 'bad_origin');
  // The message names both origins so a wrong Hub address is easy to fix.
  assert.match(evilOrigin.json().error, /^Cross-origin requests are not allowed\./);
  assert.match(evilOrigin.json().error, /set to http:\/\/localhost:8787/);
  assert.match(evilOrigin.json().error, /came from https:\/\/evil\.example/);
  assert.match(evilOrigin.json().error, /Hub address/);

  const crossSite = await app.inject({
    method: 'POST',
    url: '/api/auth/register/options',
    headers: { 'sec-fetch-site': 'cross-site' },
    payload: { username: 'alice' }
  });
  assert.equal(crossSite.statusCode, 403);
  assert.equal(crossSite.json().code, 'bad_origin');
  assert.match(crossSite.json().error, /only accepts changes from http:\/\/localhost:8787/);

  const sameSite = await app.inject({
    method: 'POST',
    url: '/api/auth/register/options',
    headers: { origin: 'http://localhost:8787', 'sec-fetch-site': 'same-origin' },
    payload: { username: 'alice' }
  });
  assert.equal(sameSite.statusCode, 200);
  const noOrigin = await app.inject({
    method: 'POST',
    url: '/api/auth/register/options',
    payload: { username: 'alice' }
  });
  assert.equal(noOrigin.statusCode, 200);

  // Connector bearer API has no browser Origin and still works.
  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const device = await pairDevice(app, { cookie: alice.cookie });
  const heartbeat = await app.inject({ method: 'POST', url: '/api/devices/heartbeat', headers: deviceHeaders(device.deviceToken), payload: {} });
  assert.equal(heartbeat.statusCode, 200);
  await app.close();
});

test('session cookies are HttpOnly and SameSite=Lax, and Secure when the Hub origin is HTTPS', async () => {
  const plain = await createTestHub();
  const auth = new VirtualAuthenticator();
  const start = await plain.app.inject({ method: 'POST', url: '/api/auth/register/options', payload: { username: 'alice' } });
  const verify = await plain.app.inject({
    method: 'POST',
    url: '/api/auth/register/verify',
    payload: { flowId: start.json().flowId, response: auth.create(start.json().options) }
  });
  const cookie = String(verify.headers['set-cookie']);
  assert.match(cookie, /^nv_hub_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.equal(/Secure/.test(cookie), false);
  await plain.app.close();

  const secureHub = await createTestHub({ configOverrides: { secureCookies: true } });
  const auth2 = new VirtualAuthenticator();
  const start2 = await secureHub.app.inject({ method: 'POST', url: '/api/auth/register/options', payload: { username: 'bob' } });
  const verify2 = await secureHub.app.inject({
    method: 'POST',
    url: '/api/auth/register/verify',
    payload: { flowId: start2.json().flowId, response: auth2.create(start2.json().options) }
  });
  assert.match(String(verify2.headers['set-cookie']), /Secure/);
  await secureHub.app.close();
});

test('static pages, security headers, health check and unknown routes behave as expected', async () => {
  const { app } = await createTestHub({ configOverrides: { publicDir: fileURLToPath(new URL('../public/', import.meta.url)) } });
  for (const [route, type] of [['/', 'text/html'], ['/index.html', 'text/html'], ['/connect', 'text/html'], ['/computer', 'text/html'], ['/hub.css', 'text/css'], ['/common.js', 'text/javascript'], ['/index.js', 'text/javascript'], ['/connect.js', 'text/javascript'], ['/computer.js', 'text/javascript'], ['/vendor/simplewebauthn.js', 'text/javascript'], ['/favicon.svg', 'image/svg+xml']]) {
    const response = await app.inject({ method: 'GET', url: route });
    assert.equal(response.statusCode, 200, route);
    assert.match(String(response.headers['content-type']), new RegExp(type.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), route);
    assert.match(String(response.headers['content-security-policy']), /default-src 'self'/);
    assert.match(String(response.headers['content-security-policy']), /frame-ancestors 'none'/);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['x-frame-options'], 'DENY');
    assert.equal(response.headers['referrer-policy'], 'no-referrer');
  }
  const inlineCheck = await app.inject({ method: 'GET', url: '/' });
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(inlineCheck.body), false, 'pages must not use inline scripts');
  assert.equal(/\son[a-z]+\s*=/i.test(inlineCheck.body), false, 'pages must not use inline event handlers');

  const health = await app.inject({ method: 'GET', url: '/healthz' });
  assert.equal(health.statusCode, 200);
  assert.equal(health.json().ok, true);
  const missing = await app.inject({ method: 'GET', url: '/definitely-not-here' });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().code, 'not_found');
  const traversal = await app.inject({ method: 'GET', url: '/..%2fpackage.json' });
  assert.equal(traversal.statusCode, 404);
  for (const route of ['/', '/vendor/simplewebauthn.js']) {
    const response = await app.inject({ method: 'GET', url: route });
    assert.ok(response.body.length > 1000, route);
  }
  await app.close();
});

test('sessions, recovery codes, pairing codes and device tokens are stored hashed, never in plain text', async () => {
  const { app, db } = await createTestHub();
  const auth = new VirtualAuthenticator();
  const signup = await registerUser(app, auth, 'alice');
  const sessionToken = decodeURIComponent(signup.cookie.split('=')[1]);
  const sessionRow = db.prepare('SELECT * FROM sessions').get();
  assert.notEqual(sessionRow.token_hash, sessionToken);
  assert.equal(sessionRow.token_hash, sha256Hex(sessionToken));
  const recoveryRows = db.prepare('SELECT * FROM recovery_codes').all();
  assert.equal(recoveryRows.length, 10);
  const recoveryDump = JSON.stringify(recoveryRows);
  for (const code of signup.body.recoveryCodes) assert.equal(recoveryDump.includes(code), false);
  const passkeyRow = db.prepare('SELECT * FROM passkeys').get();
  assert.ok(passkeyRow.public_key.length > 20);

  const keys = generateDeviceKeys();
  const start = await app.inject({ method: 'POST', url: '/api/devices/pair/start', payload: { deviceName: 'PC', publicKey: keys.publicKey } });
  const started = start.json();
  const pairingRow = db.prepare('SELECT * FROM device_pairings').get();
  assert.equal(JSON.stringify(pairingRow).includes(started.deviceCode), false);
  assert.equal(JSON.stringify(pairingRow).includes(started.userCode), false);
  assert.equal(pairingRow.device_code_hash, sha256Hex(started.deviceCode));
  assert.equal(pairingRow.public_key, keys.publicKey);
  assert.equal(JSON.stringify(pairingRow).includes(keys.privateKeyPem), false);
  await app.close();
});

test('request body limits, malformed JSON and wrong content types are rejected cleanly', async () => {
  const { app } = await createTestHub();
  const tooBig = await app.inject({
    method: 'POST',
    url: '/api/auth/login/options',
    payload: { username: 'a'.repeat(70_000) }
  });
  assert.equal(tooBig.statusCode, 413);
  assert.equal(tooBig.json().code, 'body_too_large');

  const malformed = await app.inject({
    method: 'POST',
    url: '/api/auth/login/options',
    headers: { 'content-type': 'application/json' },
    payload: '{"username": '
  });
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.json().code, 'bad_request');

  const wrongType = await app.inject({
    method: 'POST',
    url: '/api/auth/login/options',
    headers: { 'content-type': 'text/plain' },
    payload: 'username=alice'
  });
  assert.equal(wrongType.statusCode, 415);
  assert.equal(wrongType.json().code, 'unsupported_media_type');
  await app.close();
});

test('rate limits protect sign-in, recovery codes, pairing starts and questions', async () => {
  const { app } = await createTestHub({ rateLimits: {
    login: { max: 2, windowMs: 60_000 },
    recovery: { max: 1, windowMs: 60_000 },
    pairing_start: { max: 1, windowMs: 60_000 },
    pairing_token: { max: 2, windowMs: 60_000 },
    pairing_approve: { max: 1, windowMs: 60_000 },
    ask: { max: 1, windowMs: 60_000 }
  } });
  for (let i = 0; i < 2; i += 1) {
    const ok = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: `user${i}` } });
    assert.equal(ok.statusCode, 200);
  }
  const blockedLogin = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'someone-else' } });
  assert.equal(blockedLogin.statusCode, 429);
  assert.equal(blockedLogin.json().code, 'rate_limited');

  const recovery1 = await app.inject({ method: 'POST', url: '/api/auth/recovery', payload: { username: 'alice', code: 'AAAA-BBBB-CCCC-DDDD' } });
  assert.equal(recovery1.statusCode, 401);
  const recovery2 = await app.inject({ method: 'POST', url: '/api/auth/recovery', payload: { username: 'alice', code: 'AAAA-BBBB-CCCC-DDDD' } });
  assert.equal(recovery2.statusCode, 429);

  const keys = generateDeviceKeys();
  const pair1 = await app.inject({ method: 'POST', url: '/api/devices/pair/start', payload: { deviceName: 'PC', publicKey: keys.publicKey } });
  assert.equal(pair1.statusCode, 200);
  const pair2 = await app.inject({ method: 'POST', url: '/api/devices/pair/start', payload: { deviceName: 'PC', publicKey: keys.publicKey } });
  assert.equal(pair2.statusCode, 429);

  const token1 = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: pair1.json().deviceCode } });
  assert.equal(token1.statusCode, 200);
  const token2 = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: 'x'.repeat(43) } });
  assert.equal(token2.statusCode, 404);
  const token3 = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: 'x'.repeat(43) } });
  assert.equal(token3.statusCode, 429);
  await app.close();
});

test('per-user question rate limit returns 429 before any request is created', async () => {
  const { app } = await createTestHub({ rateLimits: { ask: { max: 1, windowMs: 60_000 } } });
  const auth = new VirtualAuthenticator();
  const signup = await registerUser(app, auth, 'alice');
  const device = await pairDevice(app, { cookie: signup.cookie });
  const first = await app.inject({ method: 'POST', url: '/api/computer/ask', headers: { cookie: signup.cookie }, payload: { deviceId: device.deviceId, question: '' } });
  assert.equal(first.statusCode, 400);
  const second = await app.inject({ method: 'POST', url: '/api/computer/ask', headers: { cookie: signup.cookie }, payload: { deviceId: device.deviceId, question: 'What is in my notes?' } });
  assert.equal(second.statusCode, 429);
  assert.equal(app.hub.pendingRequests.size, 0);
  assert.equal(app.hub.db.prepare("SELECT COUNT(*) AS count FROM audit_events WHERE event_type = 'question.asked'").get().count, 0);
  // A different user is not blocked by alice's bucket.
  const bob = await registerUser(app, new VirtualAuthenticator(), 'bob');
  const bobAsk = await app.inject({ method: 'POST', url: '/api/computer/ask', headers: { cookie: bob.cookie }, payload: { deviceId: device.deviceId, question: '' } });
  assert.equal(bobAsk.statusCode, 400);
  await app.close();
});
