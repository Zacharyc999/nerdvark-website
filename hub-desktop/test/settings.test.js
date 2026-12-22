import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHubAddress, validateSiteGithubToken, validateTunnelToken } from '../src/settings.js';

test('normalizeHubAddress accepts the documented example and keeps the domain a setting', () => {
  assert.deepEqual(normalizeHubAddress('hub.nerdvark.com'), {
    ok: true,
    origin: 'https://hub.nerdvark.com',
    hostname: 'hub.nerdvark.com'
  });
  assert.deepEqual(normalizeHubAddress('  HTTPS://Hub.Nerdvark.com/  '), {
    ok: true,
    origin: 'https://hub.nerdvark.com',
    hostname: 'hub.nerdvark.com'
  });
  assert.deepEqual(normalizeHubAddress('https://hub.example.org'), {
    ok: true,
    origin: 'https://hub.example.org',
    hostname: 'hub.example.org'
  });
  assert.equal(normalizeHubAddress('hub.example.org').origin, 'https://hub.example.org');
});

test('normalizeHubAddress rejects unsafe or malformed addresses', () => {
  const bad = [
    '',
    '   ',
    'http://hub.nerdvark.com',
    'https://hub.nerdvark.com:8443',
    'https://hub.nerdvark.com/admin',
    'https://hub.nerdvark.com/?x=1',
    'https://hub.nerdvark.com/#top',
    'https://user:pass@hub.nerdvark.com',
    'https://127.0.0.1',
    'https://[::1]',
    'localhost',
    'https://localhost:8787',
    'hub',
    'not a domain',
    'https://-bad.example.com',
    'https://bad-.example.com',
    'ftp://hub.nerdvark.com',
    'https://hub.nerdvark.com:',
    'https://hub..nerdvark.com'
  ];
  for (const input of bad) {
    const result = normalizeHubAddress(input);
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(input)}`);
    assert.equal(typeof result.error, 'string');
    assert.ok(result.error.length > 0);
  }
  assert.match(normalizeHubAddress('').error, /hub\.nerdvark\.com/);
});

test('validateTunnelToken accepts Cloudflare-like tokens and rejects junk', () => {
  const token = 'eyJhIjoiYWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoiLCJ0IjoiMTIzNDU2Nzg5MCIsInMiOiJzZWNyZXQifQ==';
  assert.deepEqual(validateTunnelToken(`  ${token}  `), { ok: true, token });
  assert.equal(validateTunnelToken('A'.repeat(200)).ok, true);
  for (const input of ['', 'short', 'has spaces in it and is long enough to pass length', 'bad$chars$'.repeat(4), 'a'.repeat(8193)]) {
    const result = validateTunnelToken(input);
    assert.equal(result.ok, false, `expected rejection for length ${input.length}`);
    assert.match(result.error, /token/i);
  }
});

test('validateSiteGithubToken accepts fine-grained and classic GitHub tokens and rejects junk', () => {
  const fineGrained = `github_pat_${'A1b2_'.repeat(10)}`;
  const classic = `ghp_${'a1B2'.repeat(10)}`;
  assert.deepEqual(validateSiteGithubToken(`  ${fineGrained}  `), { ok: true, token: fineGrained });
  assert.deepEqual(validateSiteGithubToken(classic), { ok: true, token: classic });
  for (const input of ['', 'short', 'ghp_short', `github_pat_${'a'.repeat(9)}`, 'github_pat_has space and is long enough', `github_pat_${'a'.repeat(513)}`, 'not-a-token-but-long-enough-to-fail']) {
    const result = validateSiteGithubToken(input);
    assert.equal(result.ok, false, `expected rejection for length ${String(input).length}`);
    assert.match(result.error, /GitHub|token/i);
  }
});
