import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import {
  PROVIDERS, PROVIDER_IDS, DEFAULT_FALLBACK_ORDER, getProvider, normalizeFallbackOrder, modelFor, baseUrlFor,
  buildProviderChain, describeChain, endpointFor, callProvider, ProviderError, describeProviderError,
  testProviderKey, computeReplyCost, CORS_EXPLANATION, CORS_CHECKED_ON, requestHeadersFor, preflightHeaderNames,
  buildRequestBody
} from '../src/providers.js';
import { evaluatePreflight, responseOriginOk, checkProviderCors, checkAllProviders, CORS_ORIGIN, FAKE_KEY } from '../scripts/check-providers.mjs';
import { formatCost, computeCost } from '../src/pricing.js';
import { makeFetch, textResponse, DAY } from './helpers.mjs';

const EXPECTED_IDS = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai', 'mistral', 'deepseek', 'xai', 'together', 'cerebras', 'cohere', 'perplexity', 'openai-compatible'];

function entryFor(id, overrides = {}) {
  const provider = getProvider(id);
  return {
    providerId: id,
    provider,
    key: `test-${id}-key`,
    baseUrl: provider.baseUrl,
    model: provider.defaultModel,
    ...overrides
  };
}

test('provider catalog supports 13 providers with a default fallback order', () => {
  assert.deepEqual(PROVIDER_IDS, EXPECTED_IDS);
  assert.deepEqual(DEFAULT_FALLBACK_ORDER, EXPECTED_IDS);
  assert.equal(PROVIDERS.length, 13);
  const kinds = Object.fromEntries(PROVIDERS.map((provider) => [provider.id, provider.kind]));
  assert.equal(kinds.gemini, 'gemini');
  assert.equal(kinds.anthropic, 'anthropic');
  assert.equal(kinds.cohere, 'cohere');
  assert.equal(kinds.openrouter, 'openai');
  assert.equal(kinds['openai-compatible'], 'openai');
  assert.equal(getProvider('openai-compatible').generic, true);
  assert.equal(getProvider('nope'), null);
  for (const provider of PROVIDERS) {
    assert.ok(provider.label);
    if (!provider.generic) {
      assert.ok(provider.baseUrl.startsWith('https://'), `${provider.id} has an https base URL`);
      assert.ok(provider.defaultModel, `${provider.id} has a default model`);
      assert.ok(provider.keyUrl.startsWith('https://'), `${provider.id} has a key URL`);
    }
  }
});

test('catalog defaults, model lists and CORS notes match the December 2026 check', async () => {
  const prices = JSON.parse(await fs.readFile(new URL('../model-prices.json', import.meta.url), 'utf8'));
  assert.equal(CORS_CHECKED_ON, DAY);
  const hosted = PROVIDERS.filter((provider) => !provider.generic);
  assert.equal(hosted.length, 12);
  for (const provider of hosted) {
    assert.equal(provider.browserCors, 'allowed', `${provider.id} allows browser calls`);
  }
  assert.equal(getProvider('openai-compatible').browserCors, 'depends');
  assert.match(getProvider('anthropic').browserCorsNote, /anthropic-dangerous-direct-browser-access/);
  assert.match(getProvider('anthropic').browserCorsNote, /zero data retention|customer-managed/i);
  assert.match(getProvider('xai').browserCorsNote, /wildcard/i);
  assert.equal(getProvider('openai').hiddenAuthErrors, true);
  assert.equal(getProvider('cerebras').hiddenAuthErrors, true);
  assert.equal(getProvider('groq').hiddenAuthErrors, undefined);

  const defaults = {
    gemini: 'gemini-3.5-flash-lite', groq: 'openai/gpt-oss-20b', openrouter: 'openrouter/auto',
    anthropic: 'claude-sonnet-5-6', openai: 'gpt-6.1-terra', mistral: 'mistral-small-latest',
    deepseek: 'deepseek-flash', xai: 'grok-4.3', together: 'zai-org/GLM-5.3-Flash',
    cerebras: 'gpt-oss-120b', cohere: 'command-a-03-2025', perplexity: 'perplexity/sonar'
  };
  for (const [id, model] of Object.entries(defaults)) {
    const provider = getProvider(id);
    assert.equal(provider.defaultModel, model, `${id} default model`);
    assert.ok(provider.models.includes(model), `${id} default is in its model list`);
  }

  // Every selectable model of a hosted provider has a price row (OpenRouter routes to other models).
  for (const provider of hosted) {
    if (provider.id === 'openrouter') continue;
    assert.ok(prices.models[provider.id], `${provider.id} has prices`);
    for (const model of provider.models) {
      assert.ok(Array.isArray(prices.models[provider.id][model]), `${provider.id} price for ${model}`);
    }
  }

  // Retired models are no longer offered.
  const allModels = hosted.flatMap((provider) => provider.models);
  for (const gone of ['deepseek-chat', 'deepseek-reasoner', 'grok-4', 'grok-3-mini', 'mistral-medium-latest', 'llama-3.3-70b', 'sonar']) {
    assert.equal(allModels.includes(gone), false, `${gone} is retired`);
  }
});

