// AI providers the visitor can use with their own key, called straight from the browser.
// No Nerdvark server is involved: keys go from browser localStorage to the provider.

import { computeCost } from './pricing.js';

// CORS preflight results from Origin: https://nerdvark.com for every built-in
// provider. Re-run `npm run check:providers` after a provider changes its API.
export const CORS_CHECKED_ON = '2026-12-23';

export const PROVIDERS = [
  {
    id: 'gemini', label: 'Gemini', kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-3.5-flash-lite',
    models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
    keyHint: 'AIza… or AQ.…', keyUrl: 'https://aistudio.google.com/app/apikey',
    browserCors: 'allowed'
  },
  {
    id: 'groq', label: 'Groq', kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-20b',
    models: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'],
    keyHint: 'gsk_…', keyUrl: 'https://console.groq.com/keys',
    browserCors: 'allowed'
  },
  {
    id: 'openrouter', label: 'OpenRouter', kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/auto',
    models: ['openrouter/auto', 'openrouter/free'],
    keyHint: 'sk-or-v1-…', keyUrl: 'https://openrouter.ai/keys',
    browserCors: 'allowed'
  },
  {
    id: 'anthropic', label: 'Anthropic', kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-5-6',
    models: ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6', 'claude-fable-5-2'],
    keyHint: 'sk-ant-api03-…', keyUrl: 'https://platform.claude.com/keys/api-keys',
    browserCors: 'allowed',
    browserCorsNote: 'Nerdvark sends anthropic-dangerous-direct-browser-access. Organization settings such as zero data retention or a customer-managed key can still block browser calls.'
  },
  {
    id: 'openai', label: 'OpenAI', kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.1-terra',
    models: ['gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'],
    keyHint: 'sk-proj-…', keyUrl: 'https://platform.openai.com/api-keys',
    browserCors: 'allowed', hiddenAuthErrors: true
  },
  {
    id: 'mistral', label: 'Mistral', kind: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    models: ['mistral-small-latest', 'mistral-5-flash', 'mistral-5-nano', 'mistral-large-latest'],
    keyHint: '32 letters and numbers', keyUrl: 'https://console.mistral.ai/api-keys',
    browserCors: 'allowed'
  },
  {
    id: 'deepseek', label: 'DeepSeek', kind: 'openai',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    keyHint: 'sk-…', keyUrl: 'https://platform.deepseek.com/api_keys',
    browserCors: 'allowed'
  },
  {
    id: 'xai', label: 'xAI', kind: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-4.3',
    models: ['grok-4.3', 'grok-4.5', 'grok-4.6', 'grok-4.7'],
    keyHint: 'xai-…', keyUrl: 'https://console.x.ai/',
    browserCors: 'allowed',
    browserCorsNote: 'Answers with wildcard allow headers; current browsers accept Authorization under it.'
  },
  {
    id: 'together', label: 'Together', kind: 'openai',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'zai-org/GLM-5.3-Flash',
    models: ['zai-org/GLM-5.3-Flash', 'Qwen/Qwen3.5-9B', 'meta-models/Muse-Glimmer-30B', 'MiniMaxAI/MiniMax-M3.1-Flash'],
    keyHint: '64-character key', keyUrl: 'https://api.together.ai/settings/api-keys',
    browserCors: 'allowed'
  },
  {
    id: 'cerebras', label: 'Cerebras', kind: 'openai',
    baseUrl: 'https://api.cerebras.ai/v1',
    defaultModel: 'gpt-oss-120b',
    models: ['gpt-oss-120b', 'qwen-3.8-27b'],
    keyHint: 'csk-…', keyUrl: 'https://cloud.cerebras.ai/',
    browserCors: 'allowed', hiddenAuthErrors: true
  },
  {
    id: 'cohere', label: 'Cohere', kind: 'cohere',
    baseUrl: 'https://api.cohere.com/v2',
    defaultModel: 'command-a-03-2025',
    models: ['command-a-03-2025', 'command-r7b-12-2024'],
    keyHint: 'long key', keyUrl: 'https://dashboard.cohere.com/api-keys',
    browserCors: 'allowed'
  },
  {
    id: 'perplexity', label: 'Perplexity', kind: 'perplexity',
    baseUrl: 'https://api.perplexity.ai/v1',
    defaultModel: 'perplexity/sonar',
    models: ['perplexity/sonar', 'perplexity/hydra-1-flash'],
    keyHint: 'pplx-…', keyUrl: 'https://www.perplexity.ai/settings/api',
    citations: true,
    browserCors: 'allowed'
  },
  {
    id: 'openai-compatible', label: 'OpenAI-compatible', kind: 'openai', generic: true,
    baseUrl: '', defaultModel: '', models: [],
    keyHint: 'optional for local servers', keyUrl: '',
    browserCors: 'depends',
    browserCorsNote: 'Depends on the endpoint. A local server must allow the site origin.'
  }
];

