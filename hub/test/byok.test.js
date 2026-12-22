import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnswerer } from '../src/ai.js';
import { estimateCostUsd, sanitizeModels, testProviderKey } from '../src/ai-keys.js';
import {
  TEST_ANTHROPIC_KEY,
  TEST_EXA_KEY,
  TEST_FREEBUFF_KEY,
  TEST_GEMINI_KEY,
  TEST_GROQ_KEY,
  TEST_OPENAI_KEY,
  TEST_OPENROUTER_KEY,
  TEST_SERPER_KEY,
  TEST_TAVILY_KEY,
  VirtualAuthenticator,
  createTestHub,
  pairDevice,
  registerUser
} from './helpers.js';

const config = {
  geminiModel: 'gemini-test',
  groqModel: 'groq-test',
  openrouterModel: 'openrouter-test',
  anthropicModel: 'anthropic-test',
  openaiModel: 'openai-test',
  freebuffModel: 'freebuff-test',
  aiTimeoutMs: 5000,
  keyTestTimeoutMs: 5000,
  serverKeys: {}
};
const question = 'When is the launch date?';
const snippets = [{ file: 'notes/launch.md', text: 'The launch date is 14 March.' }];

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data
});

const recordFetch = (handler) => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = options?.body ? JSON.parse(options.body) : null;
    calls.push({ url, options, body });
    return handler(url, body, calls.length);
  };
  return { calls, fetchImpl };
};

test('OpenAI Responses API answers with a visitor key, model override, usage and rough cost; no web tools in Hub mode', async () => {
  const openai = recordFetch((url) => {
    if (url === 'https://api.openai.com/v1/responses') {
      return jsonResponse({
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'OpenAI says 14 March. [1]' }] }],
        usage: { input_tokens: 1_000_000, output_tokens: 1_000_000 }
      });
    }
    throw new Error(`unexpected call: ${url}`);
  });
  const answerer = createAnswerer(config, { fetchImpl: openai.fetchImpl });
  const result = await answerer.answer({
    question,
    snippets,
    aiKeys: { openai: TEST_OPENAI_KEY },
    models: { openai: 'gpt-6.2-sol' }
  });
  assert.equal(result.provider, 'openai');
  assert.equal(result.model, 'gpt-6.2-sol');
  assert.equal(result.reply, 'OpenAI says 14 March.');
  assert.deepEqual(result.usage, { inputTokens: 1_000_000, outputTokens: 1_000_000 });
  assert.equal(result.costUsd, 12);
  const call = openai.calls[0];
  assert.equal(call.options.headers.Authorization, `Bearer ${TEST_OPENAI_KEY}`);
  assert.equal(call.body.model, 'gpt-6.2-sol');
  assert.equal(typeof call.body.instructions, 'string');
  assert.match(call.body.input[0].content, /The launch date is 14 March\./);
  assert.equal('tools' in call.body, false);
});

test('Freebuff is the last LLM fallback, uses its own endpoint and reports no cost', async () => {
  const fake = recordFetch((url) => {
    if (url === 'https://api.openai.com/v1/responses') return jsonResponse({ error: 'bad key' }, 401);
    if (url === 'https://api.freebuff.page/v1/chat/completions') {
      return jsonResponse({
        choices: [{ message: { content: 'Freebuff says 14 March.' } }],
        usage: { prompt_tokens: 100, completion_tokens: 20 }
      });
    }
    throw new Error(`unexpected call: ${url}`);
  });
  const answerer = createAnswerer(config, { fetchImpl: fake.fetchImpl });
  const result = await answerer.answer({
    question,
    snippets,
    aiKeys: { openai: TEST_OPENAI_KEY, freebuff: TEST_FREEBUFF_KEY }
  });
  assert.equal(fake.calls.length, 2);
  assert.equal(fake.calls[1].url, 'https://api.freebuff.page/v1/chat/completions');
  assert.equal(fake.calls[1].options.headers.Authorization, `Bearer ${TEST_FREEBUFF_KEY}`);
  assert.equal(fake.calls[1].body.model, 'freebuff-test');
  assert.equal(result.provider, 'freebuff');
  assert.equal(result.model, 'freebuff-test');
  assert.equal(result.reply, 'Freebuff says 14 March.');
  assert.equal(result.costUsd, null);
});