test('normalizeFallbackOrder keeps known ids, removes duplicates and appends missing providers', () => {
  assert.deepEqual(normalizeFallbackOrder(['groq', 'groq', 'bogus', 'gemini']).slice(0, 3), ['groq', 'gemini', 'openrouter']);
  const order = normalizeFallbackOrder(['groq']);
  assert.equal(order.length, 13);
  assert.equal(new Set(order).size, 13);
  assert.deepEqual(normalizeFallbackOrder(undefined), EXPECTED_IDS);
  assert.deepEqual(normalizeFallbackOrder(null), EXPECTED_IDS);
  assert.deepEqual(normalizeFallbackOrder([]), EXPECTED_IDS);
});

test('buildProviderChain tries default first, then fallback order, skipping missing keys', () => {
  const settings = { defaultProvider: 'gemini', fallbackOrder: ['groq', 'openrouter', 'anthropic', ...EXPECTED_IDS], models: {}, generic: { baseUrl: '', model: '' } };
  const chain = buildProviderChain({ settings, keys: { groq: 'g-key', gemini: 'm-key', anthropic: 'a-key' } });
  assert.deepEqual(chain.map((entry) => entry.providerId), ['gemini', 'groq', 'anthropic']);
  assert.equal(chain[0].key, 'm-key');
  assert.equal(chain[1].model, 'openai/gpt-oss-20b');
  assert.equal(describeChain(chain), 'Tries: Gemini then Groq then Anthropic');

  const two = buildProviderChain({ settings: { ...settings, fallbackOrder: ['groq', ...EXPECTED_IDS] }, keys: { gemini: 'm-key', groq: 'g-key' } });
  assert.deepEqual(two.map((entry) => entry.providerId), ['gemini', 'groq']);
  assert.equal(describeChain(two), 'Tries: Gemini then Groq');

  const one = buildProviderChain({ settings, keys: { groq: 'g-key' } });
  assert.deepEqual(one.map((entry) => entry.providerId), ['groq']);
  assert.equal(describeChain(one), 'Tries: Groq');

  assert.equal(describeChain([]), 'No AI key yet: free library and web lookups only');
  assert.equal(describeChain(null), 'No AI key yet: free library and web lookups only');

  // Default with no key falls back to the visitor's order.
  const noDefaultKey = buildProviderChain({ settings: { ...settings, defaultProvider: 'openai' }, keys: { groq: 'g-key' } });
  assert.deepEqual(noDefaultKey.map((entry) => entry.providerId), ['groq']);

  // Fallback order wins over catalog order when the default has no key.
  const reordered = buildProviderChain({
    settings: { ...settings, defaultProvider: 'openai', fallbackOrder: ['cohere', 'deepseek', ...EXPECTED_IDS] },
    keys: { deepseek: 'd-key', cohere: 'c-key' }
  });
  assert.deepEqual(reordered.map((entry) => entry.providerId), ['cohere', 'deepseek']);
});

test('generic OpenAI-compatible entry needs a base URL and model, and its key is optional', () => {
  const settings = {
    defaultProvider: 'openai-compatible',
    fallbackOrder: ['groq', ...EXPECTED_IDS],
    models: {},
    generic: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model' }
  };
  const chain = buildProviderChain({ settings, keys: { groq: 'g-key' } });
  assert.deepEqual(chain.map((entry) => entry.providerId), ['openai-compatible', 'groq']);
  assert.equal(chain[0].key, '');
  assert.equal(chain[0].baseUrl, 'http://127.0.0.1:1234/v1');
  assert.equal(chain[0].model, 'local-model');
  assert.equal(endpointFor(chain[0]), 'http://127.0.0.1:1234/v1/chat/completions');

  const incomplete = buildProviderChain({ settings: { ...settings, generic: { baseUrl: 'http://127.0.0.1:1234/v1', model: '' } }, keys: {} });
  assert.deepEqual(incomplete, []);

  assert.equal(modelFor(getProvider('gemini'), { models: { gemini: 'custom-gemini' } }), 'custom-gemini');
  assert.equal(modelFor(getProvider('gemini'), {}), 'gemini-3.5-flash-lite');
  assert.equal(baseUrlFor(getProvider('groq'), {}), 'https://api.groq.com/openai/v1');
});

