// Local browser check for the BYOK Settings / Keys UI.
// It serves the real site and Hub /computer files on localhost and mocks only the API responses.
// Run: npm run test:ui   (needs Chromium once: npx playwright install chromium)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEMINI_KEY = 'AIzaSyTestGeminiKey1234567890abcdefgh';
const GEMINI_AUTH_KEY = 'AQ.Ab8RN6TestGeminiAuthKey1234567890abcdefghij';
const GROQ_KEY = 'gsk_testgroqkey1234567890abcdefghijkl';
const EXA_KEY = 'exa_test_key_1234567890';
const SAVED_PLACEHOLDER = 'Saved on this device only — paste a new key to replace';
const SITE_REPLY = 'Mocked site reply for the browser check.';
const HUB_REPLY = 'Mocked Hub reply for the browser check.';
const KEY_URL = 'https://aistudio.google.com/app/apikey';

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

async function newMockedPage(browser, baseUrl, handleApi) {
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
      unexpected.push(`external request: ${url.href}`);
      await route.abort();
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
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

async function runSiteCheck(browser, baseUrl) {
  const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
    if (entry.method === 'GET' && entry.path === '/api/health') {
      await jsonRoute(route, 200, { ok: true, chat: true });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/chat') {
      await jsonRoute(route, 200, {
        reply: SITE_REPLY,
        sources: [],
        researched: false,
        researchUnavailable: false,
        searchSuggestions: ''
      });
      return true;
    }
    return false;
  });
  const { page, requests } = mock;
  const gemini = page.locator('#key-gemini');
  const groq = page.locator('#key-groq');
  const exa = page.locator('#key-exa');
  const remove = (name) => page.locator(`#chat-keys [data-remove-key="${name}"]`);
  const saveButton = page.locator('#chat-keys-form button[type="submit"]');

  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.locator('.chat-launcher').click();
    await expectVisible(page.locator('#chat-dialog'), 'site chat dialog');
    await expectText(page.locator('#chat-state-text'), 'Add a key', 'site state without a key');

    // No-key state: setup prompt, free key link, disabled input, open settings panel.
    await expectVisible(page.locator('#chat-keys'), 'site Settings / Keys panel');
    assert.equal(await page.locator('#chat-keys-toggle').getAttribute('aria-expanded'), 'true');
    await expectVisible(page.locator('#chat-setup'), 'site no-key setup prompt');
    await expectText(page.locator('#chat-setup'), 'Add your own AI key to chat', 'site setup copy');
    assert.equal(await page.locator(`#chat-setup a[href="${KEY_URL}"]`).count(), 1, 'setup must link to the free Gemini key page');
    assert.equal(await page.locator(`#chat-keys a[href="${KEY_URL}"]`).count(), 1, 'keys panel must link to the free Gemini key page');
    await expectText(page.locator('#chat-keys-note'), 'Saved on this device only', 'site device-only note');
    await expectText(page.locator('.chat-keys-intro'), 'in this browser only', 'site keys intro');
    assert.equal(await page.locator('#chat-input').isDisabled(), true, 'site input is disabled without a key');
    assert.equal(await page.locator('#chat-send').isDisabled(), true, 'site send button is disabled without a key');
    assert.equal(await gemini.inputValue(), '');
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    assert.equal(await exa.getAttribute('placeholder'), 'Paste your Exa key (optional)');
    for (const name of ['gemini', 'groq', 'exa']) {
      assert.equal(await remove(name).isDisabled(), true, `site ${name} Remove key starts disabled`);
    }
    assert.equal(await readStored(page, 'nerdvark.chat.keys'), null);

    // Invalid key: error message, nothing saved.
    await gemini.fill('bad-key');
    await saveButton.click();
    await expectText(page.locator('#chat-key-message'), 'does not look valid', 'site invalid key message');
    assert.match(await page.locator('#chat-key-message').textContent(), /Gemini.*AIza or AQ\./);
    assert.equal(await page.locator('#chat-key-message').evaluate((node) => node.classList.contains('is-error')), true);
    assert.equal(await readStored(page, 'nerdvark.chat.keys'), null);
    assert.equal(await page.locator('#chat-state-text').textContent(), 'Add a key');

    // Save valid keys.
    await gemini.fill(GEMINI_KEY);
    await groq.fill(GROQ_KEY);
    await exa.fill(EXA_KEY);
    await saveButton.click();
    await expectText(page.locator('#chat-key-message'), 'Saved on this device only.', 'site saved key message');
    const siteKeys = { gemini: GEMINI_KEY, groq: GROQ_KEY, exa: EXA_KEY };
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), siteKeys);
    for (const input of [gemini, groq, exa]) {
      assert.equal(await input.inputValue(), '', 'site key input clears after save');
      assert.equal(await input.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    }
    for (const name of ['gemini', 'groq', 'exa']) {
      assert.equal(await remove(name).isEnabled(), true, `site ${name} Remove key is enabled after save`);
    }
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state after save');
    await expectHidden(page.locator('#chat-setup'), 'site setup prompt after save');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isEnabled(), true, 'site input enabled after save');
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send enabled after save');
    }, 'site input ready after save');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(siteKeys), 'site page');

    // Ask a question: keys travel with the request and the mocked reply shows.
    await page.locator('#chat-input').fill('What is mocked?');
    await page.locator('#chat-send').click();
    await expectText(page.locator('#chat-log'), SITE_REPLY, 'site mocked reply');
    const chatCalls = requests.filter((item) => item.method === 'POST' && item.path === '/api/chat');
    assert.equal(chatCalls.length, 1, 'one site chat request');
    assert.deepEqual(Object.keys(chatCalls[0].body).sort(), ['keys', 'messages']);
    assert.deepEqual(chatCalls[0].body.keys, siteKeys);
    assert.deepEqual(chatCalls[0].body.messages.at(-1), { role: 'user', content: 'What is mocked?' });
    assertNoKeyInText(await page.locator('#chat-log').innerText(), Object.values(siteKeys), 'site chat log');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(siteKeys), 'site page after reply');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-send').isEnabled(), true, 'site send enabled after reply');
    }, 'site send ready after reply');

    // Reload: keys persist in localStorage; panel stays closed until asked for.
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

    // Replace the Gemini key with a new-format AQ. auth key.
    await gemini.fill(GEMINI_AUTH_KEY);
    await saveButton.click();
    await expectText(page.locator('#chat-key-message'), 'Saved on this device only.', 'site AQ key saved');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { gemini: GEMINI_AUTH_KEY, groq: GROQ_KEY, exa: EXA_KEY });
    assert.equal(await gemini.inputValue(), '');
    assert.equal(await gemini.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    assertNoKeyInText(await page.locator('body').innerText(), [GEMINI_AUTH_KEY], 'site page after AQ save');

    // Remove keys one by one.
    await remove('exa').click();
    await expectText(page.locator('#chat-key-message'), 'Exa key removed from this browser.', 'site Exa removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { gemini: GEMINI_AUTH_KEY, groq: GROQ_KEY });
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
    await expectText(page.locator('#chat-key-message'), 'Gemini key removed from this browser.', 'site Gemini removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.chat.keys')), { groq: GROQ_KEY });
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await remove('gemini').isDisabled(), true);
    assert.equal(await remove('groq').isEnabled(), true);
    await expectText(page.locator('#chat-state-text'), 'Live now', 'site state with Groq only');

    await remove('groq').click();
    await expectText(page.locator('#chat-key-message'), 'Groq key removed from this browser.', 'site Groq removed');
    assert.equal(await readStored(page, 'nerdvark.chat.keys'), null);
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    for (const name of ['gemini', 'groq', 'exa']) {
      assert.equal(await remove(name).isDisabled(), true, `site ${name} Remove key disabled after removing all keys`);
    }
    await expectText(page.locator('#chat-state-text'), 'Add a key', 'site state after removing all keys');
    await expectVisible(page.locator('#chat-setup'), 'site setup prompt after removing all keys');
    await eventually(async () => {
      assert.equal(await page.locator('#chat-input').isDisabled(), true, 'site input disabled after removing all keys');
      assert.equal(await page.locator('#chat-send').isDisabled(), true, 'site send disabled after removing all keys');
    }, 'site input disabled after removing all keys');

    assertNoBrowserErrors('Site chat', mock);
  } finally {
    await mock.context.close();
  }
  console.log('Site chat Settings / Keys: OK');
}

