export const AI_KEY_RULES = {
  gemini: { label: 'Gemini', pattern: /^(?:AIza[0-9A-Za-z_-]{20,120}|AQ\.[0-9A-Za-z_.~-]{20,120})$/, hint: 'It should start with AIza or AQ.' },
  groq: { label: 'Groq', pattern: /^gsk_[0-9A-Za-z]{20,200}$/, hint: 'It should start with gsk_.' },
  openrouter: { label: 'OpenRouter', pattern: /^sk-or-v1-[0-9a-f]{64}$/, hint: 'It should start with sk-or-v1- and have 64 lowercase letters or numbers after it.' },
  anthropic: { label: 'Anthropic', pattern: /^sk-ant-api[0-9]{2}-[0-9A-Za-z_-]{20,200}$/, hint: 'It should start with sk-ant-api (not an admin key).' },
  openai: { label: 'OpenAI', pattern: /^sk-(?!admin-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,200}$/, hint: 'It should start with sk- or sk-proj- (not an admin key).' },
  exa: { label: 'Exa', pattern: /^[0-9A-Za-z_-]{16,200}$/, hint: 'It should have 16 or more letters, numbers, dashes or underscores.' },
  tavily: { label: 'Tavily', pattern: /^tvly-[0-9A-Za-z_-]{16,200}$/, hint: 'It should start with tvly-.' },
  serper: { label: 'Serper', pattern: /^[0-9a-fA-F]{40}$/, hint: 'It should be 40 letters or numbers (0-9, a-f).' }
};

export const AI_KEY_PROVIDERS = Object.keys(AI_KEY_RULES);
export const LLM_PROVIDERS = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai'];
export const AI_MODEL_PROVIDERS = LLM_PROVIDERS;
export const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
export const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  groq: 'openai/gpt-oss-20b',
  openrouter: 'openrouter/auto',
  anthropic: 'claude-sonnet-5-5',
  openai: 'gpt-6.1-terra'
};
const MODEL_ERROR = 'Model names can only use letters, numbers, dots, dashes, underscores, slashes and colons (100 characters or fewer).';

const hasLlmKey = (keys) => LLM_PROVIDERS.some((provider) => Boolean(keys && keys[provider]));

export const aiKeyLabel = (provider) => (AI_KEY_RULES[provider] ? AI_KEY_RULES[provider].label : 'AI');

export const validateAiKey = (provider, value) => Boolean(
  AI_KEY_RULES[provider] && typeof value === 'string' && AI_KEY_RULES[provider].pattern.test(value.trim())
);

// Booleans only: the renderer learns which providers are saved, never the key values.
export const aiKeyStatusFor = (value) => Object.fromEntries(
  AI_KEY_PROVIDERS.map((provider) => [provider, Boolean(value && typeof value === 'object' && value[provider])])
);

// Keeps only well-formed keys. Unknown fields and junk are dropped, never stored or sent.
export const normalizeStoredAiKeys = (value) => {
  const keys = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const provider of AI_KEY_PROVIDERS) {
      if (validateAiKey(provider, value[provider])) keys[provider] = value[provider].trim();
    }
  }
  return keys;
};

// Applies keys typed in the status window. A blank field keeps the saved key; Remove key deletes it.
export const mergeAiKeyInput = (input, existing = {}) => {
  const next = normalizeStoredAiKeys(existing);
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const provider of AI_KEY_PROVIDERS) {
      const raw = input[provider];
      if (raw === undefined || raw === null) continue;
      if (typeof raw !== 'string') {
        return { keys: next, error: `That ${AI_KEY_RULES[provider].label} key does not look valid.` };
      }
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (!AI_KEY_RULES[provider].pattern.test(trimmed)) {
        return { keys: next, error: `That ${AI_KEY_RULES[provider].label} key does not look valid. ${AI_KEY_RULES[provider].hint}` };
      }
      next[provider] = trimmed;
    }
  }
  if (!hasLlmKey(next)) return { keys: next, error: 'Paste at least one key first (Gemini, Groq, OpenRouter, Anthropic or OpenAI).' };
  return { keys: next, error: '' };
};

export const aiKeysForRequest = (value) => {
  const keys = normalizeStoredAiKeys(value);
  return hasLlmKey(keys) ? keys : null;
};

// Model names are not secrets. Bad or unknown values are dropped before saving or sending.
export const normalizeStoredModels = (value) => {
  const models = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const provider of AI_MODEL_PROVIDERS) {
      const raw = typeof value[provider] === 'string' ? value[provider].trim() : '';
      if (raw && MODEL_NAME_PATTERN.test(raw)) models[provider] = raw;
    }
  }
  return models;
};

export const mergeModelsInput = (input, existing = {}) => {
  const next = normalizeStoredModels(existing);
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const provider of AI_MODEL_PROVIDERS) {
      const raw = input[provider];
      if (raw === undefined || raw === null) continue;
      if (typeof raw !== 'string') return { models: next, error: MODEL_ERROR };
      const trimmed = raw.trim();
      if (!trimmed) {
        delete next[provider];
        continue;
      }
      if (!MODEL_NAME_PATTERN.test(trimmed)) return { models: next, error: MODEL_ERROR };
      next[provider] = trimmed;
    }
  }
  return { models: next, error: '' };
};

export const modelsForRequest = (value) => {
  const models = normalizeStoredModels(value);
  return Object.keys(models).length ? models : null;
};