test('endpointFor builds the right URL for each provider kind', () => {
  assert.equal(endpointFor(entryFor('gemini')), 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(endpointFor(entryFor('anthropic')), 'https://api.anthropic.com/v1/messages');
  assert.equal(endpointFor(entryFor('cohere')), 'https://api.cohere.com/v2/chat');
  assert.equal(endpointFor(entryFor('perplexity')), 'https://api.perplexity.ai/v1/agent');
  assert.equal(endpointFor(entryFor('groq')), 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(endpointFor(entryFor('deepseek')), 'https://api.deepseek.com/chat/completions');
  assert.equal(endpointFor(entryFor('openai-compatible', { baseUrl: 'https://example.test/v1/' , model: 'm' })), 'https://example.test/v1/chat/completions');
  assert.equal(endpointFor(entryFor('openai-compatible', { baseUrl: 'https://example.test/v1/chat/completions', model: 'm' })), 'https://example.test/v1/chat/completions');
});

test('callProvider calls Gemini directly from the browser with the x-goog-api-key header', async () => {
  const entry = entryFor('gemini', { key: 'test-gemini-key' });
  const fetchImpl = makeFetch([
    {
      match: 'generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      json: {
        candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'there.', thought: false }, { text: 'thinking', thought: true }] } }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 5 },
        model: 'gemini-3.5-flash-lite'
      }
    }
  ]);
  const messages = [
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hey' },
    { role: 'user', content: 'Bye' }
  ];
  const result = await callProvider(entry, { system: 'SYS', messages, fetchImpl, maxTokens: 300 });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Hello there.');
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 5 });
  const call = fetchImpl.calls[0];
  assert.equal(call.options.method, 'POST');
  assert.equal(call.options.headers['x-goog-api-key'], 'test-gemini-key');
  assert.equal(call.options.headers.Authorization, undefined);
  const body = JSON.parse(call.options.body);
  assert.equal(body.systemInstruction.parts[0].text, 'SYS');
  assert.deepEqual(body.contents.map((item) => item.role), ['user', 'model', 'user']);
  assert.equal(body.contents[0].parts[0].text, 'Hi');
  assert.equal(body.generationConfig.maxOutputTokens, 300);
  assert.equal(body.generationConfig.temperature, 0.6);
});

