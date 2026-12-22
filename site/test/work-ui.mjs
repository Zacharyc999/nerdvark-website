// Browser check for the "Show its work" panel, running total, reload persistence,
// New chat reset, answer handoff pre-fill and the dated price display.
// Serves the real site files and mocks only /api responses.
// Run: npm run test:work  (needs Chromium; same setup as test:ui)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8'
};
const AI_REPLY = 'Priced reply for zorblax migration.';
const UNKNOWN_REPLY = 'Unknown cost reply for zorblax.';

function startStaticServer(rootDir) {
  const server = http.createServer((request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        response.writeHead(400, { 'Content-Type': 'text/plain' });
        response.end('Bad request');
        return;
      }
      if (pathname === '/') pathname = '/index.html';
      const filePath = path.resolve(rootDir, `.${pathname}`);
      if (!filePath.startsWith(rootDir + path.sep)) {
        response.writeHead(403);
        response.end('Forbidden');
        return;
      }
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        stat = null;
      }
      if (!stat || !stat.isFile()) {
        response.writeHead(404, { 'Content-Type': 'text/plain' });
        response.end('Not found');
        return;
      }
      const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      response.end(fs.readFileSync(filePath));
    } catch {
      response.writeHead(500);
      response.end('Server error');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

async function eventually(check, label, timeoutMs = 6000) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const result = await check();
      if (result !== false) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

const expectText = (locator, expected, label) => eventually(async () => {
  const text = (await locator.textContent()) || '';
  assert.ok(text.includes(expected), `${label}: expected ${JSON.stringify(expected)} in ${JSON.stringify(text)}`);
}, label);

const server = await startStaticServer(ROOT);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
const apiRequests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
await context.route('**/*', async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== new URL(server.url).origin) {
    await route.abort();
    return;
  }
  if (!url.pathname.startsWith('/api/')) {
    await route.continue();
    return;
  }
  const body = request.postData() ? JSON.parse(request.postData()) : null;
  apiRequests.push({ method: request.method(), path: url.pathname, body });
  const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(data) });
  if (url.pathname === '/api/health') {
    await fulfill({ ok: true, chat: true, serverKeys: ['freebuff'] });
    return;
  }
  if (url.pathname === '/api/misses') {
    await fulfill({ ok: true, logged: true });
    return;
  }
  if (url.pathname === '/api/chat') {
    const last = body && Array.isArray(body.messages) ? body.messages[body.messages.length - 1].content : '';
    if (last.includes('unknown price')) {
      await fulfill({
        reply: UNKNOWN_REPLY,
        sources: [],
        researched: false,
        provider: 'openai',
        model: 'gpt-6.1-terra',
        usage: { inputTokens: 100, outputTokens: 50 },
        costUsd: null,
        costSource: null,
        pricingCheckedOn: null
      });
    } else {
      await fulfill({
        reply: AI_REPLY,
        sources: [{ title: 'Example source', url: 'https://example.com/source' }],
        researched: true,
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        usage: { inputTokens: 1000, outputTokens: 500 },
        costUsd: 0.0028,
        costSource: 'list-price',
        pricingCheckedOn: '2026-12-22'
      });
    }
    return;
  }
  await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"unexpected"}' });
});