export const PROVIDER_IDS = PROVIDERS.map((provider) => provider.id);
export const DEFAULT_FALLBACK_ORDER = PROVIDER_IDS.slice();

export function getProvider(id) {
  return PROVIDERS.find((provider) => provider.id === id) || null;
}

export class ProviderError extends Error {
  constructor(message, { code = 'http', status = 0, providerId = '', providerLabel = '', retryable = true, cors = false, detail = '' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.providerId = providerId;
    this.providerLabel = providerLabel;
    this.retryable = retryable;
    this.cors = cors;
    this.detail = detail;
  }
}

// Keeps a valid provider order: known ids only, no duplicates, missing ids appended.
export function normalizeFallbackOrder(order) {
  const wanted = Array.isArray(order) ? order : [];
  const seen = new Set();
  const result = [];
  for (const id of wanted) {
    if (PROVIDER_IDS.includes(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of PROVIDER_IDS) {
    if (!seen.has(id)) result.push(id);
  }
  return result;
}

export function modelFor(provider, settings = {}) {
  if (!provider) return '';
  if (provider.generic) return String(settings.generic && settings.generic.model || '').trim();
  const chosen = settings.models && typeof settings.models[provider.id] === 'string' ? settings.models[provider.id].trim() : '';
  return chosen || provider.defaultModel;
}

export function baseUrlFor(provider, settings = {}) {
  if (!provider) return '';
  if (provider.generic) return String(settings.generic && settings.generic.baseUrl || '').trim();
  return provider.baseUrl;
}

// Builds the try-order: the chosen default provider first (when it is usable),
// then the visitor's fallback order, then any other provider that has a key.
export function buildProviderChain({ settings = {}, keys = {} } = {}) {
  const chain = [];
  const seen = new Set();
  const tryAdd = (id) => {
    if (!id || seen.has(id)) return;
    const provider = getProvider(id);
    if (!provider) return;
    const key = typeof keys[id] === 'string' ? keys[id].trim() : '';
    const baseUrl = baseUrlFor(provider, settings);
    const model = modelFor(provider, settings);
    if (provider.generic) {
      if (!baseUrl || !model) return;
    } else if (!key) {
      return;
    }
    seen.add(id);
    chain.push({ providerId: id, provider, key, baseUrl, model });
  };
  tryAdd(settings.defaultProvider);
  for (const id of normalizeFallbackOrder(settings.fallbackOrder)) tryAdd(id);
  for (const id of PROVIDER_IDS) tryAdd(id);
  return chain;
}

export function describeChain(chain) {
  if (!chain || !chain.length) return 'No AI key yet: free library and web lookups only';
  return `Tries: ${chain.map((entry) => entry.provider.label).join(' then ')}`;
}

export function endpointFor(entry) {
  const { provider } = entry;
  const base = String(entry.baseUrl || provider.baseUrl || '').replace(/\/+$/, '');
  if (provider.kind === 'gemini') return `${base}/models/${encodeURIComponent(entry.model)}:generateContent`;
  if (provider.kind === 'anthropic') return `${base}/messages`;
  if (provider.kind === 'perplexity') return `${base}/agent`;
  if (provider.kind === 'cohere') return `${base}/chat`;
  if (/\/chat\/completions$/.test(base)) return base;
  return `${base}/chat/completions`;
}

export function buildRequestBody(entry, { system = '', messages = [], maxTokens = 0 } = {}) {
  const { provider } = entry;
  const chat = (messages || [])
    .filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
    .map((message) => ({ role: message.role, content: message.content }));
  if (provider.kind === 'gemini') {
    const body = {
      contents: chat.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }]
      })),
      generationConfig: { temperature: 0.6 }
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (maxTokens > 0) body.generationConfig.maxOutputTokens = maxTokens;
    return body;
  }
  if (provider.kind === 'anthropic') {
    const body = {
      model: entry.model,
      max_tokens: maxTokens > 0 ? maxTokens : 1024,
      messages: chat.map((message) => ({ role: message.role, content: message.content }))
    };
    if (system) body.system = system;
    return body;
  }
  if (provider.kind === 'perplexity') {
    // Perplexity's Agent API replaces the retired Sonar Chat Completions API.
    const input = chat.map((message) => ({ type: 'message', role: message.role, content: message.content }));
    const body = { model: entry.model, input, tools: [{ type: 'web_search' }], stream: false };
    if (system) body.instructions = system;
    if (maxTokens > 0) body.max_output_tokens = maxTokens;
    return body;
  }
  if (provider.kind === 'cohere') {
    const list = [];
    if (system) list.push({ role: 'system', content: system });
    for (const message of chat) list.push({ role: message.role, content: message.content });
    return { model: entry.model, messages: list, stream: false };
  }
  const list = [];
  if (system) list.push({ role: 'system', content: system });
  for (const message of chat) list.push({ role: message.role, content: message.content });
  const body = { model: entry.model, messages: list, stream: false };
  // DeepSeek turns thinking on by default. Keep quick chat answers fast and cheap.
  if (provider.id === 'deepseek') body.thinking = { type: 'disabled' };
  return body;
}

