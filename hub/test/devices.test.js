import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VirtualAuthenticator,
  createTestHub,
  deviceHeaders,
  generateDeviceKeys,
  pairDevice,
  registerUser,
  sleep
} from './helpers.js';

test('device pairing: start, lookup, approve, one-time token, list, heartbeat, disconnect', async () => {
  const { app, config, db } = await createTestHub();
  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const bob = await registerUser(app, new VirtualAuthenticator(), 'bob');
  const keys = generateDeviceKeys();

  const start = await app.inject({
    method: 'POST',
    url: '/api/devices/pair/start',
    payload: { deviceName: 'Alice Laptop', publicKey: keys.publicKey, folderLabel: 'Notes' }
  });
  assert.equal(start.statusCode, 200);
  const started = start.json();
  assert.match(started.userCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(started.deviceCode.length >= 32);
  assert.equal(started.verificationUrl, `${config.origin}/connect?code=${encodeURIComponent(started.userCode)}`);
  assert.ok(started.expiresAt > Date.now());

  // Before approval the connector poll only sees "pending".
  const pending = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: started.deviceCode } });
  assert.equal(pending.statusCode, 200);
  assert.deepEqual(pending.json(), { status: 'pending' });

  // Lookup requires sign-in.
  const lookupNoAuth = await app.inject({ method: 'POST', url: '/api/devices/pair/lookup', payload: { code: started.userCode } });
  assert.equal(lookupNoAuth.statusCode, 401);
  const lookup = await app.inject({ method: 'POST', url: '/api/devices/pair/lookup', headers: { cookie: alice.cookie }, payload: { code: started.userCode.toLowerCase() } });
  assert.equal(lookup.statusCode, 200);
  assert.equal(lookup.json().deviceName, 'Alice Laptop');
  assert.equal(lookup.json().folderLabel, 'Notes');
  assert.equal(lookup.json().status, 'pending');

  const badLookup = await app.inject({ method: 'POST', url: '/api/devices/pair/lookup', headers: { cookie: alice.cookie }, payload: { code: 'AAAA-BBBB' } });
  assert.equal(badLookup.statusCode, 404);

  // Approve, idempotently, then collect the token exactly once.
  const approve = await app.inject({ method: 'POST', url: '/api/devices/pair/approve', headers: { cookie: alice.cookie }, payload: { code: started.userCode } });
  assert.equal(approve.statusCode, 200);
  assert.equal(approve.json().status, 'approved');
  const approveAgain = await app.inject({ method: 'POST', url: '/api/devices/pair/approve', headers: { cookie: alice.cookie }, payload: { code: started.userCode } });
  assert.equal(approveAgain.statusCode, 200);

  const bobApprove = await app.inject({ method: 'POST', url: '/api/devices/pair/approve', headers: { cookie: bob.cookie }, payload: { code: started.userCode } });
  assert.equal(bobApprove.statusCode, 409);
  assert.equal(bobApprove.json().code, 'pairing_already_handled');

  const lookupApproved = await app.inject({ method: 'POST', url: '/api/devices/pair/lookup', headers: { cookie: alice.cookie }, payload: { code: started.userCode } });
  assert.equal(lookupApproved.json().status, 'approved');
  const lookupBob = await app.inject({ method: 'POST', url: '/api/devices/pair/lookup', headers: { cookie: bob.cookie }, payload: { code: started.userCode } });
  assert.equal(lookupBob.statusCode, 404);

  const tokenResponse = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: started.deviceCode } });
  assert.equal(tokenResponse.statusCode, 200);
  const granted = tokenResponse.json();
  assert.equal(granted.status, 'approved');
  assert.equal(granted.deviceName, 'Alice Laptop');
  assert.ok(granted.token.length >= 32);
  assert.ok(granted.deviceId);

  const secondToken = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: started.deviceCode } });
  assert.equal(secondToken.statusCode, 409);
  assert.equal(secondToken.json().code, 'pairing_consumed');

  // Token is stored hashed, never in plain text.
  const row = db.prepare('SELECT * FROM devices WHERE id = ?').get(granted.deviceId);
  assert.notEqual(row.token_hash, granted.token);
  assert.equal(JSON.stringify(row).includes(granted.token), false);
  assert.equal(row.user_id, alice.userId);

  // Device list is per account.
  const aliceDevices = await app.inject({ method: 'GET', url: '/api/devices', headers: { cookie: alice.cookie } });
  assert.equal(aliceDevices.statusCode, 200);
  assert.equal(aliceDevices.json().devices.length, 1);
  assert.equal(aliceDevices.json().devices[0].online, false);
  assert.equal(aliceDevices.json().devices[0].name, 'Alice Laptop');
  assert.equal(aliceDevices.json().devices[0].folderLabel, 'Notes');
  assert.equal('token' in aliceDevices.json().devices[0], false);
  assert.equal('publicKey' in aliceDevices.json().devices[0], false);
  const bobDevices = await app.inject({ method: 'GET', url: '/api/devices', headers: { cookie: bob.cookie } });
  assert.deepEqual(bobDevices.json().devices, []);

  // Heartbeat marks the device online and can update the folder label.
  const badHeartbeat = await app.inject({ method: 'POST', url: '/api/devices/heartbeat', headers: deviceHeaders('wrong-token'), payload: {} });
  assert.equal(badHeartbeat.statusCode, 401);
  const heartbeat = await app.inject({ method: 'POST', url: '/api/devices/heartbeat', headers: deviceHeaders(granted.token), payload: { folderLabel: 'Docs' } });
  assert.equal(heartbeat.statusCode, 200);
  const listAfter = await app.inject({ method: 'GET', url: '/api/devices', headers: { cookie: alice.cookie } });
  assert.equal(listAfter.json().devices[0].online, true);
  assert.equal(listAfter.json().devices[0].folderLabel, 'Docs');
  const badLabel = await app.inject({ method: 'POST', url: '/api/devices/heartbeat', headers: deviceHeaders(granted.token), payload: { folderLabel: 'bad\u0000label' } });
  assert.equal(badLabel.statusCode, 400);

  // Another user cannot disconnect the device; the owner can, once.
  const foreignDelete = await app.inject({ method: 'DELETE', url: `/api/devices/${granted.deviceId}`, headers: { cookie: bob.cookie } });
  assert.equal(foreignDelete.statusCode, 404);
  const deleteResponse = await app.inject({ method: 'DELETE', url: `/api/devices/${granted.deviceId}`, headers: { cookie: alice.cookie } });
  assert.equal(deleteResponse.statusCode, 200);
  const deleteAgain = await app.inject({ method: 'DELETE', url: `/api/devices/${granted.deviceId}`, headers: { cookie: alice.cookie } });
  assert.equal(deleteAgain.statusCode, 404);
  const listedAfterRevoke = await app.inject({ method: 'GET', url: '/api/devices', headers: { cookie: alice.cookie } });
  assert.deepEqual(listedAfterRevoke.json().devices, []);
  const revokedHeartbeat = await app.inject({ method: 'POST', url: '/api/devices/heartbeat', headers: deviceHeaders(granted.token), payload: {} });
  assert.equal(revokedHeartbeat.statusCode, 401);
  const revokedPoll = await app.inject({ method: 'POST', url: '/api/devices/poll', headers: deviceHeaders(granted.token), payload: {} });
  assert.equal(revokedPoll.statusCode, 401);
  assert.equal(revokedPoll.json().code, 'device_unauthenticated');

  await app.close();
});

