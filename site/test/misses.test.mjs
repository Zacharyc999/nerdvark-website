// Anonymous missed-question logging: privacy, 120-char cap, dedupe, 7-day totals,
// admin token checks, clear, and missing-D1 fail-soft behavior.
// Run: npm run test:worker (uses Node's built-in sqlite as a small D1 stand-in)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerSource = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8');
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`);
const migration = fs.readFileSync(path.join(ROOT, 'migrations/0001_missed_questions.sql'), 'utf8');
const TOKEN = 'test-misses-token-12345';

const makeD1 = () => {
  const db = new DatabaseSync(':memory:');
  db.exec(migration);
  return {
    db,
    prepare(sql) {
      const statement = db.prepare(sql);
      const bound = (...args) => ({
        async run() {
          if (/^\s*(INSERT|DELETE|UPDATE)/i.test(sql)) {
            const info = statement.run(...args);
            return { success: true, meta: { changes: Number(info.changes) || 0 } };
          }
          statement.run(...args);
          return { success: true, meta: { changes: 0 } };
        },
        async all() {
          return { results: statement.all(...args) };
        }
      });
      return { bind: bound, run: () => bound().run(), all: () => bound().all() };
    }
  };
};

let ipCounter = 0;
const nextIp = () => `203.0.113.${(ipCounter += 1)}`;

const call = async (env, pathname, { method = 'GET', body, token, ip = nextIp(), headers = {} } = {}) => {
  const requestHeaders = { 'CF-Connecting-IP': ip, ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  const response = await worker.fetch(new Request(`https://nerdvark.test${pathname}`, {
    method,
    headers: requestHeaders,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  }), env);
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
};

const withFakeDate = (iso) => {
  const RealDate = Date;
  const fixed = Date.parse(iso);
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(fixed);
    }
    static now() {
      return fixed;
    }
  }
  globalThis.Date = FakeDate;
  return () => { globalThis.Date = RealDate; };
};

test('missed questions are normalized, capped at 120 characters, stripped of private data and counted', async () => {
  const d1 = makeD1();
  const env = { MISSES_DB: d1, MISSES_ADMIN_TOKEN: TOKEN };
  const ip = '198.51.100.55';
  const secret = 'AIzaSyTestGeminiKey1234567890abcdefgh';
  const first = await call(env, '/api/misses', {
    method: 'POST',
    ip,
    body: { question: '  How do I PAIR my phone?  ' }
  });
  assert.equal(first.response.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.logged, true);
  await call(env, '/api/misses', { method: 'POST', ip, body: { question: 'how do i pair my phone?' } });
  await call(env, '/api/misses', { method: 'POST', ip: nextIp(), body: { question: 'HOW   do i pair my phone?' } });

  const rows = d1.db.prepare('SELECT * FROM missed_questions').all();
  assert.equal(rows.length, 1, 'same question deduped into one row');
  assert.equal(rows[0].day.length, 10);
  assert.equal(rows[0].count, 3);
  assert.equal(rows[0].question, 'how do i pair my phone?');

  const columns = d1.db.prepare('PRAGMA table_info(missed_questions)').all().map((row) => row.name);
  for (const forbidden of ['ip', 'name', 'username', 'email', 'account', 'key']) {
    assert.equal(columns.some((name) => name.toLowerCase().includes(forbidden)), false, `no ${forbidden} column is stored`);
  }
  const rawDump = JSON.stringify(rows);
  assert.equal(rawDump.includes(ip), false, 'client IP is not stored');
  assert.equal(rawDump.includes('203.0.113.'), false, 'other request IPs are not stored');

  const messy = `Email sam@example.com about my key ${secret}, password=hunter2 at https://example.com/private or see www.example.org/x`;
  const cleaned = await call(env, '/api/misses', { method: 'POST', body: { question: messy } });
  assert.equal(cleaned.response.status, 200);
  const stored = d1.db.prepare('SELECT question FROM missed_questions ORDER BY last_asked_at DESC LIMIT 1').get().question;
  for (const sensitive of ['sam@example.com', secret, 'hunter2', 'https://example.com', 'www.example.org']) {
    assert.equal(stored.includes(sensitive.toLowerCase()), false, `stripped ${sensitive}`);
  }
  assert.ok(stored.length <= 120);

  const long = await call(env, '/api/misses', { method: 'POST', body: { question: `why ${'x'.repeat(400)}` } });
  assert.equal(long.response.status, 200);
  const longStored = d1.db.prepare('SELECT question FROM missed_questions ORDER BY last_asked_at DESC LIMIT 1').get().question;
  assert.ok(longStored.length <= 120, 'stored question is capped at 120 characters');
  assert.equal(longStored.length, 120);

  for (const bad of [{ question: '   ' }, { question: 'hi' }, { question: 'https://example.com/only-a-url' }, {}]) {
    const rejected = await call(env, '/api/misses', { method: 'POST', body: bad, ip: nextIp() });
    assert.equal(rejected.response.status, 400, `rejected ${JSON.stringify(bad)}`);
  }
});