export function requestHeadersFor(entry) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const { provider, key } = entry;
  if (provider.kind === 'gemini') {
    if (key) headers['x-goog-api-key'] = key;
  } else if (provider.kind === 'anthropic') {
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2026-10-21';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  } else if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

// Header names a browser must ask about in a CORS preflight. Accept is safelisted.
export function preflightHeaderNames(entry) {
  return Object.keys(requestHeadersFor(entry))
    .filter((name) => name.toLowerCase() !== 'accept')
    .map((name) => name.toLowerCase());
}

function extractErrorMessage(data, rawText) {
  if (data && typeof data === 'object') {
    const error = data.error;
    if (error && typeof error === 'object' && typeof error.message === 'string') return error.message.slice(0, 240);
    if (typeof error === 'string') return error.slice(0, 240);
    if (typeof data.message === 'string') return data.message.slice(0, 240);
    if (typeof data.detail === 'string') return data.detail.slice(0, 240);
  }
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  return text && !text.startsWith('<') ? text.slice(0, 200) : '';
}

function parseGemini(data) {
  const blocked = data && data.promptFeedback && data.promptFeedback.blockReason;
  const candidate = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
  const parts = candidate && candidate.content && Array.isArray(candidate.content.parts) ? candidate.content.parts : [];
  const text = parts
    .filter((part) => part && typeof part.text === 'string' && part.thought !== true)
    .map((part) => part.text)
    .join('')
    .trim();
  const usage = data && data.usageMetadata ? {
    inputTokens: Number.isFinite(data.usageMetadata.promptTokenCount) ? data.usageMetadata.promptTokenCount : null,
    outputTokens: Number.isFinite(data.usageMetadata.candidatesTokenCount) ? data.usageMetadata.candidatesTokenCount : null
  } : {};
  return { text, usage, blocked: Boolean(blocked) };
}

function parseAnthropic(data) {
  const blocks = data && Array.isArray(data.content) ? data.content : [];
  const text = blocks
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('')
    .trim();
  const usage = data && data.usage ? {
    inputTokens: Number.isFinite(data.usage.input_tokens) ? data.usage.input_tokens : null,
    outputTokens: Number.isFinite(data.usage.output_tokens) ? data.usage.output_tokens : null
  } : {};
  return { text, usage };
}

function parseCohere(data) {
  const content = data && data.message ? data.message.content : null;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) text = content.map((block) => (block && typeof block.text === 'string' ? block.text : '')).join('');
  else if (data && typeof data.text === 'string') text = data.text;
  const usageInfo = (data && data.usage && (data.usage.tokens || data.usage.billed_units)) || {};
  const usage = {
    inputTokens: Number.isFinite(usageInfo.input_tokens) ? usageInfo.input_tokens : null,
    outputTokens: Number.isFinite(usageInfo.output_tokens) ? usageInfo.output_tokens : null
  };
  return { text: text.trim(), usage };
}

