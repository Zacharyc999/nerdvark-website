import { AI_KEY_RULES, DEFAULT_MODELS, aiKeyLabel, validateAiKey } from './ai-keys.js';

const statusMessage = (status) => {
  if (status === 401 || status === 403) return 'The provider rejected this key. Check the key, its permissions and billing.';
  if (status === 429) return 'This key is over its rate or credit limit. Try again later or check billing.';
  if (status === 404) return 'The provider did not find that model for this key. Check the model name, or leave it blank to use the default.';
  if (status >= 500) return `The provider had a server problem (HTTP ${status}). Try again soon.`;
  return `The provider returned an error (HTTP ${status}). Check the key and model.`;
};

// One small live request. Search key tests use one search credit. The key is never returned.
export async function testAiKey(provider, apiKey, requestedModel = '', { fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
  if (!AI_KEY_RULES[provider]) return { ok: false, message: 'Choose a key type first.' };
  const label = aiKeyLabel(provider);
  if (!validateAiKey(provider, apiKey)) return { ok: false, message: `That ${label} key does not look valid. Check it and try again.` };
  const key = apiKey.trim();
  const model = requestedModel || DEFAULT_MODELS[provider] || '';
  const timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : 12000;
  let request;
  if (provider === 'gemini') {
    request = { url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, options: { method: 'GET', headers: { 'x-goog-api-key': key } } };
  } else if (provider === 'groq') {
    request = { url: `https://api.groq.com/openai/v1/models/${encodeURIComponent(model)}`, options: { method: 'GET', headers: { Authorization: `Bearer ${key}` } } };
  } else if (provider === 'openrouter') {
    request = { url: 'https://openrouter.ai/api/v1/key', options: { method: 'GET', headers: { Authorization: `Bearer ${key}` } } };
  } else if (provider === 'anthropic') {
    request = { url: `https://api.anthropic.com/v1/models/${encodeURIComponent(model)}`, options: { method: 'GET', headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21' } } };
  } else if (provider === 'openai') {
    request = { url: `https://api.openai.com/v1/models/${encodeURIComponent(model)}`, options: { method: 'GET', headers: { Authorization: `Bearer ${key}` } } };
  } else if (provider === 'exa') {
    request = {
      url: 'https://api.exa.ai/search',
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key },
        body: JSON.stringify({ query: 'Nerdvark key test', numResults: 1, contents: { text: { maxCharacters: 50 } } })
      }
    };
  } else if (provider === 'tavily') {
    request = {
      url: 'https://api.tavily.com/search',
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query: 'Nerdvark key test', max_results: 1, search_depth: 'basic', include_answer: false, include_raw_content: false })
      }
    };
  } else if (provider === 'serper') {
    request = {
      url: 'https://google.serper.dev/search',
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-KEY': key },
        body: JSON.stringify({ q: 'Nerdvark key test', num: 1 })
      }
    };
  } else {
    return { ok: false, message: 'That key type cannot be tested here.' };
  }

  try {
    const response = await fetchImpl(request.url, { ...request.options, signal: AbortSignal.timeout(timeout) });
    if (!response.ok) return { ok: false, message: `${label}: ${statusMessage(response.status)}` };
    const usesSearch = ['exa', 'tavily', 'serper'].includes(provider);
    return {
      ok: true,
      message: usesSearch ? `${label} key works. One test search was used.` : `${label} key works${requestedModel ? ` and can use ${model}` : ''}.`
    };
  } catch (error) {
    if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return { ok: false, message: `Could not reach ${label} in time. Check your connection and try again.` };
    }
    return { ok: false, message: `Could not reach ${label}. Check your connection and try again.` };
  }
}