test('server keys fill gaps, visitor keys override the same provider, and chain order is kept', async () => {
  const serverConfig = {
    ...config,
    serverKeys: { gemini: TEST_GEMINI_KEY, groq: TEST_GROQ_KEY, freebuff: TEST_FREEBUFF_KEY }
  };
  const gemini = recordFetch((url, body, count) => {
    if (url.includes('generativelanguage')) return jsonResponse({ candidates: [{ content: { parts: [{ text: 'Gemini server.' }] } }] });
    throw new Error(`unexpected call: ${url}`);
  });
  const answerer = createAnswerer(serverConfig, { fetchImpl: gemini.fetchImpl });
  const first = await answerer.answer({ question, snippets, aiKeys: null });
  assert.equal(first.provider, 'gemini');
  assert.equal(gemini.calls[0].options.headers['x-goog-api-key'], TEST_GEMINI_KEY);

  // Visitor Groq key replaces the server Groq key, but server Gemini is still first in the chain.
  const override = recordFetch((url) => {
    if (url.includes('generativelanguage')) return jsonResponse({ error: 'down' }, 503);
    if (url.includes('api.groq.com')) return jsonResponse({ choices: [{ message: { content: 'Groq visitor.' } }] });
    throw new Error(`unexpected call: ${url}`);
  });
  const overrideAnswerer = createAnswerer(serverConfig, { fetchImpl: override.fetchImpl });
  const second = await overrideAnswerer.answer({ question, snippets, aiKeys: { groq: TEST_GROQ_KEY } });
  assert.equal(second.provider, 'groq');
  assert.equal(override.calls[1].options.headers.Authorization, `Bearer ${TEST_GROQ_KEY}`);

  // A malformed visitor key falls back to the server key instead of being sent.
  const invalidVisitor = recordFetch((url) => {
    if (url.includes('generativelanguage')) return jsonResponse({ candidates: [{ content: { parts: [{ text: 'Gemini server again.' }] } }] });
    throw new Error(`unexpected call: ${url}`);
  });
  const cleanAnswerer = createAnswerer(serverConfig, { fetchImpl: invalidVisitor.fetchImpl });
  const third = await cleanAnswerer.answer({ question, snippets, aiKeys: { gemini: 'not-a-key' } });
  assert.equal(third.provider, 'gemini');
});

