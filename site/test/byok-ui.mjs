// Local browser check for the BYOK Settings / Keys, server keys, model choices and browser folder mode.
// It serves the real site and Hub /computer files on localhost and mocks only the API responses.
// Run: npm run test:ui   (needs Chromium once: npx playwright install chromium)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ROOT, '..');
const GEMINI_KEY = 'AIzaSyTestGeminiKey1234567890abcdefgh';
const GEMINI_AUTH_KEY = 'AQ.Ab8RN6TestGeminiAuthKey1234567890abcdefghij';
const GROQ_KEY = 'gsk_testgroqkey1234567890abcdefghijkl';
// Built at runtime so secret scanning does not treat these fake test values as real provider keys.
const OPENROUTER_KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`;
const ANTHROPIC_KEY = 'sk-ant-api03-TestAnthropicKey1234567890abcdefghij';
const OPENAI_KEY = `${'sk'}-${'proj'}-TestOpenAIKey1234567890abcdefgh`;
const EXA_KEY = 'exa_test_key_1234567890';
const TAVILY_KEY = 'tvly-testtavilykey1234567890abcdef';
const SERPER_KEY = 'ab'.repeat(20);
const SAVED_PLACEHOLDER = 'Saved on this device only — paste a new key to replace';
const SITE_REPLY = 'Mocked site reply for the browser check.';
const HUB_REPLY = 'Mocked Hub reply for the browser check.';
const BROWSER_REPLY = 'Mocked browser folder reply for the check.';
const KEY_URL = 'https://aistudio.google.com/app/apikey';
const GROQ_URL = 'https://console.groq.com/keys';
const OPENROUTER_URL = 'https://openrouter.ai/keys';
const ANTHROPIC_URL = 'https://platform.claude.com/keys/api-keys';
const OPENAI_URL = 'https://platform.openai.com/api-keys';
const TAVILY_URL = 'https://app.tavily.com';
const SERPER_URL = 'https://serper.dev';
// [provider, label in the picker, end-of-guide button, Settings / Keys field or null]
const GUIDE_PROVIDERS = [
  ['gemini', 'Gemini', 'Open Settings and paste it', 'gemini'],
  ['groq', 'Groq', 'Open Settings and paste it', 'groq'],
  ['openrouter', 'OpenRouter', 'Open Settings and paste it', 'openrouter'],
  ['anthropic', 'Anthropic', 'Open Settings and paste it', 'anthropic'],
  ['openai', 'OpenAI', 'Open Settings and paste it', 'openai'],
  ['freebuff', 'Freebuff', 'Open Settings and check Freebuff', null],
  ['tavily', 'Tavily', 'Open Settings and paste it', 'tavily'],
  ['serper', 'Serper', 'Open Settings and paste it', 'serper'],
  ['exa', 'Exa', 'Open Settings and paste it', 'exa']
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

function startStaticServer(rootDir, rewrites = {}) {
  const server = http.createServer((request, response) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Method not allowed');
        return;
      }
      const url = new URL(request.url, 'http://localhost');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Bad request');
        return;
      }
      if (rewrites[pathname]) pathname = rewrites[pathname];
      if (pathname === '/') pathname = '/index.html';
      const filePath = path.resolve(rootDir, `.${pathname}`);
      if (!filePath.startsWith(rootDir + path.sep)) {
        response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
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
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }
      const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      response.end(request.method === 'HEAD' ? undefined : fs.readFileSync(filePath));
    } catch {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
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

function expectText(locator, expected, label) {
  return eventually(async () => {
    const text = (await locator.textContent()) || '';
    assert.ok(text.includes(expected), `${label}: expected ${JSON.stringify(expected)} in ${JSON.stringify(text)}`);
  }, label);
}

async function expectVisible(locator, label) {
  await locator.waitFor({ state: 'visible' });
  assert.ok(await locator.isVisible(), `${label} should be visible`);
}

async function expectHidden(locator, label) {
  await locator.waitFor({ state: 'hidden' });
  assert.ok(!(await locator.isVisible()), `${label} should be hidden`);
}

function jsonRoute(route, status, data) {
  return route.fulfill({
    status,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(data)
  });
}

async function newMockedPage(browser, baseUrl, handleApi, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  const unexpected = [];
  const baseOrigin = new URL(baseUrl).origin;

  page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
  });

  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== baseOrigin) {
      if (typeof options.handleExternal === 'function') {
        const handled = await options.handleExternal(route, url);
        if (handled) return;
      }
      unexpected.push(`external request: ${url.href}`);
      await route.abort();
      return;
    }
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/healthz')) {
      await route.continue();
      return;
    }
    let body = null;
    const raw = request.postData();
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
    }
    const entry = { method: request.method(), path: url.pathname, body };
    requests.push(entry);
    const handled = await handleApi(route, entry);
    if (!handled) {
      unexpected.push(`unexpected API request: ${entry.method} ${entry.path}`);
      await jsonRoute(route, 404, { error: 'Unexpected mock request.' });
    }
  });

  return { context, page, errors, requests, unexpected };
}

function assertNoBrowserErrors(name, mock) {
  assert.deepEqual(mock.unexpected, [], `${name}: unexpected requests: ${mock.unexpected.join(' | ')}`);
  assert.deepEqual(mock.errors, [], `${name}: browser errors: ${mock.errors.join(' | ')}`);
}

function assertNoKeyInText(text, keys, label) {
  for (const value of keys) {
    assert.ok(!text.includes(value), `${label} must not show a saved key`);
  }
}

async function readStored(page, store) {
  return page.evaluate((key) => window.localStorage.getItem(key), store);
}

function openAiMock(route, provider, key, model) {
  if (provider === 'openai' && key === OPENAI_KEY) {
    return jsonRoute(route, 200, { ok: true, message: `OpenAI key works${model ? ` and can use ${model}` : ''}.` });
  }
  return jsonRoute(route, 200, { ok: false, message: 'That key was rejected by the mock.' });
}

async function runSiteCheck(browser, baseUrl) {
  const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
    if (entry.method === 'GET' && entry.path === '/api/health') {
      await jsonRoute(route, 200, { ok: true, chat: true, serverKeys: [] });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/test-key') {
      await openAiMock(route, entry.body?.provider, entry.body?.key, entry.body?.model);
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/misses') {
      await jsonRoute(route, 200, { ok: true, logged: false });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/chat') {
      await jsonRoute(route, 200, {
        reply: SITE_REPLY,
        sources: [],
        researched: false,
        researchUnavailable: false,
        searchSuggestions: '',
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        usage: { inputTokens: 900, outputTokens: 120 },
        costUsd: 0.0012
      });
      return true;
    }
    return false;
  });
  const { page, requests } = mock;
  const gemini = page.locator('#key-gemini');
  const groq = page.locator('#key-groq');
  const openrouter = page.locator('#key-openrouter');
  const anthropic = page.locator('#key-anthropic');
  const openai = page.locator('#key-openai');
  const exa = page.locator('#key-exa');
  const tavily = page.locator('#key-tavily');
  const serper = page.locator('#key-serper');
  const siteInputs = [gemini, groq, openrouter, anthropic, openai, exa, tavily, serper];
  const siteNames = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai', 'exa', 'tavily', 'serper'];
  const remove = (name) => page.locator(`#chat-keys [data-remove-key="${name}"]`);
  const testButton = (name) => page.locator(`#chat-keys [data-test-key="${name}"]`);
  const saveButton = page.locator('#chat-keys-form button[type="submit"]');
  const keyMessage = page.locator('#chat-key-message');

  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.locator('.chat-launcher').click();
    await expectVisible(page.locator('#chat-dialog'), 'site chat dialog');
    await expectText(page.locator('#chat-state-text'), 'Free answers', 'site state without a key');
    await expectHidden(page.locator('#chat-keys'), 'site Settings / Keys starts closed');
    await expectVisible(page.locator('#chat-setup'), 'site no-key setup prompt');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isEnabled(), true, 'site input works without a key');
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send works without a key');
    }, 'site free chat ready without a key');
    // Settings / Keys no longer opens by itself; open it for the setup checks.
    await page.locator('#chat-keys-toggle').click();
    await expectVisible(page.locator('#chat-keys'), 'site Settings / Keys panel');
    assert.equal(await page.locator('#chat-keys-toggle').getAttribute('aria-expanded'), 'true');
    await expectVisible(page.locator('#chat-setup'), 'site no-key setup prompt');
    await expectText(page.locator('#chat-setup'), 'Add your own AI key to chat', 'site setup copy');
    assert.equal(await page.locator(`#chat-setup a[href="${KEY_URL}"]`).count(), 1, 'setup must link to the free Gemini key page');
    assert.equal(await page.locator(`#chat-keys a[href="${KEY_URL}"]`).count(), 2, 'keys panel must link to the free Gemini key page (guide and actions)');
    assert.equal(await page.locator(`#chat-keys a[href="${OPENROUTER_URL}"]`).count(), 1, 'keys panel must link to OpenRouter keys');
    assert.equal(await page.locator(`#chat-keys a[href="${ANTHROPIC_URL}"]`).count(), 1, 'keys panel must link to Anthropic keys');
    assert.equal(await page.locator(`#chat-keys a[href="${OPENAI_URL}"]`).count(), 1, 'keys panel must link to OpenAI keys');
    assert.equal(await page.locator(`#chat-keys a[href="${TAVILY_URL}"]`).count(), 1, 'keys panel must link to Tavily keys');
    assert.equal(await page.locator(`#chat-keys a[href="${SERPER_URL}"]`).count(), 1, 'keys panel must link to Serper keys');
    await expectText(page.locator('#chat-keys-note'), 'Saved on this device only', 'site device-only note');
    await expectText(page.locator('.chat-keys-intro'), 'in this browser only', 'site keys intro');
    await expectText(page.locator('.chat-keys-intro'), 'Tavily', 'site keys intro lists Tavily');
    await expectText(page.locator('.chat-keys-intro'), 'OpenAI', 'site keys intro lists OpenAI');
    await expectText(page.locator('.chat-keys-intro'), 'keys this site already has ready', 'site keys intro mentions server keys');

    // Guided setup: provider picker updates tip and link; free-plan table has all 8 providers.
    await expectVisible(page.locator('#chat-guide'), 'site guided setup card');
    assert.equal(await page.locator('#chat-server-keys').isVisible(), false, 'site server note hidden with no server keys');
    await page.locator('[data-guide-provider="groq"]').click();
    await expectText(page.locator('#chat-guide-tip'), 'Groq has a free plan', 'site Groq guide tip');
    assert.equal(await page.locator('#chat-guide-link').getAttribute('href'), GROQ_URL, 'site guide link updates for Groq');
    assert.equal(await page.locator('#chat-guide table tbody tr').count(), 8, 'site free-plan table lists 8 providers');
    await page.locator('[data-guide-provider="gemini"]').click();
    await expectText(page.locator('#chat-guide-tip'), 'Gemini has a free tier', 'site Gemini guide tip');

    // Composer key icon: static provider picker with 2 groups and 9 providers.
    const pickerToggle = page.locator('#chat-key-picker-toggle');
    const picker = page.locator('#chat-key-picker');
    await expectVisible(pickerToggle, 'site composer key icon');
    assert.equal(await pickerToggle.getAttribute('aria-expanded'), 'false');
    const pickerStartRequests = requests.length;
    await pickerToggle.click();
    await expectVisible(picker, 'site key provider picker');
    await expectHidden(page.locator('#chat-keys'), 'site Settings / Keys hidden while picker is open');
    assert.equal(await pickerToggle.getAttribute('aria-expanded'), 'true');
    assert.equal(requests.length, pickerStartRequests, 'opening the picker makes no API request');
    await expectText(page.locator('#chat-key-group-answers'), 'For answers', 'answer group title');
    await expectText(page.locator('#chat-key-group-note-answers'), 'turns chat on', 'answer group purpose');
    await expectText(page.locator('#chat-key-group-search'), 'For web search', 'search group title');
    await expectText(page.locator('#chat-key-group-note-search'), 'add web results', 'search group purpose');
    const guideOrder = await page.locator('#chat-key-picker [data-key-provider]').evaluateAll((nodes) => nodes.map((node) => node.dataset.keyProvider));
    assert.deepEqual(guideOrder, ['gemini', 'groq', 'openrouter', 'anthropic', 'openai', 'freebuff', 'tavily', 'serper', 'exa'], 'picker lists 6 answer providers then 3 search providers');
    const guideNames = await page.locator('.chat-key-provider-name').evaluateAll((nodes) => nodes.map((node) => node.textContent));
    assert.deepEqual(guideNames, ['Gemini', 'Groq', 'OpenRouter', 'Anthropic', 'OpenAI', 'Freebuff', 'Tavily', 'Serper', 'Exa'], 'picker provider names');
    const purposes = await page.locator('.chat-key-provider-purpose').evaluateAll((nodes) => nodes.map((node) => node.textContent));
    assert.equal(purposes.length, 9, 'every provider has a one-line purpose');
    assert.ok(purposes.every((text) => text && text.length > 10 && !text.includes('\n')), 'provider purposes are one-line text');
    assert.ok(purposes[0].toLowerCase().includes('answers'), 'Gemini purpose mentions answers');
    assert.ok(purposes[6].includes('web search'), 'Tavily purpose mentions web search');
    await expectText(page.locator('#chat-key-picker-summary'), 'No keys saved on this device yet.', 'picker saved summary with no keys');
    await expectText(page.locator('#chat-keys-saved'), 'No keys saved on this device yet.', 'Settings / Keys saved summary with no keys');
    for (const [name] of GUIDE_PROVIDERS) {
      const expected = name === 'freebuff' ? 'Site key not set' : 'Not saved on this device';
      await expectText(page.locator(`.chat-key-provider[data-key-provider="${name}"] .chat-key-status`), expected, `${name} saved status in picker`);
    }

    // Every guide has all 5 sections, status, links and an end button that opens Settings / Keys and focuses the field.
    for (const [name, label, actionLabel, field] of GUIDE_PROVIDERS) {
      await page.locator(`.chat-key-provider[data-key-provider="${name}"]`).click();
      await expectVisible(page.locator('#chat-key-guide'), `${name} guide view`);
      await expectHidden(page.locator('#chat-key-picker-list'), `${name} picker list hidden in guide`);
      await expectText(page.locator('#chat-key-guide-title'), label, `${name} guide title`);
      const guideText = await page.locator('#chat-key-guide').textContent();
      for (const heading of ['1. Sign up', '2. Create the key', '3. What the key looks like', '4. Is it free, and what is the limit?', '5. Where to paste it']) {
        assert.ok(guideText.includes(heading), `${name} guide has section ${heading}`);
      }
      for (const id of ['chat-key-guide-signup', 'chat-key-guide-create', 'chat-key-guide-example', 'chat-key-guide-looks', 'chat-key-guide-free', 'chat-key-guide-limit', 'chat-key-guide-paste-text', 'chat-key-guide-badge']) {
        const text = ((await page.locator(`#${id}`).textContent()) || '').trim();
        assert.ok(text.length > 0, `${name} guide ${id} has content`);
      }
      assert.ok((await page.locator('#chat-key-guide-signup-links a').count()) >= 1, `${name} guide has a sign-up link`);
      assert.ok((await page.locator('#chat-key-guide-create-links a').count()) >= 1, `${name} guide has a key creation link`);
      const linkHrefs = await page.locator('#chat-key-guide a').evaluateAll((nodes) => nodes.map((node) => node.href));
      assert.ok(linkHrefs.every((href) => href.startsWith('https://')), `${name} guide links use https`);
      await expectText(page.locator('#chat-key-guide-paste'), actionLabel, `${name} paste action label`);
      const statusText = name === 'freebuff' ? 'Site key not set' : 'Not saved on this device';
      await expectText(page.locator('#chat-key-guide-status'), statusText, `${name} guide saved status`);
      await expectText(page.locator('#chat-key-guide-saved'), name === 'freebuff' ? 'Site key: not set on this site' : 'Saved on this device: no', `${name} guide saved line`);
      if (name === 'gemini') {
        await page.locator('#chat-key-guide-back').click();
        await expectVisible(page.locator('#chat-key-picker-list'), 'picker list after Back');
        await expectHidden(page.locator('#chat-key-guide'), 'guide hidden after Back');
        await page.locator(`.chat-key-provider[data-key-provider="${name}"]`).click();
        await expectVisible(page.locator('#chat-key-guide'), 'Gemini guide reopened');
      }
      assert.equal(requests.length, pickerStartRequests, `opening the ${name} guide makes no API request`);
      await page.locator('#chat-key-guide-paste').click();
      await expectHidden(picker, `${name} picker hidden after paste action`);
      await expectVisible(page.locator('#chat-keys'), `${name} Settings / Keys opened by paste action`);
      if (field) {
        await eventually(async () => {
          const active = await page.evaluate(() => ({ id: document.activeElement?.id, key: document.activeElement?.dataset?.keyInput || '' }));
          assert.equal(active.key, field, `${name} paste action puts cursor in the ${field} field`);
          assert.equal(active.id, `key-${field}`, `${name} paste action focuses key-${field}`);
        }, `${name} key field focus`);
        await expectText(keyMessage, `Paste your ${label} key`, `${name} paste hint`);
      } else {
        await eventually(async () => {
          assert.equal(await page.evaluate(() => document.activeElement?.id), 'chat-key-freebuff-row', 'Freebuff action focuses its site-key row');
        }, 'Freebuff site-key row focus');
        await expectText(keyMessage, 'site key only', 'Freebuff server-only message');
        assert.equal(await page.locator('#chat-keys-form [data-key-input="freebuff"]').count(), 0, 'Freebuff has no browser key field');
      }
      assert.equal(requests.length, pickerStartRequests, `${name} paste action makes no API request`);
      await pickerToggle.click();
      await expectVisible(picker, `${name} picker reopened`);
      await expectHidden(page.locator('#chat-keys'), `${name} Settings / Keys hidden after reopening picker`);
    }
    await page.locator('#chat-key-picker-close').click();
    await expectHidden(picker, 'picker closed with Done');
    assert.equal(await pickerToggle.getAttribute('aria-expanded'), 'false');
    assert.equal(requests.length, pickerStartRequests, 'picker and all guides made zero API requests');
    await page.locator('#chat-keys-toggle').click();
    await expectVisible(page.locator('#chat-keys'), 'site Settings / Keys reopened for format checks');

    assert.equal(await page.locator('#chat-input').isEnabled(), true, 'site input stays enabled without a key');
    assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send button stays enabled without a key');
    assert.equal(await gemini.inputValue(), '');
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    assert.equal(await openrouter.getAttribute('placeholder'), 'Paste your OpenRouter key (starts with sk-or-v1-)');
    assert.equal(await anthropic.getAttribute('placeholder'), 'Paste your Anthropic key (starts with sk-ant-api)');
    assert.equal(await openai.getAttribute('placeholder'), 'Paste your OpenAI key (starts with sk-)');
    assert.equal(await exa.getAttribute('placeholder'), 'Paste your Exa key (optional)');
    assert.equal(await tavily.getAttribute('placeholder'), 'Paste your Tavily key (starts with tvly-)');
    assert.equal(await serper.getAttribute('placeholder'), 'Paste your Serper key (40 letters or numbers)');
    for (const name of siteNames) {
      assert.equal(await remove(name).isDisabled(), true, `site ${name} Remove key starts disabled`);
    }
    assert.equal(await readStored(page, 'nerdvark.chat.keys'), null);

    // Invalid formats: each provider-specific error saves nothing.
    const invalidSiteKeys = [
      [openrouter, 'sk-or-v1-short', /OpenRouter.*sk-or-v1-/],
      [anthropic, 'sk-ant-admin01-AdminKey1234567890abcdefghij', /Anthropic.*sk-ant-api/],
      [openai, `${'sk'}-admin-AdminKey1234567890abcdefghij`, /OpenAI.*sk-/],
      [tavily, 'tvly-short', /Tavily.*tvly-/],
      [serper, 'not-hex', /Serper.*40/]
    ];
    for (const [input, badValue, pattern] of invalidSiteKeys) {
      await input.fill(badValue);
      await saveButton.click();
      await expectText(keyMessage, 'does not look valid', 'site invalid new key message');
      assert.match(await keyMessage.textContent(), pattern);
      assert.equal(await keyMessage.evaluate((node) => node.classList.contains('is-error')), true);
      assert.equal(await readStored(page, 'nerdvark.chat.keys'), null);
      await input.fill('');
    }

    // Invalid Gemini key: error message, nothing saved.
    await gemini.fill('bad-key');
    await saveButton.click();
    await expectText(keyMessage, 'does not look valid', 'site invalid key message');
    assert.match(await keyMessage.textContent(), /Gemini.*AIza or AQ\./);
    assert.equal(await keyMessage.evaluate((node) => node.classList.contains('is-error')), true);
    assert.equal(await readStored(page, 'nerdvark.chat.keys'), null);
    assert.equal(await page.locator('#chat-state-text').textContent(), 'Free answers');
    await gemini.fill('');

    // Test button: no key, invalid key (no request), then a live check with a model override.
    await testButton('openai').click();
    await expectText(keyMessage, 'Paste your OpenAI key first', 'site Test without a key');
    await openai.fill('sk-short');
    await testButton('openai').click();
    await expectText(keyMessage, 'does not look valid', 'site Test with a bad key');
    assert.equal(requests.filter((item) => item.path === '/api/test-key').length, 0, 'invalid key must not reach the server');
    await openai.fill(OPENAI_KEY);
    await page.locator('#chat-models').evaluate((node) => { node.open = true; });
    await page.locator('#model-openai').fill('gpt-6.2-sol');
    await testButton('openai').click();
    await expectText(keyMessage, 'OpenAI key works and can use gpt-6.2-sol.', 'site Test success message');
    assert.equal(await keyMessage.evaluate((node) => node.classList.contains('is-error')), false);
    const siteTestCalls = requests.filter((item) => item.path === '/api/test-key');
    assert.equal(siteTestCalls.length, 1, 'one site key test request');
    assert.deepEqual(siteTestCalls[0].body, { provider: 'openai', key: OPENAI_KEY, model: 'gpt-6.2-sol' });

    // Save valid keys, including OpenAI, Serper and a model override.
    await gemini.fill(GEMINI_KEY);
    await groq.fill(GROQ_KEY);
    await openrouter.fill(OPENROUTER_KEY);
    await anthropic.fill(ANTHROPIC_KEY);
    await exa.fill(EXA_KEY);
    await tavily.fill(TAVILY_KEY);
    await serper.fill(SERPER_KEY);
    await saveButton.click();
    await expectText(keyMessage, 'Saved on this device only.', 'site saved key message');
    const siteKeys = { gemini: GEMINI_KEY, groq: GROQ_KEY, openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, exa: EXA_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY };
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), siteKeys);
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.models')), { openai: 'gpt-6.2-sol' }, 'site model override saved');
    for (const input of siteInputs) {
      assert.equal(await input.inputValue(), '', 'site key input clears after save');
      assert.equal(await input.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    }
    for (const name of siteNames) {
      assert.equal(await remove(name).isEnabled(), true, `site ${name} Remove key is enabled after save`);
    }
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state after save');
    await expectHidden(page.locator('#chat-setup'), 'site setup prompt after save');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isEnabled(), true, 'site input enabled after save');
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send enabled after save');
    }, 'site input ready after save');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(siteKeys), 'site page');

    // Saved keys show in the picker and guides (names only, never values), with no request.
    await pickerToggle.click();
    await expectVisible(picker, 'site picker reopened after save');
    await expectText(picker, 'Saved on this device: Gemini, Groq, OpenRouter, Anthropic, OpenAI, Exa, Tavily, Serper.', 'picker saved names after save');
    assert.equal(await page.locator('#chat-key-picker-badge').textContent(), '8');
    assert.equal(await page.locator('#chat-key-picker-badge').isVisible(), true);
    for (const [name] of GUIDE_PROVIDERS) {
      if (name === 'freebuff') continue;
      await expectText(page.locator(`.chat-key-provider[data-key-provider="${name}"] .chat-key-status`), 'Saved on this device', `${name} saved badge in picker`);
    }
    await expectText(page.locator('.chat-key-provider[data-key-provider="freebuff"] .chat-key-status'), 'Site key not set', 'Freebuff site-key status');
    assertNoKeyInText(await picker.innerText(), Object.values(siteKeys), 'key picker');
    await page.locator('.chat-key-provider[data-key-provider="gemini"]').click();
    await expectText(page.locator('#chat-key-guide-status'), 'Saved on this device', 'saved guide status');
    await expectText(page.locator('#chat-key-guide-saved'), 'Saved on this device: yes', 'saved guide line');
    assert.equal(requests.filter((item) => item.path === '/api/test-key').length, 1, 'static guide checks add no test-key requests');
    await page.locator('#chat-key-guide-paste').click();
    await expectVisible(page.locator('#chat-keys'), 'Settings / Keys reopened from saved Gemini guide');
    await expectHidden(picker, 'picker hidden after saved Gemini paste action');
    await eventually(async () => {
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'key-gemini', 'saved Gemini paste action focuses Gemini field');
    }, 'saved Gemini focus');

    // Ask a question: keys and models travel with the request; the answer shows model and rough cost.
    await page.locator('#chat-input').fill('What is mocked?');
    await page.locator('#chat-send').click();
    await expectText(page.locator('#chat-log'), SITE_REPLY, 'site mocked reply');
    const chatCalls = requests.filter((item) => item.method === 'POST' && item.path === '/api/chat');
    assert.equal(chatCalls.length, 1, 'one site chat request');
    assert.deepEqual(Object.keys(chatCalls[0].body).sort(), ['keys', 'messages', 'models']);
    assert.deepEqual(chatCalls[0].body.keys, siteKeys);
    assert.deepEqual(chatCalls[0].body.models, { openai: 'gpt-6.2-sol' });
    assert.deepEqual(chatCalls[0].body.messages.at(-1), { role: 'user', content: 'What is mocked?' });
    await expectText(page.locator('.chat-answer-meta').last(), 'Answered by Gemini (gemini-3.5-flash-lite)', 'site answer meta provider');
    await expectText(page.locator('.chat-answer-meta').last(), 'rough cost ~$0.0012', 'site answer meta rough cost');
    assertNoKeyInText(await page.locator('#chat-log').innerText(), Object.values(siteKeys), 'site chat log');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(siteKeys), 'site page after reply');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send enabled after reply');
    }, 'site send ready after reply');

    // Reload: keys and models persist in localStorage; panel stays closed until asked for.
    await page.reload({ waitUntil: 'load' });
    await page.locator('.chat-launcher').click();
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state after reload');
    await expectHidden(page.locator('#chat-keys'), 'site keys panel after reload');
    assert.equal(await page.locator('#chat-keys-toggle').getAttribute('aria-expanded'), 'false');
    await page.locator('#chat-keys-toggle').click();
    await expectVisible(page.locator('#chat-keys'), 'site keys panel reopened');
    assert.equal(await gemini.inputValue(), '');
    assert.equal(await gemini.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    assert.equal(await remove('gemini').isEnabled(), true);
    assert.equal(await page.locator('#model-openai').inputValue(), 'gpt-6.2-sol', 'site model override restored after reload');

    // Replace the Gemini key with a new-format AQ. auth key.
    await gemini.fill(GEMINI_AUTH_KEY);
    await saveButton.click();
    await expectText(keyMessage, 'Saved on this device only.', 'site AQ key saved');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { ...siteKeys, gemini: GEMINI_AUTH_KEY });
    assert.equal(await gemini.inputValue(), '');
    assert.equal(await gemini.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    assertNoKeyInText(await page.locator('body').innerText(), [GEMINI_AUTH_KEY], 'site page after AQ save');

    // Remove keys one by one.
    await remove('exa').click();
    await expectText(keyMessage, 'Exa key removed from this browser.', 'site Exa removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { gemini: GEMINI_AUTH_KEY, groq: GROQ_KEY, openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await exa.getAttribute('placeholder'), 'Paste your Exa key (optional)');
    assert.equal(await remove('exa').isDisabled(), true);
    assert.equal(await page.locator('#chat-state-text').textContent(), 'Live now');

    await page.locator('#chat-keys-done').click();
    await expectHidden(page.locator('#chat-keys'), 'site keys panel after Done');
    assert.equal(await page.locator('#chat-keys-toggle').getAttribute('aria-expanded'), 'false');
    await page.locator('#chat-keys-toggle').click();
    await expectVisible(page.locator('#chat-keys'), 'site keys panel reopened again');
    await expectHidden(page.locator('#chat-key-message'), 'site old key message after reopen');

    await remove('gemini').click();
    await expectText(keyMessage, 'Gemini key removed from this browser.', 'site Gemini removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { groq: GROQ_KEY, openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await remove('gemini').isDisabled(), true);
    assert.equal(await remove('groq').isEnabled(), true);
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state with Groq, OpenRouter, Anthropic and OpenAI');

    await remove('groq').click();
    await expectText(keyMessage, 'Groq key removed from this browser.', 'site Groq removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    assert.equal(await remove('groq').isDisabled(), true);
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state with OpenRouter, Anthropic and OpenAI');

    await remove('openrouter').click();
    await expectText(keyMessage, 'OpenRouter key removed from this browser.', 'site OpenRouter removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await openrouter.getAttribute('placeholder'), 'Paste your OpenRouter key (starts with sk-or-v1-)');
    assert.equal(await remove('openrouter').isDisabled(), true);
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state with Anthropic and OpenAI');

    await remove('anthropic').click();
    await expectText(keyMessage, 'Anthropic key removed from this browser.', 'site Anthropic removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await anthropic.getAttribute('placeholder'), 'Paste your Anthropic key (starts with sk-ant-api)');
    assert.equal(await remove('anthropic').isDisabled(), true);
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state with OpenAI only');

    await remove('openai').click();
    await expectText(keyMessage, 'OpenAI key removed from this browser.', 'site OpenAI removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await openai.getAttribute('placeholder'), 'Paste your OpenAI key (starts with sk-)');
    assert.equal(await remove('openai').isDisabled(), true);
    assert.equal(await remove('tavily').isEnabled(), true);
    assert.equal(await remove('serper').isEnabled(), true);
    await expectText(page.locator('#chat-state-text'), 'Free answers', 'site search keys alone do not turn on live AI');
    await expectVisible(page.locator('#chat-setup'), 'site setup prompt with only search keys');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isEnabled(), true, 'site input stays enabled with only search keys');
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send stays enabled with only search keys');
    }, 'site free chat stays ready with only search keys');

    await remove('tavily').click();
    await expectText(keyMessage, 'Tavily key removed from this browser.', 'site Tavily removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { serper: SERPER_KEY });
    assert.equal(await tavily.getAttribute('placeholder'), 'Paste your Tavily key (starts with tvly-)');

    await remove('serper').click();
    await expectText(keyMessage, 'Serper key removed from this browser.', 'site Serper removed');
    assert.equal(await readStored(page, 'nerdvark.chat.keys'), null);
    assert.equal(await serper.getAttribute('placeholder'), 'Paste your Serper key (40 letters or numbers)');
    for (const name of siteNames) {
      assert.equal(await remove(name).isDisabled(), true, `site ${name} Remove key disabled after removing all keys`);
    }
    await expectText(page.locator('#chat-state-text'), 'Free answers', 'site state after removing all keys');
    await expectVisible(page.locator('#chat-setup'), 'site setup prompt after removing all keys');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isEnabled(), true, 'site input stays enabled after removing all keys');
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send stays enabled after removing all keys');
    }, 'site free chat stays ready after removing all keys');

    // Picker shows saved status again after all keys are removed.
    await pickerToggle.click();
    await expectVisible(picker, 'picker after removing all keys');
    await expectText(page.locator('#chat-key-picker-summary'), 'No keys saved on this device yet.', 'picker summary after removal');
    for (const [name] of GUIDE_PROVIDERS) {
      const expected = name === 'freebuff' ? 'Site key not set' : 'Not saved on this device';
      await expectText(page.locator(`.chat-key-provider[data-key-provider="${name}"] .chat-key-status`), expected, `${name} status after removing keys`);
    }
    assert.equal(await page.locator('#chat-key-picker-badge').isVisible(), false, 'saved key badge hidden when no keys remain');
    await page.locator('#chat-key-picker-close').click();
    await expectHidden(picker, 'picker closed after removal check');

    assertNoBrowserErrors('Site chat', mock);
  } finally {
    await mock.context.close();
  }
  console.log('Site chat Settings / Keys: OK');
}

