// Shared key rules, model defaults, cost estimates and live key checks for Nerdvark Hub.
// Key values only pass through memory. They are never logged, stored or returned.

export const AI_KEY_RULES = {
  gemini: { label: 'Gemini', pattern: /^(?:AIza[0-9A-Za-z_-]{20,120}|AQ\.[0-9A-Za-z_.~-]{20,120})$/ },
  groq: { label: 'Groq', pattern: /^gsk_[0-9A-Za-z]{20,200}$/ },
  openrouter: { label: 'OpenRouter', pattern: /^sk-or-v1-[0-9a-f]{64}$/ },
  anthropic: { label: 'Anthropic', pattern: /^sk-ant-api[0-9]{2}-[0-9A-Za-z_-]{20,200}$/ },
  openai: { label: 'OpenAI', pattern: /^sk-(?!admin-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,200}$/ },
  exa: { label: 'Exa', pattern: /^[0-9A-Za-z_-]{16,200}$/ },
  tavily: { label: 'Tavily', pattern: /^tvly-[0-9A-Za-z_-]{16,200}$/ },
  serper: { label: 'Serper', pattern: /^[0-9a-fA-F]{40}$/ }
};

export const LLM_KEY_NAMES = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai'];
export const ANSWER_KEY_NAMES = [...LLM_KEY_NAMES, 'freebuff'];
export const SEARCH_KEY_NAMES = ['tavily', 'serper', 'exa'];
export const MODEL_KEY_NAMES = LLM_KEY_NAMES;
export const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

export const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  groq: 'openai/gpt-oss-20b',
  openrouter: 'openrouter/auto',
  anthropic: 'claude-sonnet-5-5',
  openai: 'gpt-6.1-terra',
  freebuff: 'deepseek/deepseek-v4-flash-fast'
};

// Rough list prices in US dollars per million tokens. Estimates only: check provider billing.
const MODEL_PRICES = {
  gemini: {
    'gemini-3.5-flash-lite': [0.30, 2.50],
    'gemini-3.1-flash-lite': [0.25, 1.50],
    'gemini-2.5-flash-lite': [0.10, 0.40]
  },
  groq: {
    'openai/gpt-oss-20b': [0.10, 0.50],
    'openai/gpt-oss-120b': [0.15, 0.75]
  },
  anthropic: {
    'claude-sonnet-5-5': [2, 10],
    'claude-haiku-5-5': [0.10, 0.50],
    'claude-opus-5-5': [4, 20],
    'claude-fable-5-2': [8, 40]
  },
  openai: {
    'gpt-6.3-astra': [8, 40],
    'gpt-6.2-sol': [2, 10],
    'gpt-6.1-terra': [1, 5],
    'gpt-6-luna': [0.10, 0.50]
  }
};

export const SERVER_KEY_ENV = {
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  exa: 'EXA_API_KEY',
  tavily: 'TAVILY_API_KEY',
  serper: 'SERPER_API_KEY',
  freebuff: 'FREEBUFF_API_KEY'
};

const isFreebuffKey = (value) => typeof value === 'string' && /^[A-Za-z0-9._-]{8,300}$/.test(value);

export const isValidAiKey = (name, value) => {
  if (typeof value !== 'string' || !value || value.length > 300) return false;
  return name === 'freebuff' ? isFreebuffKey(value) : Boolean(AI_KEY_RULES[name] && AI_KEY_RULES[name].pattern.test(value));
};

// Server keys are configured by the Hub owner in the environment (.env or Docker secrets).
// Only names are exposed on /healthz; values stay on the server.
export const getServerKeys = (env) => {
  const keys = {};
  if (!env || typeof env !== 'object') return keys;
  for (const [name, envName] of Object.entries(SERVER_KEY_ENV)) {
    const raw = typeof env[envName] === 'string' ? env[envName].trim() : '';
    if (raw && raw.length <= 300 && isValidAiKey(name, raw)) keys[name] = raw;
  }
  return keys;
};

export const hasLlmKey = (keys) => Boolean(keys && ANSWER_KEY_NAMES.some((name) => typeof keys[name] === 'string' && keys[name].trim()));

export const resolveModel = (provider, config, models) => {
  if (models && models[provider]) return models[provider];
  if (provider === 'freebuff') return config?.freebuffModel || DEFAULT_MODELS.freebuff;
  return config?.[`${provider}Model`] || DEFAULT_MODELS[provider];
};

