import test from 'node:test';
import assert from 'node:assert/strict';
import { hashOwnerSetupCode } from '../src/crypto.js';
import {
  VirtualAuthenticator,
  createTestHub,
  registerUser,
  loginWithPasskey,
  createDirectSession,
  pairDevice,
  cookieFrom,
  sleep
} from './helpers.js';

const OWNER_CODE = 'OWNER-CODE-12345678';
const OWNER_CODE_TWO = 'OWNER-CODE-87654321';

async function confirmOwner(app, auth, cookie, extra = {}) {
  const optionsRes = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/options',
    headers: { cookie },
    payload: { deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1', ...extra }
  });
  assert.equal(optionsRes.statusCode, 200, optionsRes.body);
  const optionsBody = optionsRes.json();
  const assertion = auth.assert(optionsBody.options);
  const verifyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/verify',
    headers: { cookie },
    payload: { flowId: optionsBody.flowId, response: assertion, deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1', ...extra }
  });
  assert.equal(verifyRes.statusCode, 200, verifyRes.body);
  return verifyRes.json();
}

test('normal accounts are blocked from the admin page and admin API', async () => {
  const { app } = await createTestHub();
  const normalAuth = new VirtualAuthenticator();
  const normal = await registerUser(app, normalAuth, 'normal', { deviceLabel: 'Normal Laptop', deviceKey: 'normal-device-key-1' });

  assert.equal(normal.body.user.role, 'user');
  const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: normal.cookie } });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().user.role, 'user');

  const page = await app.inject({ method: 'GET', url: '/admin', headers: { cookie: normal.cookie } });
  assert.equal(page.statusCode, 403);
  assert.match(String(page.headers['x-robots-tag']), /noindex/);
  assert.match(String(page.headers['cache-control']), /no-store/);
  assert.match(page.body, /Owner access only/);
  assert.equal(page.body.includes('normal'), false);

  for (const request of [
    { method: 'GET', url: '/api/admin/overview' },
    { method: 'POST', url: '/api/admin/recheck/options', payload: {} },
    { method: 'PATCH', url: '/api/admin/settings', payload: { registrationOpen: false } },
    { method: 'DELETE', url: `/api/admin/users/${normal.userId}`, payload: {} },
    { method: 'POST', url: '/api/admin/data/delete', payload: { scope: 'login_events' } }
  ]) {
    const response = await app.inject({ ...request, headers: { cookie: normal.cookie } });
    assert.equal(response.statusCode, 403, `${request.method} ${request.url}`);
    assert.equal(response.json().code, 'owner_only');
  }

  const publicHome = await app.inject({ method: 'GET', url: '/' });
  assert.equal(publicHome.statusCode, 200);
  assert.equal(/href="\/admin/.test(publicHome.body), false, 'public page must not link to /admin');
  assert.equal(/Owner admin/.test(publicHome.body), false);

  const anonymousPage = await app.inject({ method: 'GET', url: '/admin' });
  assert.equal(anonymousPage.statusCode, 302);
  assert.equal(anonymousPage.headers.location, '/?next=%2Fadmin');
  assert.match(String(anonymousPage.headers['x-robots-tag']), /noindex/);
  await app.close();
});

test('wrong setup code makes a normal account and the right code grants owner', async () => {
  const { app, db } = await createTestHub({ env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE } });

  const wrongAuth = new VirtualAuthenticator();
  const wrong = await registerUser(app, wrongAuth, 'wrongcode', { ownerSetupCode: 'NOT-THE-OWNER-CODE' });
  assert.equal(wrong.body.user.role, 'user');
  const wrongMe = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: wrong.cookie } });
  assert.equal(wrongMe.json().user.role, 'user');
  const wrongAdmin = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: wrong.cookie } });
  assert.equal(wrongAdmin.statusCode, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM owner_setup_consumed').get().count, 0);

  const ownerAuth = new VirtualAuthenticator();
  const owner = await registerUser(app, ownerAuth, 'owner', { ownerSetupCode: OWNER_CODE });
  assert.equal(owner.body.user.role, 'owner');
  const ownerMe = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: owner.cookie } });
  assert.equal(ownerMe.json().user.role, 'owner');

  const page = await app.inject({ method: 'GET', url: '/admin', headers: { cookie: owner.cookie } });
  assert.equal(page.statusCode, 200);
  assert.match(String(page.headers['content-type']), /text\/html/);
  assert.match(String(page.headers['x-robots-tag']), /noindex/);
  assert.match(String(page.headers['cache-control']), /no-store/);
  assert.match(page.body, /Owner admin/);
  assert.match(page.body, /<meta name="robots" content="noindex/);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(page.body), false, 'admin page must not use inline scripts');

  const adminJs = await app.inject({ method: 'GET', url: '/admin.js' });
  assert.equal(adminJs.statusCode, 200);
  assert.match(String(adminJs.headers['content-type']), /text\/javascript/);
  assert.match(String(adminJs.headers['content-security-policy']), /default-src 'self'/);

  const overview = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: owner.cookie } });
  assert.equal(overview.statusCode, 200);
  const data = overview.json();
  assert.equal(data.owner.username, 'owner');
  assert.equal(data.users.length, 2);
  assert.equal(data.settings.registrationOpen, true);
  assert.equal(data.settings.pairingOpen, true);
  assert.equal(data.settings.maxDevicesPerUser, 10);
  await app.close();
});