function parsePerplexity(data) {
  const output = data && Array.isArray(data.output) ? data.output : [];
  const textParts = [];
  for (const item of output) {
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part && part.type === 'output_text' && typeof part.text === 'string') textParts.push(part.text);
      else if (part && typeof part.text === 'string' && !part.type) textParts.push(part.text);
    }
  }
  const rawUsage = data && data.usage ? data.usage : {};
  const usage = {
    inputTokens: Number.isFinite(rawUsage.input_tokens) ? rawUsage.input_tokens : (Number.isFinite(rawUsage.prompt_tokens) ? rawUsage.prompt_tokens : null),
    outputTokens: Number.isFinite(rawUsage.output_tokens) ? rawUsage.output_tokens : (Number.isFinite(rawUsage.completion_tokens) ? rawUsage.completion_tokens : null)
  };
  const sources = [];
  for (const item of output) {
    if (!item || item.type !== 'search_results' || !Array.isArray(item.results)) continue;
    for (const result of item.results) {
      if (!result || typeof result.url !== 'string' || !/^https?:\/\//i.test(result.url)) continue;
      if (sources.some((source) => source.url === result.url) || sources.length >= 5) continue;
      sources.push({ title: typeof result.title === 'string' && result.title.trim() ? result.title.trim() : result.url, url: result.url });
    }
  }
  const status = data && typeof data.status === 'string' ? data.status : '';
  const error = data && data.error;
  const errorMessage = error && typeof error === 'object' && typeof error.message === 'string' ? error.message : (typeof error === 'string' ? error : '');
  return { text: textParts.join('').trim(), usage, sources, status, errorMessage };
}

function parseOpenAi(data, provider) {
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const message = choice && choice.message ? choice.message : null;
  let text = '';
  if (message) {
    if (typeof message.content === 'string') text = message.content;
    else if (Array.isArray(message.content)) {
      text = message.content.map((part) => (part && typeof part.text === 'string' ? part.text : (typeof part === 'string' ? part : ''))).join('');
    }
  }
  if (!text && choice && typeof choice.text === 'string') text = choice.text;
  const rawUsage = data && data.usage ? data.usage : {};
  const usage = {
    inputTokens: Number.isFinite(rawUsage.prompt_tokens) ? rawUsage.prompt_tokens : (Number.isFinite(rawUsage.input_tokens) ? rawUsage.input_tokens : null),
    outputTokens: Number.isFinite(rawUsage.completion_tokens) ? rawUsage.completion_tokens : (Number.isFinite(rawUsage.output_tokens) ? rawUsage.output_tokens : null)
  };
  const sources = [];
  if (data && Array.isArray(data.citations)) {
    for (const url of data.citations.slice(0, 5)) {
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) sources.push({ title: url, url });
    }
  }
  if (data && Array.isArray(data.search_results)) {
    for (const item of data.search_results.slice(0, 5)) {
      if (item && typeof item.url === 'string' && /^https?:\/\//i.test(item.url) && !sources.some((source) => source.url === item.url)) {
        sources.push({ title: typeof item.title === 'string' ? item.title : item.url, url: item.url });
      }
    }
  }
  return { text: text.trim(), usage, sources: provider.citations ? sources : [] };
}