async function runSiteServerKeyCheck(browser, baseUrl) {
  const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
    if (entry.method === 'GET' && entry.path === '/api/health') {
      await jsonRoute(route, 200, { ok: true, chat: true, serverKeys: ['groq', 'tavily', 'freebuff'] });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/misses') {
      await jsonRoute(route, 200, { ok: true, logged: false });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/chat') {
      await jsonRoute(route, 200, {
        reply: 'Server key reply.',
        sources: [],
        provider: 'groq',
        model: 'openai/gpt-oss-20b',
        usage: { inputTokens: 100, outputTokens: 50 },
        costUsd: null
      });
      return true;
    }
    return false;
  });
  const { page, requests } = mock;
  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.locator('.chat-launcher').click();
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state with server keys');
    assert.equal(await page.locator('#chat-keys').isVisible(), false, 'site keys panel stays closed when server keys are ready');
    await page.locator('#chat-keys-toggle').click();
    await expectVisible(page.locator('#chat-server-keys'), 'site server-key note');
    await expectText(page.locator('#chat-server-keys'), 'This site already has a key ready: Groq, Freebuff API', 'site server-key note names');
    await expectHidden(page.locator('#chat-setup'), 'site setup prompt hidden with server keys');

    // Picker shows Freebuff as a ready site key (server only), not as a key saved on this device.
    const serverPickerRequests = requests.length;
    await page.locator('#chat-key-picker-toggle').click();
    await expectVisible(page.locator('#chat-key-picker'), 'site picker with server keys');
    await expectText(page.locator('#chat-key-picker-summary'), 'No keys saved on this device yet.', 'server-key picker summary');
    await expectText(page.locator('.chat-key-provider[data-key-provider="groq"] .chat-key-status'), 'Not saved on this device', 'server Groq key is not saved on device');
    await expectText(page.locator('.chat-key-provider[data-key-provider="freebuff"] .chat-key-status'), 'Site key ready', 'Freebuff site-key ready status');
    await expectText(page.locator('#chat-key-freebuff-row'), 'Freebuff API (site key only): ready on this site', 'Settings / Keys Freebuff row ready');
    await page.locator('.chat-key-provider[data-key-provider="freebuff"]').click();
    await expectText(page.locator('#chat-key-guide-status'), 'Site key ready', 'Freebuff guide site-key ready');
    await expectText(page.locator('#chat-key-guide-saved'), 'Site key: ready on this site', 'Freebuff guide saved line');
    await page.locator('#chat-key-guide-paste').click();
    await expectVisible(page.locator('#chat-keys'), 'Settings / Keys opened from Freebuff guide');
    await eventually(async () => {
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'chat-key-freebuff-row', 'Freebuff action focuses site-key row');
    }, 'Freebuff ready focus');
    await expectText(page.locator('#chat-key-message'), 'ready on this site', 'Freebuff ready message');
    assert.equal(requests.length, serverPickerRequests, 'server-key picker checks make no API request');
    await page.locator('#chat-keys-done').click();
    await expectHidden(page.locator('#chat-keys'), 'server-key Settings / Keys closed');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isEnabled(), true, 'site input enabled with server keys');
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send enabled with server keys');
    }, 'site server key ready');
    await page.locator('#chat-input').fill('Do server keys work?');
    await page.locator('#chat-send').click();
    await expectText(page.locator('#chat-log'), 'Server key reply.', 'site server-key reply');
    const call = requests.find((item) => item.method === 'POST' && item.path === '/api/chat');
    assert.ok(call, 'site chat request was sent');
    assert.deepEqual(Object.keys(call.body).sort(), ['keys', 'messages']);
    assert.deepEqual(call.body.keys, {});
    await expectText(page.locator('.chat-answer-meta').last(), 'Answered by Groq (openai/gpt-oss-20b)', 'site server-key answer meta');
    await expectText(page.locator('.chat-answer-meta').last(), '150 tokens', 'site server-key token meta');
    assertNoBrowserErrors('Site chat with server keys', mock);
  } finally {
    await mock.context.close();
  }
  console.log('Site chat server keys: OK');
}

