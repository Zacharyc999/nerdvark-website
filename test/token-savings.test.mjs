// Worker token-savings and prompt-stability checks, plus private long-chat measurement.
// Run: npm run test:worker   (uses Node's built-in test runner and a mocked fetch)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerSource = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8');
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`);

const GEMINI_KEY = 'AIzaSyTestGeminiKey1234567890abcdefgh';
const GROQ_KEY = 'gsk_testgroqkey1234567890abcdefghijkl';
const OPENROUTER_KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`;
const ANTHROPIC_KEY = 'sk-ant-api03-TestAnthropicKey1234567890abcdefghij';
const OPENAI_KEY = `${'sk'}-${'proj'}-TestOpenAIKey1234567890abcdefgh`;
const TAVILY_KEY = 'tvly-testtavilykey1234567890abcdef';

let ipCounter = 0;
const nextIp = () => `203.0.113.${(ipCounter += 1)}`;

const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' }
});

const geminiSuccess = (text = 'Mocked Gemini reply.') => jsonResponse({
  candidates: [{ content: { parts: [{ text }] }, groundingMetadata: {} }],
  usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 }
});

const chatRequest = (body, ip = nextIp()) => new Request('https://nerdvark.test/api/chat', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'CF-Connecting-IP': ip
  },
  body: JSON.stringify(body)
});

const providerCall = async (body, env = {}) => {
  const response = await worker.fetch(chatRequest(body), env);
  const data = await response.json();
  return { response, data };
};

const captureFetch = (handler) => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    let body = null;
    if (typeof options.body === 'string') {
      try {
        body = JSON.parse(options.body);
      } catch {
        body = options.body;
      }
    }
    const call = { url: String(url), path: new URL(String(url)).pathname, body };
    calls.push(call);
    return handler(call, calls.length - 1);
  };
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    }
  };
};

const withFakeDate = (iso) => {
  const RealDate = Date;
  let now = Date.parse(iso);
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(now);
    }
    static now() {
      return now;
    }
  }
  globalThis.Date = FakeDate;
  return {
    advance(ms) {
      now += ms;
    },
    restore() {
      globalThis.Date = RealDate;
    }
  };
};

const stablePrefix = (prompt) => {
  const cuts = [
    prompt.indexOf(' Earlier in this conversation (short summary):'),
    prompt.indexOf(' Today is ')
  ].filter((index) => index >= 0).sort((a, b) => a - b);
  return cuts.length ? prompt.slice(0, cuts[0]) : prompt;
};

test('system prompt prefix is stable across days; summary and date sit at the end; output is capped', async () => {
  const fakeDate = withFakeDate('2026-12-22T12:00:00Z');
  const mock = captureFetch(() => geminiSuccess('Stable prompt reply.'));
  try {
    const first = await providerCall({
      messages: [{ role: 'user', content: 'How should I plan a small move?' }],
      keys: { gemini: GEMINI_KEY }
    });
    assert.equal(first.response.status, 200, 'first call succeeds');
    assert.equal(mock.calls.length, 1, 'gemini called once');

    fakeDate.advance(24 * 60 * 60 * 1000);
    const summary = 'Visitor asked about packing; Nerdvark suggested three boxes.';
    const second = await providerCall({
      messages: [
        { role: 'user', content: 'Earlier question.' },
        { role: 'assistant', content: 'Earlier answer.' },
        { role: 'user', content: 'How should I plan a small move?' }
      ],
      summary,
      keys: { gemini: GEMINI_KEY }
    });
    assert.equal(second.response.status, 200, 'second call with summary succeeds');
    assert.equal(mock.calls.length, 2, 'gemini called twice');

    const payloadOne = mock.calls[0].body;
    const payloadTwo = mock.calls[1].body;
    const promptOne = payloadOne.systemInstruction.parts[0].text;
    const promptTwo = payloadTwo.systemInstruction.parts[0].text;

    assert.equal(payloadOne.generationConfig.maxOutputTokens, 1200, 'Gemini output cap is 1200 tokens');
    assert.equal(payloadTwo.generationConfig.maxOutputTokens, 1200, 'Gemini output cap stays 1200 tokens');

    const prefixOne = stablePrefix(promptOne);
    const prefixTwo = stablePrefix(promptTwo);
    assert.equal(prefixOne, prefixTwo, 'stable system prompt prefix is identical across turns, days and summaries');
    assert.ok(prefixOne.length > 1500, 'stable prefix covers the full static instructions');
    assert.equal(prefixOne.includes('Today is'), false, 'no date at the top of the stable prompt');
    assert.equal(prefixOne.includes('Earlier in this conversation'), false, 'no summary at the top of the stable prompt');

    assert.ok(promptOne.includes('Today is Tuesday, December 22, 2026 (UTC)'), 'first day date is in trailing context');
    assert.ok(promptTwo.includes('Today is Wednesday, December 23, 2026 (UTC)'), 'next day date is in trailing context');
    assert.ok(promptTwo.includes(`Earlier in this conversation (short summary): ${summary}`), 'summary is in trailing context');
    assert.ok(promptTwo.indexOf('Earlier in this conversation') > prefixTwo.length, 'summary follows the stable prefix');
    assert.ok(promptTwo.indexOf('Today is') > promptTwo.indexOf('Earlier in this conversation'), 'date follows the summary at the end');

    assert.deepEqual(payloadTwo.contents.map((item) => item.parts[0].text), [
      'Earlier question.',
      'Earlier answer.',
      'How should I plan a small move?'
    ], 'messages are sent unchanged');
  } finally {
    mock.restore();
    fakeDate.restore();
  }
});

