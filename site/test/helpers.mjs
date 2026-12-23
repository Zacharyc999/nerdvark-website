// Shared test helpers. No network: every fetch is faked.
import assert from 'node:assert/strict';

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([key, value]) => [key, String(value)]));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    clear() { map.clear(); },
    key(index) { return [...map.keys()][index] ?? null; },
    get length() { return map.size; },
    dump() { return Object.fromEntries(map); }
  };
}

export function jsonResponse(body, { status = 200, ok } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: ok ?? (status >= 200 && status < 300),
    status,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => text
  };
}

export function textResponse(text, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text)
  };
}

// routes: [{ match: string | RegExp | (url, options) => boolean, json?, status?, handler?, throws? }]
export function makeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    for (const route of routes) {
      const hit = typeof route.match === 'function'
        ? route.match(String(url), options)
        : route.match instanceof RegExp
          ? route.match.test(String(url))
          : String(url).includes(route.match);
      if (!hit) continue;
      if (route.throws) throw route.throws;
      if (route.handler) return route.handler(String(url), options);
      let body = route.json ?? {};
      if (typeof route.body === 'string') body = route.body;
      return jsonResponse(body, { status: route.status ?? 200 });
    }
    return jsonResponse({ error: { message: `Unexpected URL in test: ${url}` } }, { status: 404 });
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

export const DAY = '2026-12-23';

export function assertNoSecrets(text) {
  assert.equal(/AIza[0-9A-Za-z_-]{10,}/.test(text), false, 'no Gemini-style key in export');
  assert.equal(/sk-[A-Za-z0-9_-]{16,}/.test(text), false, 'no OpenAI-style key in export');
  assert.equal(/gsk_[A-Za-z0-9]{16,}/.test(text), false, 'no Groq-style key in export');
}
