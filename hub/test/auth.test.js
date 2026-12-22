import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VirtualAuthenticator,
  cookieFrom,
  createTestHub,
  loginWithPasskey,
  registerUser
} from './helpers.js';

test('passkey signup creates an account, 10 one-time recovery codes, and a session', async () => {
  const { app } = await createTestHub();
  const auth = new VirtualAuthenticator();
  const result = await registerUser(app, auth, 'alice');
  assert.equal(result.body.user.username, 'alice');
  assert.equal(result.body.recoveryCodes.length, 10);
  assert.equal(new Set(result.body.recoveryCodes).size, 10);
  for (const code of result.body.recoveryCodes) assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.match(result.cookie, /^nv_hub_session=/);

  const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: result.cookie } });
  assert.equal(me.statusCode, 200);
  const body = me.json();
  assert.equal(body.user.username, 'alice');
  assert.equal(body.passkeys.length, 1);
  assert.equal(body.recoveryCodesRemaining, 10);
  assert.equal(JSON.stringify(body).includes('credential'), false, 'credential IDs are not exposed in /api/me');

  await app.close();
});

test('signup rejects bad usernames, duplicate usernames and unverified passkeys', async () => {
  const { app } = await createTestHub();
  const auth = new VirtualAuthenticator();
  for (const username of ['ab', 'has space', 'bad!name', '_leading', 'a'.repeat(33)]) {
    const response = await app.inject({ method: 'POST', url: '/api/auth/register/options', payload: { username } });
    assert.equal(response.statusCode, 400, username);
    assert.equal(response.json().code, 'invalid_username');
  }
  await registerUser(app, auth, 'alice');
  const duplicate = await app.inject({ method: 'POST', url: '/api/auth/register/options', payload: { username: 'ALICE' } });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.json().code, 'username_taken');

  const start = await app.inject({ method: 'POST', url: '/api/auth/register/options', payload: { username: 'bob' } });
  const options = start.json();
  const bad = await app.inject({
    method: 'POST',
    url: '/api/auth/register/verify',
    payload: { flowId: options.flowId, response: auth.create(options.options, { challenge: 'wrong-challenge' }) }
  });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.json().code, 'passkey_failed');

  // A challenge is one-time: replaying the same flow ID fails even with a fresh valid response.
  const second = await app.inject({ method: 'POST', url: '/api/auth/register/options', payload: { username: 'carol' } });
  const secondOptions = second.json();
  const good = auth.create(secondOptions.options);
  const ok = await app.inject({ method: 'POST', url: '/api/auth/register/verify', payload: { flowId: secondOptions.flowId, response: good } });
  assert.equal(ok.statusCode, 200);
  const replay = await app.inject({ method: 'POST', url: '/api/auth/register/verify', payload: { flowId: secondOptions.flowId, response: good } });
  assert.equal(replay.statusCode, 400);

  await app.close();
});

test('registration rejects wrong origin, RP ID, and missing user verification', async () => {
  const { app } = await createTestHub();
  const auth = new VirtualAuthenticator();
  for (const overrides of [
    { origin: 'https://evil.example' },
    { rpId: 'evil.example' },
    { flags: 0x41 } // user present, not verified
  ]) {
    const start = await app.inject({ method: 'POST', url: '/api/auth/register/options', payload: { username: 'alice' } });
    const options = start.json();
    const verify = await app.inject({
      method: 'POST',
      url: '/api/auth/register/verify',
      payload: { flowId: options.flowId, response: auth.create(options.options, overrides) }
    });
    assert.equal(verify.statusCode, 400, JSON.stringify(overrides));
    assert.equal(verify.json().code, 'passkey_failed');
  }
  await app.close();
});