test('callProvider calls Anthropic with browser-access headers and a top-level system prompt', async () => {
  const entry = entryFor('anthropic', { key: 'test-anthropic-key', model: 'claude-haiku-5-5' });
  const fetchImpl = makeFetch([
    {
      match: 'https://api.anthropic.com/v1/messages',
      json: { content: [{ type: 'text', text: 'Claude reply here.' }], usage: { input_tokens: 20, output_tokens: 7 }, model: 'claude-haiku-5-5' }
    }
  ]);
  const result = await callProvider(entry, { system: 'SYS', messages: [{ role: 'user', content: 'Hi' }], fetchImpl });
  assert.equal(result.text, 'Claude reply here.');
  assert.deepEqual(result.usage, { inputTokens: 20, outputTokens: 7 });
  const call = fetchImpl.calls[0];
  assert.equal(call.options.headers['x-api-key'], 'test-anthropic-key');
  assert.equal(call.options.headers['anthropic-version'], '2026-10-21');
  assert.equal(call.options.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(call.options.headers.Authorization, undefined);
  const body = JSON.parse(call.options.body);
  assert.equal(body.system, 'SYS');
  assert.equal(body.model, 'claude-haiku-5-5');
  assert.equal(body.max_tokens, 1024);
  assert.deepEqual(body.messages, [{ role: 'user', content: 'Hi' }]);
});

test('callProvider calls OpenAI-style, Cohere, Perplexity and generic endpoints', async () => {
  const openaiFetch = makeFetch([
    {
      match: 'https://api.openai.com/v1/chat/completions',
      json: { model: 'gpt-6.1-terra-2026-11', choices: [{ message: { content: 'OpenAI reply.' } }], usage: { prompt_tokens: 11, completion_tokens: 4 } }
    }
  ]);
  const openai = await callProvider(entryFor('openai'), { system: 'SYS', messages: [{ role: 'user', content: 'Hi' }], fetchImpl: openaiFetch });
  assert.equal(openai.text, 'OpenAI reply.');
  assert.equal(openai.model, 'gpt-6.1-terra-2026-11');
  const openaiCall = openaiFetch.calls[0];
  assert.equal(openaiCall.options.headers.Authorization, 'Bearer test-openai-key');
  const openaiBody = JSON.parse(openaiCall.options.body);
  assert.deepEqual(openaiBody.messages, [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'Hi' }]);
  assert.equal(openaiBody.model, 'gpt-6.1-terra');
  assert.equal(openaiBody.stream, false);

  const cohereFetch = makeFetch([
    {
      match: 'https://api.cohere.com/v2/chat',
      json: { message: { content: [{ type: 'text', text: 'Cohere reply.' }] }, usage: { tokens: { input_tokens: 9, output_tokens: 4 } } }
    }
  ]);
  const cohere = await callProvider(entryFor('cohere'), { system: 'SYS', messages: [{ role: 'user', content: 'Hi' }], fetchImpl: cohereFetch });
  assert.equal(cohere.text, 'Cohere reply.');
  assert.deepEqual(cohere.usage, { inputTokens: 9, outputTokens: 4 });
  const cohereCall = cohereFetch.calls[0];
  assert.equal(cohereCall.options.headers.Authorization, 'Bearer test-cohere-key');
  const cohereBody = JSON.parse(cohereCall.options.body);
  assert.deepEqual(cohereBody.messages, [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'Hi' }]);
  assert.equal(cohereBody.stream, false);

  const deepseekFetch = makeFetch([
    {
      match: 'https://api.deepseek.com/chat/completions',
      json: { model: 'deepseek-flash', choices: [{ message: { content: 'DeepSeek reply.' } }], usage: { prompt_tokens: 8, completion_tokens: 3 } }
    }
  ]);
  const deepseek = await callProvider(entryFor('deepseek'), { system: 'SYS', messages: [{ role: 'user', content: 'Hi' }], fetchImpl: deepseekFetch });
  assert.equal(deepseek.text, 'DeepSeek reply.');
  const deepseekCall = deepseekFetch.calls[0];
  assert.equal(deepseekCall.options.headers.Authorization, 'Bearer test-deepseek-key');
  const deepseekBody = JSON.parse(deepseekCall.options.body);
  assert.equal(deepseekBody.model, 'deepseek-flash');
  assert.deepEqual(deepseekBody.thinking, { type: 'disabled' });

  const perplexityFetch = makeFetch([
    {
      match: 'https://api.perplexity.ai/v1/agent',
      json: {
        id: 'resp_1',
        model: 'perplexity/sonar',
        status: 'completed',
        output: [
          { type: 'search_results', results: [{ url: 'https://source.example/one', title: 'Source One' }, { url: 'javascript:alert(1)', title: 'Bad' }] },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Perplexity reply [1].' }] }
        ],
        usage: { input_tokens: 30, output_tokens: 10 }
      }
    }
  ]);
  const perplexity = await callProvider(entryFor('perplexity'), { system: 'SYS', messages: [{ role: 'user', content: 'Hi' }], fetchImpl: perplexityFetch });
  assert.equal(perplexity.text, 'Perplexity reply [1].');
  assert.deepEqual(perplexity.sources, [{ title: 'Source One', url: 'https://source.example/one' }]);
  assert.deepEqual(perplexity.usage, { inputTokens: 30, outputTokens: 10 });
  const perplexityCall = perplexityFetch.calls[0];
  assert.equal(perplexityCall.options.headers.Authorization, 'Bearer test-perplexity-key');
  const perplexityBody = JSON.parse(perplexityCall.options.body);
  assert.deepEqual(perplexityBody, {
    model: 'perplexity/sonar',
    instructions: 'SYS',
    input: [{ type: 'message', role: 'user', content: 'Hi' }],
    tools: [{ type: 'web_search' }],
    stream: false
  });

  const genericFetch = makeFetch([
    {
      match: 'https://my-endpoint.example/v1/chat/completions',
      json: { choices: [{ message: { content: 'Generic reply.' } }] }
    }
  ]);
  const genericEntry = entryFor('openai-compatible', { key: '', baseUrl: 'https://my-endpoint.example/v1', model: 'my-model' });
  const generic = await callProvider(genericEntry, { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: genericFetch });
  assert.equal(generic.text, 'Generic reply.');
  assert.equal(generic.providerLabel, 'OpenAI-compatible');
  assert.equal(generic.model, 'my-model');
  const genericCall = genericFetch.calls[0];
  assert.equal(genericCall.options.headers.Authorization, undefined);
  assert.equal(JSON.parse(genericCall.options.body).model, 'my-model');
});