function parseProviderReply(entry, data) {
  const { provider } = entry;
  if (provider.kind === 'gemini') return parseGemini(data);
  if (provider.kind === 'anthropic') return parseAnthropic(data);
  if (provider.kind === 'perplexity') return parsePerplexity(data);
  if (provider.kind === 'cohere') return parseCohere(data);
  return parseOpenAi(data, provider);
}

// Calls one provider directly from the browser. Throws ProviderError on failure.
export async function callProvider(entry, { system = '', messages = [], fetchImpl = fetch, signal, maxTokens = 0 } = {}) {
  const { provider, providerId, key } = entry;
  const label = provider.label;
  const fail = (message, options = {}) => new ProviderError(message, { providerId, providerLabel: label, ...options });
  const url = endpointFor(entry);
  const headers = requestHeadersFor(entry);
  const body = buildRequestBody(entry, { system, messages, maxTokens });

  let response;
  try {
    response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  } catch (error) {
    if (error && error.name === 'AbortError') throw fail('The request was cancelled or timed out.', { code: 'aborted' });
    throw fail(`${label} could not be reached from this browser.`, { code: 'network', cors: true });
  }

  let rawText = '';
  try {
    rawText = typeof response.text === 'function' ? await response.text() : JSON.stringify(await response.json());
  } catch {
    rawText = '';
  }
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    const detail = extractErrorMessage(data, rawText);
    const status = response.status;
    const code = status === 401 || status === 403 ? 'auth'
      : status === 429 ? 'rate_limit'
        : status === 404 ? 'model'
          : status === 400 && /\bmodel\b/i.test(detail) ? 'model'
            : status >= 500 ? 'server' : 'http';
    throw fail(`${label} returned HTTP ${status}${detail ? `: ${detail}` : ''}.`, { code, status, detail, retryable: code === 'rate_limit' || code === 'server' });
  }
  if (!data || typeof data !== 'object') throw fail(`${label} returned a reply that was not JSON.`, { code: 'bad_response' });

  const parsed = parseProviderReply(entry, data);
  // Perplexity can return HTTP 200 with status "failed" or "cancelled".
  if (parsed.status === 'failed' || parsed.status === 'cancelled') {
    throw fail(`${label} ${parsed.status}${parsed.errorMessage ? `: ${parsed.errorMessage}` : ''}.`, { code: 'server' });
  }
  if (parsed.blocked) throw fail(`${label} blocked the reply.`, { code: 'blocked' });
  if (!parsed.text) throw fail(`${label} returned an empty reply.`, { code: 'empty' });
  const model = data.model && typeof data.model === 'string' ? data.model : entry.model;
  return {
    ok: true,
    providerId,
    providerLabel: label,
    model,
    text: parsed.text,
    usage: parsed.usage || {},
    sources: parsed.sources || []
  };
}

export const CORS_EXPLANATION = 'CORS is a browser rule: a website may only call another website directly when that other site allows it. Nerdvark is static, so it has no server to make the call for you. All 12 built-in providers allow browser calls from nerdvark.com (checked 23 December 2026). A custom endpoint may not.';

function networkHint(provider) {
  const label = (provider && provider.label) || 'The provider';
  let step;
  if (provider && provider.generic) step = 'Check that your custom endpoint allows browser calls (CORS) from this site. If it does not, use a built-in provider instead.';
  else if (provider && provider.hiddenAuthErrors) step = `${label} sometimes hides a key error from browser pages, so it looks like a network error. Press Test in Settings → Keys and paste the key again if needed.`;
  else step = 'If your key is new or was changed, press Test in Settings → Keys to check it.';
  return `${CORS_EXPLANATION} Next step: ${step} Then check your internet connection, or keep using the free library and web lookups.`;
}

