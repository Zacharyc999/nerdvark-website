import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  approvalSigningString,
  derivePublicKey,
  generateDeviceKeys,
  signApproval,
  snippetDigest
} from '../src/signer.js';
import { isValidEd25519PublicKey, verifyApprovalSignature } from '../../hub/server/src/crypto.js';

const base = {
  requestId: 'req-123',
  deviceId: 'dev-456',
  decision: 'allow_once',
  expiresAt: 1_800_000_000_000,
  snippets: [
    { file: 'notes/a.md', text: 'The launch date is 14 March.' },
    { file: 'notes/b.txt', text: 'Budget: 12,000.' }
  ]
};

test('device keys are valid Ed25519 SPKI keys and the private key derives the same public key', () => {
  const keys = generateDeviceKeys();
  assert.equal(isValidEd25519PublicKey(keys.publicKey), true);
  assert.equal(derivePublicKey(keys.privateKeyPem), keys.publicKey);
  assert.match(keys.privateKeyPem, /BEGIN PRIVATE KEY/);
  assert.equal(isValidEd25519PublicKey(keys.privateKeyPem), false);
  assert.equal(isValidEd25519PublicKey('not a key'), false);
  assert.equal(isValidEd25519PublicKey(crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')), false);
  const other = generateDeviceKeys();
  assert.notEqual(other.publicKey, keys.publicKey);
});

test('approval signing string is canonical and commits to every snippet hash', () => {
  const keys = generateDeviceKeys();
  const signingString = approvalSigningString(base);
  assert.equal(signingString, JSON.stringify([
    base.requestId,
    base.deviceId,
    base.decision,
    base.expiresAt,
    base.snippets.map((snippet) => crypto.createHash('sha256').update(JSON.stringify([snippet.file, snippet.text])).digest('hex'))
  ]));
  assert.equal(snippetDigest(base.snippets[0]), crypto.createHash('sha256').update(JSON.stringify(['notes/a.md', 'The launch date is 14 March.'])).digest('hex'));
  assert.equal(snippetDigest({ text: 'x', file: 'a.txt' }), snippetDigest({ file: 'a.txt', text: 'x' }), 'object key order must not matter');

  const signature = signApproval({ privateKeyPem: keys.privateKeyPem, ...base });
  assert.match(signature, /^[A-Za-z0-9_-]+$/);
  assert.equal(verifyApprovalSignature({ publicKey: keys.publicKey, payload: base, signature }), true);
  // Node crypto also verifies it independently.
  const publicKey = crypto.createPublicKey({ key: Buffer.from(keys.publicKey, 'base64url'), format: 'der', type: 'spki' });
  assert.equal(crypto.verify(null, Buffer.from(signingString), publicKey, Buffer.from(signature, 'base64url')), true);
});

test('any change to request ID, device ID, decision, expiry or snippet text breaks the signature', () => {
  const keys = generateDeviceKeys();
  const signature = signApproval({ privateKeyPem: keys.privateKeyPem, ...base });
  const verify = (payload, publicKey = keys.publicKey) => verifyApprovalSignature({ publicKey, payload, signature });

  assert.equal(verify({ ...base, requestId: 'req-999' }), false);
  assert.equal(verify({ ...base, deviceId: 'dev-999' }), false);
  assert.equal(verify({ ...base, decision: 'deny', snippets: [] }), false);
  assert.equal(verify({ ...base, expiresAt: base.expiresAt + 1 }), false);
  assert.equal(verify({ ...base, snippets: [{ ...base.snippets[0], text: `${base.snippets[0].text} ` }, base.snippets[1]] }), false);
  assert.equal(verify({ ...base, snippets: [{ ...base.snippets[0], file: 'notes/other.md' }, base.snippets[1]] }), false);
  assert.equal(verify({ ...base, snippets: [base.snippets[1], base.snippets[0]] }), false, 'snippet order is signed');
  assert.equal(verify({ ...base, snippets: [base.snippets[0]] }), false);
  assert.equal(verify(base, generateDeviceKeys().publicKey), false, 'another device public key must not verify');
});

test('deny and no_matches signatures with empty snippets verify, and malformed signatures are rejected', () => {
  const keys = generateDeviceKeys();
  for (const decision of ['deny', 'no_matches']) {
    const payload = { ...base, decision, snippets: [] };
    const signature = signApproval({ privateKeyPem: keys.privateKeyPem, ...payload });
    assert.equal(verifyApprovalSignature({ publicKey: keys.publicKey, payload, signature }), true);
    assert.equal(verifyApprovalSignature({ publicKey: keys.publicKey, payload: { ...payload, decision: 'allow_once' }, signature }), false);
    assert.equal(verifyApprovalSignature({ publicKey: keys.publicKey, payload, signature: `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}` }), false);
    assert.equal(verifyApprovalSignature({ publicKey: keys.publicKey, payload, signature: 'not-base64url!' }), false);
    assert.equal(verifyApprovalSignature({ publicKey: keys.publicKey, payload, signature: '' }), false);
  }
  assert.equal(verifyApprovalSignature({ publicKey: 'bad-key', payload: base, signature: 'A'.repeat(86) }), false);
  assert.equal(verifyApprovalSignature({ publicKey: keys.publicKey, payload: { ...base, decision: 'allow_once', snippets: [{ file: 'a.txt', text: null }] }, signature: 'A'.repeat(86) }), false);
});