test('rate limit protects the public miss endpoint without storing IPs', async () => {
  const d1 = makeD1();
  const env = { MISSES_DB: d1, MISSES_ADMIN_TOKEN: TOKEN };
  const ip = '198.51.100.77';
  for (let index = 0; index < 20; index += 1) {
    const result = await call(env, '/api/misses', { method: 'POST', ip, body: { question: `unmatched question number ${index}` } });
    assert.equal(result.response.status, 200);
  }
  const limited = await call(env, '/api/misses', { method: 'POST', ip, body: { question: 'one too many questions' } });
  assert.equal(limited.response.status, 429);
  assert.ok(Number(limited.response.headers.get('Retry-After')) > 0);
  const rawDump = JSON.stringify(d1.db.prepare('SELECT * FROM missed_questions').all());
  assert.equal(rawDump.includes(ip), false, 'rate-limit IP never reaches storage');
});

test('admin list shows top misses over the last 7 UTC days and requires the bearer token', async () => {
  const d1 = makeD1();
  const env = { MISSES_DB: d1, MISSES_ADMIN_TOKEN: TOKEN };
  const restoreOld = withFakeDate('2026-12-15T10:00:00Z');
  await call(env, '/api/misses', { method: 'POST', body: { question: 'old question outside the window' } });
  await call(env, '/api/misses', { method: 'POST', body: { question: 'how do i pair my phone' } });
  await call(env, '/api/misses', { method: 'POST', body: { question: 'how do i pair my phone' } });
  restoreOld();
  const restoreMid = withFakeDate('2026-12-18T10:00:00Z');
  await call(env, '/api/misses', { method: 'POST', body: { question: 'how do i pair my phone' } });
  await call(env, '/api/misses', { method: 'POST', body: { question: 'how do i pair my phone' } });
  await call(env, '/api/misses', { method: 'POST', body: { question: 'can i use a local model' } });
  restoreMid();
  const restoreNow = withFakeDate('2026-12-22T10:00:00Z');
  try {
    await call(env, '/api/misses', { method: 'POST', body: { question: 'how do i pair my phone' } });
    await call(env, '/api/misses', { method: 'POST', body: { question: 'can i use a local model' } });

    const noToken = await call(env, '/api/admin/misses');
    assert.equal(noToken.response.status, 401);
    const wrong = await call(env, '/api/admin/misses', { token: 'wrong-token-123456' });
    assert.equal(wrong.response.status, 401);
    const shortConfig = await call({ MISSES_DB: d1, MISSES_ADMIN_TOKEN: 'short' }, '/api/admin/misses', { token: 'short' });
    assert.equal(shortConfig.response.status, 503, 'short server token is refused');

    const listed = await call(env, '/api/admin/misses', { token: TOKEN });
    assert.equal(listed.response.status, 200, JSON.stringify(listed.data));
    assert.equal(listed.data.days, 7);
    assert.equal(listed.data.fromDay, '2026-12-16');
    assert.equal(listed.data.toDay, '2026-12-22');
    assert.equal(listed.data.misses[0].question, 'how do i pair my phone');
    assert.equal(listed.data.misses[0].count, 3, 'two from Dec 18 and one from Dec 22; Dec 15 is outside the 7-day window');
    assert.equal(listed.data.misses[1].question, 'can i use a local model');
    assert.equal(listed.data.misses[1].count, 2);
    assert.equal(listed.data.misses.some((miss) => miss.question.includes('old question')), false);
    assert.equal(listed.data.misses[0].lastAskedAt, Date.parse('2026-12-22T10:00:00Z'));
    const dump = JSON.stringify(listed.data);
    assert.equal(dump.includes('203.0.113.'), false);
  } finally {
    restoreNow();
  }
});

test('clear deletes misses and requires the bearer token', async () => {
  const d1 = makeD1();
  const env = { MISSES_DB: d1, MISSES_ADMIN_TOKEN: TOKEN };
  for (let index = 0; index < 3; index += 1) {
    await call(env, '/api/misses', { method: 'POST', body: { question: `question to clear ${index}` } });
  }
  const denied = await call(env, '/api/admin/misses', { method: 'DELETE' });
  assert.equal(denied.response.status, 401);
  assert.equal(d1.db.prepare('SELECT COUNT(*) AS count FROM missed_questions').get().count, 3, 'denied clear keeps rows');
  const cleared = await call(env, '/api/admin/misses', { method: 'DELETE', token: TOKEN });
  assert.equal(cleared.response.status, 200, JSON.stringify(cleared.data));
  assert.equal(cleared.data.deleted, 3);
  assert.equal(d1.db.prepare('SELECT COUNT(*) AS count FROM missed_questions').get().count, 0);
});

test('the site still works when MISSES_DB or the admin token is missing', async () => {
  const noBinding = await call({}, '/api/misses', { method: 'POST', body: { question: 'how do i pair my phone' } });
  assert.equal(noBinding.response.status, 200);
  assert.equal(noBinding.data.ok, true);
  assert.equal(noBinding.data.logged, false);
  assert.equal(noBinding.data.reason, 'storage_unavailable');

  const health = await call({}, '/api/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.data.ok, true);

  const d1 = makeD1();
  const noToken = await call({ MISSES_DB: d1 }, '/api/admin/misses', { token: 'anything-123456' });
  assert.equal(noToken.response.status, 503);
  const noDb = await call({ MISSES_ADMIN_TOKEN: TOKEN }, '/api/admin/misses', { token: TOKEN });
  assert.equal(noDb.response.status, 503);
  assert.match(noDb.data.error, /MISSES_DB/);
});