export function describeProviderError(error, provider = null) {
  const label = (error && error.providerLabel) || (provider && provider.label) || 'The provider';
  const code = (error && error.code) || 'http';
  if (code === 'network') {
    return {
      code,
      cors: true,
      error: `The browser could not reach ${label}.`,
      hint: networkHint(provider)
    };
  }
  if (code === 'auth') {
    const message = error.message || `${label} rejected the key.`;
    if (/CORS requests are not allowed for this Organization/i.test(message)) {
      return { code, cors: false, error: message, hint: 'This Anthropic organization blocks browser calls (for example, with zero data retention or a customer-managed key). Use a key from another provider, or ask an organization admin about these settings.' };
    }
    return { code, cors: false, error: message, hint: 'Open Settings → Keys, paste the whole key again, and press Test. Check that the key is active and allowed for this API.' };
  }
  if (code === 'rate_limit') return { code, cors: false, error: error.message || `${label} rate-limited the request.`, hint: 'Wait a moment and try again, or add a backup provider in Settings → Keys.' };
  if (code === 'model') return { code, cors: false, error: error.message || `${label} did not find that model.`, hint: 'Pick another model on this provider’s card in Settings → Keys, or type a valid model ID.' };
  if (code === 'server') return { code, cors: false, error: error.message || `${label} had a server problem.`, hint: 'Try again in a moment, or let Nerdvark try your next provider.' };
  if (code === 'empty' || code === 'blocked') return { code, cors: false, error: error.message || `${label} returned an empty reply.`, hint: 'Try rephrasing the question, or switch to another model in Settings → Keys.' };
  if (code === 'aborted') return { code, cors: false, error: error.message || 'The request was cancelled.', hint: 'Try again.' };
  return { code, cors: false, error: (error && error.message) || `${label} returned an error.`, hint: 'Check the key and model in Settings → Keys, or let Nerdvark try your next provider.' };
}

// Sends one tiny request to check a key (or a custom endpoint). Never saves anything.
export async function testProviderKey({ providerId, key = '', model = '', baseUrl = '', fetchImpl = fetch } = {}) {
  const provider = getProvider(providerId);
  if (!provider) return { ok: false, code: 'bad_provider', error: 'Unknown provider.', hint: '' };
  const trimmedKey = String(key ?? '').trim();
  const trimmedBase = String(baseUrl || provider.baseUrl || '').trim();
  const chosenModel = String(model || provider.defaultModel || '').trim();
  if (provider.generic) {
    if (!trimmedBase || !chosenModel) return { ok: false, code: 'missing', error: 'Enter the base URL and model name first.', hint: 'For example https://api.example.com/v1 and the model name your endpoint uses.' };
    if (!/^https?:\/\/[^\s]+$/i.test(trimmedBase)) return { ok: false, code: 'bad_url', error: 'The base URL must start with https:// (or http:// for a local server).', hint: 'Example: http://127.0.0.1:1234/v1' };
  } else if (!trimmedKey) {
    return { ok: false, code: 'missing', error: `Paste a ${provider.label} key first.`, hint: '' };
  }
  const entry = { providerId, provider, key: trimmedKey, baseUrl: trimmedBase, model: chosenModel };
  try {
    const result = await callProvider(entry, {
      system: 'You are a connection test. Reply with the single word OK.',
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      fetchImpl,
      maxTokens: 24
    });
    return { ok: true, reply: result.text.slice(0, 60), code: 'ok' };
  } catch (error) {
    const info = describeProviderError(error, provider);
    return { ok: false, code: info.code, error: info.error, hint: info.hint, cors: Boolean(info.cors) };
  }
}

export function computeReplyCost({ prices, providerId, model, usage, promptText = '', replyText = '' }) {
  const inputTokens = usage && Number.isFinite(usage.inputTokens) && usage.inputTokens > 0
    ? usage.inputTokens
    : Math.max(1, Math.ceil(String(promptText || '').length / 4));
  const outputTokens = usage && Number.isFinite(usage.outputTokens) && usage.outputTokens > 0
    ? usage.outputTokens
    : Math.max(1, Math.ceil(String(replyText || '').length / 4));
  const estimatedTokens = !(usage && Number.isFinite(usage.inputTokens) && usage.inputTokens > 0 && Number.isFinite(usage.outputTokens) && usage.outputTokens > 0);
  const cost = computeCost({ prices, provider: providerId, model, inputTokens, outputTokens });
  return { ...cost, estimatedTokens };
}
