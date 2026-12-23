import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHealth } from '../src/health.js';

test('checkHealth accepts an HTTP 200 JSON reply with ok true', async () => {
  let seen = null;
  const result = await checkHealth({
    url: 'http://127.0.0.1:8787/healthz',
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return { ok: true, status: 200, json: async () => ({ ok: true, time: 123, serverKeys: [] }) };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(seen.url, 'http://127.0.0.1:8787/healthz');
  assert.equal(seen.options.redirect, 'error');
  assert.equal(seen.options.method, 'GET');
  assert.equal(seen.options.headers.Accept, 'application/json');
});

test('checkHealth rejects error statuses, wrong bodies and bad JSON', async () => {
  const cases = [
    { response: { ok: false, status: 503, json: async () => ({ ok: true }) }, pattern: /HTTP 503/ },
    // An HTML 404 page (for example the main website at the Hub address) is not a Hub reply.
    { response: { ok: false, status: 404, json: async () => { throw new Error('html'); } }, pattern: /HTTP 404\..*Hub address/ },
    { response: { ok: true, status: 200, json: async () => ({ ok: false }) }, pattern: /unexpected/i },
    { response: { ok: true, status: 200, json: async () => null }, pattern: /unexpected/i },
    { response: { ok: true, status: 200, json: async () => { throw new Error('bad json'); } }, pattern: /unexpected.*Hub address/i }
  ];
  for (const item of cases) {
    const result = await checkHealth({ url: 'https://hub.example.org/healthz', fetchImpl: async () => item.response });
    assert.equal(result.ok, false);
    assert.match(result.error, item.pattern);
    assert.equal(result.status, item.response.status);
  }
});

test('checkHealth reports network failures and timeouts without throwing', async () => {
  const failed = await checkHealth({
    url: 'https://hub.example.org/healthz',
    fetchImpl: async () => { throw new TypeError('fetch failed'); }
  });
  assert.deepEqual({ ok: failed.ok, status: failed.status }, { ok: false, status: 0 });
  assert.match(failed.error, /could not reach/i);

  const timedOut = await checkHealth({
    url: 'https://hub.example.org/healthz',
    timeoutMs: 20,
    fetchImpl: async (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    })
  });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.status, 0);
  assert.match(timedOut.error, /timed out/i);

  const missing = await checkHealth({ url: '' });
  assert.equal(missing.ok, false);
  assert.match(missing.error, /No health address/);
});