test('Serper and Exa can ground Hub answers when selected', async () => {
  const serper = recordFetch((url) => {
    if (url === 'https://google.serper.dev/search') {
      return jsonResponse({ organic: [{ title: 'Serper launch', link: 'https://example.com/serper', snippet: 'Launch is 21 March.' }] });
    }
    if (url.includes('api.groq.com')) {
      return jsonResponse({ choices: [{ message: { content: 'Grounded by Serper.' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    }
    throw new Error(`unexpected call: ${url}`);
  });
  const serperAnswerer = createAnswerer(config, { fetchImpl: serper.fetchImpl });
  const serperResult = await serperAnswerer.answer({ question, snippets, aiKeys: { groq: TEST_GROQ_KEY, serper: TEST_SERPER_KEY } });
  assert.equal(serperResult.provider, 'groq');
  assert.equal(serper.calls[0].options.headers['X-API-KEY'], TEST_SERPER_KEY);
  assert.match(serper.calls[1].body.messages.map((message) => message.content).join('\n'), /Web results from Serper/);
  assert.match(serper.calls[1].body.messages.map((message) => message.content).join('\n'), /Launch is 21 March\./);

  const exa = recordFetch((url) => {
    if (url === 'https://api.exa.ai/search') {
      return jsonResponse({ results: [{ title: 'Exa launch', url: 'https://example.org/exa', text: 'Launch is 28 March.' }] });
    }
    if (url.includes('generativelanguage')) {
      return jsonResponse({ candidates: [{ content: { parts: [{ text: 'Grounded by Exa.' }] } }] });
    }
    throw new Error(`unexpected call: ${url}`);
  });
  const exaAnswerer = createAnswerer(config, { fetchImpl: exa.fetchImpl });
  const exaResult = await exaAnswerer.answer({ question, snippets, aiKeys: { gemini: TEST_GEMINI_KEY, exa: TEST_EXA_KEY } });
  assert.equal(exaResult.provider, 'gemini');
  assert.equal(exa.calls[0].options.headers['x-api-key'], TEST_EXA_KEY);
  const exaPrompt = exa.calls[1].body.contents[0].parts[0].text;
  assert.match(exaPrompt, /Web results from Exa/);
  assert.match(exaPrompt, /Launch is 28 March\./);
});

test('model validation and cost helpers accept safe overrides and report only rough numbers', () => {
  assert.deepEqual(sanitizeModels(null), { models: {}, error: null });
  assert.deepEqual(sanitizeModels({ gemini: 'gemini-2.5-flash-lite', openai: ' gpt-6.1-terra ', unknown: 'ignored' }).models, {
    gemini: 'gemini-2.5-flash-lite',
    openai: 'gpt-6.1-terra'
  });
  assert.ok(sanitizeModels({ gemini: 'bad model name' }).error);
  assert.ok(sanitizeModels({ gemini: '../etc' }).error);
  assert.ok(sanitizeModels({ gemini: 'a'.repeat(101) }).error);
  assert.ok(sanitizeModels(['gemini-2.5-flash-lite']).error);

  const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000 };
  assert.equal(estimateCostUsd('gemini', 'gemini-3.5-flash-lite', usage, null), 2.8);
  assert.equal(estimateCostUsd('gemini', 'gemini-2.5-flash-lite-preview', usage, null), 0.5);
  assert.equal(estimateCostUsd('openai', 'gpt-6.1-terra', usage, null), 6);
  assert.equal(estimateCostUsd('openrouter', 'openrouter/auto', usage, 0.0123), 0.0123);
  assert.equal(estimateCostUsd('openrouter', 'openrouter/auto', usage, null), null);
  assert.equal(estimateCostUsd('freebuff', 'freebuff-test', usage, null), null);
  assert.equal(estimateCostUsd('gemini', 'gemini-3.5-flash-lite', null, null), null);
});

test('testProviderKey checks each provider and reports status without returning the key', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url, options });
    if (url.includes('api.openai.com') && url.endsWith('/gpt-6.1-terra')) return jsonResponse({ id: 'gpt-6.1-terra' });
    if (url.includes('google.serper.dev')) return jsonResponse({ organic: [] }, 401);
    if (url.includes('api.exa.ai')) throw new URIError('network down');
    return jsonResponse({}, 200);
  };
  const ok = await testProviderKey('openai', TEST_OPENAI_KEY, 'gpt-6.1-terra', config, { fetchImpl });
  assert.equal(ok.ok, true);
  assert.match(ok.message, /OpenAI key works/);
  assert.equal(seen[0].options.headers.Authorization, `Bearer ${TEST_OPENAI_KEY}`);

  const rejected = await testProviderKey('serper', TEST_SERPER_KEY, '', config, { fetchImpl });
  assert.equal(rejected.ok, false);
  assert.match(rejected.message, /rejected this key/);
  assert.equal(rejected.message.includes(TEST_SERPER_KEY), false);

  const unreachable = await testProviderKey('exa', TEST_EXA_KEY, '', config, { fetchImpl });
  assert.equal(unreachable.ok, false);
  assert.match(unreachable.message, /Could not reach Exa/);
  assert.equal(unreachable.message.includes(TEST_EXA_KEY), false);

  const missingModel = await testProviderKey('openai', TEST_OPENAI_KEY, 'gpt-6.1-terra', config, {
    fetchImpl: async () => jsonResponse({}, 404)
  });
  assert.equal(missingModel.ok, false);
  assert.match(missingModel.message, /did not find that model/);

  const unknown = await testProviderKey('freebuff', TEST_FREEBUFF_KEY, '', config, { fetchImpl });
  assert.equal(unknown.ok, false);
});