test('a setup code works only once and is stored hashed', async () => {
  const { app, db } = await createTestHub({ env: { NERDVARK_OWNER_SETUP_CODE: `${OWNER_CODE}, ${OWNER_CODE_TWO}` } });

  const first = await registerUser(app, new VirtualAuthenticator(), 'first', { ownerSetupCode: OWNER_CODE });
  assert.equal(first.body.user.role, 'owner');

  const second = await registerUser(app, new VirtualAuthenticator(), 'second', { ownerSetupCode: OWNER_CODE });
  assert.equal(second.body.user.role, 'user', 'a used setup code must not grant owner again');
  const secondOverview = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: second.cookie } });
  assert.equal(secondOverview.statusCode, 403);

  const rows = db.prepare('SELECT * FROM owner_setup_consumed').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].code_hash, hashOwnerSetupCode(OWNER_CODE));
  assert.equal(JSON.stringify(rows).includes(OWNER_CODE), false, 'plain setup code must not be stored');
  assert.equal(rows[0].user_id, first.userId);

  const third = await registerUser(app, new VirtualAuthenticator(), 'third', { ownerSetupCode: OWNER_CODE_TWO });
  assert.equal(third.body.user.role, 'owner', 'another unused code in the list still works');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM owner_setup_consumed').get().count, 2);

  const fourth = await registerUser(app, new VirtualAuthenticator(), 'fourth', { ownerSetupCode: OWNER_CODE_TWO });
  assert.equal(fourth.body.user.role, 'user');
  await app.close();
});

test('owner role comes from env account IDs and passkey IDs, and owner login stays passkey-only', async () => {
  const fixedUserId = 'env-owner-account-0001';
  const fixedCredentialId = Buffer.alloc(16, 7).toString('base64url');
  const { app, db } = await createTestHub({
    env: {
      NERDVARK_OWNER_IDS: fixedUserId,
      NERDVARK_OWNER_PASSKEYS: fixedCredentialId
    }
  });

  const direct = createDirectSession(app, 'envid', { userId: fixedUserId });
  const directMe = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: direct.cookie } });
  assert.equal(directMe.statusCode, 200);
  assert.equal(directMe.json().user.role, 'owner');
  assert.equal(db.prepare('SELECT role FROM users WHERE id = ?').get(fixedUserId).role, 'owner');

  const passkeyAuth = new VirtualAuthenticator();
  const passkeyOwner = await registerUser(app, passkeyAuth, 'passkeyowner', { credentialId: fixedCredentialId });
  assert.equal(passkeyOwner.body.user.role, 'owner');

  // Owner signs in again with the passkey only. The role stays.
  const login = await loginWithPasskey(app, passkeyAuth, 'passkeyowner');
  assert.equal(login.response.statusCode, 200);
  assert.equal(login.body.user.role, 'owner');
  const afterLogin = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: login.cookie } });
  assert.equal(afterLogin.statusCode, 200);

  // First signup with no env match and no code is a normal account.
  const firstSignup = await registerUser(app, new VirtualAuthenticator(), 'firstsignup');
  assert.equal(firstSignup.body.user.role, 'user', 'the first signup is never owner by default');
  await app.close();
});

