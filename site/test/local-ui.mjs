// Browser check for opt-in local models (Ollama / LM Studio on 127.0.0.1):
// no localhost calls before pressing Find local models, fixed endpoints only,
// local answer + $0 work panel, live questions skip local, no calls on reload,
// and a plain message plus fallback when the browser blocks the local request.
// Run: node site/test/local-ui.mjs (needs Chromium; same setup as test:ui)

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
const LOCAL_REPLY = 'Local reply from Ollama about zorblax.';
const FALLBACK_REPLY = 'Server AI fallback reply.';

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
const siteOrigin = new URL(server.url).origin;
const browser = await chromium.launch({ headless: true });

const wireRoutes = async (context, state) => {
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': '*'
    };
    if (url.origin === siteOrigin) {
      if (!url.pathname.startsWith('/api/')) {
        await route.continue();
        return;
      }
      const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(data) });
      if (url.pathname === '/api/health') {
        await fulfill({ ok: true, chat: true, serverKeys: ['freebuff'] });
        return;
      }
      if (url.pathname === '/api/misses') {
        await fulfill({ ok: true, logged: false });
        return;
      }
      if (url.pathname === '/api/chat') {
        state.apiChats.push(JSON.parse(request.postData() || '{}'));
        await fulfill({ reply: FALLBACK_REPLY, sources: [], researched: false, provider: 'freebuff', model: 'free-model', usage: { inputTokens: 5, outputTokens: 5 }, costUsd: null });
        return;
      }
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"unexpected"}' });
      return;
    }
    const isLocal = url.origin === 'http://127.0.0.1:11434' || url.origin === 'http://127.0.0.1:1234';
    if (!isLocal) {
      await route.abort();
      return;
    }
    state.localRequests.push({ method: request.method(), url: request.url(), body: request.postData() ? JSON.parse(request.postData()) : null });
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    const json = (data, status = 200) => route.fulfill({ status, headers: { ...corsHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (state.blockProbes) {
      await route.abort('failed');
      return;
    }
    if (url.origin === 'http://127.0.0.1:11434' && url.pathname === '/api/tags' && request.method() === 'GET') {
      await json({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] });
      return;
    }
    if (url.origin === 'http://127.0.0.1:1234' && url.pathname === '/v1/models' && request.method() === 'GET') {
      await json({ data: [] });
      return;
    }
    if (url.pathname === '/v1/chat/completions' && request.method() === 'POST') {
      if (state.blockChat) {
        await route.abort('blockedbyclient');
        return;
      }
      const body = JSON.parse(request.postData() || '{}');
      await json({
        model: body.model || 'llama3.2:latest',
        choices: [{ message: { role: 'assistant', content: LOCAL_REPLY } }],
        usage: { prompt_tokens: 20, completion_tokens: 10 }
      });
      return;
    }
    await json({ error: 'unexpected local request' }, 404);
  });
};