test('Hub /healthz lists server key names only and server keys answer without visitor keys', async () => {
  const { app, db } = await createTestHub({
    env: { GEMINI_API_KEY: TEST_GEMINI_KEY, TAVILY_API_KEY: TEST_TAVILY_KEY, OPENAI_API_KEY: 'bad key', REQUEST_TTL_MS: '30' }
  });
  const health = await app.inject({ method: 'GET', url: '/healthz' });
  assert.equal(health.statusCode, 200);
  assert.deepEqual(health.json().serverKeys.sort(), ['gemini', 'tavily']);
  assert.equal(health.body.includes(TEST_GEMINI_KEY), false);
  assert.equal(health.body.includes(TEST_TAVILY_KEY), false);

  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const device = await pairDevice(app, { cookie: alice.cookie });
  const ask = await app.inject({
    method: 'POST',
    url: '/api/computer/ask',
    headers: { cookie: alice.cookie },
    payload: { deviceId: device.deviceId, question, models: { gemini: 'gemini-2.5-flash-lite' } }
  });
  assert.equal(ask.statusCode, 200, ask.body);
  assert.ok(['waiting_for_device', 'expired'].includes(ask.json().status), ask.body);
  assert.equal(JSON.stringify(db.prepare('SELECT meta_json FROM audit_events').all()).includes(TEST_GEMINI_KEY), false);

  // A visitor key with a bad format is still rejected when server keys exist.
  const bad = await app.inject({
    method: 'POST',
    url: '/api/computer/ask',
    headers: { cookie: alice.cookie },
    payload: { deviceId: device.deviceId, question, aiKeys: { openai: 'bad key' } }
  });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.json().code, 'invalid_ai_key');
  const badModel = await app.inject({
    method: 'POST',
    url: '/api/computer/ask',
    headers: { cookie: alice.cookie },
    payload: { deviceId: device.deviceId, question, models: { gemini: 'bad model' } }
  });
  assert.equal(badModel.statusCode, 400);
  assert.equal(badModel.json().code, 'invalid_model');
  await app.close();
});

test('Hub /api/test-key requires sign-in, checks the key and forwards safe model overrides', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('api.openai.com')) return jsonResponse({ id: 'gpt-6.2-sol' });
    return jsonResponse({});
  };
  const { app } = await createTestHub({ fetchImpl });
  const anon = await app.inject({ method: 'POST', url: '/api/test-key', payload: { provider: 'openai', key: TEST_OPENAI_KEY } });
  assert.equal(anon.statusCode, 401);

  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const ok = await app.inject({
    method: 'POST',
    url: '/api/test-key',
    headers: { cookie: alice.cookie },
    payload: { provider: 'openai', key: TEST_OPENAI_KEY, model: 'gpt-6.2-sol' }
  });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().ok, true);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/models/gpt-6.2-sol');
  assert.equal(ok.body.includes(TEST_OPENAI_KEY), false);

  const malformed = await app.inject({
    method: 'POST',
    url: '/api/test-key',
    headers: { cookie: alice.cookie },
    payload: { provider: 'openai', key: 'nope' }
  });
  assert.equal(malformed.statusCode, 200);
  assert.equal(malformed.json().ok, false);
  assert.equal(calls.length, 1);

  const badModel = await app.inject({
    method: 'POST',
    url: '/api/test-key',
    headers: { cookie: alice.cookie },
    payload: { provider: 'openai', key: TEST_OPENAI_KEY, model: 'bad model' }
  });
  assert.equal(badModel.statusCode, 400);
  const badProvider = await app.inject({
    method: 'POST',
    url: '/api/test-key',
    headers: { cookie: alice.cookie },
    payload: { provider: 'freebuff', key: TEST_FREEBUFF_KEY }
  });
  assert.equal(badProvider.statusCode, 400);
  await app.close();
});

