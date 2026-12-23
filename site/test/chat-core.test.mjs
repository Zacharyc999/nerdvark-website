import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { answerQuestion, buildSystemPrompt, matchLibrary, scoreLibraryEntry } from '../src/chat-core.js';
import { buildLibraryJson, loadLibraryContent } from '../scripts/generate-answers.mjs';
import { makeFetch, textResponse, jsonResponse, DAY } from './helpers.mjs';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prices = JSON.parse(await fs.readFile(path.join(SITE_ROOT, 'model-prices.json'), 'utf8'));
const library = buildLibraryJson(await loadLibraryContent(SITE_ROOT));

const providerOk = (content, model = 'openai/gpt-oss-20b', usage = { prompt_tokens: 200, completion_tokens: 40 }) => (
  textResponse(JSON.stringify({ model, choices: [{ message: { content } }], usage }))
);
const providerErr = (status, message) => textResponse(JSON.stringify({ error: { message } }), status);

const noLookup = async () => ({ found: false, note: '' });
const jsonLookup = async () => ({
  found: true, type: 'wikipedia', answer: 'A free lookup answer.',
  source: { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Test', fetchedAt: DAY }
});

test('system prompt keeps the Nerdvark personality at three voice levels, never overdone', () => {
  const quiet = buildSystemPrompt({ voice: 'quiet' });
  const normal = buildSystemPrompt({ voice: 'normal' });
  const full = buildSystemPrompt({ voice: 'full' });
  for (const prompt of [quiet, normal, full]) {
    assert.match(prompt, /You are Nerdvark/);
    assert.match(prompt, /Digs deeper\. Shows its work\./);
    assert.match(prompt, /Do not invent facts/);
    assert.match(prompt, /unsure, say so/);
  }
  assert.match(quiet, /Voice level: quiet/);
  assert.match(normal, /Voice level: normal/);
  assert.match(full, /Voice level: full nerd/);
  assert.notEqual(quiet, normal);
  assert.notEqual(normal, full);
  assert.match(quiet, /at most one small nerdy touch/i);
  assert.match(normal, /never more than one per reply/i);
  assert.match(full, /stop the jokes once the explanation starts/i);

  const withCustom = buildSystemPrompt({ voice: 'normal', customInstructions: '  Use metric units.  ' });
  assert.match(withCustom, /Visitor’s custom instructions/);
  assert.match(withCustom, /Use metric units\./);
  const capped = buildSystemPrompt({ customInstructions: 'y'.repeat(700) });
  assert.equal(capped.includes('y'.repeat(501)), false, 'custom instructions are capped at 500 chars');
  assert.ok(capped.includes('y'.repeat(500)));
  assert.equal(buildSystemPrompt({}).includes('Visitor’s custom instructions'), false);
  const withNote = buildSystemPrompt({ note: 'Extra note.' });
  assert.match(withNote, /Extra note\./);
});

test('library matcher picks built-in answers for close questions and ignores unrelated ones', () => {
  const hit = (question) => matchLibrary(question, library);
  assert.equal(hit('What is Nerdvark?').libraryId, 'what-is-nerdvark');
  assert.equal(hit('what is nerdvark').source.url, '/answers/what-is-nerdvark/');
  assert.equal(hit('Is the site free?').libraryId, 'is-site-free');
  assert.equal(hit('is the site free').libraryId, 'is-site-free');
  assert.equal(hit('How much does the AI cost me?').libraryId, 'does-ai-cost');
  assert.equal(hit('where can I get a free Gemini key?').libraryId, 'where-gemini-key');
  assert.equal(hit('Is my key safe?').libraryId, 'key-safe');
  assert.equal(hit('What stays on my device?').libraryId, 'stays-local');
  assert.equal(hit('What does “show its work” mean?').libraryId, 'faq-checked');
  assert.equal(hit('What is Nerdvark not good for?').libraryId, 'faq-not-good-for');
  assert.equal(hit('How do I set up a Groq key?').libraryId, 'provider-groq');
  assert.equal(hit('How do I set up an OpenAI-compatible key?').libraryId, 'provider-openai-compatible');
  assert.equal(hit('Does it need an install?').libraryId, 'no-install');

  const groq = hit('How do I set up a Groq key?');
  assert.match(groq.answer, /GroqCloud/);
  assert.equal(groq.source.label, 'Nerdvark free library');
  assert.equal(groq.source.url, '/answers/provider-groq/');
  assert.equal(groq.source.fetchedAt, DAY);
  assert.ok(groq.related.includes('paste-test-key'));

  // Questions for the web lookup layer or AI must not be pulled into the library.
  assert.equal(hit('What is the capital of France?'), null);
  assert.equal(hit('who is Ada Lovelace?'), null);
  assert.equal(hit('How many people live in Iceland?'), null);
  assert.equal(hit('Weather in Paris'), null);
  assert.equal(hit('100 USD to EUR'), null);
  assert.equal(hit('npm package react'), null);
  assert.equal(hit('Write a haiku about databases'), null);
  assert.equal(hit(''), null);

  // Scoring helpers behave.
  assert.equal(scoreLibraryEntry('What is Nerdvark?', library.entries[0]), 1000);
  assert.ok(scoreLibraryEntry('is the site free', library.entries.find((entry) => entry.id === 'is-site-free')) >= 40);
});

test('answer order step 1: free library answers without lookup or provider calls', async () => {
  let lookupCalled = false;
  const fetchImpl = makeFetch([]);
  const result = await answerQuestion('What is Nerdvark?', {
    library, prices, settings: { voice: 'normal' }, keys: { gemini: 'key' },
    lookup: async () => { lookupCalled = true; return { found: false }; },
    fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(result.ok, true);
  assert.equal(result.step, 'library');
  assert.match(result.text, /standalone website/);
  assert.equal(result.source.url, '/answers/what-is-nerdvark/');
  assert.equal(result.meta.step, 'library');
  assert.equal(result.meta.source.fetchedAt, DAY);
  assert.equal(lookupCalled, false);
  assert.equal(fetchImpl.calls.length, 0);
});

test('answer order step 2: zero-key lookup answers before any AI provider is called', async () => {
  const fetchImpl = makeFetch([]);
  const result = await answerQuestion('who is Ada Lovelace?', {
    library, prices, settings: { voice: 'normal' }, keys: { gemini: 'key' }, lookup: jsonLookup, fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(result.ok, true);
  assert.equal(result.step, 'lookup');
  assert.equal(result.text, 'A free lookup answer.');
  assert.equal(result.source.label, 'Wikipedia');
  assert.equal(result.cached, false);
  assert.equal(result.meta.step, 'lookup');
  assert.equal(result.meta.source.url, 'https://en.wikipedia.org/wiki/Test');
  assert.equal(fetchImpl.calls.length, 0, 'no AI provider is called when a lookup answers');

  const cached = await answerQuestion('who is Ada Lovelace?', {
    library, prices, settings: {}, keys: {},
    lookup: async () => ({ found: true, type: 'wikipedia', answer: 'Cached answer.', source: { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Cached', fetchedAt: DAY }, cached: true }),
    fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(cached.step, 'lookup');
  assert.equal(cached.cached, true);
  assert.equal(cached.meta.cached, true);
});

test('answer order step 3: no key offers the key step and never calls AI', async () => {
  let lookupQuestion = '';
  const fetchImpl = makeFetch([]);
  const result = await answerQuestion('Write a haiku about databases', {
    library, prices, settings: { voice: 'normal' }, keys: {},
    lookup: async (question) => { lookupQuestion = question; return { found: false, note: 'No free source fit.' }; },
    fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(lookupQuestion, 'Write a haiku about databases');
  assert.equal(result.ok, false);
  assert.equal(result.step, 'key');
  assert.match(result.text, /Nothing in the free library or the free lookup sources fits/);
  assert.match(result.text, /Settings → Keys/);
  assert.match(result.text, /stay in this browser/);
  assert.equal(result.note, 'No free source fit.');
  assert.equal(result.meta.step, 'key');
  assert.equal(fetchImpl.calls.length, 0);
});

test('answer order step 4: default provider fails, next provider in fallback order answers with cost estimate', async () => {
  const fetchImpl = makeFetch([
    { match: 'generativelanguage.googleapis.com', status: 500, body: JSON.stringify({ error: { message: 'backend down' } }) },
    { match: 'api.groq.com/openai/v1/chat/completions', handler: () => providerOk('Groq saves the day.') }
  ]);
  const settings = {
    defaultProvider: 'gemini', fallbackOrder: ['groq', 'openrouter', 'anthropic', 'openai', 'mistral', 'deepseek', 'xai', 'together', 'cerebras', 'cohere', 'perplexity', 'openai-compatible', 'gemini'],
    models: {}, generic: { baseUrl: '', model: '' }, voice: 'full', customInstructions: 'Answer like a careful scientist.'
  };
  const result = await answerQuestion('Write a haiku about databases', {
    library, prices, settings, keys: { gemini: 'gemini-key-1', groq: 'groq-key-1' },
    lookup: noLookup, fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(result.ok, true);
  assert.equal(result.step, 'provider');
  assert.equal(result.providerId, 'groq');
  assert.equal(result.providerLabel, 'Groq');
  assert.equal(result.model, 'openai/gpt-oss-20b');
  assert.equal(result.text, 'Groq saves the day.');
  assert.equal(result.cost.known, true);
  assert.ok(result.cost.usd > 0);
  assert.equal(result.meta.step, 'provider');
  assert.equal(result.meta.costUsd, result.cost.usd);
  assert.equal(result.meta.costKnown, true);
  assert.equal(result.meta.estimatedTokens, false);
  assert.equal(result.meta.attempts.length, 1);
  assert.equal(result.meta.attempts[0].providerId, 'gemini');
  assert.equal(result.meta.attempts[0].code, 'server');
  assert.equal(result.attempts.length, 1);

  assert.equal(fetchImpl.calls.length, 2);
  assert.match(fetchImpl.calls[0].url, /generativelanguage\.googleapis\.com/);
  assert.equal(fetchImpl.calls[0].options.headers['x-goog-api-key'], 'gemini-key-1');
  assert.match(fetchImpl.calls[1].url, /api\.groq\.com/);
  assert.equal(fetchImpl.calls[1].options.headers.Authorization, 'Bearer groq-key-1');
  const body = JSON.parse(fetchImpl.calls[1].options.body);
  assert.equal(body.model, 'openai/gpt-oss-20b');
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /You are Nerdvark/);
  assert.match(body.messages[0].content, /Voice level: full nerd/);
  assert.match(body.messages[0].content, /Answer like a careful scientist\./);
  assert.match(body.messages[0].content, /free library and free web lookups did not answer/);
  assert.equal(body.messages[body.messages.length - 1].content, 'Write a haiku about databases');

  // The visitor's model choices are used.
  const customFetch = makeFetch([{ match: 'api.groq.com', handler: () => providerOk('Custom model reply.', 'openai/gpt-oss-120b') }]);
  const custom = await answerQuestion('Write a haiku about databases', {
    library, prices,
    settings: { ...settings, defaultProvider: 'groq', models: { groq: 'openai/gpt-oss-120b' } },
    keys: { groq: 'groq-key-1' }, lookup: noLookup, fetchImpl: customFetch, now: () => new Date(DAY)
  });
  assert.equal(custom.model, 'openai/gpt-oss-120b');
  assert.equal(JSON.parse(customFetch.calls[0].options.body).model, 'openai/gpt-oss-120b');
});

test('default provider with a key is tried first, ahead of a higher fallback order entry', async () => {
  const fetchImpl = makeFetch([
    { match: 'api.groq.com', handler: () => providerOk('Groq first.', 'openai/gpt-oss-20b') },
    { match: 'api.anthropic.com', handler: () => textResponse(JSON.stringify({ content: [{ type: 'text', text: 'Claude second.' }] })) }
  ]);
  const settings = {
    defaultProvider: 'groq', fallbackOrder: ['anthropic', 'groq', 'gemini', 'openrouter', 'openai', 'mistral', 'deepseek', 'xai', 'together', 'cerebras', 'cohere', 'perplexity', 'openai-compatible'],
    models: {}, generic: { baseUrl: '', model: '' }, voice: 'normal'
  };
  const result = await answerQuestion('Write a haiku about databases', {
    library, prices, settings, keys: { groq: 'g', anthropic: 'a' }, lookup: noLookup, fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(result.providerId, 'groq');
  assert.equal(fetchImpl.calls.length, 1);
  assert.match(fetchImpl.calls[0].url, /api\.groq\.com/);

  // Missing keys are skipped: only anthropic has a key here.
  const onlyFetch = makeFetch([{ match: 'api.anthropic.com', handler: () => textResponse(JSON.stringify({ content: [{ type: 'text', text: 'Claude only.' }] })) }]);
  const only = await answerQuestion('Write a haiku about databases', {
    library, prices, settings, keys: { anthropic: 'a' }, lookup: noLookup, fetchImpl: onlyFetch, now: () => new Date(DAY)
  });
  assert.equal(only.providerId, 'anthropic');
  assert.equal(only.text, 'Claude only.');
  assert.equal(onlyFetch.calls.length, 1);
  assert.equal(only.cost.known, true);
});

test('a CORS/network failure moves to the next provider, and all-failed replies explain CORS plainly', async () => {
  const settings = {
    defaultProvider: 'gemini', fallbackOrder: ['groq', 'anthropic', 'openai', 'openrouter', 'mistral', 'deepseek', 'xai', 'together', 'cerebras', 'cohere', 'perplexity', 'openai-compatible', 'gemini'],
    models: {}, generic: { baseUrl: '', model: '' }, voice: 'normal'
  };

  const fallbackFetch = makeFetch([
    { match: 'generativelanguage.googleapis.com', throws: new TypeError('Failed to fetch') },
    { match: 'api.groq.com', handler: () => providerOk('Groq after a block.') }
  ]);
  const fallback = await answerQuestion('Write a haiku about databases', {
    library, prices, settings, keys: { gemini: 'g', groq: 'q' }, lookup: noLookup, fetchImpl: fallbackFetch, now: () => new Date(DAY)
  });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.providerId, 'groq');
  assert.equal(fallback.attempts[0].code, 'network');
  assert.equal(fallback.attempts[0].cors, true);
  assert.match(fallback.attempts[0].error, /The browser could not reach Gemini/);

  const blockedFetch = makeFetch([
    { match: 'my-endpoint.example', throws: new TypeError('Failed to fetch') }
  ]);
  const genericSettings = {
    ...settings, defaultProvider: 'openai-compatible',
    generic: { baseUrl: 'https://my-endpoint.example/v1', model: 'local-model' }
  };
  const blocked = await answerQuestion('Write a haiku about databases', {
    library, prices, settings: genericSettings, keys: {}, lookup: noLookup, fetchImpl: blockedFetch, now: () => new Date(DAY)
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.step, 'failed');
  assert.match(blocked.text, /I tried every AI provider with a key in this browser/);
  assert.match(blocked.text, /OpenAI-compatible: The browser could not reach OpenAI-compatible\./);
  assert.match(blocked.text, /CORS: the provider does not allow calls from a web page/);
  assert.match(blocked.text, /CORS is a browser rule/);
  assert.match(blocked.text, /Next step:/);
  assert.match(blocked.text, /free answer library and free web lookups still work/);
  assert.equal(blocked.meta.step, 'failed');
  assert.equal(blocked.meta.attempts.length, 1);

  const authFetch = makeFetch([{ match: 'api.groq.com', status: 401, body: JSON.stringify({ error: { message: 'Invalid API key' } }) }]);
  const auth = await answerQuestion('Write a haiku about databases', {
    library, prices, settings: { ...settings, defaultProvider: 'groq' }, keys: { groq: 'bad' }, lookup: noLookup, fetchImpl: authFetch, now: () => new Date(DAY)
  });
  assert.equal(auth.step, 'failed');
  assert.match(auth.text, /Groq: Groq returned HTTP 401: Invalid API key\./);
  assert.match(auth.text, /Next step: Open Settings → Keys/);
});

test('recent conversation is sent as context, but failed/no-answer turns are left out', async () => {
  const fetchImpl = makeFetch([{ match: 'api.groq.com', handler: () => providerOk('Follow-up answer.') }]);
  const history = [
    { role: 'user', text: 'First question', meta: {} },
    { role: 'assistant', text: 'First answer', meta: { step: 'provider' } },
    { role: 'user', text: 'Second question', meta: {} },
    { role: 'assistant', text: 'Nothing fits, add a key.', meta: { step: 'key' } },
    { role: 'assistant', text: 'Library answer', meta: { step: 'library' } }
  ];
  const result = await answerQuestion('Third question', {
    library, prices,
    settings: { defaultProvider: 'groq', fallbackOrder: ['groq', 'gemini'], models: {}, generic: { baseUrl: '', model: '' }, voice: 'normal' },
    keys: { groq: 'g' }, lookup: noLookup, history, fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(result.ok, true);
  const sent = JSON.parse(fetchImpl.calls[0].options.body).messages;
  assert.deepEqual(sent.map((message) => [message.role, message.content]), [
    ['system', sent[0].content],
    ['user', 'First question'],
    ['assistant', 'First answer'],
    ['user', 'Second question'],
    ['assistant', 'Library answer'],
    ['user', 'Third question']
  ]);
  assert.match(sent[0].content, /You are Nerdvark/);
});

test('lookup errors or empty input never throw out of answerQuestion', async () => {
  const empty = await answerQuestion('   ', { library, lookup: noLookup });
  assert.equal(empty.ok, false);
  assert.equal(empty.step, 'none');

  const threw = await answerQuestion('Write a haiku about databases', {
    library, prices, settings: {}, keys: {},
    lookup: async () => { throw new Error('lookup exploded'); },
    now: () => new Date(DAY)
  });
  assert.equal(threw.step, 'key');
  assert.match(threw.text, /Settings → Keys/);

  // Unknown/not-listed model shows a null cost with costKnown false.
  const fetchImpl = makeFetch([
    { match: 'openrouter.ai', handler: () => providerOk('Auto reply.', 'openrouter/auto') }
  ]);
  const unknownPrice = await answerQuestion('Write a haiku about databases', {
    library, prices,
    settings: { defaultProvider: 'openrouter', fallbackOrder: ['openrouter', 'groq'], models: {}, generic: { baseUrl: '', model: '' }, voice: 'normal' },
    keys: { openrouter: 'or-key' }, lookup: noLookup, fetchImpl, now: () => new Date(DAY)
  });
  assert.equal(unknownPrice.ok, true);
  assert.equal(unknownPrice.cost.known, false);
  assert.equal(unknownPrice.meta.costUsd, null);
  assert.equal(unknownPrice.meta.costKnown, false);
  assert.equal(unknownPrice.meta.model, 'openrouter/auto');
});

test('chat-core works with a real lookup result shape and keeps the fetched date', async () => {
  const fetchImpl = makeFetch([
    { match: 'list=search', json: { query: { search: [{ title: 'Ada Lovelace' }] } } },
    { match: '/page/summary/Ada_Lovelace', json: { title: 'Ada Lovelace', extract: 'Ada Lovelace was an English mathematician.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Ada_Lovelace' } } } }
  ]);
  const { runLookup, createLookupCache } = await import('../src/lookup.js');
  const { memoryStorage } = await import('./helpers.mjs');
  const cache = createLookupCache(memoryStorage());
  const cacheMap = { get: (key, ttl) => cache.get(key, ttl), set: (key, value) => cache.set(key, value) };
  const result = await answerQuestion('who is Ada Lovelace?', {
    library, prices, settings: { voice: 'normal' }, keys: {},
    lookup: (question, options) => runLookup(question, { ...options, fetchImpl }),
    cache: cacheMap, now: () => new Date('2026-12-23T09:00:00Z')
  });
  assert.equal(result.step, 'lookup');
  assert.equal(result.lookupType, 'wikipedia');
  assert.equal(result.source.fetchedAt, DAY);
  assert.equal(result.source.url, 'https://en.wikipedia.org/wiki/Ada_Lovelace');
  assert.match(result.text, /English mathematician/);
  assert.equal(result.meta.source.label, 'Wikipedia');
});

test('chat-core returns instant answers through the lookup step with no network', async () => {
  const fetchImpl = makeFetch([]);
  const { runLookup } = await import('../src/lookup.js');
  const result = await answerQuestion('What is 15% of 80?', {
    library, prices, settings: { voice: 'normal' }, keys: {},
    lookup: (question, options) => runLookup(question, { ...options, fetchImpl }),
    now: () => new Date(2026, 11, 23, 14, 5, 0)
  });
  assert.equal(result.ok, true);
  assert.equal(result.step, 'lookup');
  assert.equal(result.lookupType, 'instant');
  assert.equal(result.text, '15% of 80 is 12.');
  assert.equal(result.source.label, 'Nerdvark calculator');
  assert.equal(result.source.url, '');
  assert.equal(result.cached, false);
  assert.equal(result.meta.lookupType, 'instant');
  assert.equal(fetchImpl.calls.length, 0);
});