async function runHubCheck(browser, baseUrl) {
  const now = Date.now();
  const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
    if (entry.method === 'GET' && entry.path === '/healthz') {
      await jsonRoute(route, 200, { ok: true, time: now, serverKeys: [] });
      return true;
    }
    if (entry.method === 'GET' && entry.path === '/api/devices') {
      await jsonRoute(route, 200, {
        devices: [{ id: 'dev1', name: 'Test PC', folderLabel: 'Notes', online: true, lastSeenAt: now, createdAt: now }]
      });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/test-key') {
      await openAiMock(route, entry.body?.provider, entry.body?.key, entry.body?.model);
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/computer/ask-local') {
      await jsonRoute(route, 200, {
        status: 'answered',
        reply: BROWSER_REPLY,
        snippetCount: 1,
        mode: 'browser',
        folderLabel: 'Browser Notes',
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        usage: { inputTokens: 400, outputTokens: 80 },
        costUsd: 0.0002
      });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/computer/ask') {
      await jsonRoute(route, 200, {
        status: 'answered',
        reply: HUB_REPLY,
        snippetCount: 1,
        device: { id: 'dev1', name: 'Test PC' },
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        usage: { inputTokens: 1200, outputTokens: 300 },
        costUsd: 0.00111
      });
      return true;
    }
    return false;
  });
  const { page, requests } = mock;
  const gemini = page.locator('#key-gemini');
  const groq = page.locator('#key-groq');
  const openrouter = page.locator('#key-openrouter');
  const anthropic = page.locator('#key-anthropic');
  const openai = page.locator('#key-openai');
  const exa = page.locator('#key-exa');
  const tavily = page.locator('#key-tavily');
  const serper = page.locator('#key-serper');
  const hubInputs = [gemini, groq, openrouter, anthropic, openai, exa, tavily, serper];
  const hubNames = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai', 'exa', 'tavily', 'serper'];
  const remove = (name) => page.locator(`[data-remove-key="${name}"]`);
  const testButton = (name) => page.locator(`[data-test-key="${name}"]`);
  const message = page.locator('#key-message');
  const askButton = page.locator('#ask-button');

  try {
    await page.goto(`${baseUrl}/computer`, { waitUntil: 'load' });
    await expectVisible(page.locator('#chat-view'), 'Hub computer view');
    await expectText(page.locator('#device-summary'), 'Test PC is online', 'Hub device summary');
    await expectText(page.locator('#device-summary'), 'Folder label: Notes', 'Hub folder label');
    assert.equal(await page.locator('#device-select option').textContent(), 'Test PC — online');
    await expectVisible(page.locator('#server-key-note'), 'Hub server-key note');
    await expectText(page.locator('#server-key-note'), 'This Hub has no server keys ready', 'Hub no-server-key note');

    // Guided setup and free-plan table.
    await expectVisible(page.locator('#guide-steps'), 'Hub guided steps');
    assert.equal(await page.locator('#guide-steps li').count(), 4, 'Hub guide shows 4 steps');
    await page.locator('#guide-provider').selectOption('groq');
    await expectText(page.locator('#guide-steps'), 'Groq', 'Hub Groq guide steps');
    await page.locator('#guide-provider').selectOption('exa');
    await expectText(page.locator('#guide-steps'), 'Exa', 'Hub Exa guide steps');
    assert.equal(await page.locator('.guide-table tbody tr').count(), 6, 'Hub free-plan table lists 6 free or credit plans');
    await page.locator('#guide-provider').selectOption('gemini');

    // No-key state: keys card has the note and links; Ask is disabled.
    await expectVisible(page.locator('#keys-title'), 'Hub Settings / Keys heading');
    await expectText(page.locator('#key-note'), 'Saved on this device only. Keys are never stored on the Hub.', 'Hub device-only note');
    await expectText(page.locator('#key-note').locator('xpath=..'), 'Keys stay in this browser only', 'Hub keys intro');
    for (const url of [KEY_URL, OPENROUTER_URL, ANTHROPIC_URL, OPENAI_URL, TAVILY_URL, SERPER_URL]) {
      assert.equal(await page.locator(`a[href="${url}"]`).count(), 1, `Hub must link to ${url}`);
    }
    assert.equal(await page.locator('a[href="https://exa.ai"]').count(), 1, 'Hub must link to Exa');
    assert.equal(await gemini.inputValue(), '');
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    assert.equal(await openrouter.getAttribute('placeholder'), 'Paste your OpenRouter key (starts with sk-or-v1-)');
    assert.equal(await anthropic.getAttribute('placeholder'), 'Paste your Anthropic key (starts with sk-ant-api)');
    assert.equal(await openai.getAttribute('placeholder'), 'Paste your OpenAI key (starts with sk-proj- or sk-)');
    assert.equal(await exa.getAttribute('placeholder'), 'Paste your Exa key');
    assert.equal(await tavily.getAttribute('placeholder'), 'Paste your Tavily key (starts with tvly-)');
    assert.equal(await serper.getAttribute('placeholder'), 'Paste your Serper key (40 letters or numbers)');
    for (const name of hubNames) {
      assert.equal(await remove(name).isDisabled(), true, `Hub ${name} Remove key starts disabled`);
    }
    assert.equal(await askButton.isDisabled(), true, 'Hub Ask is disabled without a key');
    assert.equal(await readStored(page, 'nerdvark.hub.keys'), null);

    // Invalid formats: each provider-specific error saves nothing.
    const invalidHubKeys = [
      [openrouter, 'sk-or-v1-short', /OpenRouter.*sk-or-v1-/],
      [anthropic, 'sk-ant-admin01-AdminKey1234567890abcdefghij', /Anthropic.*sk-ant-api/],
      [openai, `${'sk'}-admin-AdminKey1234567890abcdefghij`, /OpenAI.*sk-/],
      [tavily, 'tvly-short', /Tavily.*tvly-/],
      [serper, 'not-hex', /Serper.*40/]
    ];
    for (const [input, badValue, pattern] of invalidHubKeys) {
      await input.fill(badValue);
      await page.locator('#save-keys').click();
      await expectText(message, 'does not look valid', 'Hub invalid new key message');
      assert.match(await message.textContent(), pattern);
      assert.equal(await message.evaluate((node) => node.classList.contains('error')), true);
      assert.equal(await readStored(page, 'nerdvark.hub.keys'), null);
      assert.equal(await askButton.isDisabled(), true);
      await input.fill('');
    }

    // Invalid Gemini key: error message, nothing saved, Ask stays disabled.
    await gemini.fill('bad-key');
    await page.locator('#save-keys').click();
    await expectText(message, 'does not look valid', 'Hub invalid key message');
    assert.match(await message.textContent(), /Gemini.*AIza or AQ\./);
    assert.equal(await message.evaluate((node) => node.classList.contains('error')), true);
    assert.equal(await readStored(page, 'nerdvark.hub.keys'), null);
    assert.equal(await askButton.isDisabled(), true);
    await gemini.fill('');

    // Test button: no key, invalid key, then a live check with a model override.
    await testButton('gemini').click();
    await expectText(message, 'Paste or save a Gemini key first', 'Hub Test without a key');
    await openai.fill('sk-short');
    await testButton('openai').click();
    await expectText(message, 'does not look valid', 'Hub Test with a bad key');
    assert.equal(requests.filter((item) => item.path === '/api/test-key').length, 0, 'Hub invalid key must not reach the server');
    assert.equal(await message.evaluate((node) => node.classList.contains('error')), true);
    await openai.fill(OPENAI_KEY);
    await page.locator('#models-box').evaluate((node) => { node.open = true; });
    await page.locator('#model-openai').fill('gpt-6.2-sol');
    await testButton('openai').click();
    await expectText(message, 'OpenAI key works and can use gpt-6.2-sol.', 'Hub Test success message');
    assert.equal(await message.evaluate((node) => node.classList.contains('ok')), true);
    const hubTestCalls = requests.filter((item) => item.path === '/api/test-key');
    assert.equal(hubTestCalls.length, 1, 'one Hub key test request');
    assert.deepEqual(hubTestCalls[0].body, { provider: 'openai', key: OPENAI_KEY, model: 'gpt-6.2-sol' });
    await page.locator('#model-openai').fill('');

    // Save valid keys and a Gemini model override.
    await gemini.fill(GEMINI_AUTH_KEY);
    await groq.fill(GROQ_KEY);
    await openrouter.fill(OPENROUTER_KEY);
    await anthropic.fill(ANTHROPIC_KEY);
    await exa.fill(EXA_KEY);
    await tavily.fill(TAVILY_KEY);
    await serper.fill(SERPER_KEY);
    await page.locator('#model-gemini').fill('gemini-2.5-flash-lite');
    await page.locator('#save-keys').click();
    await expectText(message, 'Saved on this device only.', 'Hub saved key message');
    assert.equal(await message.evaluate((node) => node.classList.contains('ok')), true);
    const hubKeys = { gemini: GEMINI_AUTH_KEY, groq: GROQ_KEY, openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, exa: EXA_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY };
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), hubKeys);
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.models')), { gemini: 'gemini-2.5-flash-lite' }, 'Hub model override saved');
    for (const input of hubInputs) {
      assert.equal(await input.inputValue(), '', 'Hub key input clears after save');
      assert.equal(await input.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    }
    for (const name of hubNames) {
      assert.equal(await remove(name).isEnabled(), true, `Hub ${name} Remove key is enabled after save`);
    }
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub Ask enabled after save');
    }, 'Hub Ask enabled after save');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page');

    // Connected computer ask: keys, models, provider/model/usage/cost round trip.
    await page.locator('#question').fill('What is mocked?');
    await expectText(page.locator('#question-count'), '15', 'Hub question counter');
    await askButton.click();
    await expectVisible(page.locator('#response'), 'Hub response panel');
    await expectText(page.locator('#response-title'), 'Answer', 'Hub response title');
    await expectText(page.locator('#response-text'), HUB_REPLY, 'Hub mocked answer');
    const hubMeta = page.locator('#response-meta');
    await expectText(hubMeta, '1 approved snippet', 'Hub response meta');
    await expectText(hubMeta, 'Test PC', 'Hub response device');
    await expectText(hubMeta, 'Model: Gemini · gemini-3.5-flash-lite', 'Hub response model');
    await expectText(hubMeta, '1,200 in / 300 out tokens', 'Hub response usage');
    await expectText(hubMeta, 'about $0.00111 (rough estimate)', 'Hub response cost');
    const askCalls = requests.filter((item) => item.method === 'POST' && item.path === '/api/computer/ask');
    assert.equal(askCalls.length, 1, 'one Hub ask request');
    assert.deepEqual(Object.keys(askCalls[0].body).sort(), ['aiKeys', 'deviceId', 'models', 'question']);
    assert.deepEqual(askCalls[0].body, {
      deviceId: 'dev1',
      question: 'What is mocked?',
      aiKeys: hubKeys,
      models: { gemini: 'gemini-2.5-flash-lite' }
    });
    assert.equal(await page.locator('#question').inputValue(), '', 'Hub question clears after answer');
    assert.equal(await page.locator('#question-count').textContent(), '0');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page after answer');
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub Ask enabled after answer');
    }, 'Hub Ask ready after answer');

    // Browser folder mode: pick a folder, review snippets, cancel once, then allow once.
    await page.evaluate(() => {
      window.showDirectoryPicker = async () => ({
        name: 'Browser Notes',
        async *entries() {
          const file = (text) => ({ kind: 'file', getFile: async () => new Blob([text], { type: 'text/plain' }) });
          yield ['notes', {
            kind: 'directory',
            async *entries() {
              yield ['launch.md', file('The launch date is 14 March.\nBudget is 12,000.')];
            }
          }];
          yield ['garden.txt', file('Unrelated text about gardening.')];
          yield ['image.png', file('not text')];
        }
      });
    });
    await page.locator('input[name="ask-mode"][value="browser"]').check();
    await expectVisible(page.locator('#browser-fields'), 'Hub browser folder fields');
    await expectHidden(page.locator('#device-fields'), 'Hub device fields hidden in browser mode');
    await expectText(askButton, 'Ask this folder', 'Hub ask button label in browser mode');
    assert.equal(await askButton.isDisabled(), true, 'Hub browser Ask disabled before choosing a folder');
    await expectText(page.locator('#folder-status'), 'No folder chosen yet', 'Hub folder status before pick');
    await page.locator('#pick-folder').click();
    await expectText(page.locator('#folder-status'), 'Browser Notes: 2 plain-text files read in this browser tab', 'Hub folder status after pick');
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub browser Ask enabled after folder pick');
    }, 'Hub browser Ask ready after folder pick');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page after folder pick');

    await page.locator('#question').fill('When is the launch date?');
    await askButton.click();
    await expectVisible(page.locator('#local-preview'), 'Hub browser preview');
    assert.equal(await page.locator('#local-preview-list .preview-item').count(), 1, 'Hub browser preview has one matching snippet');
    await expectText(page.locator('#local-preview-list'), 'notes/launch.md', 'Hub preview file label');
    await expectText(page.locator('#local-preview-list'), 'The launch date is 14 March.', 'Hub preview snippet text');
    assert.equal(await page.locator('#local-preview-list input[type="checkbox"]').first().isChecked(), true, 'Hub preview snippet starts checked');
    await page.locator('#local-cancel').click();
    await expectHidden(page.locator('#local-preview'), 'Hub preview hidden after Cancel');
    assert.equal(requests.filter((item) => item.path === '/api/computer/ask-local').length, 0, 'Cancel sends nothing');

    await askButton.click();
    await expectVisible(page.locator('#local-preview'), 'Hub browser preview again');
    await page.locator('#local-allow').click();
    await expectVisible(page.locator('#response'), 'Hub browser response panel');
    await expectText(page.locator('#response-title'), 'Answer', 'Hub browser response title');
    await expectText(page.locator('#response-text'), BROWSER_REPLY, 'Hub browser mocked answer');
    const browserMeta = page.locator('#response-meta');
    await expectText(browserMeta, 'Model: Gemini · gemini-3.5-flash-lite', 'Hub browser answer model');
    await expectText(browserMeta, '400 in / 80 out tokens', 'Hub browser answer usage');
    await expectText(browserMeta, 'about $0.0002 (rough estimate)', 'Hub browser answer cost');
    await expectText(browserMeta, '1 approved snippet', 'Hub browser answer snippet count');
    await expectText(browserMeta, 'Browser Notes', 'Hub browser answer folder name');
    await expectHidden(page.locator('#local-preview'), 'Hub preview hidden after Allow once');
    const localCalls = requests.filter((item) => item.method === 'POST' && item.path === '/api/computer/ask-local');
    assert.equal(localCalls.length, 1, 'one Hub browser ask request');
    assert.deepEqual(Object.keys(localCalls[0].body).sort(), ['aiKeys', 'folderLabel', 'models', 'question', 'snippets']);
    assert.equal(localCalls[0].body.question, 'When is the launch date?');
    assert.equal(localCalls[0].body.folderLabel, 'Browser Notes');
    assert.deepEqual(localCalls[0].body.aiKeys, hubKeys);
    assert.deepEqual(localCalls[0].body.models, { gemini: 'gemini-2.5-flash-lite' });
    assert.equal(localCalls[0].body.snippets.length, 1, 'only the matching snippet is sent');
    assert.equal(localCalls[0].body.snippets[0].file, 'notes/launch.md');
    assert.match(localCalls[0].body.snippets[0].text, /The launch date is 14 March\./);
    assert.equal(localCalls[0].body.snippets[0].text.includes('gardening'), false, 'unrelated files are not sent');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page after browser answer');

    await page.locator('#forget-folder').click();
    await expectText(page.locator('#folder-status'), 'No folder chosen yet', 'Hub folder status after Forget');
    assert.equal(await askButton.isDisabled(), true, 'Hub browser Ask disabled after Forget');
    await page.locator('input[name="ask-mode"][value="computer"]').check();
    await expectVisible(page.locator('#device-fields'), 'Hub device fields visible again');
    await expectText(page.locator('#device-summary'), 'Test PC is online', 'Hub device summary after mode switch');
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub computer Ask enabled after mode switch');
    }, 'Hub computer Ask ready after mode switch');

    // Reload: keys and models persist in localStorage; folder mode is gone and Ask stays enabled.
    await page.reload({ waitUntil: 'load' });
    await expectVisible(page.locator('#chat-view'), 'Hub computer view after reload');
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub Ask enabled after reload');
    }, 'Hub Ask enabled after reload');
    await expectHidden(page.locator('#response'), 'Hub response panel after reload');
    assert.equal(await gemini.inputValue(), '', 'Hub key input is empty after reload');
    assert.equal(await gemini.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    assert.equal(await remove('gemini').isEnabled(), true);
    assert.equal(await page.locator('#model-gemini').inputValue(), 'gemini-2.5-flash-lite', 'Hub model override restored after reload');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page after reload');

    // Remove keys one by one.
    await remove('exa').click();
    await expectText(message, 'Exa key removed from this browser.', 'Hub Exa removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { gemini: GEMINI_AUTH_KEY, groq: GROQ_KEY, openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await exa.getAttribute('placeholder'), 'Paste your Exa key');
    assert.equal(await remove('exa').isDisabled(), true);
    assert.equal(await askButton.isEnabled(), true);

    await remove('gemini').click();
    await expectText(message, 'Gemini key removed from this browser.', 'Hub Gemini removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { groq: GROQ_KEY, openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await remove('gemini').isDisabled(), true);
    assert.equal(await remove('groq').isEnabled(), true);
    assert.equal(await askButton.isEnabled(), true, 'Hub Ask stays enabled with Groq, OpenRouter, Anthropic and OpenAI');

    await remove('groq').click();
    await expectText(message, 'Groq key removed from this browser.', 'Hub Groq removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { openrouter: OPENROUTER_KEY, anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    assert.equal(await remove('groq').isDisabled(), true);

    await remove('openrouter').click();
    await expectText(message, 'OpenRouter key removed from this browser.', 'Hub OpenRouter removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await openrouter.getAttribute('placeholder'), 'Paste your OpenRouter key (starts with sk-or-v1-)');
    assert.equal(await remove('openrouter').isDisabled(), true);

    await remove('anthropic').click();
    await expectText(message, 'Anthropic key removed from this browser.', 'Hub Anthropic removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { openai: OPENAI_KEY, tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await anthropic.getAttribute('placeholder'), 'Paste your Anthropic key (starts with sk-ant-api)');
    assert.equal(await remove('anthropic').isDisabled(), true);
    assert.equal(await askButton.isEnabled(), true, 'Hub Ask stays enabled with OpenAI only');

    await remove('openai').click();
    await expectText(message, 'OpenAI key removed from this browser.', 'Hub OpenAI removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { tavily: TAVILY_KEY, serper: SERPER_KEY });
    assert.equal(await openai.getAttribute('placeholder'), 'Paste your OpenAI key (starts with sk-proj- or sk-)');
    assert.equal(await remove('openai').isDisabled(), true);
    assert.equal(await remove('tavily').isEnabled(), true);
    assert.equal(await remove('serper').isEnabled(), true);
    await eventually(async () => {
      assert.equal(await askButton.isDisabled(), true, 'Hub Ask disabled with only search keys');
    }, 'Hub Ask disabled with only search keys');

    await remove('tavily').click();
    await expectText(message, 'Tavily key removed from this browser.', 'Hub Tavily removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { serper: SERPER_KEY });
    assert.equal(await tavily.getAttribute('placeholder'), 'Paste your Tavily key (starts with tvly-)');

    await remove('serper').click();
    await expectText(message, 'Serper key removed from this browser.', 'Hub Serper removed');
    assert.equal(await readStored(page, 'nerdvark.hub.keys'), null);
    assert.equal(await serper.getAttribute('placeholder'), 'Paste your Serper key (40 letters or numbers)');
    for (const name of hubNames) {
      assert.equal(await remove(name).isDisabled(), true, `Hub ${name} Remove key disabled after removing all keys`);
    }
    await eventually(async () => {
      assert.equal(await askButton.isDisabled(), true, 'Hub Ask disabled after removing all keys');
    }, 'Hub Ask disabled after removing all keys');

    assertNoBrowserErrors('Hub /computer', mock);
  } finally {
    await mock.context.close();
  }
  console.log('Hub /computer Settings / Keys: OK');
}

async function runHubServerKeyCheck(browser, baseUrl) {
  const now = Date.now();
  const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
    if (entry.method === 'GET' && entry.path === '/healthz') {
      await jsonRoute(route, 200, { ok: true, time: now, serverKeys: ['freebuff', 'groq'] });
      return true;
    }
    if (entry.method === 'GET' && entry.path === '/api/devices') {
      await jsonRoute(route, 200, {
        devices: [{ id: 'dev1', name: 'Test PC', folderLabel: 'Notes', online: true, lastSeenAt: now, createdAt: now }]
      });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/computer/ask') {
      await jsonRoute(route, 200, {
        status: 'answered',
        reply: 'Hub server key reply.',
        snippetCount: 2,
        device: { id: 'dev1', name: 'Test PC' },
        provider: 'freebuff',
        model: 'deepseek/deepseek-v4-flash-fast',
        usage: null,
        costUsd: null
      });
      return true;
    }
    return false;
  });
  const { page, requests } = mock;
  const askButton = page.locator('#ask-button');
  try {
    await page.goto(`${baseUrl}/computer`, { waitUntil: 'load' });
    await expectVisible(page.locator('#chat-view'), 'Hub view with server keys');
    await expectText(page.locator('#server-key-note'), 'Server keys ready on this Hub: Freebuff, Groq', 'Hub server-key note names');
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub Ask enabled with only server keys');
    }, 'Hub server key ready');
    await page.locator('#question').fill('Use the server key.');
    await askButton.click();
    await expectText(page.locator('#response-text'), 'Hub server key reply.', 'Hub server-key reply');
    await expectText(page.locator('#response-meta'), 'Model: Freebuff · deepseek/deepseek-v4-flash-fast', 'Hub server-key answer model');
    await expectText(page.locator('#response-meta'), 'cost not reported', 'Hub server-key answer cost note');
    const askCall = requests.find((item) => item.method === 'POST' && item.path === '/api/computer/ask');
    assert.ok(askCall, 'Hub ask request was sent');
    assert.deepEqual(Object.keys(askCall.body).sort(), ['aiKeys', 'deviceId', 'question']);
    assert.deepEqual(askCall.body.aiKeys, {});
    assert.equal(await readStored(page, 'nerdvark.hub.keys'), null, 'no visitor keys were saved');
    assertNoBrowserErrors('Hub /computer with server keys', mock);
  } finally {
    await mock.context.close();
  }
  console.log('Hub /computer server keys: OK');
}

function semanticStubSource({ fail = false } = {}) {
  if (fail) {
    return `
      export const env = {};
      export const pipeline = async () => { throw new Error('Mock meaning failure'); };
    `;
  }
  return `
    export const env = {};
    export const pipeline = async () => async (texts) => ({
      tolist: () => (Array.isArray(texts) ? texts : [texts]).map((text) => {
        const lower = String(text).toLowerCase();
        if (lower.includes('zebra') || lower.includes('stays on my computer')) return [1, 0, 0, 0];
        if (lower.includes('gemini')) return [0, 1, 0, 0];
        if (lower.includes('connector')) return [0, 0, 1, 0];
        return [0, 0, 0, 1];
      })
    });
  `;
}

const MEANING_CDN_PREFIX = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

async function runFreePathCheck(browser, baseUrl) {
  const makeMock = async (cdnSource) => {
    const external = [];
    const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
      if (entry.method === 'GET' && entry.path === '/api/health') {
        await jsonRoute(route, 200, { ok: true, chat: true, serverKeys: [] });
        return true;
      }
      if (entry.method === 'POST' && entry.path === '/api/misses') {
        await jsonRoute(route, 200, { ok: true, logged: false });
        return true;
      }
      return false;
    }, {
      handleExternal: async (route, url) => {
        if (!url.href.startsWith(MEANING_CDN_PREFIX)) return false;
        external.push(url.href);
        await route.fulfill({
          status: 200,
          contentType: 'text/javascript; charset=utf-8',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: cdnSource
        });
        return true;
      }
    });
    return { mock, external };
  };
  const chatCalls = (mock) => mock.requests.filter((item) => item.method === 'POST' && item.path === '/api/chat');

  const { mock, external } = await makeMock(semanticStubSource());
  const { page, requests } = mock;
  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.locator('.chat-launcher').click();
    await expectVisible(page.locator('#chat-dialog'), 'free chat dialog');
    await expectText(page.locator('#chat-state-text'), 'Free answers', 'free chat state');
    await expectHidden(page.locator('#chat-keys'), 'free chat keys closed');
    await expectVisible(page.locator('#chat-setup'), 'free chat setup prompt');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isEnabled(), true, 'free input enabled');
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'free send enabled');
    }, 'free chat composer ready');
    assert.equal(await page.evaluate(() => window.NERDVARK_QUICK_ANSWERS?.entries?.length || 0), 10, 'quick-answers.js loads 10 starter entries');
    const flowIds = await page.evaluate(() => Object.keys(window.NERDVARK_GUIDED_FLOWS?.flows || {}).sort());
    assert.deepEqual(flowIds, ['browser-folder-mode', 'connector', 'gemini-key', 'paste-test-key'], 'guided-flows.js loads 4 flows');
    const chipLabels = await page.locator('#chat-starters .chat-chip').evaluateAll((nodes) => nodes.map((node) => node.textContent));
    assert.equal(chipLabels.length, 10, 'ten starter chips');
    for (const label of ['What is Nerdvark?', 'Is the site free?', 'Does AI cost money?', 'Get a free Gemini key', 'Paste and test a key', 'Is my key safe?', 'What is browser folder mode?', 'What is the Connector?', 'What stays on my computer?', 'Windows and Mac?']) {
      assert.ok(chipLabels.includes(label), `starter chip ${label}`);
    }
    assert.equal(requests.filter((item) => item.path === '/api/chat').length, 0, 'no chat requests at open');
    await expectVisible(page.locator('#chat-meaning-toggle'), 'meaning toggle');
    await expectText(page.locator('#chat-meaning-status'), 'Optional', 'meaning hint');
    assert.equal(external.length, 0, 'meaning model not loaded before click');

    // Starter chip answers in the browser with no key and no server call.
    await page.locator('#chat-starters .chat-chip', { hasText: 'Is the site free?' }).click();
    const freeArticle = page.locator('.chat-msg.is-free[data-free-kind="answer"]').last();
    await expectVisible(freeArticle, 'starter free answer');
    assert.equal(await freeArticle.getAttribute('data-free-id'), 'is-site-free');
    await expectText(freeArticle, 'Yes. You can read the site, open the guides and use these free answers', 'site free answer text');
    await expectText(freeArticle.locator('.chat-tag'), 'Free answer', 'free answer tag');
    await expectText(freeArticle.locator('[data-ask-ai]'), 'Add a key to ask AI', 'no-key handoff label');
    assert.equal(chatCalls(mock).length, 0, 'starter free answer makes no chat request');

    // Exact question, typo tolerance, flow that opens Settings, and links.
    await page.locator('#new-chat').click();
    await expectVisible(page.locator('#chat-starters'), 'starters after reset');
    await page.locator('#chat-input').fill('What is Nerdvark?');
    await page.locator('#chat-send').click();
    const nerdArticle = page.locator('.chat-msg.is-free[data-free-id="what-is-nerdvark"]').last();
    await expectVisible(nerdArticle, 'Nerdvark free answer');
    await expectText(nerdArticle, 'Nerdvark is an AI agent for research, code and messy work.', 'Nerdvark answer copy');
    assert.equal(chatCalls(mock).length, 0, 'Nerdvark free answer makes no chat request');

    await page.locator('#chat-input').fill('how do I paset and tset my key');
    await page.locator('#chat-send').click();
    const pasteArticle = page.locator('.chat-msg.is-free[data-free-id="paste-test-key"]').last();
    await expectVisible(pasteArticle, 'typo-tolerant paste answer');
    await pasteArticle.locator('[data-flow-open="paste-test-key"]').click();
    const pasteFlow = page.locator('.chat-msg.is-flow[data-flow-id="paste-test-key"]');
    await expectVisible(pasteFlow, 'paste/test flow card');
    await expectText(pasteFlow, 'Paste and test a key in Settings', 'paste/test flow title');
    await pasteFlow.locator('.chat-flow-choice', { hasText: 'I have my own key to paste' }).click();
    await expectText(pasteFlow, 'Open Settings / Keys in this chat', 'paste/test flow step');
    await pasteFlow.locator('.chat-flow-action').click();
    await expectVisible(page.locator('#chat-keys'), 'flow opens Settings / Keys');
    await eventually(async () => {
      assert.equal(await page.evaluate(() => document.activeElement?.dataset?.keyInput || ''), 'gemini', 'flow focuses Gemini field');
    }, 'flow Settings focus');
    await page.locator('#chat-keys-done').click();
    await expectHidden(page.locator('#chat-keys'), 'flow Settings / Keys closed');
    await pasteFlow.locator('.chat-flow-close').click();
    await expectHidden(pasteFlow, 'paste/test flow closed');
    assert.equal(chatCalls(mock).length, 0, 'flow makes no chat request');

    await page.locator('#chat-input').fill('Where can I get a free Gemini key?');
    await page.locator('#chat-send').click();
    const gemArticle = page.locator('.chat-msg.is-free[data-free-id="where-gemini-key"]').last();
    await expectVisible(gemArticle, 'Gemini key free answer');
    await expectVisible(gemArticle.locator('.chat-free-link'), 'Gemini key link');
    await gemArticle.locator('[data-flow-open="gemini-key"]').click();
    const gemFlow = page.locator('.chat-msg.is-flow[data-flow-id="gemini-key"]');
    await expectVisible(gemFlow, 'Gemini flow card');
    await expectText(gemFlow, 'Get a free Gemini key', 'Gemini flow title');
    await gemFlow.locator('.chat-flow-choice', { hasText: 'No — show me where to get one' }).click();
    await expectText(gemFlow, 'Open Google AI Studio and sign in', 'Gemini flow signup step');
    await gemFlow.locator('.chat-flow-next').click();
    await expectText(gemFlow, 'Press Create API key', 'Gemini flow create step');
    await gemFlow.locator('.chat-flow-close').click();

    // Close matches show buttons and only answer locally. A miss with no key shows a local fallback.
    await page.locator('#chat-input').fill('key');
    await page.locator('#chat-send').click();
    const closeCard = page.locator('.chat-msg.is-free[data-free-kind="close"]').last();
    await expectVisible(closeCard, 'close match card');
    const matchIds = await closeCard.locator('[data-match-id]').evaluateAll((nodes) => nodes.map((node) => node.dataset.matchId));
    assert.ok(matchIds.includes('where-gemini-key') && matchIds.includes('paste-test-key') && matchIds.includes('key-safe'), 'close matches list key answers');
    assert.equal(chatCalls(mock).length, 0, 'close matches make no chat request');
    await closeCard.locator('[data-match-id="key-safe"]').click();
    const safeArticle = page.locator('.chat-msg.is-free[data-free-id="key-safe"]').last();
    await expectVisible(safeArticle, 'chosen close match answer');
    await expectText(safeArticle, 'Your key is saved in this browser on this device only.', 'key safe answer');
    assert.equal(chatCalls(mock).length, 0, 'close match click makes no chat request');

    await page.locator('#chat-input').fill('How do I fix a squeaky door hinge?');
    await page.locator('#chat-send').click();
    const noMatch = page.locator('.chat-msg.is-free[data-free-kind="no-match"]').last();
    await expectVisible(noMatch, 'no match local fallback');
    await expectText(noMatch, 'I do not have a free answer for that yet.', 'no match copy');
    await expectText(noMatch, 'Free answers still work without a key', 'no key fallback copy');
    const askButton = noMatch.locator('[data-ask-ai]');
    await expectText(askButton, 'Add a key to ask AI', 'no key fallback button');
    assert.equal(chatCalls(mock).length, 0, 'no match without a key makes no chat request');
    await askButton.click();
    await expectVisible(page.locator('#chat-keys'), 'no-key fallback opens Settings');
    await page.locator('#chat-keys-done').click();
    await expectHidden(page.locator('#chat-keys'), 'no-key fallback Settings closed');

    await page.locator('#chat-input').fill('What is the latest AI news today?');
    await page.locator('#chat-send').click();
    const liveFallback = page.locator('.chat-msg.is-free[data-free-kind="no-match"]').last();
    await expectVisible(liveFallback, 'live question fallback without key');
    await expectText(liveFallback, 'That question needs live or current facts.', 'live skipped copy');
    assert.equal(chatCalls(mock).length, 0, 'live question without key makes no chat request');

    // Optional meaning search loads only on click, caches vectors, and offers a close match.
    await page.locator('#chat-meaning-toggle').click();
    await eventually(async () => {
      assert.equal(await page.locator('#chat-meaning-toggle').getAttribute('aria-pressed'), 'true');
      assert.match((await page.locator('#chat-meaning-status').textContent()) || '', /Meaning search is on/);
    }, 'meaning search ready');
    assert.equal(external.length, 1, 'meaning search loaded once from the CDN on click');
    const cache = await readStored(page, 'nerdvark.meaning-cache.v1:Xenova/all-MiniLM-L6-v2');
    assert.ok(cache && cache.includes('stays-local'), 'meaning vectors cached in browser storage');
    await page.locator('#new-chat').click();
    await page.locator('#chat-input').fill('zebra');
    await page.locator('#chat-send').click();
    const semanticCard = page.locator('.chat-msg.is-free[data-free-kind="close"]').last();
    await expectVisible(semanticCard, 'meaning close match card');
    await expectVisible(semanticCard.locator('[data-match-id="stays-local"]'), 'semantic close match for stays-local');
    assert.equal(chatCalls(mock).length, 0, 'meaning match makes no chat request');
    await semanticCard.locator('[data-match-id="stays-local"]').click();
    await expectVisible(page.locator('.chat-msg.is-free[data-free-id="stays-local"]').last(), 'semantic chosen free answer');
    assert.equal(external.length, 1, 'meaning model reused from memory');
    assertNoBrowserErrors('Site free path', mock);
  } finally {
    await mock.context.close();
  }

  // If the optional meaning model cannot load, keywords still answer with no key.
  const failed = await makeMock(semanticStubSource({ fail: true }));
  const failPage = failed.mock.page;
  try {
    await failPage.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await failPage.locator('.chat-launcher').click();
    await expectText(failPage.locator('#chat-state-text'), 'Free answers', 'fallback chat state');
    await failPage.locator('#chat-meaning-toggle').click();
    await eventually(async () => {
      assert.match((await failPage.locator('#chat-meaning-status').textContent()) || '', /not available right now/);
    }, 'meaning failure message');
    assert.equal(await failPage.locator('#chat-meaning-toggle').getAttribute('aria-pressed'), 'false');
    await failPage.locator('#chat-input').fill('Is my key safe?');
    await failPage.locator('#chat-send').click();
    await expectVisible(failPage.locator('.chat-msg.is-free[data-free-id="key-safe"]').last(), 'keyword answer after meaning failure');
    assert.equal(failed.mock.requests.filter((item) => item.path === '/api/chat').length, 0, 'keyword fallback makes no chat request');
    assertNoBrowserErrors('Site free path keyword fallback', failed.mock);
  } finally {
    await failed.mock.context.close();
  }
  console.log('Site chat free path: OK');
}

