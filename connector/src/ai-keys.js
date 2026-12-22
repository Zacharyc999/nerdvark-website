const AI_KEY_RULES = {
  gemini: { label: 'Gemini', pattern: /^(?:AIza[0-9A-Za-z_-]{20,120}|AQ\.[0-9A-Za-z_.~-]{20,120})$/, hint: 'It should start with AIza or AQ.' },
  groq: { label: 'Groq', pattern: /^gsk_[0-9A-Za-z]{20,200}$/, hint: 'It should start with gsk_.' }
};

const PROVIDERS = Object.keys(AI_KEY_RULES);

export const validateAiKey = (provider, value) => Boolean(
  AI_KEY_RULES[provider] && typeof value === 'string' && AI_KEY_RULES[provider].pattern.test(value.trim())
);

// Keeps only well-formed keys. Unknown fields and junk are dropped, never stored or sent.
export const normalizeStoredAiKeys = (value) => {
  const keys = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const provider of PROVIDERS) {
      if (validateAiKey(provider, value[provider])) keys[provider] = value[provider].trim();
    }
  }
  return keys;
};

// Applies keys typed in the status window. A blank field keeps the saved key; Remove key deletes it.
export const mergeAiKeyInput = (input, existing = {}) => {
  const next = normalizeStoredAiKeys(existing);
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const provider of PROVIDERS) {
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
  if (!next.gemini && !next.groq) return { keys: next, error: 'Paste at least one key first.' };
  return { keys: next, error: '' };
};

export const aiKeysForRequest = (value) => {
  const keys = normalizeStoredAiKeys(value);
  return keys.gemini || keys.groq ? keys : null;
};
