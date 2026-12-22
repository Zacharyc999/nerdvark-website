import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VirtualAuthenticator,
  createTestHub,
  registerUser
} from './helpers.js';

const OWNER_CODE = 'OWNER-CODE-12345678';
const MISSES_TOKEN = 'test-misses-token-12345';
const MISSES = [
  { question: 'how do i pair my phone', count: 41, lastAskedAt: 1766400000000 },
  { question: 'can i use a local model', count: 7, lastAskedAt: 1766390000000 }
];

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' }
});

async function confirmOwner(app, auth, cookie) {
  const optionsRes = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/options',
    headers: { cookie },
    payload: { deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1' }
  });
  assert.equal(optionsRes.statusCode, 200, optionsRes.body);
  const optionsBody = optionsRes.json();
  const assertion = auth.assert(optionsBody.options);
  const verifyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/verify',
    headers: { cookie },
    payload: { flowId: optionsBody.flowId, response: assertion, deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1' }
  });
  assert.equal(verifyRes.statusCode, 200, verifyRes.body);
  return verifyRes.json();
}

const makeSiteFetch = ({ status = 200, body = null } = {}) => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({
      url: String(url),
      method: options.method || 'GET',
      authorization: options.headers && options.headers.Authorization
    });
    if (status !== 200) return json(body || { error: 'site failure' }, status);
    if ((options.method || 'GET') === 'DELETE') return json({ ok: true, deleted: 3 });
    return json({
      ok: true,
      days: 7,
      fromDay: '2026-12-16',
      toDay: '2026-12-22',
      misses: MISSES
    });
  };
  return { calls, fetchImpl };
};

test('missed questions are owner-only and the Hub reads the site list with the bearer token', async () => {
  const site = makeSiteFetch();
  const { app } = await createTestHub({
    env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE, SITE_MISSES_URL: 'https://site.test/', MISSES_ADMIN_TOKEN: MISSES_TOKEN },
    fetchImpl: site.fetchImpl
  });
  const normalAuth = new VirtualAuthenticator();
  const normal = await registerUser(app, normalAuth, 'normal');
  const ownerAuth = new VirtualAuthenticator();
  const owner = await registerUser(app, ownerAuth, 'owner', { ownerSetupCode: OWNER_CODE });

  for (const request of [{ method: 'GET', url: '/api/admin/misses' }, { method: 'DELETE', url: '/api/admin/misses', payload: {} }]) {
    const response = await app.inject({ ...request, headers: { cookie: normal.cookie } });
    assert.equal(response.statusCode, 403, `${request.method} ${request.url}`);
    assert.equal(response.json().code, 'owner_only');
  }
  assert.equal(site.calls.length, 0, 'normal accounts never reach the site endpoint');

  const listed = await app.inject({ method: 'GET', url: '/api/admin/misses', headers: { cookie: owner.cookie } });
  assert.equal(listed.statusCode, 200, listed.body);
  const data = listed.json();
  assert.equal(data.connected, true);
  assert.equal(data.days, 7);
  assert.deepEqual(data.misses, MISSES);
  assert.equal(site.calls.length, 1);
  assert.equal(site.calls[0].url, 'https://site.test/api/admin/misses');
  assert.equal(site.calls[0].method, 'GET');
  assert.equal(site.calls[0].authorization, `Bearer ${MISSES_TOKEN}`);

  const page = await app.inject({ method: 'GET', url: '/admin', headers: { cookie: owner.cookie } });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /id="misses-card"/);
  assert.match(page.body, /Missed questions — last 7 days/);
  assert.match(page.body, /id="misses-list"/);
  assert.match(page.body, /id="clear-misses"/);
  const adminJs = await app.inject({ method: 'GET', url: '/admin.js' });
  assert.match(adminJs.body, /\/api\/admin\/misses/);
  assert.match(adminJs.body, /admin\.misses_cleared/);
  await app.close();
});