async function runFreeHandoffCheck(browser, baseUrl) {
  const longReply = `Mocked long reply. ${'detail '.repeat(200)}`;
  const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
    if (entry.method === 'GET' && entry.path === '/api/health') {
      await jsonRoute(route, 200, { ok: true, chat: true, serverKeys: [] });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/misses') {
      await jsonRoute(route, 200, { ok: true, logged: false });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/chat') {
      const last = entry.body?.messages?.at(-1)?.content || '';
      await jsonRoute(route, 200, {
        reply: last.includes('LongTurn') ? longReply : SITE_REPLY,
        sources: [],
        researched: false,
        researchUnavailable: false,
        searchSuggestions: '',
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        usage: { inputTokens: 900, outputTokens: 120 },
        costUsd: 0.0012
      });
      return true;
    }
    return false;
  });
  const { page, requests } = mock;
  const chatCalls = () => requests.filter((item) => item.method === 'POST' && item.path === '/api/chat');
  const waitSendReady = (label) => eventually(async () => {
    assert.equal(await page.locator('#chat-send').isEnabled(), true, label);
  }, label);
  try {
    await page.addInitScript((keys) => {
      window.localStorage.setItem('nerdvark.chat.keys', JSON.stringify(keys));
    }, { gemini: GEMINI_KEY });
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.locator('.chat-launcher').click();
    await expectText(page.locator('#chat-state-text'), 'Live now', 'handoff state with key');
    await expectHidden(page.locator('#chat-keys'), 'handoff keys panel closed');
    await expectHidden(page.locator('#chat-setup'), 'handoff setup hidden with key');

    // Free answer first, then Ask AI instead.
    await page.locator('#chat-input').fill('Is the site free?');
    await page.locator('#chat-send').click();
    const freeArticle = page.locator('.chat-msg.is-free[data-free-id="is-site-free"]').last();
    await expectVisible(freeArticle, 'free answer with AI ready');
    assert.equal(chatCalls().length, 0, 'free answer with a key still makes no chat request');
    const askAi = freeArticle.locator('[data-ask-ai]');
    await expectText(askAi, 'Ask AI instead', 'ask AI button label with key');
    await askAi.click();
    await expectText(page.locator('.chat-answer-meta').last(), 'Answered by Gemini (gemini-3.5-flash-lite)', 'handoff answer meta');
    assert.equal(chatCalls().length, 1, 'Ask AI instead makes one chat request');
    assert.equal(chatCalls()[0].body.messages.at(-1).content, 'Is the site free?', 'handoff sends the free question');
    assert.deepEqual(chatCalls()[0].body.keys, { gemini: GEMINI_KEY });
    assert.equal(await page.locator('.chat-msg.is-user').count(), 1, 'Ask AI instead does not duplicate the user bubble');
    assert.equal('summary' in chatCalls()[0].body, false, 'first handoff has no summary');

    // Close matches stay local until Ask AI instead.
    await waitSendReady('send ready after first handoff');
    await page.locator('#chat-input').fill('key');
    await page.locator('#chat-send').click();
    const closeCard = page.locator('.chat-msg.is-free[data-free-kind="close"]').last();
    await expectVisible(closeCard, 'handoff close matches');
    assert.equal(chatCalls().length, 1, 'close matches do not call AI by themselves');
    await closeCard.locator('[data-ask-ai]').click();
    await eventually(async () => { assert.equal(chatCalls().length, 2); }, 'second handoff request');
    await expectText(page.locator('.chat-answer-meta').last(), 'Answered by Gemini (gemini-3.5-flash-lite)', 'second handoff answer');
    assert.equal(chatCalls()[1].body.messages.at(-1).content, 'key', 'close match handoff sends original question');

    // No confident match with a key hands off automatically.
    await waitSendReady('send ready after second handoff');
    await page.locator('#chat-input').fill('How do I fix a squeaky door hinge?');
    await page.locator('#chat-send').click();
    await eventually(async () => { assert.equal(chatCalls().length, 3); }, 'auto handoff request');
    await expectText(page.locator('.chat-answer-meta').last(), 'Answered by Gemini (gemini-3.5-flash-lite)', 'auto handoff answer');
    assert.equal(chatCalls()[2].body.messages.at(-1).content, 'How do I fix a squeaky door hinge?');
    assert.equal(await page.locator('.chat-msg.is-free[data-free-kind="no-match"]').count(), 0, 'no local fallback when auto-handoff runs');

    // Live-fact questions skip free answers and hand off.
    await waitSendReady('send ready after auto handoff');
    await page.locator('#chat-input').fill('What is the latest AI news today?');
    await page.locator('#chat-send').click();
    await eventually(async () => { assert.equal(chatCalls().length, 4); }, 'live handoff request');
    await expectText(page.locator('.chat-answer-meta').last(), 'Answered by Gemini (gemini-3.5-flash-lite)', 'live handoff answer');
    assert.equal(chatCalls()[3].body.messages.at(-1).content, 'What is the latest AI news today?');

    // Long chat: recent messages only, short older-chat summary, capped stored entries.
    for (let i = 0; i < 10; i += 1) {
      await waitSendReady(`send ready before long turn ${i}`);
      const before = chatCalls().length;
      await page.locator('#chat-input').fill(`LongTurn ${i} ${'x'.repeat(1100)}`);
      await page.locator('#chat-send').click();
      await eventually(async () => { assert.equal(chatCalls().length, before + 1); }, `long turn ${i} request`);
    }
    const lastBody = chatCalls().at(-1).body;
    assert.ok(Array.isArray(lastBody.messages) && lastBody.messages.length <= 8, 'long chat sends at most 8 recent turns');
    assert.ok(lastBody.messages.length >= 5, 'long chat keeps recent turns');
    assert.equal(lastBody.messages.at(-1).role, 'user');
    assert.ok(lastBody.messages.at(-1).content.length <= 1200, 'stored user turn is capped at 1200 chars');
    for (const message of lastBody.messages) {
      if (message.role === 'assistant') assert.ok(message.content.length <= 600, 'stored assistant turn is capped at 600 chars');
    }
    assert.equal(typeof lastBody.summary, 'string', 'long chat sends an older-chat summary');
    assert.ok(lastBody.summary.length > 0 && lastBody.summary.length <= 450, 'summary is short');
    assert.ok(lastBody.summary.includes('Visitor asked'), 'summary describes older turns');
    assert.equal(lastBody.messages.some((message) => message.content.includes('LongTurn 0 ')), false, 'oldest long turn was compacted away');
    assertNoBrowserErrors('Site free handoff', mock);
  } finally {
    await mock.context.close();
  }
  console.log('Site chat free handoff: OK');
}

async function main() {
  const siteServer = await startStaticServer(ROOT);
  const hubServer = await startStaticServer(path.join(REPO_ROOT, 'hub', 'server', 'public'), { '/computer': '/computer.html' });
  let browser = null;
  try {
    try {
      browser = await chromium.launch({ args: ['--disable-gpu'] });
    } catch (error) {
      console.error('Could not start Chromium. Install it once with: npx playwright install chromium');
      console.error(String(error.message).split('\n')[0]);
      process.exitCode = 1;
      return;
    }
    await runSiteCheck(browser, siteServer.url);
    await runFreePathCheck(browser, siteServer.url);
    await runFreeHandoffCheck(browser, siteServer.url);
    await runSiteServerKeyCheck(browser, siteServer.url);
    await runHubCheck(browser, hubServer.url);
    await runHubServerKeyCheck(browser, hubServer.url);
    console.log('BYOK Settings / Keys browser check passed.');
  } finally {
    if (browser) await browser.close();
    await siteServer.close();
    await hubServer.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