test('owner actions require a fresh passkey re-check and the re-check expires', async () => {
  const { app, db } = await createTestHub({
    env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE },
    configOverrides: { adminRecheckTtlMs: 40 }
  });
  const auth = new VirtualAuthenticator();
  const owner = await registerUser(app, auth, 'owner', { ownerSetupCode: OWNER_CODE });
  const cookie = owner.cookie;

  // No re-check yet.
  const blocked = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings',
    headers: { cookie, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36' },
    payload: { registrationOpen: false }
  });
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.json().code, 'recheck_required');

  const recheck = await confirmOwner(app, auth, cookie);
  assert.ok(recheck.expiresAt > Date.now());
  assert.equal(recheck.ttlMs, 40);
  const passkeyAfterRecheck = db.prepare('SELECT counter, last_used_at FROM passkeys WHERE credential_id = ?').get(owner.credentialId);
  assert.equal(passkeyAfterRecheck.counter, 1, 're-check must save the passkey counter');
  assert.ok(passkeyAfterRecheck.last_used_at > 0, 're-check must update passkey last use');

  const allowed = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings',
    headers: { cookie },
    payload: { registrationOpen: false, maxDevicesPerUser: 7, deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1' }
  });
  assert.equal(allowed.statusCode, 200, allowed.body);
  assert.equal(allowed.json().settings.registrationOpen, false);
  assert.equal(allowed.json().settings.maxDevicesPerUser, 7);
  assert.equal(db.prepare("SELECT value FROM hub_settings WHERE key = 'registrationOpen'").get().value, '0');

  const actions = db.prepare('SELECT * FROM admin_actions ORDER BY id ASC').all();
  const confirmRow = actions.find((row) => row.action === 'admin.recheck');
  const settingsRow = actions.find((row) => row.action === 'admin.settings_changed');
  assert.ok(confirmRow, 're-check must be logged');
  assert.ok(settingsRow, 'settings change must be logged');
  assert.equal(settingsRow.device_label, 'Owner Laptop');
  assert.ok(settingsRow.ip && settingsRow.ip.length > 0, 'admin action log must include the IP');
  assert.ok(settingsRow.created_at > 0);

  await sleep(90);
  const expired = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings',
    headers: { cookie },
    payload: { registrationOpen: true }
  });
  assert.equal(expired.statusCode, 403);
  assert.equal(expired.json().code, 'recheck_required');
  assert.equal(db.prepare("SELECT value FROM hub_settings WHERE key = 'registrationOpen'").get().value, '0');

  // A fresh passkey check unlocks owner actions again.
  await confirmOwner(app, auth, cookie);
  const allowedAgain = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings',
    headers: { cookie },
    payload: { registrationOpen: true }
  });
  assert.equal(allowedAgain.statusCode, 200);
  assert.equal(db.prepare('SELECT counter FROM passkeys WHERE credential_id = ?').get(owner.credentialId).counter, 2);
  await app.close();
});

