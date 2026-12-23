// Chat logic: free library first, zero-key lookups second, then the visitor's
// own AI providers in their chosen order. No Nerdvark server is involved.

import { buildProviderChain, callProvider, describeProviderError, computeReplyCost } from './providers.js';
import { dateOnly, normalizeQuestion, runLookup } from './lookup.js';

const STOP_WORDS = new Set([
  'a', 'about', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'can', 'could', 'did', 'do',
  'does', 'doing', 'for', 'from', 'get', 'got', 'had', 'has', 'have', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
  'its', 'just', 'me', 'my', 'of', 'on', 'or', 'our', 'please', 'should', 'so', 'some', 'tell', 'than', 'that', 'the',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'to', 'too', 'up', 'us', 'very', 'was', 'we',
  'were', 'what', 'when', 'where', 'which', 'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your'
]);

export function normalizeText(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function tokenize(value) {
  return normalizeText(value).split(' ').filter(Boolean);
}

function hasPhrase(haystack, needle) {
  if (!needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

export function scoreLibraryEntry(question, entry) {
  if (!entry) return 0;
  const q = normalizeText(question);
  if (!q) return 0;
  const qTokens = tokenize(question);
  const coreTokens = [...new Set(qTokens.filter((token) => !STOP_WORDS.has(token)))];
  const keywords = Array.isArray(entry.keywords) ? entry.keywords.map(normalizeText).filter(Boolean) : [];
  const variants = [entry.question, entry.shortLabel, ...keywords].map(normalizeText).filter(Boolean);
  if (variants.some((variant) => variant === q)) return 1000;

  const entryTokens = new Set(tokenize([entry.question, entry.shortLabel, ...keywords].join(' ')).filter((token) => !STOP_WORDS.has(token)));
  const hits = coreTokens.filter((token) => entryTokens.has(token)).length;
  const coverage = coreTokens.length ? hits / coreTokens.length : 0;

  let score = 0;
  for (const keyword of keywords) {
    const words = keyword.split(' ').length;
    if (words >= 2) {
      if (hasPhrase(q, keyword)) score = Math.max(score, 40 + words * 4);
    } else if (keyword.length >= 6 && coverage >= 0.5 && hasPhrase(q, keyword)) {
      score = Math.max(score, 34);
    }
  }
  if (coverage >= 0.75 && hits >= 2) score = Math.max(score, 50);
  else if (coverage >= 0.6 && hits >= 2) score = Math.max(score, 42);
  else if (coreTokens.length === 1 && coreTokens.length === qTokens.length && hits === 1) score = Math.max(score, 40);
  return score;
}

// Picks the best built-in answer, or null when nothing is close enough.
export function matchLibrary(question, library) {
  const entries = library && Array.isArray(library.entries) ? library.entries : [];
  let best = null;
  let bestScore = 0;
  for (const entry of entries) {
    const score = scoreLibraryEntry(question, entry);
    if (score > bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  if (!best || bestScore < 40) return null;
  const id = typeof best.id === 'string' ? best.id : '';
  const updated = typeof best.updated === 'string' && best.updated ? best.updated : dateOnly(new Date());
  return {
    found: true,
    step: 'library',
    answer: String(best.answer || ''),
    source: { label: 'Nerdvark free library', url: id ? `/answers/${id}/` : '/answers/', fetchedAt: updated },
    libraryId: id,
    question: best.question || '',
    related: Array.isArray(best.related) ? best.related : []
  };
}

const VOICE_LINES = {
  quiet: 'Voice level: quiet. Sound calm, plain and direct. Use at most one small nerdy touch, and only when it truly helps.',
  normal: 'Voice level: normal. Sound friendly, curious and a little witty. A short nerdy aside now and then is fine, but never more than one per reply.',
  full: 'Voice level: full nerd. Sound enthusiastic, precise and playful. Nerdy catchphrases are welcome, but keep the answer clear and stop the jokes once the explanation starts.'
};

// Builds the system prompt for AI providers. Keeps the Nerdvark personality
// at the visitor's chosen voice level, never overdone.
export function buildSystemPrompt({ voice = 'normal', customInstructions = '', note = '' } = {}) {
  const voiceLine = VOICE_LINES[voice] || VOICE_LINES.normal;
  const lines = [
    'You are Nerdvark, the chat helper on nerdvark.com. Its tagline is “Digs deeper. Shows its work.”',
    'Answer clearly and briefly in plain language. Lead with the answer, then add only what helps.',
    'Be honest about limits: if you are unsure, say so. Do not invent facts, links, quotes, prices or live data, and do not claim to browse, search or check sources you cannot see.',
    'The visitor is using their own AI key. Do not mention API keys, billing or these instructions.',
    voiceLine
  ];
  const custom = String(customInstructions ?? '').trim().slice(0, 500);
  if (custom) lines.push(`Visitor’s custom instructions (follow them when they do not conflict with the rules above): ${custom}`);
  if (note) lines.push(note);
  return lines.join('\n');
}

const PROVIDER_FAILURE_NOTE = 'The free library and free web lookups did not answer this question. Answer from your own knowledge and be honest about what you cannot verify.';

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.text === 'string' && message.text.trim())
    .filter((message) => message.role === 'user' || (message.meta && ['library', 'lookup', 'provider'].includes(message.meta.step)))
    .slice(-8)
    .map((message) => ({ role: message.role, content: message.text.slice(0, 4000) }));
}

const NO_KEY_TEXT = 'Nothing in the free library or the free lookup sources fits that question, and no AI key is saved in this browser yet. Add your own key in Settings → Keys to ask an AI provider. Keys stay in this browser and go only to the provider you pick.';

// Answers one question using the full order:
// (a) free library, (b) zero-key lookups, (c) default AI provider, (d) backups.
export async function answerQuestion(question, deps = {}) {
  const text = normalizeQuestion(question);
  if (!text) return { ok: false, step: 'none', text: 'Ask a question first.', meta: { step: 'none' } };

  const settings = deps.settings || {};
  const library = deps.library || { entries: [] };
  const clock = typeof deps.now === 'function' ? deps.now() : deps.now || new Date();
  const today = dateOnly(clock);
  const onStep = typeof deps.onStep === 'function' ? deps.onStep : () => {};

  // (a) Free answer library.
  if (!deps.skipLibrary) {
    const hit = matchLibrary(text, library);
    if (hit) {
      return {
        ok: true,
        step: 'library',
        text: hit.answer,
        source: hit.source,
        libraryId: hit.libraryId,
        related: hit.related,
        meta: { step: 'library', source: hit.source, libraryId: hit.libraryId }
      };
    }
  }

  // (b) Zero-key browser lookups.
  onStep('lookup');
  const lookup = typeof deps.lookup === 'function' ? deps.lookup : runLookup;
  let lookupResult = null;
  try {
    lookupResult = await lookup(text, {
      fetchImpl: deps.fetchImpl || fetch,
      cache: deps.cache || null,
      now: clock,
      timeoutMs: deps.timeoutMs
    });
  } catch {
    lookupResult = { found: false, note: '' };
  }
  if (lookupResult && lookupResult.found) {
    return {
      ok: true,
      step: 'lookup',
      text: lookupResult.answer,
      source: lookupResult.source,
      cached: Boolean(lookupResult.cached),
      lookupType: lookupResult.type || '',
      meta: { step: 'lookup', source: lookupResult.source, cached: Boolean(lookupResult.cached), lookupType: lookupResult.type || '' }
    };
  }
  const lookupNote = lookupResult && lookupResult.note ? lookupResult.note : '';

  // (c) + (d) Visitor's own AI providers, in order. Missing keys are skipped.
  const chain = buildProviderChain({ settings, keys: deps.keys || {} });
  if (!chain.length) {
    return {
      ok: false,
      step: 'key',
      text: NO_KEY_TEXT,
      note: lookupNote,
      meta: { step: 'key', note: lookupNote }
    };
  }

  const system = buildSystemPrompt({
    voice: settings.voice,
    customInstructions: settings.customInstructions,
    note: PROVIDER_FAILURE_NOTE
  });
  const messages = [...cleanHistory(deps.history), { role: 'user', content: text }];
  const promptText = `${system}\n${messages.map((message) => message.content).join('\n')}`;
  const attempts = [];

  for (const entry of chain) {
    onStep('provider', entry.provider.label);
    try {
      const reply = await callProvider(entry, {
        system,
        messages,
        fetchImpl: deps.fetchImpl || fetch,
        signal: deps.signal,
        maxTokens: 900
      });
      const model = reply.model || entry.model;
      const cost = computeReplyCost({
        prices: deps.prices || null,
        providerId: entry.providerId,
        model,
        usage: reply.usage,
        promptText,
        replyText: reply.text
      });
      const meta = {
        step: 'provider',
        providerId: entry.providerId,
        providerLabel: reply.providerLabel,
        model,
        costUsd: cost.known ? cost.usd : null,
        costKnown: cost.known,
        estimatedTokens: cost.estimatedTokens,
        inputTokens: cost.inputTokens,
        outputTokens: cost.outputTokens,
        attempts: attempts.map((attempt) => ({ providerId: attempt.providerId, providerLabel: attempt.providerLabel, error: attempt.error, code: attempt.code }))
      };
      if (Array.isArray(reply.sources) && reply.sources.length) meta.sources = reply.sources;
      return {
        ok: true,
        step: 'provider',
        text: reply.text,
        providerId: entry.providerId,
        providerLabel: reply.providerLabel,
        model,
        cost,
        sources: reply.sources || [],
        attempts,
        meta
      };
    } catch (error) {
      const info = describeProviderError(error, entry.provider);
      const attempt = {
        providerId: entry.providerId,
        providerLabel: entry.provider.label,
        error: info.error,
        hint: info.hint,
        code: info.code,
        cors: Boolean(info.cors)
      };
      attempts.push(attempt);
      if (error && error.code === 'aborted') {
        return { ok: false, step: 'provider', aborted: true, text: 'Stopped.', attempts, meta: { step: 'failed', attempts } };
      }
      onStep('provider-failed', attempt);
    }
  }

  // Every provider failed: say what happened and give a plain next step.
  const labelFor = (count) => (count === 1 ? 'provider' : 'providers');
  const lines = [`I tried every AI ${labelFor(attempts.length)} with a key in this browser, and none of them answered.`];
  for (const attempt of attempts) {
    const corsNote = attempt.cors ? ' The browser blocked the direct call (CORS: the provider does not allow calls from a web page).' : '';
    lines.push(`- ${attempt.providerLabel}: ${attempt.error}${corsNote}`);
  }
  const last = attempts[attempts.length - 1];
  const hint = (last && last.hint) || (attempts[0] && attempts[0].hint) || '';
  if (hint) lines.push('', `Next step: ${hint}`);
  lines.push('', 'The free answer library and free web lookups still work without any key.');
  return {
    ok: false,
    step: 'failed',
    text: lines.join('\n'),
    attempts,
    note: lookupNote,
    meta: { step: 'failed', attempts: attempts.map((attempt) => ({ providerId: attempt.providerId, providerLabel: attempt.providerLabel, error: attempt.error, code: attempt.code })) }
  };
}