test('provider errors are classified with plain next steps, including CORS blocks', async () => {
  const cases = [
    { status: 401, body: { error: { message: 'Invalid API key' } }, code: 'auth', retryable: false, text: /HTTP 401: Invalid API key/ },
    { status: 429, body: { error: { message: 'Too many requests' } }, code: 'rate_limit', retryable: true, text: /HTTP 429/ },
    { status: 404, body: { error: { message: 'model not found' } }, code: 'model', retryable: false, text: /HTTP 404/ },
    { status: 500, body: { error: { message: 'server exploded' } }, code: 'server', retryable: true, text: /HTTP 500/ }
  ];
  for (const item of cases) {
    const fetchImpl = makeFetch([{ match: 'api.groq.com', status: item.status, body: JSON.stringify(item.body) }]);
    await assert.rejects(
      () => callProvider(entryFor('groq'), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl }),
      (error) => {
        assert.ok(error instanceof ProviderError);
        assert.equal(error.code, item.code);
        assert.equal(error.status, item.status);
        assert.equal(error.retryable, item.retryable);
        assert.equal(error.providerLabel, 'Groq');
        assert.match(error.message, item.text);
        return true;
      }
    );
  }

  const badJson = makeFetch([{ match: 'api.groq.com', body: '<html>gateway</html>' }]);
  await assert.rejects(() => callProvider(entryFor('groq'), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: badJson }), (error) => error.code === 'bad_response');

  const empty = makeFetch([{ match: 'api.groq.com', json: { choices: [{ message: { content: '' } }] } }]);
  await assert.rejects(() => callProvider(entryFor('groq'), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: empty }), (error) => error.code === 'empty');

  const blocked = makeFetch([{ match: 'generativelanguage.googleapis.com', json: { promptFeedback: { blockReason: 'SAFETY' }, candidates: [] } }]);
  await assert.rejects(() => callProvider(entryFor('gemini'), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: blocked }), (error) => error.code === 'blocked');

  const aborted = makeFetch([{ match: 'api.groq.com', throws: Object.assign(new Error('aborted'), { name: 'AbortError' }) }]);
  await assert.rejects(() => callProvider(entryFor('groq'), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: aborted }), (error) => error.code === 'aborted');

  const offline = makeFetch([{ match: 'api.groq.com', throws: new TypeError('Failed to fetch') }]);
  let networkError = null;
  try {
    await callProvider(entryFor('groq'), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: offline });
  } catch (error) {
    networkError = error;
  }
  assert.ok(networkError instanceof ProviderError);
  assert.equal(networkError.code, 'network');
  assert.equal(networkError.cors, true);
  assert.match(networkError.message, /Groq could not be reached from this browser/);
  const explained = describeProviderError(networkError, getProvider('groq'));
  assert.equal(explained.cors, true);
  assert.match(explained.hint, /CORS is a browser rule/);
  assert.match(explained.hint, /Next step:/);
  assert.ok(CORS_EXPLANATION.startsWith('CORS is a browser rule'));

  const authExplained = describeProviderError(new ProviderError('Groq returned HTTP 401: Invalid API key.', { code: 'auth', providerLabel: 'Groq' }), getProvider('groq'));
  assert.match(authExplained.hint, /Settings → Keys/);
  const generic = describeProviderError(new ProviderError('x', { code: 'network' }), getProvider('openai-compatible'));
  assert.match(generic.hint, /CORS is a browser rule/);
});