test('provider order is unchanged and every provider caps output at 1200 tokens', async () => {
  const originalError = console.error;
  console.error = () => {};
  const mock = captureFetch((call) => {
    if (call.url.includes('api.freebuff.page')) {
      return jsonResponse({
        choices: [{ message: { content: 'Freebuff fallback reply.' } }],
        usage: { prompt_tokens: 12, completion_tokens: 6 }
      });
    }
    return new Response('mock provider failure', { status: 500 });
  });
  try {
    const { response, data } = await providerCall({
      messages: [{ role: 'user', content: 'Tell me about migration routes.' }],
      keys: {
        gemini: GEMINI_KEY,
        groq: GROQ_KEY,
        openrouter: OPENROUTER_KEY,
        anthropic: ANTHROPIC_KEY,
        openai: OPENAI_KEY
      },
      models: { groq: 'openai/gpt-oss-20b' }
    }, { FREEBUFF_API_KEY: 'fb_test_key_123456' });
    assert.equal(response.status, 200, 'Freebuff fallback answers');
    assert.equal(data.provider, 'freebuff', 'fallback lands on Freebuff last');

    const hosts = mock.calls.map((call) => new URL(call.url).hostname);
    assert.deepEqual(hosts, [
      'generativelanguage.googleapis.com',
      'api.groq.com',
      'openrouter.ai',
      'api.anthropic.com',
      'api.openai.com',
      'api.freebuff.page'
    ], 'provider order stays gemini, groq, openrouter, anthropic, openai, freebuff');

    const [gemini, groq, openrouter, anthropic, openai, freebuff] = mock.calls.map((call) => call.body);
    assert.equal(gemini.generationConfig.maxOutputTokens, 1200, 'Gemini cap');
    assert.equal(groq.max_completion_tokens, 1200, 'Groq cap');
    assert.equal(openrouter.max_tokens, 1200, 'OpenRouter cap');
    assert.equal(anthropic.max_tokens, 1200, 'Anthropic cap');
    assert.equal(openai.max_output_tokens, 1200, 'OpenAI cap');
    assert.equal(freebuff.max_tokens, 1200, 'Freebuff cap');
  } finally {
    mock.restore();
    console.error = originalError;
  }
});