test('pairing rejects bad device names, keys and labels; unknown or expired codes fail safely', async () => {
  const { app } = await createTestHub({ configOverrides: { pairingTtlMs: 80 } });
  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const keys = generateDeviceKeys();

  for (const payload of [
    { deviceName: '', publicKey: keys.publicKey },
    { deviceName: 'x'.repeat(61), publicKey: keys.publicKey },
    { deviceName: 'PC', publicKey: 'not-a-key' },
    { deviceName: 'PC', publicKey: Buffer.alloc(44).toString('base64url') },
    { deviceName: 'PC', publicKey: keys.publicKey, folderLabel: 'bad\u0000label' }
  ]) {
    const response = await app.inject({ method: 'POST', url: '/api/devices/pair/start', payload });
    assert.equal(response.statusCode, 400, JSON.stringify(payload));
  }

  const unknownToken = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: 'x'.repeat(43) } });
  assert.equal(unknownToken.statusCode, 404);
  assert.equal(unknownToken.json().code, 'pairing_not_found');

  const start = await app.inject({ method: 'POST', url: '/api/devices/pair/start', payload: { deviceName: 'Slow PC', publicKey: keys.publicKey } });
  const started = start.json();
  await sleep(110);
  const expiredToken = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: started.deviceCode } });
  assert.equal(expiredToken.statusCode, 410);
  assert.equal(expiredToken.json().code, 'pairing_expired');
  const expiredApprove = await app.inject({ method: 'POST', url: '/api/devices/pair/approve', headers: { cookie: alice.cookie }, payload: { code: started.userCode } });
  assert.equal(expiredApprove.statusCode, 404);
  const expiredLookup = await app.inject({ method: 'POST', url: '/api/devices/pair/lookup', headers: { cookie: alice.cookie }, payload: { code: started.userCode } });
  assert.equal(expiredLookup.statusCode, 404);

  await app.close();
});