export const sanitizeModels = (raw) => {
  const models = {};
  if (raw === undefined || raw === null) return { models, error: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { models: null, error: 'Model choices were not in the expected format.' };
  }
  for (const name of MODEL_KEY_NAMES) {
    if (raw[name] === undefined || raw[name] === null || raw[name] === '') continue;
    if (typeof raw[name] !== 'string' || raw[name].length > 150) {
      return { models: null, error: 'Model names must be 100 characters or fewer.' };
    }
    const trimmed = raw[name].trim();
    if (!trimmed) continue;
    if (!MODEL_NAME_PATTERN.test(trimmed)) {
      return { models: null, error: 'Model names can only use letters, numbers, dots, dashes, underscores, slashes and colons.' };
    }
    models[name] = trimmed;
  }
  return { models, error: null };
};

export const normalizeUsage = (inputTokens, outputTokens) => {
  const input = Number(inputTokens);
  const output = Number(outputTokens);
  if (!Number.isFinite(input) && !Number.isFinite(output)) return null;
  return {
    inputTokens: Number.isFinite(input) && input > 0 ? Math.round(input) : 0,
    outputTokens: Number.isFinite(output) && output > 0 ? Math.round(output) : 0
  };
};

const priceForModel = (provider, model) => {
  const table = MODEL_PRICES[provider];
  if (!table || typeof model !== 'string') return null;
  if (table[model]) return table[model];
  const base = model.toLowerCase();
  for (const [name, price] of Object.entries(table)) {
    if (base === name || base.startsWith(`${name}-`)) return price;
  }
  return null;
};

export const estimateCostUsd = (provider, model, usage, reportedCost) => {
  if (typeof reportedCost === 'number' && Number.isFinite(reportedCost) && reportedCost >= 0) {
    return Math.round(reportedCost * 1e6) / 1e6;
  }
  if (!usage) return null;
  const price = priceForModel(provider, model);
  if (!price) return null;
  const cost = (usage.inputTokens / 1e6) * price[0] + (usage.outputTokens / 1e6) * price[1];
  return Math.round(cost * 1e6) / 1e6;
};

const keyStatusMessage = (status) => {
  if (status === 401 || status === 403) return 'The provider rejected this key. Check the key, its permissions and billing.';
  if (status === 429) return 'This key is over its rate or credit limit. Try again later or check billing.';
  if (status === 404) return 'The provider did not find that model for this key. Check the model name, or leave it blank to use the default.';
  if (status >= 500) return `The provider had a server problem (HTTP ${status}). Try again soon.`;
  return `The provider returned an error (HTTP ${status}). Check the key and model.`;
};

// One small live request to the provider. A search key test uses one search credit.
export const testProviderKey = async (provider, apiKey, requestedModel, config = {}, { fetchImpl = globalThis.fetch } = {}) => {
  const rule = AI_KEY_RULES[provider];
  if (!rule) return { ok: false, message: 'Choose a key type first.' };
  const label = rule.label;
  const model = requestedModel || resolveModel(provider, config, null);
  const timeoutMs = Number(config.keyTestTimeoutMs) > 0 ? Number(config.keyTestTimeoutMs) : 12000;
  let request;
  if (provider === 'gemini') {
    request = {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`,
      options: { method: 'GET', headers: { 'x-goog-api-key': apiKey } }
    };
  } else if (provider === 'groq') {
    request = {
      url: `https://api.groq.com/openai/v1/models/${encodeURIComponent(model)}`,
      options: { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } }
    };
  } else if (provider === 'openrouter') {
    request = {
      url: 'https://openrouter.ai/api/v1/key',
      options: { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } }
    };
  } else if (provider === 'anthropic') {
    request = {
      url: `https://api.anthropic.com/v1/models/${encodeURIComponent(model)}`,
      options: { method: 'GET', headers: { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' } }
    };
  } else if (provider === 'openai') {
    request = {
      url: `https://api.openai.com/v1/models/${encodeURIComponent(model)}`,
      options: { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } }
    };
  } else if (provider === 'exa') {
    request = {
      url: 'https://api.exa.ai/search',
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ query: 'Nerdvark key test', numResults: 1, contents: { text: { maxCharacters: 50 } } })
      }
    };
  } else if (provider === 'tavily') {
    request = {
      url: 'https://api.tavily.com/search',
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query: 'Nerdvark key test', max_results: 1, search_depth: 'basic', include_answer: false, include_raw_content: false })
      }
    };
  } else if (provider === 'serper') {
    request = {
      url: 'https://google.serper.dev/search',
      options: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
        body: JSON.stringify({ q: 'Nerdvark key test', num: 1 })
      }
    };
  } else {
    return { ok: false, message: 'That key type cannot be tested here.' };
  }

  try {
    const response = await fetchImpl(request.url, { ...request.options, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return { ok: false, message: `${label}: ${keyStatusMessage(response.status)}` };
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
};