test('testProviderKey validates input and sends one tiny test call', async () => {
  const missing = await testProviderKey({ providerId: 'groq', key: '' });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'missing');
  assert.match(missing.error, /Paste a Groq key first/);

  const genericMissing = await testProviderKey({ providerId: 'openai-compatible', baseUrl: '', model: '' });
  assert.equal(genericMissing.ok, false);
  assert.equal(genericMissing.code, 'missing');
  const genericBadUrl = await testProviderKey({ providerId: 'openai-compatible', baseUrl: 'ftp://nope', model: 'm' });
  assert.equal(genericBadUrl.ok, false);
  assert.equal(genericBadUrl.code, 'bad_url');

  const fetchImpl = makeFetch([
    { match: 'api.groq.com/openai/v1/chat/completions', json: { choices: [{ message: { content: 'OK' } }] } }
  ]);
  const ok = await testProviderKey({ providerId: 'groq', key: 'gsk_test_key', fetchImpl });
  assert.equal(ok.ok, true);
  assert.equal(ok.code, 'ok');
  assert.equal(ok.reply, 'OK');
  const body = JSON.parse(fetchImpl.calls[0].options.body);
  assert.equal(body.messages.length, 2);
  assert.match(body.messages[0].content, /connection test/);
  assert.match(body.messages[1].content, /OK/);
  assert.equal(fetchImpl.calls[0].options.headers.Authorization, 'Bearer gsk_test_key');

  const genericFetch = makeFetch([
    { match: 'http://127.0.0.1:1234/v1/chat/completions', json: { choices: [{ message: { content: 'OK' } }] } }
  ]);
  const genericOk = await testProviderKey({ providerId: 'openai-compatible', key: '', baseUrl: 'http://127.0.0.1:1234/v1', model: 'local', fetchImpl: genericFetch });
  assert.equal(genericOk.ok, true);
  assert.equal(genericFetch.calls[0].options.headers.Authorization, undefined);

  const failFetch = makeFetch([{ match: 'api.groq.com', status: 401, json: { error: { message: 'bad key' } } }]);
  const failed = await testProviderKey({ providerId: 'groq', key: 'bad', fetchImpl: failFetch });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'auth');
  assert.match(failed.hint, /Settings → Keys/);

  const corsFetch = makeFetch([{ match: 'my-endpoint.example', throws: new TypeError('Failed to fetch') }]);
  const cors = await testProviderKey({ providerId: 'openai-compatible', key: '', baseUrl: 'https://my-endpoint.example/v1', model: 'm', fetchImpl: corsFetch });
  assert.equal(cors.ok, false);
  assert.equal(cors.cors, true);
  assert.match(cors.hint, /CORS is a browser rule/);
});

test('cost estimates come from the dated price table and say when a model price is not listed', async () => {
  const prices = JSON.parse(await fs.readFile(new URL('../model-prices.json', import.meta.url), 'utf8'));
  assert.equal(prices.checkedOn, DAY);
  const known = computeReplyCost({
    prices, providerId: 'groq', model: 'openai/gpt-oss-20b',
    usage: { inputTokens: 1000, outputTokens: 500 }, promptText: '', replyText: ''
  });
  assert.equal(known.known, true);
  assert.equal(known.estimatedTokens, false);
  assert.ok(Math.abs(known.usd - 0.00035) < 1e-12);
  assert.equal(formatCost(known.usd), '$0.0003');

  const estimated = computeReplyCost({ prices, providerId: 'gemini', model: 'gemini-3.5-flash-lite', usage: {}, promptText: 'a'.repeat(400), replyText: 'b'.repeat(200) });
  assert.equal(estimated.known, true);
  assert.equal(estimated.estimatedTokens, true);
  assert.equal(estimated.inputTokens, 100);
  assert.equal(estimated.outputTokens, 50);
  assert.ok(estimated.usd > 0);

  const unknown = computeReplyCost({ prices, providerId: 'openrouter', model: 'openrouter/auto', usage: {}, promptText: 'hi', replyText: 'there' });
  assert.equal(unknown.known, false);
  assert.equal(unknown.usd, null);
  assert.equal(formatCost(unknown.usd), 'price not listed');

  assert.equal(computeCost({ prices, provider: 'nope', model: 'x', inputTokens: 10, outputTokens: 10 }).known, false);
});

test('Perplexity HTTP 200 failures and missing models become plain provider errors', async () => {
  const failedFetch = makeFetch([
    { match: 'api.perplexity.ai/v1/agent', json: { model: 'perplexity/sonar', status: 'failed', error: { message: 'Search backend unavailable' }, output: [] } }
  ]);
  await assert.rejects(
    () => callProvider(entryFor('perplexity'), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: failedFetch }),
    (error) => {
      assert.ok(error instanceof ProviderError);
      assert.equal(error.code, 'server');
      assert.match(error.message, /Perplexity failed: Search backend unavailable/);
      const info = describeProviderError(error, getProvider('perplexity'));
      assert.match(info.hint, /next provider/);
      return true;
    }
  );

  const badModelFetch = makeFetch([
    { match: 'api.groq.com', status: 400, json: { error: { message: 'The model `retired-model` does not exist', type: 'invalid_request_error' } } }
  ]);
  await assert.rejects(
    () => callProvider(entryFor('groq', { model: 'retired-model' }), { messages: [{ role: 'user', content: 'Hi' }], fetchImpl: badModelFetch }),
    (error) => {
      assert.equal(error.code, 'model');
      assert.match(error.message, /HTTP 400/);
      return true;
    }
  );
});