test('pairing approval is tied to the first account that approves the code', async () => {
  const { app } = await createTestHub();
  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const bob = await registerUser(app, new VirtualAuthenticator(), 'bob');
  const keys = generateDeviceKeys();
  const start = await app.inject({ method: 'POST', url: '/api/devices/pair/start', payload: { deviceName: 'Shared PC', publicKey: keys.publicKey } });
  const started = start.json();
  const bobApprove = await app.inject({ method: 'POST', url: '/api/devices/pair/approve', headers: { cookie: bob.cookie }, payload: { code: started.userCode } });
  assert.equal(bobApprove.statusCode, 200);

  const aliceLookup = await app.inject({ method: 'POST', url: '/api/devices/pair/lookup', headers: { cookie: alice.cookie }, payload: { code: started.userCode } });
  assert.equal(aliceLookup.statusCode, 404);
  const aliceApprove = await app.inject({ method: 'POST', url: '/api/devices/pair/approve', headers: { cookie: alice.cookie }, payload: { code: started.userCode } });
  assert.equal(aliceApprove.statusCode, 409);

  const token = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: started.deviceCode } });
  assert.equal(token.statusCode, 200);
  const aliceDevices = await app.inject({ method: 'GET', url: '/api/devices', headers: { cookie: alice.cookie } });
  assert.deepEqual(aliceDevices.json().devices, []);
  const bobDevices = await app.inject({ method: 'GET', url: '/api/devices', headers: { cookie: bob.cookie } });
  assert.equal(bobDevices.json().devices.length, 1);
  await app.close();
});

test('pairing approval after the approving account was deleted does not create a device', async () => {
  const { app } = await createTestHub();
  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const keys = generateDeviceKeys();
  const paired = await pairDevice(app, { cookie: alice.cookie, keys, approve: true, collectToken: false });
  const deleted = await app.inject({ method: 'POST', url: '/api/account/delete', headers: { cookie: alice.cookie }, payload: { confirm: 'alice' } });
  assert.equal(deleted.statusCode, 200);
  const token = await app.inject({ method: 'POST', url: '/api/devices/pair/token', payload: { deviceCode: paired.start.deviceCode } });
  assert.equal(token.statusCode, 404);
  assert.equal(token.json().code, 'pairing_not_found');
  await app.close();
});