test('Hub browser folder answers use only posted snippets, honor models and merge server keys', async () => {
  const ai = {
    calls: [],
    async answer({ question: asked, snippets: local, aiKeys, models }) {
      this.calls.push({ asked, local, aiKeys: { ...aiKeys }, models: { ...models } });
      return { reply: 'Browser answer.', provider: 'gemini', model: models.gemini || 'gemini-3.5-flash-lite', usage: { inputTokens: 100, outputTokens: 20 }, costUsd: 0.00008 };
    }
  };
  const { app, db } = await createTestHub({ ai, env: { GROQ_API_KEY: TEST_GROQ_KEY } });
  const alice = await registerUser(app, new VirtualAuthenticator(), 'alice');
  const payload = {
    question,
    folderLabel: 'My Notes',
    snippets: [{ file: 'launch.md', text: 'The launch date is 14 March.' }],
    aiKeys: { gemini: TEST_GEMINI_KEY },
    models: { gemini: 'gemini-2.5-flash-lite' }
  };
  const ok = await app.inject({ method: 'POST', url: '/api/computer/ask-local', headers: { cookie: alice.cookie }, payload });
  assert.equal(ok.statusCode, 200, ok.body);
  const body = ok.json();
  assert.equal(body.status, 'answered');
  assert.equal(body.reply, 'Browser answer.');
  assert.equal(body.snippetCount, 1);
  assert.equal(body.mode, 'browser');
  assert.equal(body.provider, 'gemini');
  assert.equal(body.model, 'gemini-2.5-flash-lite');
  assert.deepEqual(body.usage, { inputTokens: 100, outputTokens: 20 });
  assert.equal(body.costUsd, 0.00008);
  assert.deepEqual(ai.calls[0].aiKeys, { gemini: TEST_GEMINI_KEY, groq: TEST_GROQ_KEY });
  assert.deepEqual(ai.calls[0].models, { gemini: 'gemini-2.5-flash-lite' });
  assert.equal(JSON.stringify(body).includes(TEST_GROQ_KEY), false);
  assert.equal(JSON.stringify(db.prepare('SELECT meta_json FROM audit_events').all()).includes('launch date'), false);

  // No visitor keys is fine when the Hub has a server LLM key.
  const serverOnly = await app.inject({
    method: 'POST',
    url: '/api/computer/ask-local',
    headers: { cookie: alice.cookie },
    payload: { question, snippets: payload.snippets }
  });
  assert.equal(serverOnly.statusCode, 200, serverOnly.body);
  assert.deepEqual(ai.calls[1].aiKeys, { groq: TEST_GROQ_KEY });
  await app.close();

  const bare = await createTestHub({ ai });
  const bob = await registerUser(bare.app, new VirtualAuthenticator(), 'bob');
  const noKey = await bare.app.inject({
    method: 'POST',
    url: '/api/computer/ask-local',
    headers: { cookie: bob.cookie },
    payload: { question, snippets: payload.snippets }
  });
  assert.equal(noKey.statusCode, 400);
  assert.equal(noKey.json().code, 'missing_ai_key');
  const badModel = await bare.app.inject({
    method: 'POST',
    url: '/api/computer/ask-local',
    headers: { cookie: bob.cookie },
    payload: { question, snippets: payload.snippets, aiKeys: { gemini: TEST_GEMINI_KEY }, models: { gemini: 'bad model' } }
  });
  assert.equal(badModel.statusCode, 400);
  assert.equal(badModel.json().code, 'invalid_model');
  const badSnippet = await bare.app.inject({
    method: 'POST',
    url: '/api/computer/ask-local',
    headers: { cookie: bob.cookie },
    payload: { question, snippets: [], aiKeys: { gemini: TEST_GEMINI_KEY } }
  });
  assert.equal(badSnippet.statusCode, 400);
  assert.equal(badSnippet.json().code, 'invalid_snippet');
  const tooMany = await bare.app.inject({
    method: 'POST',
    url: '/api/computer/ask-local',
    headers: { cookie: bob.cookie },
    payload: { question, snippets: Array.from({ length: 21 }, (_, i) => ({ file: `f${i}.md`, text: 'x' })), aiKeys: { gemini: TEST_GEMINI_KEY } }
  });
  assert.equal(tooMany.statusCode, 400);
  assert.equal(tooMany.json().code, 'invalid_snippet');
  const unauth = await bare.app.inject({ method: 'POST', url: '/api/computer/ask-local', payload: { question, snippets: payload.snippets } });
  assert.equal(unauth.statusCode, 401);
  await bare.app.close();
});
