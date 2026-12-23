import test from 'node:test';
import assert from 'node:assert/strict';
import { applyHubSettingsSave, checkSettingsInput } from '../src/settings-save.js';

const TOKEN = 'eyJhIjoiZmFrZS10dW5uZWwtdG9rZW4tZm9yLXRlc3RzIn0=';
const OTHER_TOKEN = 'eyJhIjoib3RoZXItZmFrZS10dW5uZWwtdG9rZW4tZm9yLXRlc3RzIn0=';
const saved = { hubAddress: 'https://www.nerdvark.com', tunnelToken: TOKEN };

test('checkSettingsInput asks for confirmation when the Hub address changes', () => {
  assert.deepEqual(checkSettingsInput({ hubAddress: 'hub.nerdvark.com', tunnelToken: '' }, saved), {
    ok: false,
    needsConfirm: true,
    field: 'address',
    from: 'https://www.nerdvark.com',
    to: 'https://hub.nerdvark.com'
  });
  // A different path, scheme case or trailing slash on the same origin is not a change.
  assert.deepEqual(checkSettingsInput({ hubAddress: 'HTTPS://WWW.Nerdvark.com/', tunnelToken: '' }, saved), {
    ok: true,
    hubAddress: 'https://www.nerdvark.com',
    tunnelToken: TOKEN,
    addressChanged: false
  });
  // First setup never asks for confirmation.
  assert.deepEqual(checkSettingsInput({ hubAddress: 'hub.nerdvark.com', tunnelToken: TOKEN }, { hubAddress: '', tunnelToken: '' }), {
    ok: true,
    hubAddress: 'https://hub.nerdvark.com',
    tunnelToken: TOKEN,
    addressChanged: false
  });
});

test('checkSettingsInput keeps the saved token when the token box is blank and uses a new valid token when pasted', () => {
  assert.deepEqual(checkSettingsInput({ hubAddress: 'hub.nerdvark.com', tunnelToken: '', confirmAddressChange: true }, saved), {
    ok: true,
    hubAddress: 'https://hub.nerdvark.com',
    tunnelToken: TOKEN,
    addressChanged: true
  });
  assert.deepEqual(checkSettingsInput({ hubAddress: 'https://www.nerdvark.com', tunnelToken: ` ${OTHER_TOKEN} ` }, saved), {
    ok: true,
    hubAddress: 'https://www.nerdvark.com',
    tunnelToken: OTHER_TOKEN,
    addressChanged: false
  });
});

test('checkSettingsInput rejects a wrong token before any address change', () => {
  const result = checkSettingsInput({ hubAddress: 'hub.nerdvark.com', tunnelToken: 'not a token with spaces', confirmAddressChange: true }, saved);
  assert.equal(result.ok, false);
  assert.equal(result.field, 'token');
  assert.match(result.error, /token/i);
  assert.equal(result.needsConfirm, undefined);

  const missing = checkSettingsInput({ hubAddress: 'hub.nerdvark.com', tunnelToken: '' }, { hubAddress: '', tunnelToken: '' });
  assert.equal(missing.ok, false);
  assert.equal(missing.field, 'token');

  const badAddress = checkSettingsInput({ hubAddress: 'http://hub.nerdvark.com', tunnelToken: TOKEN }, saved);
  assert.equal(badAddress.ok, false);
  assert.equal(badAddress.field, 'address');
});

test('a canceled address change saves nothing, keeps the saved token and does not restart', async () => {
  let state = { hubAddress: 'https://www.nerdvark.com', tunnelToken: TOKEN, autoStart: true, siteGithubToken: '', ownerSetupCode: 'a'.repeat(48) };
  let saves = 0;
  let restarts = 0;
  const result = await applyHubSettingsSave({ hubAddress: 'hub.nerdvark.com', tunnelToken: '' }, {
    getState: () => state,
    setState: (next) => { state = next; },
    persistState: async () => { saves += 1; },
    restartServices: async () => { restarts += 1; return { ok: true }; }
  });
  assert.equal(result.ok, false);
  assert.equal(result.needsConfirm, true);
  assert.equal(result.from, 'https://www.nerdvark.com');
  assert.equal(result.to, 'https://hub.nerdvark.com');
  assert.equal(saves, 0);
  assert.equal(restarts, 0);
  assert.equal(state.hubAddress, 'https://www.nerdvark.com');
  assert.equal(state.tunnelToken, TOKEN);
});

test('a confirmed address change saves the new address with the kept token and then restarts', async () => {
  let state = { hubAddress: 'https://www.nerdvark.com', tunnelToken: TOKEN, autoStart: true, siteGithubToken: '', ownerSetupCode: '' };
  const order = [];
  const result = await applyHubSettingsSave({ hubAddress: 'hub.nerdvark.com', tunnelToken: '', confirmAddressChange: true }, {
    getState: () => state,
    setState: (next) => { state = next; },
    persistState: async (next) => {
      order.push(`save:${next.hubAddress}:${next.tunnelToken === TOKEN ? 'kept-token' : 'lost-token'}`);
    },
    restartServices: async () => {
      order.push(`restart:${state.hubAddress}`);
      return { ok: true };
    }
  });
  assert.deepEqual(result, { ok: true, origin: 'https://hub.nerdvark.com', addressChanged: true });
  assert.deepEqual(order, ['save:https://hub.nerdvark.com:kept-token', 'restart:https://hub.nerdvark.com']);
  assert.equal(state.hubAddress, 'https://hub.nerdvark.com');
  assert.equal(state.tunnelToken, TOKEN);
});

test('a failed save rolls the state back and does not restart', async () => {
  let state = { hubAddress: 'https://www.nerdvark.com', tunnelToken: TOKEN, autoStart: true, siteGithubToken: '', ownerSetupCode: '' };
  let restarts = 0;
  const result = await applyHubSettingsSave({ hubAddress: 'hub.nerdvark.com', tunnelToken: '', confirmAddressChange: true }, {
    getState: () => state,
    setState: (next) => { state = next; },
    persistState: async () => { throw new Error('disk full'); },
    restartServices: async () => { restarts += 1; return { ok: true }; }
  });
  assert.deepEqual(result, { ok: false, error: 'disk full' });
  assert.equal(restarts, 0);
  assert.equal(state.hubAddress, 'https://www.nerdvark.com');
  assert.equal(state.tunnelToken, TOKEN);
});