test('search snippets are capped once at 800 chars and summary/date stay after the stable prefix', async () => {
  const fakeDate = withFakeDate('2026-12-22T12:00:00Z');
  const mock = captureFetch((call) => {
    if (call.url.includes('api.tavily.com')) {
      return jsonResponse({
        results: [
          { title: 'Long result', url: 'https://example.com/long', content: 'A'.repeat(3000) },
          { title: 'Second result', url: 'https://example.com/second', content: 'B'.repeat(900) }
        ]
      });
    }
    return geminiSuccess('Grounded reply.');
  });
  try {
    const summary = 'Visitor asked about earlier migration notes.';
    const { response, data } = await providerCall({
      messages: [
        { role: 'user', content: 'Earlier question.' },
        { role: 'assistant', content: 'Earlier answer.' },
        { role: 'user', content: 'What is the current status of the migration?' }
      ],
      summary,
      keys: { tavily: TAVILY_KEY, gemini: GEMINI_KEY }
    });
    assert.equal(response.status, 200, 'grounded request succeeds');
    assert.equal(data.researched, true, 'grounded answer is marked researched');
    assert.equal(data.sources.length, 2, 'both sources are returned');
    assert.equal(mock.calls.length, 2, 'Tavily then Gemini are called');

    const geminiPayload = mock.calls[1].body;
    const prompt = geminiPayload.systemInstruction.parts[0].text;
    assert.equal(geminiPayload.generationConfig.maxOutputTokens, 1200, 'grounded answer has the 1200-token cap');
    assert.ok(prompt.includes('A'.repeat(800)), 'first snippet keeps all 800 chars');
    assert.equal(prompt.includes('A'.repeat(801)), false, 'first snippet is not longer than 800 chars');
    assert.ok(prompt.includes('B'.repeat(800)), 'second snippet keeps all 800 chars');
    assert.equal(prompt.includes('B'.repeat(801)), false, 'second snippet is not longer than 800 chars');
    const meta = prompt.indexOf('Web search results from Tavily');
    const summaryIndex = prompt.indexOf(`Earlier in this conversation (short summary): ${summary}`);
    const dateIndex = prompt.indexOf('Today is Tuesday, December 22, 2026 (UTC)');
    assert.ok(summaryIndex > stablePrefix(prompt).length, 'grounded summary follows the stable prefix');
    assert.ok(dateIndex > summaryIndex, 'grounded date follows the summary');
    assert.ok(meta > dateIndex, 'search results come last');
  } finally {
    mock.restore();
    fakeDate.restore();
  }
});

test('rejects an oversized older-chat summary', async () => {
  const { response, data } = await providerCall({
    messages: [{ role: 'user', content: 'Hello?' }],
    summary: 'x'.repeat(601),
    keys: { gemini: GEMINI_KEY }
  });
  assert.equal(response.status, 400, 'summary over 600 chars is rejected');
  assert.match(data.error, /Summary must be 600 characters or fewer/);
});