test('passkey sign-in works, updates the counter, and rejects wrong user, wrong origin and replay', async () => {
  const { app, db } = await createTestHub();
  const auth = new VirtualAuthenticator();
  await registerUser(app, auth, 'alice');

  const login = await loginWithPasskey(app, auth, 'ALICE');
  assert.equal(login.body.user.username, 'alice');
  const row = db.prepare('SELECT counter FROM passkeys WHERE credential_id = ?').get([...auth.credentials.keys()][0]);
  assert.equal(row.counter, 1);
  const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: login.cookie } });
  assert.equal(me.statusCode, 200);

  // Counter regression is rejected.
  const start = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'alice' } });
  const startBody = start.json();
  const stale = auth.assert(startBody.options, { counter: 1 });
  const staleResponse = await app.inject({ method: 'POST', url: '/api/auth/login/verify', payload: { flowId: startBody.flowId, response: stale } });
  assert.equal(staleResponse.statusCode, 401);

  // Wrong origin is rejected.
  const start2 = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'alice' } });
  const badOrigin = auth.assert(start2.json().options, { origin: 'https://evil.example' });
  const badOriginResponse = await app.inject({ method: 'POST', url: '/api/auth/login/verify', payload: { flowId: start2.json().flowId, response: badOrigin } });
  assert.equal(badOriginResponse.statusCode, 401);

  // Unknown username gets generic options and a generic failure.
  const unknownOptions = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'nobody' } });
  assert.equal(unknownOptions.statusCode, 200);
  assert.deepEqual(unknownOptions.json().options.allowCredentials, []);
  const unknownVerify = await app.inject({
    method: 'POST',
    url: '/api/auth/login/verify',
    payload: { flowId: unknownOptions.json().flowId, response: auth.assert(unknownOptions.json().options) }
  });
  assert.equal(unknownVerify.statusCode, 401);
  assert.equal(unknownVerify.json().code, 'login_failed');

  // A different user's passkey cannot sign in as alice, even if the assertion is valid for its own credential.
  const bobAuth = new VirtualAuthenticator();
  const bobSignup = await registerUser(app, bobAuth, 'bob');
  const aliceOptions = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'alice' } });
  const bobAssertion = bobAuth.assert(aliceOptions.json().options, { credentialId: bobSignup.credentialId });
  const crossUser = await app.inject({
    method: 'POST',
    url: '/api/auth/login/verify',
    payload: { flowId: aliceOptions.json().flowId, response: bobAssertion }
  });
  assert.equal(crossUser.statusCode, 401);

  // Replaying a consumed flow fails.
  const start3 = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'alice' } });
  const flow3 = start3.json();
  const assertion3 = auth.assert(flow3.options);
  const first = await app.inject({ method: 'POST', url: '/api/auth/login/verify', payload: { flowId: flow3.flowId, response: assertion3 } });
  assert.equal(first.statusCode, 200);
  const second = await app.inject({ method: 'POST', url: '/api/auth/login/verify', payload: { flowId: flow3.flowId, response: assertion3 } });
  assert.equal(second.statusCode, 401);

  await app.close();
});

test('logout deletes the session; protected routes require a valid session', async () => {
  const { app } = await createTestHub();
  const auth = new VirtualAuthenticator();
  const { cookie } = await registerUser(app, auth, 'alice');
  const noCookie = await app.inject({ method: 'GET', url: '/api/me' });
  assert.equal(noCookie.statusCode, 401);
  assert.equal(noCookie.json().code, 'unauthenticated');
  const badCookie = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: 'nv_hub_session=not-a-real-token' } });
  assert.equal(badCookie.statusCode, 401);

  const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
  assert.equal(logout.statusCode, 200);
  assert.match(String(logout.headers['set-cookie']), /Max-Age=0/);
  const after = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
  assert.equal(after.statusCode, 401);
  await app.close();
});

test('recovery codes sign in once, revoke other sessions, and can be regenerated', async () => {
  const { app } = await createTestHub();
  const auth = new VirtualAuthenticator();
  const signup = await registerUser(app, auth, 'alice');
  const codes = signup.body.recoveryCodes;
  const secondLogin = await loginWithPasskey(app, auth, 'alice');

  const wrong = await app.inject({ method: 'POST', url: '/api/auth/recovery', payload: { username: 'alice', code: 'AAAA-BBBB-CCCC-DDDD' } });
  assert.equal(wrong.statusCode, 401);
  assert.equal(wrong.json().code, 'invalid_recovery');

  const recovered = await app.inject({ method: 'POST', url: '/api/auth/recovery', payload: { username: 'ALICE', code: codes[0].toLowerCase() } });
  assert.equal(recovered.statusCode, 200);
  const recoveryCookie = cookieFrom(recovered);
  assert.equal(recovered.json().recoveryCodesRemaining, 9);
  assert.ok(recoveryCookie);

  // The old sessions were revoked; the new one works.
  const oldSession = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: signup.cookie } });
  assert.equal(oldSession.statusCode, 401);
  const oldSecond = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: secondLogin.cookie } });
  assert.equal(oldSecond.statusCode, 401);
  const newSession = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: recoveryCookie } });
  assert.equal(newSession.statusCode, 200);
  assert.equal(newSession.json().recoveryCodesRemaining, 9);

  // The same code cannot be used twice.
  const reused = await app.inject({ method: 'POST', url: '/api/auth/recovery', payload: { username: 'alice', code: codes[0] } });
  assert.equal(reused.statusCode, 401);

  // Regenerating replaces all codes; unused old codes stop working.
  const regenerated = await app.inject({ method: 'POST', url: '/api/account/recovery-codes', headers: { cookie: recoveryCookie }, payload: {} });
  assert.equal(regenerated.statusCode, 200);
  const freshCodes = regenerated.json().recoveryCodes;
  assert.equal(freshCodes.length, 10);
  assert.equal(freshCodes.some((code) => codes.includes(code)), false);
  const oldCode = await app.inject({ method: 'POST', url: '/api/auth/recovery', payload: { username: 'alice', code: codes[1] } });
  assert.equal(oldCode.statusCode, 401);
  const fresh = await app.inject({ method: 'POST', url: '/api/auth/recovery', payload: { username: 'alice', code: freshCodes[0] } });
  assert.equal(fresh.statusCode, 200);
  assert.equal(fresh.json().recoveryCodesRemaining, 9);

  await app.close();
});