async function runHubCheck(browser, baseUrl) {
  const now = Date.now();
  const mock = await newMockedPage(browser, baseUrl, async (route, entry) => {
    if (entry.method === 'GET' && entry.path === '/api/devices') {
      await jsonRoute(route, 200, {
        devices: [{ id: 'dev1', name: 'Test PC', folderLabel: 'Notes', online: true, lastSeenAt: now, createdAt: now }]
      });
      return true;
    }
    if (entry.method === 'POST' && entry.path === '/api/computer/ask') {
      await jsonRoute(route, 200, {
        status: 'answered',
        reply: HUB_REPLY,
        snippetCount: 1,
        device: { id: 'dev1', name: 'Test PC' }
      });
      return true;
    }
    return false;
  });
  const { page, requests } = mock;
  const gemini = page.locator('#key-gemini');
  const groq = page.locator('#key-groq');
  const remove = (name) => page.locator(`[data-remove-key="${name}"]`);
  const message = page.locator('#key-message');
  const askButton = page.locator('#ask-button');

  try {
    await page.goto(`${baseUrl}/computer`, { waitUntil: 'load' });
    await expectVisible(page.locator('#chat-view'), 'Hub computer view');
    await expectText(page.locator('#device-summary'), 'Test PC is online', 'Hub device summary');
    await expectText(page.locator('#device-summary'), 'Folder label: Notes', 'Hub folder label');
    assert.equal(await page.locator('#device-select option').textContent(), 'Test PC — online');

    // No-key state: keys card has the note and free key link; Ask is disabled.
    await expectVisible(page.locator('#keys-title'), 'Hub Settings / Keys heading');
    await expectText(page.locator('#key-note'), 'Saved on this device only. Keys are never stored on the Hub.', 'Hub device-only note');
    await expectText(page.locator('#key-note').locator('xpath=..'), 'Keys stay in this browser only', 'Hub keys intro');
    assert.equal(await page.locator(`a[href="${KEY_URL}"]`).count(), 1, 'Hub must link to the free Gemini key page');
    assert.equal(await gemini.inputValue(), '');
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    for (const name of ['gemini', 'groq']) {
      assert.equal(await remove(name).isDisabled(), true, `Hub ${name} Remove key starts disabled`);
    }
    assert.equal(await askButton.isDisabled(), true, 'Hub Ask is disabled without a key');
    assert.equal(await readStored(page, 'nerdvark.hub.keys'), null);

    // Invalid key: error message, nothing saved, Ask stays disabled.
    await gemini.fill('bad-key');
    await page.locator('#save-keys').click();
    await expectText(message, 'does not look valid', 'Hub invalid key message');
    assert.match(await message.textContent(), /Gemini.*AIza or AQ\./);
    assert.equal(await message.evaluate((node) => node.classList.contains('error')), true);
    assert.equal(await readStored(page, 'nerdvark.hub.keys'), null);
    assert.equal(await askButton.isDisabled(), true);

    // Save valid keys, including a new-format Gemini AQ. auth key.
    await gemini.fill(GEMINI_AUTH_KEY);
    await groq.fill(GROQ_KEY);
    await page.locator('#save-keys').click();
    await expectText(message, 'Saved on this device only.', 'Hub saved key message');
    assert.equal(await message.evaluate((node) => node.classList.contains('ok')), true);
    const hubKeys = { gemini: GEMINI_AUTH_KEY, groq: GROQ_KEY };
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), hubKeys);
    for (const input of [gemini, groq]) {
      assert.equal(await input.inputValue(), '', 'Hub key input clears after save');
      assert.equal(await input.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    }
    for (const name of ['gemini', 'groq']) {
      assert.equal(await remove(name).isEnabled(), true, `Hub ${name} Remove key is enabled after save`);
    }
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub Ask enabled after save');
    }, 'Hub Ask enabled after save');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page');

    // Ask: aiKeys travel with the request and the mocked answer shows.
    await page.locator('#question').fill('What is mocked?');
    await expectText(page.locator('#question-count'), '15', 'Hub question counter');
    await askButton.click();
    await expectVisible(page.locator('#response'), 'Hub response panel');
    await expectText(page.locator('#response-title'), 'Answer', 'Hub response title');
    await expectText(page.locator('#response-text'), HUB_REPLY, 'Hub mocked answer');
    await expectText(page.locator('#response-meta'), '1 approved snippet', 'Hub response meta');
    await expectText(page.locator('#response-meta'), 'Test PC', 'Hub response device');
    const askCalls = requests.filter((item) => item.method === 'POST' && item.path === '/api/computer/ask');
    assert.equal(askCalls.length, 1, 'one Hub ask request');
    assert.deepEqual(Object.keys(askCalls[0].body).sort(), ['aiKeys', 'deviceId', 'question']);
    assert.deepEqual(askCalls[0].body, { deviceId: 'dev1', question: 'What is mocked?', aiKeys: hubKeys });
    assert.equal(await page.locator('#question').inputValue(), '', 'Hub question clears after answer');
    assert.equal(await page.locator('#question-count').textContent(), '0');
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page after answer');
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub Ask enabled after answer');
    }, 'Hub Ask ready after answer');

    // Reload: keys persist in localStorage; Ask stays enabled.
    await page.reload({ waitUntil: 'load' });
    await expectVisible(page.locator('#chat-view'), 'Hub computer view after reload');
    await eventually(async () => {
      assert.equal(await askButton.isEnabled(), true, 'Hub Ask enabled after reload');
    }, 'Hub Ask enabled after reload');
    await expectHidden(page.locator('#response'), 'Hub response panel after reload');
    assert.equal(await gemini.inputValue(), '', 'Hub key input is empty after reload');
    assert.equal(await gemini.getAttribute('placeholder'), SAVED_PLACEHOLDER);
    assert.equal(await remove('gemini').isEnabled(), true);
    assertNoKeyInText(await page.locator('body').innerText(), Object.values(hubKeys), 'Hub page after reload');

    // Remove Gemini: Groq keeps Ask enabled.
    await remove('gemini').click();
    await expectText(message, 'Gemini key removed from this browser.', 'Hub Gemini removed');
    assert.deepEqual(JSON.parse(await readStored(page, 'nerdvark.hub.keys')), { groq: GROQ_KEY });
    assert.equal(await gemini.getAttribute('placeholder'), 'Paste your Gemini key (starts with AIza or AQ.)');
    assert.equal(await remove('gemini').isDisabled(), true);
    assert.equal(await remove('groq').isEnabled(), true);
    assert.equal(await askButton.isEnabled(), true, 'Hub Ask stays enabled with Groq only');

    // Remove Groq: Ask is disabled and storage is cleared.
    await remove('groq').click();
    await expectText(message, 'Groq key removed from this browser.', 'Hub Groq removed');
    assert.equal(await readStored(page, 'nerdvark.hub.keys'), null);
    assert.equal(await groq.getAttribute('placeholder'), 'Paste your Groq key (starts with gsk_)');
    for (const name of ['gemini', 'groq']) {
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

async function main() {
  const siteServer = await startStaticServer(ROOT);
  const hubServer = await startStaticServer(path.join(ROOT, 'hub', 'public'), { '/computer': '/computer.html' });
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
    await runHubCheck(browser, hubServer.url);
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