test('long chat measurement: before vs after input characters and estimated tokens', async () => {
  const fakeDate = withFakeDate('2026-12-22T12:00:00Z');
  const mock = captureFetch(() => geminiSuccess('Reply.'));
  try {
    // Old worker system prompt = new static SYSTEM_PROMPT + date context with no summary.
    const base = await providerCall({
      messages: [{ role: 'user', content: 'How should I plan a small move?' }],
      keys: { gemini: GEMINI_KEY }
    });
    assert.equal(base.response.status, 200, 'base prompt call succeeds');
    const oldSystemPrompt = mock.calls[0].body.systemInstruction.parts[0].text;
    assert.ok(oldSystemPrompt.includes('Today is Tuesday, December 22, 2026 (UTC)'));

    // Build the exact body the browser sends on turn 12 of a fixed 12-turn long chat.
    // Each turn is 1500 chars for the visitor and 1500 chars for Nerdvark (old limits).
    const MAX_HISTORY = 8;
    const COMPACT_CHUNK = 4;
    const MAX_STORED_USER_CHARS = 1200;
    const MAX_STORED_ASSISTANT_CHARS = 600;
    const MAX_SUMMARY_CHUNK_CHARS = 110;
    const MAX_SUMMARY_CHUNKS = 4;
    const MAX_SUMMARY_CHARS = 450;
    const clip = (value, max) => {
      const text = String(value || '').replace(/\s+/g, ' ').trim();
      return text.length > max ? `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…` : text;
    };
    const summarizeHistoryChunk = (chunk) => {
      const asked = chunk.filter((message) => message.role === 'user').map((message) => clip(message.content, MAX_SUMMARY_CHUNK_CHARS - 20)).filter(Boolean);
      const answered = chunk.filter((message) => message.role === 'assistant').map((message) => clip(message.content, MAX_SUMMARY_CHUNK_CHARS - 20)).filter(Boolean);
      const parts = [];
      if (asked.length) parts.push(`Visitor asked: ${asked.join(' | ')}`);
      if (answered.length) parts.push(`Nerdvark answered: ${answered.join(' | ')}`);
      return clip(parts.join('. '), 220);
    };
    const messages = [];
    const summaryChunks = [];
    const compact = () => {
      while (messages.length > MAX_HISTORY) {
        const chunk = messages.splice(0, COMPACT_CHUNK);
        const line = summarizeHistoryChunk(chunk);
        if (line) summaryChunks.push(line);
      }
      while (summaryChunks.length > MAX_SUMMARY_CHUNKS) summaryChunks.shift();
      while (summaryChunks.length > 1 && summaryChunks.join(' ').length > MAX_SUMMARY_CHARS) summaryChunks.shift();
    };
    const record = (role, content) => {
      const cap = role === 'assistant' ? MAX_STORED_ASSISTANT_CHARS : MAX_STORED_USER_CHARS;
      messages.push({ role, content: String(content || '').slice(0, cap) });
      compact();
    };
    const fullTurnLength = 1500;
    const userTurn = (index) => `Turn ${index} visitor question: ${'q'.repeat(fullTurnLength)}`.slice(0, fullTurnLength);
    const assistantTurn = (index) => `Turn ${index} Nerdvark answer: ${'a'.repeat(fullTurnLength)}`.slice(0, fullTurnLength);
    for (let turn = 1; turn <= 12; turn += 1) {
      record('user', userTurn(turn));
      if (turn === 12) break;
      record('assistant', assistantTurn(turn));
    }
    const history = messages.slice(-MAX_HISTORY);
    while (history.length && history[0].role !== 'user') history.shift();
    const summary = clip(summaryChunks.join(' '), MAX_SUMMARY_CHARS);
    assert.ok(history.length <= 8, 'new body sends recent turns only');
    assert.ok(summary.length > 0 && summary.length <= 450, 'new body sends a short summary');

    const newResult = await providerCall({
      messages: history,
      summary,
      keys: { gemini: GEMINI_KEY }
    });
    assert.equal(newResult.response.status, 200, 'new long-chat request succeeds');
    const newPayload = mock.calls[1].body;
    const newPrompt = newPayload.systemInstruction.parts[0].text;
    assert.ok(newPrompt.includes(`Earlier in this conversation (short summary): ${summary}`), 'new prompt includes summary at the end');
    assert.equal(newPayload.contents.length, history.length, 'new prompt sends only the recent messages');

    const newInputChars = newPrompt.length + newPayload.contents.reduce((sum, item) => sum + item.parts[0].text.length, 0);
    const oldHistoryChars = 10 * 1500; // old app: MAX_HISTORY=10 messages, MAX_HISTORY_CHARS=15000
    const oldInputChars = oldSystemPrompt.length + oldHistoryChars;
    const oldEstimatedTokens = Math.ceil(oldInputChars / 4);
    const newEstimatedTokens = Math.ceil(newInputChars / 4);
    const savedChars = oldInputChars - newInputChars;
    const savedPercent = Math.round((savedChars / oldInputChars) * 100);
    console.log(`Long chat measurement (12 turns, 1500-char turns): before ${oldInputChars} input chars (~${oldEstimatedTokens} tokens), after ${newInputChars} input chars (~${newEstimatedTokens} tokens), saved ${savedChars} chars (${savedPercent}%). Estimate uses chars / 4.`);
    assert.ok(newInputChars < oldInputChars * 0.7, 'new long-chat input is at least 30 percent smaller');
  } finally {
    mock.restore();
    fakeDate.restore();
  }
});
