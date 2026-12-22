// Dated price file and cost-estimate checks for the Worker.
// Run: npm run test:worker

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerSource = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8');
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`);
const PRICES = JSON.parse(fs.readFileSync(path.join(ROOT, 'model-prices.json'), 'utf8'));
const GEMINI_KEY = 'AIzaSyTestGeminiKey1234567890abcdefgh';
const OPENROUTER_KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`;

let ipCounter = 0;
const nextIp = () => `203.0.113.${(ipCounter += 1)}`;
const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' }
});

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

const assetsFor = (prices) => ({
  fetch: async () => jsonResponse(prices)
});

const chat = async (body, env) => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = typeof options.body === 'string' ? JSON.parse(options.body) : null;
    calls.push({ url: String(url), body: parsed });
    if (String(url).includes('generativelanguage.googleapis.com')) {
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: 'Priced reply.' }] }, groundingMetadata: {} }],
        usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 1000 }
      });
    }
    if (String(url).includes('openrouter.ai')) {
      return jsonResponse({
        choices: [{ message: { content: 'Provider priced reply.' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0042 }
      });
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
  try {
    const response = await worker.fetch(new Request('https://nerdvark.test/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': nextIp() },
      body: JSON.stringify(body)
    }), env);
    return { response, data: await response.json(), calls };
  } finally {
    globalThis.fetch = original;
  }
};

test('price file is dated and has a source; the Worker has no hardcoded price table', () => {
  assert.equal(PRICES.checkedOn, '2026-12-22');
  assert.match(PRICES.source, /Estimate/i);
  assert.equal(typeof PRICES.models, 'object');
  assert.ok(Array.isArray(PRICES.models.gemini['gemini-3.5-flash-lite']));
  assert.equal(workerSource.includes('MODEL_PRICES'), false, 'hardcoded price table is removed from the Worker');
  assert.equal(workerSource.includes('gemini-3.5-flash-lite\': [0.30, 2.50]'), false);
});

test('fresh dated price estimates cost and returns the checked date', async () => {
  const restore = withFakeDate('2026-12-22T12:00:00Z');
  try {
    const { response, data } = await chat({
      messages: [{ role: 'user', content: 'How should I plan a small move?' }],
      keys: { gemini: GEMINI_KEY }
    }, { ASSETS: assetsFor(PRICES) });
    assert.equal(response.status, 200, data.error);
    // 1000 input * 0.30/1e6 + 1000 output * 2.50/1e6 = 0.0028
    assert.equal(data.costUsd, 0.0028);
    assert.equal(data.costSource, 'list-price');
    assert.equal(data.pricingCheckedOn, '2026-12-22');
  } finally {
    restore();
  }
});

test('a price file older than 90 days returns no estimate', async () => {
  const restore = withFakeDate('2026-12-22T12:00:00Z');
  try {
    const freshAt91 = { ...PRICES, checkedOn: '2026-09-22' }; // 91 days before 2026-12-22
    const { response, data } = await chat({
      messages: [{ role: 'user', content: 'How should I plan a small move?' }],
      keys: { gemini: GEMINI_KEY }
    }, { ASSETS: assetsFor(freshAt91) });
    assert.equal(response.status, 200, data.error);
    assert.equal(data.costUsd, null, 'stale list price must not produce a number');
    assert.equal(data.costSource, null);
    assert.equal(data.pricingCheckedOn, null);
    assert.deepEqual(data.usage, { inputTokens: 1000, outputTokens: 1000 });

    const at90 = { ...PRICES, checkedOn: '2026-09-23' }; // 90 days before 2026-12-22
    const second = await chat({
      messages: [{ role: 'user', content: 'How should I plan a small move?' }],
      keys: { gemini: GEMINI_KEY }
    }, { ASSETS: assetsFor(at90) });
    assert.equal(second.data.costUsd, 0.0028, '90-day-old price is still fresh');
    assert.equal(second.data.pricingCheckedOn, '2026-09-23');
  } finally {
    restore();
  }
});

test('missing model price and missing price file return Cost unknown data, not a number', async () => {
  const restore = withFakeDate('2026-12-22T12:00:00Z');
  try {
    const unknown = await chat({
      messages: [{ role: 'user', content: 'How should I plan a small move?' }],
      keys: { gemini: GEMINI_KEY },
      models: { gemini: 'gemini-unknown-future-model' }
    }, { ASSETS: assetsFor(PRICES) });
    assert.equal(unknown.response.status, 200);
    assert.equal(unknown.data.costUsd, null);
    assert.equal(unknown.data.costSource, null);
    assert.equal(unknown.data.pricingCheckedOn, '2026-12-22');

    const noAssets = await chat({
      messages: [{ role: 'user', content: 'How should I plan a small move?' }],
      keys: { gemini: GEMINI_KEY }
    }, {});
    assert.equal(noAssets.response.status, 200);
    assert.equal(noAssets.data.costUsd, null);
    assert.equal(noAssets.data.costSource, null);
    assert.equal(noAssets.data.pricingCheckedOn, null);
  } finally {
    restore();
  }
});

test('provider-reported cost wins even when the list price file is stale', async () => {
  const restore = withFakeDate('2026-12-22T12:00:00Z');
  try {
    const stale = { ...PRICES, checkedOn: '2025-01-01' };
    const { response, data } = await chat({
      messages: [{ role: 'user', content: 'Tell me about migration routes.' }],
      keys: { openrouter: OPENROUTER_KEY }
    }, { ASSETS: assetsFor(stale) });
    assert.equal(response.status, 200, data.error);
    assert.equal(data.provider, 'openrouter');
    assert.equal(data.costUsd, 0.0042);
    assert.equal(data.costSource, 'provider');
    assert.equal(data.pricingCheckedOn, null);
  } finally {
    restore();
  }
});