test('clearing misses requires a fresh passkey re-check and writes an admin action', async () => {
  const site = makeSiteFetch();
  const { app } = await createTestHub({
    env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE, SITE_MISSES_URL: 'https://site.test', MISSES_ADMIN_TOKEN: MISSES_TOKEN },
    fetchImpl: site.fetchImpl
  });
  const auth = new VirtualAuthenticator();
  const owner = await registerUser(app, auth, 'owner', { ownerSetupCode: OWNER_CODE, deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1' });

  const locked = await app.inject({
    method: 'DELETE',
    url: '/api/admin/misses',
    headers: { cookie: owner.cookie },
    payload: { deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1' }
  });
  assert.equal(locked.statusCode, 403);
  assert.equal(locked.json().code, 'recheck_required');
  assert.equal(site.calls.length, 0, 'no site delete without a passkey check');

  await confirmOwner(app, auth, owner.cookie);
  const cleared = await app.inject({
    method: 'DELETE',
    url: '/api/admin/misses',
    headers: { cookie: owner.cookie },
    payload: { deviceLabel: 'Owner Laptop', deviceKey: 'owner-device-key-1' }
  });
  assert.equal(cleared.statusCode, 200, cleared.body);
  assert.deepEqual(cleared.json(), { ok: true, deleted: 3 });
  assert.equal(site.calls.length, 1);
  assert.equal(site.calls[0].url, 'https://site.test/api/admin/misses');
  assert.equal(site.calls[0].method, 'DELETE');
  assert.equal(site.calls[0].authorization, `Bearer ${MISSES_TOKEN}`);

  const overview = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: owner.cookie } });
  assert.equal(overview.statusCode, 200);
  const action = overview.json().adminActions.find((entry) => entry.action === 'admin.misses_cleared');
  assert.ok(action, 'clear is recorded in the admin action log');
  assert.equal(action.meta.deleted, 3);
  await app.close();
});

test('Hub shows Not connected when the site misses settings are missing', async () => {
  const { app } = await createTestHub({ env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE } });
  const auth = new VirtualAuthenticator();
  const owner = await registerUser(app, auth, 'owner', { ownerSetupCode: OWNER_CODE });
  const listed = await app.inject({ method: 'GET', url: '/api/admin/misses', headers: { cookie: owner.cookie } });
  assert.equal(listed.statusCode, 200, listed.body);
  assert.equal(listed.json().connected, false);
  assert.deepEqual(listed.json().misses, []);
  assert.match(listed.json().message, /SITE_MISSES_URL/);
  assert.match(listed.json().message, /MISSES_ADMIN_TOKEN/);

  await confirmOwner(app, auth, owner.cookie);
  const cleared = await app.inject({ method: 'DELETE', url: '/api/admin/misses', headers: { cookie: owner.cookie }, payload: {} });
  assert.equal(cleared.statusCode, 503);
  assert.equal(cleared.json().code, 'misses_not_connected');
  await app.close();
});

test('Hub maps a rejected site token and an unreachable site to plain errors', async () => {
  const rejected = makeSiteFetch({ status: 401, body: { error: 'Not allowed to read missed questions.' } });
  const first = await createTestHub({
    env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE, SITE_MISSES_URL: 'https://site.test', MISSES_ADMIN_TOKEN: MISSES_TOKEN },
    fetchImpl: rejected.fetchImpl
  });
  const auth = new VirtualAuthenticator();
  const owner = await registerUser(first.app, auth, 'owner', { ownerSetupCode: OWNER_CODE });
  const response = await first.app.inject({ method: 'GET', url: '/api/admin/misses', headers: { cookie: owner.cookie } });
  assert.equal(response.statusCode, 502);
  assert.equal(response.json().code, 'misses_auth_failed');
  await first.app.close();

  const second = await createTestHub({
    env: { NERDVARK_OWNER_SETUP_CODE: OWNER_CODE, SITE_MISSES_URL: 'https://site.test', MISSES_ADMIN_TOKEN: MISSES_TOKEN },
    fetchImpl: async () => { throw new TypeError('fetch failed'); }
  });
  const authTwo = new VirtualAuthenticator();
  const ownerTwo = await registerUser(second.app, authTwo, 'owner', { ownerSetupCode: OWNER_CODE });
  const down = await second.app.inject({ method: 'GET', url: '/api/admin/misses', headers: { cookie: ownerTwo.cookie } });
  assert.equal(down.statusCode, 502);
  assert.equal(down.json().code, 'site_misses_unreachable');
  assert.match(down.json().error, /SITE_MISSES_URL/);
  await second.app.close();
});