test('CORS metadata and hints tell the truth for every built-in provider', () => {
  assert.match(CORS_EXPLANATION, /All 12 built-in providers allow browser calls from nerdvark\.com/);
  assert.match(CORS_EXPLANATION, /checked 23 December 2026/);
  const generic = describeProviderError(new ProviderError('x', { code: 'network' }), getProvider('openai-compatible'));
  assert.match(generic.hint, /custom endpoint allows browser calls/);
  const openai = describeProviderError(new ProviderError('x', { code: 'network', providerLabel: 'OpenAI' }), getProvider('openai'));
  assert.match(openai.hint, /OpenAI sometimes hides a key error/);
  assert.match(openai.hint, /Press Test/);
  const cerebras = describeProviderError(new ProviderError('x', { code: 'network', providerLabel: 'Cerebras' }), getProvider('cerebras'));
  assert.match(cerebras.hint, /Cerebras sometimes hides a key error/);
  const groq = describeProviderError(new ProviderError('x', { code: 'network', providerLabel: 'Groq' }), getProvider('groq'));
  assert.match(groq.hint, /All 12 built-in providers allow browser calls/);
  assert.match(groq.hint, /If your key is new or was changed, press Test/);

  const anthropicOrg = describeProviderError(
    new ProviderError('Anthropic returned HTTP 401: CORS requests are not allowed for this Organization.', { code: 'auth', providerLabel: 'Anthropic' }),
    getProvider('anthropic')
  );
  assert.equal(anthropicOrg.cors, false);
  assert.match(anthropicOrg.hint, /organization blocks browser calls/);
  assert.match(anthropicOrg.hint, /another provider/);
});

test('request headers and preflight header names match what each provider needs', () => {
  const gemini = requestHeadersFor(entryFor('gemini'));
  assert.equal(gemini['x-goog-api-key'], 'test-gemini-key');
  assert.equal(gemini.Authorization, undefined);
  assert.deepEqual(preflightHeaderNames(entryFor('gemini')).sort(), ['content-type', 'x-goog-api-key']);

  const anthropic = requestHeadersFor(entryFor('anthropic'));
  assert.equal(anthropic['x-api-key'], 'test-anthropic-key');
  assert.equal(anthropic['anthropic-version'], '2026-10-21');
  assert.equal(anthropic['anthropic-dangerous-direct-browser-access'], 'true');
  assert.deepEqual(preflightHeaderNames(entryFor('anthropic')).sort(), ['anthropic-dangerous-direct-browser-access', 'anthropic-version', 'content-type', 'x-api-key']);

  const groq = requestHeadersFor(entryFor('groq'));
  assert.equal(groq.Authorization, 'Bearer test-groq-key');
  assert.deepEqual(preflightHeaderNames(entryFor('groq')).sort(), ['authorization', 'content-type']);

  const genericNoKey = requestHeadersFor({ provider: getProvider('openai-compatible'), key: '' });
  assert.equal(genericNoKey.Authorization, undefined);
  assert.deepEqual(preflightHeaderNames({ provider: getProvider('openai-compatible'), key: '' }), ['content-type']);

  // Accept is a CORS-safelisted header and is never part of a preflight.
  for (const provider of PROVIDERS) {
    const names = preflightHeaderNames({ provider, key: 'k' });
    assert.equal(names.includes('accept'), false, `${provider.id} preflight skips Accept`);
  }

  const deepseekBody = buildRequestBody(entryFor('deepseek'), { messages: [{ role: 'user', content: 'Hi' }] });
  assert.deepEqual(deepseekBody.thinking, { type: 'disabled' });
  const groqBody = buildRequestBody(entryFor('groq'), { messages: [{ role: 'user', content: 'Hi' }] });
  assert.equal('thinking' in groqBody, false);
});