try {
  await page.goto(`${server.url}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.chat-launcher').click();
  await page.locator('#chat-dialog').waitFor({ state: 'visible' });
  await expectText(page.locator('#chat-work-total'), 'Free answers saved you 0 AI calls so far.', 'initial running total');

  // Free answer with a linked guided flow: counted as saved AI calls, $0, no API call.
  await page.locator('#chat-input').fill('Where can I get a free Gemini key?');
  await page.locator('#chat-send').click();
  const freeArticle = page.locator('.chat-msg.is-free').last();
  await expectText(freeArticle, 'Open Google AI Studio at aistudio.google.com/app/apikey', 'free answer');
  await freeArticle.locator('.chat-work summary').click();
  await expectText(freeArticle.locator('.chat-work'), 'Built-in free answer', 'free work provider');
  await expectText(freeArticle.locator('.chat-work'), '0 tokens', 'free work tokens');
  await expectText(freeArticle.locator('.chat-work'), '$0.00', 'free work cost');
  await expectText(page.locator('#chat-work-total'), 'Free answers saved you 1 AI call so far.', 'total after free answer');
  assert.equal(apiRequests.some((entry) => entry.path === '/api/chat'), false, 'free answer must not call the chat API');
  assert.equal(apiRequests.some((entry) => entry.path === '/api/misses'), false, 'matched free answer must not be logged as a miss');

  // Guided flow: counted too.
  await freeArticle.locator('[data-flow-open]').click();
  const flowArticle = page.locator('.chat-msg.is-flow').last();
  await flowArticle.locator('.chat-work summary').click();
  await expectText(flowArticle.locator('.chat-work'), 'Built-in guided steps', 'flow work provider');
  await expectText(page.locator('#chat-work-total'), 'Free answers saved you 2 AI calls so far.', 'total after guided steps');

  // Priced live answer: provider, model, sources, tokens, cost with price date.
  await page.locator('#chat-input').fill('Tell me about zorblax migration routes in 2031.');
  await page.locator('#chat-send').click();
  await expectText(page.locator('#chat-log'), AI_REPLY, 'AI answer');
  const aiArticle = page.locator('.chat-msg.is-assistant:not(.is-free):not(.is-flow)').last();
  await aiArticle.locator('.chat-work summary').click();
  await expectText(aiArticle.locator('.chat-work'), 'Gemini (gemini-3.5-flash-lite)', 'AI work provider');
  await expectText(aiArticle.locator('.chat-work'), 'Example source', 'AI work source');
  await expectText(aiArticle.locator('.chat-work'), '1000 in / 500 out (1500 total)', 'AI work tokens');
  await expectText(aiArticle.locator('.chat-work'), '$0.0028', 'AI work cost');
  await expectText(aiArticle.locator('.chat-work'), 'list price checked 2026-12-22', 'AI work price date');
  await expectText(page.locator('#chat-work-total'), 'Estimated AI cost: $0.0028.', 'running cost total');
  await eventually(() => {
    const miss = apiRequests.find((entry) => entry.path === '/api/misses' && entry.body && entry.body.question.includes('zorblax migration'));
    assert.ok(miss, 'unmatched question is logged anonymously');
    assert.deepEqual(Object.keys(miss.body), ['question'], 'miss body carries only the question');
  }, 'miss logged for unmatched question');
  assert.ok((await page.locator('#chat-privacy-note').textContent()).includes('no name, account or IP address'), 'privacy note shown');

  // Missing/stale price: "Cost unknown", not a stale number.
  await page.locator('#chat-input').fill('Tell me about unknown price for zorblax.');
  await page.locator('#chat-send').click();
  await expectText(page.locator('#chat-log'), UNKNOWN_REPLY, 'unknown-cost answer');
  const unknownArticle = page.locator('.chat-msg.is-assistant:not(.is-free):not(.is-flow)').last();
  await unknownArticle.locator('.chat-work summary').click();
  await expectText(unknownArticle.locator('.chat-work'), 'Cost unknown', 'unknown cost label');
  await expectText(unknownArticle.locator('.chat-work'), 'price is missing or the price list is over 90 days old', 'unknown cost explanation');
  await expectText(page.locator('#chat-work-total'), '1 cost is unknown.', 'unknown cost total');

  const stored = await page.evaluate(() => window.localStorage.getItem('nerdvark.work.v1'));
  assert.ok(stored, 'work totals are stored locally');
  assert.equal(stored.includes(AI_REPLY), false, 'answer text is not saved in the work store');
  assert.equal(stored.includes('zorblax'), false, 'question text is not saved in the work store');

  // Reload: running total survives; pre-filled Ask handoff opens the chat without sending.
  await page.goto(`${server.url}/?ask=${encodeURIComponent('How do I pair my phone?')}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-dialog').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#chat-input').inputValue(), 'How do I pair my phone?', 'handoff pre-fills the question');
  assert.equal(new URL(page.url()).searchParams.has('ask'), false, 'ask query is cleared after handoff');
  await expectText(page.locator('#chat-work-total'), 'Free answers saved you 2 AI calls so far.', 'total after reload');
  await expectText(page.locator('#chat-work-total'), 'Estimated AI cost: $0.0028.', 'cost total after reload');
  await expectText(page.locator('#chat-work-total'), '1 cost is unknown.', 'unknown count after reload');
  assert.equal(await page.locator('#chat-log .chat-msg.is-user').count(), 0, 'handoff must not send automatically');

  // New chat resets the running total.
  await page.locator('#new-chat').click();
  await expectText(page.locator('#chat-work-total'), 'Free answers saved you 0 AI calls so far.', 'total after new chat');
  await expectText(page.locator('#chat-work-total'), 'Estimated AI cost: $0.00.', 'cost after new chat');

  assert.deepEqual(errors, [], `browser errors: ${errors.join(' | ')}`);
  console.log('work-ui checks passed: panel, free/flow counting, priced and unknown costs, reload persistence, handoff pre-fill, New chat reset.');
} finally {
  await browser.close();
  await server.close();
}