try {
  const state = { localRequests: [], apiChats: [], blockProbes: false, blockChat: false };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await wireRoutes(context, state);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // The expected blocked-local-request test logs ERR_BLOCKED_BY_CLIENT for the local fetch.
    if (message.type() === 'error' && !message.text().includes('ERR_BLOCKED_BY_CLIENT')) errors.push(message.text());
  });

  await page.goto(`${server.url}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.chat-launcher').click();
  await page.locator('#chat-dialog').waitFor({ state: 'visible' });
  await page.locator('#chat-keys-toggle').click();
  await page.locator('#chat-local-find').waitFor({ state: 'visible' });
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(state.localRequests.length, 0, 'no localhost request on page load or when opening Settings');
  assert.equal(await page.locator('#chat-local-enabled').isDisabled(), true, 'local model cannot be enabled before a model is found');

  await page.locator('#chat-local-find').click();
  await expectText(page.locator('#chat-local-status'), 'Found 2 local models in Ollama', 'local model detection status');
  const probeUrls = [...new Set(state.localRequests.map((entry) => entry.url))].sort();
  assert.deepEqual(probeUrls, ['http://127.0.0.1:11434/api/tags', 'http://127.0.0.1:1234/v1/models'], 'only the two fixed localhost endpoints are checked');
  assert.equal(await page.locator('#chat-local-model').inputValue(), 'ollama|llama3.2:latest', 'default model chosen');
  assert.equal(await page.locator('#chat-local-enabled').isDisabled(), false);
  await page.locator('#chat-local-enabled').check();
  await expectText(page.locator('#chat-local-status'), 'Local model is on: Ollama', 'local enabled status');
  const savedConfig = JSON.parse(await page.evaluate(() => window.localStorage.getItem('nerdvark.local-model.v1')));
  assert.deepEqual(savedConfig, { enabled: true, provider: 'ollama', model: 'llama3.2:latest' });

  await page.locator('#chat-keys-done').click();
  await page.locator('#chat-input').fill('Tell me about zorblax migration routes in 2031.');
  await page.locator('#chat-send').click();
  await expectText(page.locator('#chat-log'), LOCAL_REPLY, 'local model answer');
  assert.equal(state.apiChats.length, 0, 'local answer does not call the site chat API');
  const localPosts = state.localRequests.filter((entry) => entry.method === 'POST');
  assert.equal(localPosts.length, 1);
  assert.equal(localPosts[0].url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(localPosts[0].body.model, 'llama3.2:latest');
  assert.equal(localPosts[0].body.stream, false);
  assert.equal(localPosts[0].body.messages.some((message) => message.role === 'user' && message.content.includes('zorblax migration')), true, 'question sent to the local model');
  const localArticle = page.locator('.chat-msg.is-assistant').last();
  await expectText(localArticle, 'Local model', 'local tag');
  await expectText(localArticle, 'Answered by Ollama (local) (llama3.2:latest) · local, $0.00', 'local answer meta');
  await localArticle.locator('.chat-work summary').click();
  await expectText(localArticle.locator('.chat-work'), 'Ollama (local)', 'local work provider');
  await expectText(localArticle.locator('.chat-work'), '$0.00', 'local work cost');
  await expectText(localArticle.locator('.chat-work'), '20 in / 10 out (30 total)', 'local work tokens');
  await expectText(page.locator('#chat-work-total'), 'Local model calls: 1 ($0.00).', 'local call counted');
  await expectText(page.locator('#chat-work-total'), 'Free answers saved you 0 AI calls so far.', 'local answer does not count as saved call');

  // Live-fact question skips the local model and goes to the site API.
  await page.locator('#chat-input').fill('What is the latest news about zorblax today?');
  await page.locator('#chat-send').click();
  await expectText(page.locator('#chat-log'), FALLBACK_REPLY, 'live question answer');
  assert.equal(state.apiChats.length, 1, 'live question uses the site chat API');
  assert.equal(state.localRequests.filter((entry) => entry.method === 'POST').length, 1, 'live question does not call the local model');

  // Reload with local model enabled: still no localhost call until a question is sent.
  const localCountBeforeReload = state.localRequests.length;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.chat-launcher').click();
  await page.locator('#chat-dialog').waitFor({ state: 'visible' });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(state.localRequests.length, localCountBeforeReload, 'saved opt-in makes no localhost call on page load');
  await page.locator('#chat-keys-toggle').click();
  assert.equal(await page.locator('#chat-local-enabled').isChecked(), true, 'saved local opt-in is restored');
  await expectText(page.locator('#chat-local-status'), 'Local model is on: Ollama', 'saved local status');
  await page.locator('#chat-keys-done').click();

  // Browser blocks the local request: plain message plus fallback to the site API.
  state.blockChat = true;
  await page.locator('#chat-input').fill('Tell me about zorblax history.');
  await page.locator('#chat-send').click();
  await eventually(() => state.apiChats.length === 2, 'fallback chat request');
  await expectText(page.locator('#chat-note'), 'browser blocked the local model request', 'plain browser-blocked message');
  await expectText(page.locator('#chat-note'), 'Falling back to the next provider.', 'fallback message');
  await expectText(page.locator('#chat-log'), FALLBACK_REPLY, 'fallback AI answer shown');
  assert.equal(state.localRequests.filter((entry) => entry.method === 'POST').length, 2, 'local model was tried once before falling back');
  await expectText(page.locator('#chat-work-total'), 'Local model calls: 1 ($0.00).', 'failed local attempt is not counted as a local call');
  assert.deepEqual(errors, [], `browser errors: ${errors.join(' | ')}`);
  await context.close();

  // Find local models when the browser blocks the probe: plain message, no crash.
  const blockedState = { localRequests: [], apiChats: [], blockProbes: true, blockChat: false };
  const blockedContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await wireRoutes(blockedContext, blockedState);
  const blockedPage = await blockedContext.newPage();
  await blockedPage.goto(`${server.url}/`, { waitUntil: 'domcontentloaded' });
  await blockedPage.locator('.chat-launcher').click();
  await blockedPage.locator('#chat-dialog').waitFor({ state: 'visible' });
  await blockedPage.locator('#chat-keys-toggle').click();
  await blockedPage.locator('#chat-local-find').click();
  await expectText(blockedPage.locator('#chat-local-status'), 'browser may have blocked the local request', 'blocked probe message');
  await expectText(blockedPage.locator('#chat-local-status'), 'OLLAMA_ORIGINS=https://nerdvark.com', 'Ollama setup hint');
  await expectText(blockedPage.locator('#chat-local-status'), 'Free answers and API keys still work.', 'fallback still works');
  assert.equal(await blockedPage.locator('#chat-local-enabled').isDisabled(), true, 'cannot enable when no model answered');
  assert.equal(blockedState.localRequests.length, 2, 'only the two fixed endpoints were tried');
  await blockedContext.close();

  console.log('local-ui checks passed: explicit Find, fixed endpoints, local answer and $0 panel, live skip, no load-time calls, blocked message and fallback.');
} finally {
  await browser.close();
  await server.close();
}