test('check:providers accepts real-world CORS headers and flags blocked or hidden-error providers', async () => {
  assert.equal(CORS_ORIGIN, 'https://nerdvark.com');
  const requested = ['content-type', 'x-goog-api-key'];
  const geminiPreflight = evaluatePreflight({
    status: 200,
    headers: new Headers({ 'access-control-allow-origin': CORS_ORIGIN, 'access-control-allow-headers': 'content-type,x-goog-api-key' }),
    requested
  });
  assert.equal(geminiPreflight.ok, true);
  assert.deepEqual(geminiPreflight.missing, []);

  const wildcard = evaluatePreflight({
    status: 204,
    headers: new Headers({ 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }),
    requested: ['authorization', 'content-type']
  });
  assert.equal(wildcard.ok, true);
  assert.deepEqual(wildcard.wildcardOnly, ['authorization', 'content-type']);

  const wrongOrigin = evaluatePreflight({
    status: 200,
    headers: new Headers({ 'access-control-allow-origin': 'https://other.example', 'access-control-allow-headers': 'content-type,x-goog-api-key' }),
    requested
  });
  assert.equal(wrongOrigin.ok, false);
  assert.equal(wrongOrigin.allowOrigin, 'https://other.example');

  const missingHeader = evaluatePreflight({
    status: 204,
    headers: new Headers({ 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization' }),
    requested: ['authorization', 'x-goog-api-key']
  });
  assert.equal(missingHeader.ok, false);
  assert.deepEqual(missingHeader.missing, ['x-goog-api-key']);

  const failedStatus = evaluatePreflight({ status: 403, headers: new Headers({ 'access-control-allow-origin': '*' }), requested: ['content-type'] });
  assert.equal(failedStatus.ok, false);

  assert.equal(responseOriginOk(new Headers({ 'access-control-allow-origin': '*' })), true);
  assert.equal(responseOriginOk(new Headers({ 'access-control-allow-origin': CORS_ORIGIN })), true);
  assert.equal(responseOriginOk(new Headers({})), false);

  // Good provider: preflight passes and the fake-key error is readable.
  const groqFetch = async (url, options = {}) => {
    if (options.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type' } });
    }
    assert.equal(options.headers.Authorization, `Bearer ${FAKE_KEY}`);
    return new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), { status: 401, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' } });
  };
  const groqRow = await checkProviderCors(getProvider('groq'), { fetchImpl: groqFetch });
  assert.equal(groqRow.ok, true);
  assert.equal(groqRow.errorReadable, true);
  assert.equal(groqRow.postStatus, 401);
  assert.equal(groqRow.warning, undefined);

  // Cerebras-style: preflight passes, but the 401 has no CORS header (the browser hides it).
  const cerebrasFetch = async (url, options = {}) => {
    if (options.method === 'OPTIONS') {
      return new Response(null, { status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type' } });
    }
    return new Response(JSON.stringify({ message: 'Wrong API key' }), { status: 401, headers: { 'content-type': 'application/json' } });
  };
  const cerebrasRow = await checkProviderCors(getProvider('cerebras'), { fetchImpl: cerebrasFetch });
  assert.equal(cerebrasRow.ok, true);
  assert.equal(cerebrasRow.errorReadable, false);
  assert.match(cerebrasRow.warning, /error replies hidden/);

  // Blocked provider: preflight does not allow the origin, so the check fails.
  const blockedFetch = async () => new Response(null, { status: 200, headers: { 'access-control-allow-origin': 'https://other.example', 'access-control-allow-headers': 'authorization' } });
  const blockedRow = await checkProviderCors(getProvider('openai'), { fetchImpl: blockedFetch });
  assert.equal(blockedRow.ok, false);

  // Network failure during preflight is reported, not thrown.
  const downRow = await checkProviderCors(getProvider('gemini'), { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(downRow.ok, false);
  assert.equal(downRow.stage, 'preflight');
  assert.match(downRow.error, /Failed to fetch/);

  // The generic endpoint is skipped because its CORS support depends on the endpoint.
  const skipped = await checkProviderCors(getProvider('openai-compatible'), { fetchImpl: async () => { throw new Error('should not be called'); } });
  assert.equal(skipped.skipped, true);

  // Full check covers the 12 hosted providers and reports success only when all pass.
  const passThrough = async (url, options = {}) => {
    if (options.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    }
    return new Response('{}', { status: 401, headers: { 'access-control-allow-origin': '*' } });
  };
  const all = await checkAllProviders({ fetchImpl: passThrough });
  assert.equal(all.rows.length, 12);
  assert.equal(all.ok, true);
  assert.equal(all.checkedOn, DAY);
});