test('a user can add a second passkey, sign in with either, remove one, but never the last', async () => {
  const { app } = await createTestHub();
  const laptop = new VirtualAuthenticator();
  const phone = new VirtualAuthenticator();
  const signup = await registerUser(app, laptop, 'alice');
  const cookie = signup.cookie;

  const start = await app.inject({ method: 'POST', url: '/api/auth/passkey/options', headers: { cookie }, payload: {} });
  assert.equal(start.statusCode, 200);
  const options = start.json();
  assert.equal(options.options.excludeCredentials.length, 1);
  assert.equal(options.options.excludeCredentials[0].id, signup.credentialId);
  const attestation = phone.create(options.options);
  const added = await app.inject({ method: 'POST', url: '/api/auth/passkey/verify', headers: { cookie }, payload: { flowId: options.flowId, response: attestation } });
  assert.equal(added.statusCode, 200);

  const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
  assert.equal(me.json().passkeys.length, 2);
  const phoneLogin = await loginWithPasskey(app, phone, 'alice');
  assert.ok(phoneLogin.cookie);

  // Removing the phone passkey works; removing the last remaining passkey is refused.
  const phonePasskey = me.json().passkeys.find((passkey) => passkey.id !== signup.credentialId);
  const removed = await app.inject({ method: 'DELETE', url: `/api/account/passkeys/${phonePasskey.id}`, headers: { cookie } });
  assert.equal(removed.statusCode, 200);
  const me2 = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
  assert.equal(me2.json().passkeys.length, 1);
  const lastRemove = await app.inject({ method: 'DELETE', url: `/api/account/passkeys/${me2.json().passkeys[0].id}`, headers: { cookie } });
  assert.equal(lastRemove.statusCode, 409);
  assert.equal(lastRemove.json().code, 'last_passkey');

  // Another user cannot remove alice's passkey.
  const bob = await registerUser(app, new VirtualAuthenticator(), 'bob');
  const foreignRemove = await app.inject({ method: 'DELETE', url: `/api/account/passkeys/${me2.json().passkeys[0].id}`, headers: { cookie: bob.cookie } });
  assert.equal(foreignRemove.statusCode, 404);
  await app.close();
});

test('account deletion requires username confirmation and removes account, passkeys, sessions, devices and audit rows', async () => {
  const { app, db } = await createTestHub();
  const auth = new VirtualAuthenticator();
  const signup = await registerUser(app, auth, 'alice');
  const { pairDevice } = await import('./helpers.js');
  await pairDevice(app, { cookie: signup.cookie, deviceName: 'Alice PC' });
  const secondSession = await loginWithPasskey(app, auth, 'alice');

  const wrong = await app.inject({ method: 'POST', url: '/api/account/delete', headers: { cookie: signup.cookie }, payload: { confirm: 'bob' } });
  assert.equal(wrong.statusCode, 400);
  assert.equal(wrong.json().code, 'confirm_mismatch');
  const missing = await app.inject({ method: 'POST', url: '/api/account/delete', headers: { cookie: signup.cookie }, payload: {} });
  assert.equal(missing.statusCode, 400);

  const deleted = await app.inject({ method: 'POST', url: '/api/account/delete', headers: { cookie: signup.cookie }, payload: { confirm: 'ALICE' } });
  assert.equal(deleted.statusCode, 200);
  assert.equal(deleted.json().ok, true);
  assert.match(String(deleted.headers['set-cookie']), /Max-Age=0/);

  for (const table of ['users', 'passkeys', 'sessions', 'recovery_codes', 'devices', 'audit_events', 'webauthn_challenges']) {
    const count = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
    assert.equal(count, 0, `${table} should be empty after account deletion`);
  }
  const oldSession = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: secondSession.cookie } });
  assert.equal(oldSession.statusCode, 401);
  const deletedCookie = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: signup.cookie } });
  assert.equal(deletedCookie.statusCode, 401);

  // The username can be reused after deletion.
  const fresh = new VirtualAuthenticator();
  const again = await registerUser(app, fresh, 'alice');
  assert.equal(again.body.user.username, 'alice');
  await app.close();
});