test('owner can remove users and devices, delete data and settings control signup and pairing', async () => {
  const { app, db } = await createTestHub({ env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE } });
  const ownerAuth = new VirtualAuthenticator();
  const owner = await registerUser(app, ownerAuth, 'owner', { ownerSetupCode: OWNER_CODE });
  const ownerCookie = owner.cookie;

  const bobAuth = new VirtualAuthenticator();
  const bob = await registerUser(app, bobAuth, 'bob', { deviceLabel: 'Bob Laptop', deviceKey: 'bob-device-key-01' });
  const bobDevice = await pairDevice(app, { cookie: bob.cookie, deviceName: 'Bob PC' });
  assert.ok(bobDevice.deviceId);

  await confirmOwner(app, ownerAuth, ownerCookie);
  const settings = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings',
    headers: { cookie: ownerCookie },
    payload: { registrationOpen: false, pairingOpen: true, maxDevicesPerUser: 1 }
  });
  assert.equal(settings.statusCode, 200, settings.body);

  const closedSignup = await app.inject({
    method: 'POST',
    url: '/api/auth/register/options',
    payload: { username: 'blockeduser' }
  });
  assert.equal(closedSignup.statusCode, 403);
  assert.equal(closedSignup.json().code, 'registration_closed');

  // A second computer for bob hits the per-account limit of 1.
  const { generateDeviceKeys } = await import('../../../connector/src/signer.js');
  const secondStart = await app.inject({
    method: 'POST',
    url: '/api/devices/pair/start',
    payload: { deviceName: 'Bob Tablet', publicKey: generateDeviceKeys().publicKey }
  });
  assert.equal(secondStart.statusCode, 200);
  const secondApprove = await app.inject({
    method: 'POST',
    url: '/api/devices/pair/approve',
    headers: { cookie: bob.cookie },
    payload: { code: secondStart.json().userCode }
  });
  assert.equal(secondApprove.statusCode, 409);
  assert.equal(secondApprove.json().code, 'device_limit');

  // Owner disconnects bob's first computer.
  const deviceRemoved = await app.inject({
    method: 'DELETE',
    url: `/api/admin/devices/${bobDevice.deviceId}`,
    headers: { cookie: ownerCookie },
    payload: {}
  });
  assert.equal(deviceRemoved.statusCode, 200, deviceRemoved.body);
  assert.ok(db.prepare('SELECT revoked_at FROM devices WHERE id = ?').get(bobDevice.deviceId).revoked_at);

  const connectorPoll = await app.inject({
    method: 'POST',
    url: '/api/devices/heartbeat',
    headers: { authorization: `Bearer ${bobDevice.deviceToken}` },
    payload: {}
  });
  assert.equal(connectorPoll.statusCode, 401, 'removed device token must stop working');

  // Owner removes bob's whole account.
  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/admin/users/${bob.userId}`,
    headers: { cookie: ownerCookie },
    payload: {}
  });
  assert.equal(removed.statusCode, 200, removed.body);
  assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get(bob.userId), undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM devices WHERE user_id = ?').get(bob.userId).count, 0);
  const bobMe = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: bob.cookie } });
  assert.equal(bobMe.statusCode, 401);

  // Owner removes a normal account and cannot remove their own owner account.
  const selfRemove = await app.inject({
    method: 'DELETE',
    url: `/api/admin/users/${owner.userId}`,
    headers: { cookie: ownerCookie },
    payload: {}
  });
  assert.equal(selfRemove.statusCode, 400);
  assert.equal(selfRemove.json().code, 'cannot_remove_self');

  // Owner turns pairing off: new pair starts are rejected.
  const pairingOff = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings',
    headers: { cookie: ownerCookie },
    payload: { pairingOpen: false, registrationOpen: true }
  });
  assert.equal(pairingOff.statusCode, 200);
  const startClosed = await app.inject({
    method: 'POST',
    url: '/api/devices/pair/start',
    payload: { deviceName: 'Owner PC', publicKey: generateDeviceKeys().publicKey }
  });
  assert.equal(startClosed.statusCode, 403);
  assert.equal(startClosed.json().code, 'pairing_closed');

  // Login history and removed device records can be deleted by the owner.
  const loginCountBefore = db.prepare('SELECT COUNT(*) AS count FROM login_events').get().count;
  assert.ok(loginCountBefore > 0);
  const deleteLogins = await app.inject({
    method: 'POST',
    url: '/api/admin/data/delete',
    headers: { cookie: ownerCookie },
    payload: { scope: 'login_events' }
  });
  assert.equal(deleteLogins.statusCode, 200, deleteLogins.body);
  assert.equal(deleteLogins.json().deleted, loginCountBefore);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM login_events').get().count, 0);

  const deleteDevices = await app.inject({
    method: 'POST',
    url: '/api/admin/data/delete',
    headers: { cookie: ownerCookie },
    payload: { scope: 'revoked_devices' }
  });
  assert.equal(deleteDevices.statusCode, 200, deleteDevices.body);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM devices WHERE revoked_at IS NOT NULL').get().count, 0);

  const finalOverview = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: ownerCookie } });
  assert.equal(finalOverview.statusCode, 200, finalOverview.body);
  const actionTypes = db.prepare('SELECT action FROM admin_actions ORDER BY id ASC').all().map((row) => row.action);
  for (const expected of ['admin.viewed', 'admin.recheck', 'admin.settings_changed', 'admin.device_removed', 'admin.user_removed', 'admin.data_deleted']) {
    assert.ok(actionTypes.includes(expected), `admin action log should contain ${expected}`);
  }
  await app.close();
});

test('new device sign-ins are recorded and shown to the owner', async () => {
  const { app } = await createTestHub({ env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE } });
  const ownerAuth = new VirtualAuthenticator();
  const owner = await registerUser(app, ownerAuth, 'owner', { ownerSetupCode: OWNER_CODE });

  const aliceAuth = new VirtualAuthenticator();
  await registerUser(app, aliceAuth, 'alice', { deviceLabel: 'Alice Laptop', deviceKey: 'alice-device-key-1' });
  await loginWithPasskey(app, aliceAuth, 'alice', {}, { deviceLabel: 'Alice Laptop', deviceKey: 'alice-device-key-1' });
  const phoneLogin = await loginWithPasskey(app, aliceAuth, 'alice', {}, { deviceLabel: 'Alice Phone', deviceKey: 'alice-device-key-2' });

  const overview = await app.inject({
    method: 'GET',
    url: '/api/admin/overview',
    headers: { cookie: owner.cookie, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36' }
  });
  assert.equal(overview.statusCode, 200, overview.body);
  const data = overview.json();
  const aliceLogins = data.logins.filter((entry) => entry.username === 'alice');
  assert.equal(aliceLogins.length, 3);
  assert.deepEqual(
    aliceLogins.map((entry) => [entry.deviceLabel, entry.newDevice]),
    [['Alice Phone', true], ['Alice Laptop', false], ['Alice Laptop', true]]
  );
  assert.ok(aliceLogins.every((entry) => entry.ip && entry.ip.length > 0));
  assert.equal('deviceKey' in aliceLogins[0], false, 'device keys stay private');

  const ownerLogin = data.logins.find((entry) => entry.username === 'owner');
  assert.ok(ownerLogin);
  assert.equal(ownerLogin.newDevice, true);

  const viewed = data.adminActions.find((entry) => entry.action === 'admin.viewed');
  assert.ok(viewed);
  assert.equal(viewed.deviceLabel, 'Chrome on Windows');
  assert.ok(viewed.ip && viewed.ip.length > 0);
  assert.ok(viewed.createdAt > 0);
  assert.equal(phoneLogin.body.user.role, 'user');
  await app.close();
});

test('login and admin attempts are rate-limited', async () => {
  const { app } = await createTestHub({
    env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE },
    rateLimits: {
      login: { max: 2, windowMs: 60_000 },
      admin: { max: 2, windowMs: 60_000 }
    }
  });
  const ownerAuth = new VirtualAuthenticator();
  const owner = await registerUser(app, ownerAuth, 'owner', { ownerSetupCode: OWNER_CODE });

  const loginOptions = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'owner' } });
  assert.equal(loginOptions.statusCode, 200);
  const assertion = ownerAuth.assert(loginOptions.json().options);
  const loginVerify = await app.inject({
    method: 'POST',
    url: '/api/auth/login/verify',
    payload: { flowId: loginOptions.json().flowId, response: assertion }
  });
  assert.equal(loginVerify.statusCode, 200, loginVerify.body);
  const cookie = cookieFrom(loginVerify);

  const thirdLogin = await app.inject({ method: 'POST', url: '/api/auth/login/options', payload: { username: 'owner' } });
  assert.equal(thirdLogin.statusCode, 429);
  assert.equal(thirdLogin.json().code, 'rate_limited');

  const firstOverview = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } });
  assert.equal(firstOverview.statusCode, 200);
  const secondOverview = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } });
  assert.equal(secondOverview.statusCode, 200);
  const thirdAdmin = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } });
  assert.equal(thirdAdmin.statusCode, 429);
  assert.equal(thirdAdmin.json().code, 'rate_limited');

  // Normal accounts cannot use the admin API, and their attempts count toward the admin limit.
  const normal = await registerUser(app, new VirtualAuthenticator(), 'normal');
  const normalAttempt = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: normal.cookie } });
  assert.equal(normalAttempt.statusCode, 429, 'admin attempts from the same IP stay rate-limited');
  assert.equal(owner.body.user.role, 'owner');
  await app.close();
});

test('admin re-check rejects a wrong passkey and admin routes require same-origin', async () => {
  const { app } = await createTestHub({ env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE } });
  const ownerAuth = new VirtualAuthenticator();
  const owner = await registerUser(app, ownerAuth, 'owner', { ownerSetupCode: OWNER_CODE });
  const otherAuth = new VirtualAuthenticator();
  const other = await registerUser(app, otherAuth, 'other');

  const optionsRes = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/options',
    headers: { cookie: owner.cookie },
    payload: {}
  });
  assert.equal(optionsRes.statusCode, 200);
  const wrongAssertion = otherAuth.assert(optionsRes.json().options, { credentialId: other.credentialId });
  const wrongVerify = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/verify',
    headers: { cookie: owner.cookie },
    payload: { flowId: optionsRes.json().flowId, response: wrongAssertion }
  });
  assert.equal(wrongVerify.statusCode, 400);
  assert.equal(wrongVerify.json().code, 'passkey_failed');

  const crossOrigin = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings',
    headers: { cookie: owner.cookie, origin: 'https://evil.example' },
    payload: { registrationOpen: false }
  });
  assert.equal(crossOrigin.statusCode, 403);
  assert.equal(crossOrigin.json().code, 'bad_origin');
  await app.close();
});
