// Optional browser smoke test. Build first (npm run build), then:
//   npm run test:ui
// Needs Playwright Chromium. The external AI and lookup calls are mocked with
// route handlers, so no real key or network access is used or needed.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(SITE_ROOT, '..');
const PORT = Number(process.env.NV_UI_PORT || 4399);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.NV_UI_SHOTS || '';
const GEMINI_KEY = 'AIza-fake-ui-key-0001';
const GROQ_KEY = 'gsk_fake_ui_key_0002';
const MOCK_GROQ_REPLY = 'Mocked Groq reply with a lime receipt.';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/`);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await sleep(150);
  }
  throw new Error('Preview server did not start.');
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
}

function corsHeaders(route) {
  const requestHeaders = route.request().headers();
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': requestHeaders['access-control-request-headers'] || 'Content-Type, Authorization, x-goog-api-key'
  };
}

async function mockRoutes(context, calls) {
  const fulfillJson = (route, body, status = 200) => route.fulfill({
    status, contentType: 'application/json', headers: corsHeaders(route), body: JSON.stringify(body)
  });

  for (const host of ['https://generativelanguage.googleapis.com/**', 'https://api.groq.com/**']) {
    await context.route(host, async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: corsHeaders(route), body: '' });
        return;
      }
      const provider = host.includes('generativelanguage') ? 'gemini' : 'groq';
      calls[provider].push({ headers: request.headers(), body: request.postDataJSON() });
      if (provider === 'gemini') {
        await fulfillJson(route, { error: { message: 'mock outage' } }, 500);
        return;
      }
      const body = request.postDataJSON();
      const isTest = Array.isArray(body.messages) && body.messages.some((message) => /connection test|Reply with OK/.test(message.content || ''));
      await fulfillJson(route, isTest
        ? { model: 'openai/gpt-oss-20b', choices: [{ message: { content: 'OK' } }] }
        : { model: 'openai/gpt-oss-20b', choices: [{ message: { content: MOCK_GROQ_REPLY } }], usage: { prompt_tokens: 150, completion_tokens: 30 } });
    });
  }

  await context.route('https://api.frankfurter.dev/**', (route) => fulfillJson(route, {
    amount: 1, base: 'USD', date: '2026-12-22', rates: { EUR: 0.9123 }
  }));
  await context.route('https://en.wikipedia.org/**', (route) => fulfillJson(route, { query: { search: [] } }));
  await context.route('https://www.wikidata.org/**', (route) => fulfillJson(route, { search: [] }));
  await context.route('https://api.duckduckgo.com/**', (route) => fulfillJson(route, {}));
}

const input = (page) => page.locator('[data-nv-input]');
const assistants = (page) => page.locator('.nv-msg-assistant');

async function waitForAssistant(page, count) {
  await page.waitForFunction((n) => (
    document.querySelectorAll('.nv-msg-assistant').length >= n
    && !document.querySelector('.nv-send').classList.contains('is-stop')
  ), count, { timeout: 15000 });
}

async function sendWithEnter(page, text) {
  await input(page).fill(text);
  await input(page).press('Enter');
}

async function run() {
  await fs.access(path.join(SITE_ROOT, 'dist', 'index.html')).catch(() => {
    throw new Error('site/dist is missing. Run "npm run build" first.');
  });
  if (SHOTS) await fs.mkdir(SHOTS, { recursive: true });

  const server = spawn(process.execPath, ['site/scripts/preview.mjs', '--port', String(PORT)], {
    cwd: REPO_ROOT,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });

  let browser;
  const pageErrors = [];
  try {
    await waitForServer();
    browser = await chromium.launch({ headless: true });

    // ---------- Desktop ----------
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const calls = { gemini: [], groq: [] };
    await mockRoutes(context, calls);
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(`desktop: ${error.message}`));

    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    assert.match(await page.title(), /Nerdvark — Digs deeper\. Shows its work\./);
    assert.equal(await page.locator('.nv-launcher').isVisible(), true, 'launcher is visible on the landing page');
    assert.equal(await page.locator('#nv-chat').isVisible(), false, 'chat starts closed');
    assert.match(await page.locator('.hero h1').innerText(), /Curiosity in\.[\s\S]*nerdvark\.[\s\S]*Clarity out\./);
    await page.waitForTimeout(1200);
    await shot(page, '01-landing-light.png');

    // Open the floating chat.
    await page.locator('.nv-launcher').click();
    await page.locator('#nv-chat').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.nv-launcher').isVisible(), false, 'launcher hides while chat is open');
    assert.match(await page.locator('[data-nv-chain]').innerText(), /No AI key yet: free library and web lookups only/);
    assert.match(await page.locator('[data-nv-badge]').innerText(), /No key · free layers only/);
    assert.equal(await page.locator('.nv-chip').count(), 5, 'five starter questions are shown');
    assert.match(await page.locator('.nv-welcome').innerText(), /Curiosity in\./);
    await input(page).focus();

    // 1. Free library answer.
    await sendWithEnter(page, 'What is Nerdvark?');
    await waitForAssistant(page, 1);
    let bubble = assistants(page).nth(0).locator('.nv-bubble');
    await bubble.waitFor();
    assert.match(await bubble.innerText(), /small, standalone website that digs deeper and shows its work/i);
    assert.match(await bubble.locator('.nv-receipt').textContent(), /Step 1 · Free library/);
    assert.match(await bubble.locator('.nv-receipt').textContent(), /checked 2026-12-23/);
    assert.equal(await bubble.locator('.nv-receipt a').getAttribute('href'), '/answers/what-is-nerdvark/');
    assert.match(await page.locator('.nv-msg-user .nv-bubble').first().innerText(), /What is Nerdvark\?/);

    // 2. Free lookup answer + cached repeat.
    await sendWithEnter(page, '100 USD to EUR');
    await waitForAssistant(page, 2);
    bubble = assistants(page).nth(1).locator('.nv-bubble');
    assert.match(await bubble.innerText(), /100 USD = 91\.23 EUR/);
    assert.match(await bubble.locator('.nv-receipt').textContent(), /Step 2 · Web lookup/);
    assert.match(await bubble.locator('.nv-receipt').textContent(), /Frankfurter/);
    assert.match(await bubble.locator('.nv-receipt').textContent(), /fetched 20\d\d-\d\d-\d\d/);
    assert.equal(await bubble.locator('.nv-receipt a').getAttribute('href'), 'https://frankfurter.dev/');
    assert.equal(await bubble.locator('.nv-receipt a').getAttribute('target'), '_blank');

    await sendWithEnter(page, '100 USD to EUR');
    await waitForAssistant(page, 3);
    bubble = assistants(page).nth(2).locator('.nv-bubble');
    assert.match(await bubble.locator('.nv-receipt').textContent(), /cached/, 'repeat lookup is served from the browser cache');
    // 3. Instant answer: worked out on the device, no network, no cache, no source link.
    await sendWithEnter(page, 'What is 15% of 80?');
    await waitForAssistant(page, 4);
    bubble = assistants(page).nth(3).locator('.nv-bubble');
    assert.match(await bubble.innerText(), /15% of 80 is 12\./);
    const instantReceipt = await bubble.locator('.nv-receipt').textContent();
    assert.match(instantReceipt, /Step 2 · Instant answer/);
    assert.match(instantReceipt, /Nerdvark calculator/);
    assert.match(instantReceipt, /worked out on this device/);
    assert.equal(await bubble.locator('.nv-receipt a').count(), 0, 'instant answers have no source link');
    await shot(page, '02-chat-light.png');

    // 4. No key: explicit no-fit + key offer.
    await sendWithEnter(page, 'Write a haiku about databases storing cheese');
    await waitForAssistant(page, 5);
    bubble = assistants(page).nth(4).locator('.nv-bubble');
    assert.match(await bubble.innerText(), /no AI key is saved in this browser yet/);
    assert.match(await bubble.locator('.nv-receipt').textContent(), /Free steps/);
    assert.equal(await bubble.locator('[data-nv-open-keys]').isVisible(), true);

    // Clicking the key offer opens Settings → Keys.
    await bubble.locator('[data-nv-open-keys]').click();
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('details[data-group="keys"]').getAttribute('open'), '');
    const groupTitles = await page.locator('.nv-group > summary').allInnerTexts();
    assert.deepEqual(groupTitles.map((text) => text.replace(/[+–]$/, '').trim()), ['Appearance', 'Chat', 'Privacy and data', 'Keys', 'Account', 'FAQ', 'Shortcuts']);
    assert.equal(await page.locator('[data-key-card]').count(), 13, 'all 13 providers have a key card');

    // Save keys: Gemini (will fail with HTTP 500) and Groq (backup).
    await page.locator('[data-nv-key-input="gemini"]').fill(GEMINI_KEY);
    await page.locator('[data-nv-save-key="gemini"]').click();
    await page.waitForFunction(() => document.querySelector('[data-key-card="gemini"] .nv-pill')?.classList.contains('is-on'));
    let storedKeys = await page.evaluate(() => JSON.parse(localStorage.getItem('nerdvark.keys.v1') || '{}'));
    assert.equal(storedKeys.gemini, GEMINI_KEY);

    await page.locator('[data-nv-key-input="groq"]').fill(GROQ_KEY);
    await page.locator('[data-nv-save-key="groq"]').click();
    await page.waitForFunction(() => document.querySelector('[data-key-card="groq"] .nv-pill')?.classList.contains('is-on'));
    storedKeys = await page.evaluate(() => JSON.parse(localStorage.getItem('nerdvark.keys.v1') || '{}'));
    assert.equal(storedKeys.groq, GROQ_KEY);
    assert.equal(await page.locator('[data-nv-key-input="gemini"]').inputValue(), '', 'saved keys are not re-filled into the inputs');
    assert.equal(await page.locator('[data-nv-chain]').innerText(), 'Tries: Gemini then Groq');
    assert.equal(await page.locator('[data-nv-badge]').innerText(), 'Gemini · gemini-3.5-flash-lite');

    // Test each key: Groq replies OK, Gemini returns HTTP 500 with a plain hint.
    await page.locator('[data-nv-test-key="groq"]').click();
    await page.waitForFunction(() => document.querySelector('[data-nv-key-status="groq"]')?.classList.contains('is-ok'));
    assert.match(await page.locator('[data-nv-key-status="groq"]').innerText(), /Works — the model replied: OK/);
    await page.locator('[data-nv-test-key="gemini"]').click();
    await page.waitForFunction(() => document.querySelector('[data-nv-key-status="gemini"]')?.classList.contains('is-err'));
    assert.match(await page.locator('[data-nv-key-status="gemini"]').innerText(), /HTTP 500: mock outage/);
    assert.match(await page.locator('[data-nv-key-status="gemini"]').innerText(), /Next step|Settings → Keys|Check the key|try again/i);

    // Fallback order: move Gemini down with the accessible arrow, then back up.
    await page.locator('[data-nv-order="keys"] button[data-nv-move="down"][data-id="gemini"]').click();
    let order = await page.evaluate(() => JSON.parse(localStorage.getItem('nerdvark.settings.v1')).fallbackOrder);
    assert.equal(order[0], 'groq');
    assert.equal(order[1], 'gemini');
    await page.locator('[data-nv-order="keys"] button[data-nv-move="up"][data-id="gemini"]').click();
    order = await page.evaluate(() => JSON.parse(localStorage.getItem('nerdvark.settings.v1')).fallbackOrder);
    assert.equal(order[0], 'gemini');
    assert.match(await page.locator('[data-nv-settings-status]').innerText(), /Moved Gemini up\. Fallback order saved\./);

    // Account: on-device profile.
    await page.locator('details[data-group="account"] summary').click();
    await page.locator('[data-nv-profile-name]').fill('Zach');
    await page.locator('input[name="nv-profile-color"][value="sky"]').check({ force: true });
    const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('nerdvark.profile.v1')));
    assert.deepEqual(profile, { name: 'Zach', color: 'sky' });
    assert.equal(await page.locator('[data-nv-avatar]').innerText(), 'Z');

    // Appearance: dark, contrast accent, large text, reduced motion.
    await page.locator('details[data-group="appearance"] summary').click();
    await page.locator('input[name="nv-theme"][value="dark"]').check({ force: true });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await page.locator('input[name="nv-accent"][value="contrast"]').check({ force: true });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'contrast');
    await page.locator('input[name="nv-size"][value="lg"]').check({ force: true });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.text), 'lg');
    await page.locator('[data-nv-reduce-motion]').check({ force: true });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'reduce');

    // Chat settings: default model, send key, voice, custom instructions.
    await page.locator('details[data-group="chat"] summary').click();
    await page.locator('[data-nv-default-provider]').selectOption('groq');
    assert.equal(await page.locator('[data-nv-chain]').innerText(), 'Tries: Groq then Gemini');
    await page.locator('[data-nv-default-provider]').selectOption('gemini');
    assert.equal(await page.locator('[data-nv-chain]').innerText(), 'Tries: Gemini then Groq');
    await page.locator('[data-nv-send-key]').selectOption('ctrl-enter');
    await page.locator('[data-nv-voice]').selectOption('full');
    await page.locator('[data-nv-custom]').fill('Use plain words.');
    assert.equal(await page.locator('[data-nv-custom-count]').innerText(), '16 / 500');
    await page.locator('[data-nv-custom]').fill('x'.repeat(560));
    assert.equal((await page.locator('[data-nv-custom]').inputValue()).length, 500, 'custom instructions input caps at 500');
    await page.locator('[data-nv-custom]').fill('Use plain words.');
    await shot(page, '03-settings-dark.png');

    // Close settings with Escape.
    await page.keyboard.press('Escape');
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'hidden' });

    // Send key Ctrl+Enter: Enter adds a newline and does not send; Ctrl+Enter sends.
    const beforeAi = await assistants(page).count();
    await input(page).fill('Explain why the sky looks blue in one sentence.');
    await input(page).press('Enter');
    await sleep(150);
    assert.equal(await assistants(page).count(), beforeAi, 'Enter does not send when Ctrl+Enter is the send key');
    assert.match(await input(page).inputValue(), /\n/);
    await input(page).press('Control+Enter');
    await waitForAssistant(page, beforeAi + 1);
    bubble = assistants(page).nth(beforeAi).locator('.nv-bubble');
    assert.match(await bubble.innerText(), new RegExp(MOCK_GROQ_REPLY.replace(/\./g, '\\.')));
    const receiptText = await bubble.locator('.nv-receipt').textContent();
    assert.match(receiptText, /Step 3 · AI/);
    assert.match(receiptText, /Groq · openai\/gpt-oss-20b/);
    assert.match(receiptText, /est\. < \$0\.0001|est\. \$0\.000/);
    assert.match(receiptText, /Tried first: Gemini \(server\)/);

    // The browser called the providers directly with the visitor's keys and voice prompt.
    assert.equal(calls.gemini.length, 2, 'one Test call and one chat call to Gemini');
    assert.equal(calls.groq.length, 2, 'one Test call and one chat call to Groq');
    for (const call of calls.gemini) assert.equal(call.headers['x-goog-api-key'], GEMINI_KEY);
    for (const call of calls.groq) assert.equal(call.headers.authorization, `Bearer ${GROQ_KEY}`);
    const chatBody = calls.groq[calls.groq.length - 1].body;
    assert.match(chatBody.messages[0].content, /Voice level: full nerd/);
    assert.match(chatBody.messages[0].content, /Use plain words\./);
    assert.equal(chatBody.model, 'openai/gpt-oss-20b');
    await shot(page, '04-chat-dark.png');

    // Reload: the open panel, chat history, keys and settings come back from this browser.
    await page.reload({ waitUntil: 'load' });
    await page.locator('#nv-chat').waitFor({ state: 'visible' });
    assert.equal(await assistants(page).count(), beforeAi + 1, 'chats persist across reloads');
    assert.match(await assistants(page).nth(beforeAi).innerText(), new RegExp(MOCK_GROQ_REPLY.replace(/\./g, '\\.')));
    assert.equal(await page.locator('[data-nv-chain]').innerText(), 'Tries: Gemini then Groq');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.text), 'lg');

    // Settings → Privacy and data: temporary chat saves nothing.
    await page.keyboard.press('Alt+s');
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'visible' });
    await page.locator('details[data-group="privacy"] summary').click();
    const savedBeforeTemp = await page.evaluate(() => JSON.parse(localStorage.getItem('nerdvark.chats.v1')).chats[0].messages.length);
    await page.locator('[data-nv-temp-chat]').check({ force: true });
    await page.keyboard.press('Escape');
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.nv-temp').isVisible(), true, 'temporary chat banner is visible');
    assert.match(await page.locator('.nv-welcome').innerText(), /Curiosity in\./);
    await input(page).fill('What is Nerdvark?');
    await page.locator('[data-nv-send]').click();
    await waitForAssistant(page, 1);
    const savedDuringTemp = await page.evaluate(() => JSON.parse(localStorage.getItem('nerdvark.chats.v1')).chats[0].messages.length);
    assert.equal(savedDuringTemp, savedBeforeTemp, 'temporary chat does not save messages');

    // Turn temporary chat off and export the saved chats.
    await page.keyboard.press('Alt+s');
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'visible' });
    await page.locator('details[data-group="privacy"] summary').click();
    await page.locator('[data-nv-temp-chat]').uncheck({ force: true });
    assert.equal(await page.locator('.nv-temp').isVisible(), false);

    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-nv-export-json]').click()
    ]);
    const jsonPath = await jsonDownload.path();
    const jsonText = await fs.readFile(jsonPath, 'utf8');
    const exported = JSON.parse(jsonText);
    assert.equal(exported.kind, 'chat-export');
    assert.equal(exported.chats.length, 1);
    assert.ok(exported.chats[0].messages.length >= 10);
    assert.equal(jsonText.includes(GEMINI_KEY), false, 'JSON export has no key');
    assert.equal(jsonText.includes(GROQ_KEY), false, 'JSON export has no key');
    assert.ok(exported.chats[0].messages.some((message) => message.provider === 'Groq' && message.costUsd > 0));
    assert.match(jsonDownload.suggestedFilename(), /^nerdvark-chats-\d{4}-\d{2}-\d{2}\.json$/);

    const [mdDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-nv-export-md]').click()
    ]);
    const mdText = await fs.readFile(await mdDownload.path(), 'utf8');
    assert.match(mdText, /^# Nerdvark chat export/);
    assert.match(mdText, /\*\*You:\*\*/);
    assert.match(mdText, /Groq · openai\/gpt-oss-20b · est\./);
    assert.equal(mdText.includes(GEMINI_KEY), false, 'Markdown export has no key');
    assert.equal(mdText.includes(GROQ_KEY), false, 'Markdown export has no key');
    assert.match(mdDownload.suggestedFilename(), /^nerdvark-chats-\d{4}-\d{2}-\d{2}\.md$/);

    // Clear saved chats: two-step confirm.
    const clearButton = page.locator('[data-nv-clear-chats]');
    await clearButton.click();
    assert.equal(await clearButton.innerText(), 'Click again to clear all chats');
    await clearButton.click();
    assert.equal(await page.evaluate(() => localStorage.getItem('nerdvark.chats.v1')), null, 'chats cleared from storage');
    assert.ok((await page.locator('[data-nv-settings-status]').innerText()).length > 0);

    // Settings status check for lookup cache clear.
    await page.locator('[data-nv-clear-cache]').click();
    assert.match(await page.locator('[data-nv-settings-status]').innerText(), /Web lookup cache cleared\./);

    await page.keyboard.press('Escape');
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#nv-chat').isVisible(), true);
    await page.keyboard.press('Escape');
    await page.locator('#nv-chat').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.nv-launcher').isVisible(), true, 'Escape closes the chat');
    await page.keyboard.press('Alt+s');
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('[data-nv-settings-layer]').waitFor({ state: 'hidden' });

    // 404 page.
    const notFound = await page.goto(`${BASE}/definitely-not-here/`, { waitUntil: 'load' });
    assert.equal(notFound.status(), 404);
    assert.match(await page.locator('h1').innerText(), /This page went digging\./);
    assert.equal(await page.locator('.nv-launcher').isVisible(), true);
    await context.close();

    // ---------- Mobile ----------
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, hasTouch: true });
    const mobileCalls = { gemini: [], groq: [] };
    await mockRoutes(mobileContext, mobileCalls);
    const mobile = await mobileContext.newPage();
    mobile.on('pageerror', (error) => pageErrors.push(`mobile: ${error.message}`));

    await mobile.goto(`${BASE}/answers/what-is-nerdvark/`, { waitUntil: 'load' });
    assert.match(await mobile.locator('h1').innerText(), /What is Nerdvark\?/);
    assert.equal(await mobile.locator('.answer-cta').isVisible(), true);
    await shot(mobile, '05-mobile-answer.png');
    assert.ok((await mobile.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'answer page has no horizontal overflow');

    // Header "Dig in" opens a full-screen chat on a phone.
    await mobile.locator('.header-inner [data-chat-open]').click();
    await mobile.locator('#nv-chat').waitFor({ state: 'visible' });
    const chatBox = await mobile.locator('#nv-chat').boundingBox();
    assert.ok(chatBox.width >= 389 && chatBox.width <= 391, `chat width fits phone (${chatBox.width})`);
    assert.ok(chatBox.height >= 840 && chatBox.height <= 846, `chat height fits phone (${chatBox.height})`);
    assert.ok(chatBox.x >= -1 && chatBox.x <= 1 && chatBox.y >= -1 && chatBox.y <= 1, 'chat fills the phone screen');
    assert.equal(await input(mobile).isVisible(), true);
    assert.equal(await mobile.locator('[data-nv-send]').isVisible(), true);
    await input(mobile).focus();
    await mobile.locator('.nv-chip').first().click();
    await waitForAssistant(mobile, 1);
    assert.match(await assistants(mobile).first().innerText(), /small, standalone website/);
    assert.ok((await mobile.evaluate(() => document.querySelector('[data-nv-scroll]').scrollWidth)) <= 391, 'chat has no horizontal overflow');
    const inputBox = await input(mobile).boundingBox();
    assert.ok(inputBox.y + inputBox.height <= 845, 'input stays inside the phone viewport');
    await shot(mobile, '06-mobile-chat.png');

    // Mobile settings is full width; Escape closes settings first, then the chat.
    await mobile.locator('[data-nv-settings-open]').click();
    await mobile.locator('[data-nv-settings-layer]').waitFor({ state: 'visible' });
    const settingsBox = await mobile.locator('#nv-settings').boundingBox();
    assert.ok(settingsBox.width >= 389 && settingsBox.width <= 391, 'settings slide-over fits phone width');
    await shot(mobile, '07-mobile-settings.png');
    await mobile.keyboard.press('Escape');
    await mobile.locator('[data-nv-settings-layer]').waitFor({ state: 'hidden' });
    assert.equal(await mobile.locator('#nv-chat').isVisible(), true, 'first Escape closes settings only');
    await mobile.keyboard.press('Escape');
    await mobile.locator('#nv-chat').waitFor({ state: 'hidden' });
    assert.equal(await mobile.locator('.nv-launcher').isVisible(), true);

    // ?ask= handoff from an answer page opens the chat with the question ready to send.
    await mobile.goto(`${BASE}/?ask=${encodeURIComponent('How do I paste and test a key?')}`, { waitUntil: 'load' });
    await mobile.locator('#nv-chat').waitFor({ state: 'visible' });
    assert.equal(await input(mobile).inputValue(), 'How do I paste and test a key?');
    assert.equal(mobile.url().includes('ask='), false, 'ask parameter is cleaned from the URL');
    assert.equal(await mobile.locator('.nv-msg-user', { hasText: 'How do I paste and test a key?' }).count(), 0, 'nothing is sent until Dig in is pressed');
    await input(mobile).fill('What is Nerdvark?');
    await mobile.locator('[data-nv-send]').click();
    await mobile.waitForFunction(() => document.querySelectorAll('.nv-msg-assistant').length >= 2);

    // Mobile nav menu on the landing page (chat is remembered open, so close it first).
    await mobile.goto(`${BASE}/`, { waitUntil: 'load' });
    await mobile.locator('#nv-chat').waitFor({ state: 'visible' });
    await mobile.keyboard.press('Escape');
    await mobile.locator('#nv-chat').waitFor({ state: 'hidden' });
    await mobile.locator('.nav-toggle').click();
    assert.equal(await mobile.locator('.nav-toggle').getAttribute('aria-expanded'), 'true');
    assert.equal(await mobile.locator('#nav-menu').isVisible(), true);
    await mobile.locator('.nav-toggle').click();
    assert.equal(await mobile.locator('#nav-menu').isVisible(), false);
    assert.ok((await mobile.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'landing page has no horizontal overflow on phone');
    await mobile.waitForTimeout(1200);
    await shot(mobile, '08-mobile-landing.png');
    await mobileContext.close();

    assert.deepEqual(pageErrors, [], 'no uncaught page errors');
    console.log('UI smoke passed: desktop chat, lookups, cache, keys, fallback, settings, temp chat, exports, 404, mobile chat/settings, ?ask= handoff.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
    if (pageErrors.length) console.error(pageErrors.join('\n'));
    if (process.exitCode && process.exitCode !== 0) console.error(serverLog.slice(-1500));
  }
}

run().catch((error) => {
  console.error('UI smoke failed:', error);
  process.exitCode = 1;
});
