// Zero-key lookup layer. Runs in the visitor's browser, calls public sources
// directly, caches repeats in browser storage and returns a source line.
// Simple math, unit conversions and date questions are worked out on the device
// in instant.js without a network call. No Nerdvark server, no API key, no AI.

import { parseInstant, answerInstant } from './instant.js';

export const LOOKUP_CACHE_KEY = 'nerdvark.lookup.v1';
export const WEATHER_TTL_MS = 30 * 60 * 1000;
export const CURRENCY_TTL_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const WEATHER_CODES = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast',
  45: 'fog', 48: 'depositing rime fog',
  51: 'light drizzle', 53: 'moderate drizzle', 55: 'dense drizzle',
  56: 'light freezing drizzle', 57: 'dense freezing drizzle',
  61: 'slight rain', 63: 'moderate rain', 65: 'heavy rain',
  66: 'light freezing rain', 67: 'heavy freezing rain',
  71: 'slight snow', 73: 'moderate snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'slight rain showers', 81: 'moderate rain showers', 82: 'violent rain showers',
  85: 'slight snow showers', 86: 'heavy snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with slight hail', 99: 'thunderstorm with heavy hail'
};

const CURRENCY_LIST = [
  ['USD', ['us dollar', 'us dollars', 'dollar', 'dollars']],
  ['EUR', ['euro', 'euros']],
  ['GBP', ['british pound', 'pounds sterling', 'pound sterling', 'pound', 'pounds']],
  ['JPY', ['japanese yen', 'yen']],
  ['CAD', ['canadian dollar', 'canadian dollars']],
  ['AUD', ['australian dollar', 'australian dollars']],
  ['CHF', ['swiss franc', 'swiss francs']],
  ['CNY', ['chinese yuan', 'yuan', 'renminbi']],
  ['INR', ['indian rupee', 'rupees', 'rupee']],
  ['MXN', ['mexican peso', 'mexican pesos', 'peso', 'pesos']],
  ['BRL', ['brazilian real', 'reais']],
  ['KRW', ['south korean won', 'won']],
  ['SEK', ['swedish krona']],
  ['NOK', ['norwegian krone']],
  ['NZD', ['new zealand dollar']],
  ['SGD', ['singapore dollar']],
  ['HKD', ['hong kong dollar']],
  ['ZAR', ['south african rand', 'rand']],
  ['PLN', ['polish zloty', 'zloty']],
  ['TRY', ['turkish lira', 'lira']],
  ['CZK', ['czech koruna']],
  ['DKK', ['danish krone']],
  ['HUF', ['hungarian forint', 'forint']],
  ['IDR', ['indonesian rupiah', 'rupiah']],
  ['ILS', ['israeli shekel', 'shekel']],
  ['MYR', ['malaysian ringgit', 'ringgit']],
  ['PHP', ['philippine peso']],
  ['THB', ['thai baht', 'baht']],
  ['RON', ['romanian leu']],
  ['BGN', ['bulgarian lev']]
];

const CURRENCY_ALIASES = new Map();
for (const [code, aliases] of CURRENCY_LIST) {
  CURRENCY_ALIASES.set(code.toLowerCase(), code);
  for (const alias of aliases) CURRENCY_ALIASES.set(alias, code);
}
const CURRENCY_WORDS = [...CURRENCY_ALIASES.keys()].sort((a, b) => b.length - a.length)
  .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const CURRENCY_TOKEN = `(?:${CURRENCY_WORDS.join('|')})`;

export function normalizeQuestion(question) {
  return String(question ?? '').replace(/\s+/g, ' ').trim();
}

export function dateOnly(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
}

// ---------- Browser storage cache ----------

export function createLookupCache(storage, { now = () => Date.now(), limit = 80 } = {}) {
  const readAll = () => {
    try {
      if (!storage || typeof storage.getItem !== 'function') return {};
      const parsed = JSON.parse(storage.getItem(LOOKUP_CACHE_KEY) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  };
  return {
    get(key, maxAgeMs = DEFAULT_TTL_MS) {
      const all = readAll();
      const item = all[key];
      if (!item || typeof item !== 'object' || !Number.isFinite(item.at)) return null;
      if (now() - item.at > maxAgeMs) return null;
      return item.value || null;
    },
    set(key, value) {
      const all = readAll();
      all[key] = { at: now(), value };
      const keys = Object.keys(all);
      if (keys.length > limit) {
        keys.sort((a, b) => (all[a].at || 0) - (all[b].at || 0));
        for (const old of keys.slice(0, keys.length - limit)) delete all[old];
      }
      try {
        if (storage && typeof storage.setItem === 'function') storage.setItem(LOOKUP_CACHE_KEY, JSON.stringify(all));
      } catch {
        // Storage can be full or blocked; the lookup still works without a cache.
      }
    },
    clear() {
      try {
        if (storage && typeof storage.removeItem === 'function') storage.removeItem(LOOKUP_CACHE_KEY);
      } catch {
        // Ignore.
      }
    }
  };
}

// ---------- Question classification ----------

const FILLER_WORDS = new Set([
  'a', 'about', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'check', 'could', 'current', 'did', 'do', 'does',
  'find', 'for', 'from', 'get', 'give', 'has', 'have', 'how', 'i', 'in', 'info', 'is', 'it', 'latest', 'look', 'me',
  'my', 'of', 'on', 'or', 'package', 'packages', 'please', 'search', 'show', 'tell', 'that', 'the', 'this', 'to', 'up',
  'use', 'using', 'version', 'was', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would', 'you', 'your'
]);

function cleanQuery(value) {
  return String(value ?? '').trim()
    .replace(/^[\s"'“‘]+|[\s"'”’]+$/g, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/[?.!,;:]+$/g, '')
    .trim();
}

function parseCurrency(lower) {
  const pattern = new RegExp(`(?:convert\\s+|exchange\\s+rate\\s+(?:for\\s+|of\\s+)?|rate\\s+)?(\\d[\\d,]*(?:\\.\\d+)?)?\\s*(${CURRENCY_TOKEN})\\s+(?:to|in|into|as|vs\\.?|->|→)\\s*(${CURRENCY_TOKEN})\\b`, 'i');
  let match = lower.match(pattern);
  if (!match && /\b(?:exchange|rate|convert)\b/.test(lower)) {
    match = lower.match(new RegExp(`\\b(${CURRENCY_TOKEN})\\s*(?:\\/|to)\\s*(${CURRENCY_TOKEN})\\b`, 'i'));
    if (match) match = [match[0], '', match[1], match[2]];
  }
  if (!match) return null;
  const amountRaw = match[1] || '';
  const from = CURRENCY_ALIASES.get(match[2].toLowerCase());
  const to = CURRENCY_ALIASES.get(match[3].toLowerCase());
  if (!from || !to) return null;
  const amount = amountRaw ? Number(amountRaw.replace(/,/g, '')) : 1;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e15) return { type: 'currency', amount: 0, from, to, invalidAmount: true };
  if (from === to) return { type: 'currency', amount, from, to, same: true };
  return { type: 'currency', amount, from, to };
}

function cleanPlace(raw) {
  let place = String(raw ?? '').replace(/[?!.]+$/g, '').trim();
  place = place.replace(/\s+(?:today|tonight|tomorrow|now|right now|this week|this weekend|please)\b.*$/i, '').trim();
  place = place.replace(/^(?:the\s+)/i, '').replace(/[?.!,;:]+$/g, '').trim();
  return place;
}

function parseWeather(lower, normalized) {
  if (!/\b(weather|forecast|temperature|temp|rain|raining|snow|snowing|wind|windy|humidity|uv|sunny|cloudy)\b/.test(lower)) return null;
  const patterns = [
    /\b(?:weather|forecast|temperature|rain|snow|wind|humidity)(?:\s+like)?\s+(?:in|for|at|of)\s+(.+)$/i,
    /\bhow\s+(?:hot|cold|warm)\s+is\s+it\s+(?:in|at)\s+(.+)$/i,
    /\bis\s+it\s+(?:raining|snowing|sunny|hot|cold)\s+(?:in|at)\s+(.+)$/i,
    /^(.+?)\s+(?:weather|forecast)\??$/i,
    /^(?:weather|forecast)\s+(.+)$/i
  ];
  const reject = /^(?:what|which|who|how|where|when|why|is|are|was|were|will|can|should|do|does|did|today|tonight|tomorrow|now|this week|the week|please|it|there)\b/i;
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const place = cleanPlace(match[1]);
    if (place && !reject.test(place)) {
      return { type: 'weather', place: place.slice(0, 80) };
    }
  }
  return { type: 'weather', place: '' };
}

function parseNpm(lower, normalized) {
  if (!/\bnpm\b|\bnode(?:\.js)?\s+package\b|\bnode\s+registry\b/.test(lower)) return null;
  const patterns = [
    /\b(?:install|add)\s+([@a-z0-9][a-z0-9._/-]*)/i,
    /\b(?:package|module|library)\s+(?:called\s+|named\s+)?([@a-z0-9][a-z0-9._/-]*)/i,
    /\bnpm\s+([@a-z0-9][a-z0-9._/-]*)/i
  ];
  const filler = new Set(['package', 'packages', 'module', 'modules', 'library', 'lib', 'install', 'add', 'latest', 'version', 'the', 'a', 'an', 'is', 'for', 'of', 'on', 'in', 'to', 'what', 'which', 'how', 'check', 'find', 'search', 'look', 'up', 'npm', 'node', 'registry', 'current', 'info', 'about', 'does', 'do', 'use', 'using', 'with', 'i', 'can', 'you', 'me', 'tell', 'please', 'is']);
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const name = match[1].replace(/[.,;:!?)]+$/g, '').toLowerCase();
    if (name && !filler.has(name)) return { type: 'npm', name };
  }
  const tokens = normalized.toLowerCase().replace(/[?!.,]/g, ' ').split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (filler.has(token)) continue;
    if (/^@[a-z0-9._-]+\/[a-z0-9._-]+$/.test(token)) return { type: 'npm', name: token };
  }
  return { type: 'npm', name: '' };
}

function parseGithub(lower, normalized) {
  if (!/\bgithub\b|\brepo(?:sitory)?\b|\bstars?\b/.test(lower)) return null;
  const context = /\b(?:github|repo|repository|repos|stars?|project)\b/.test(lower);
  const repoMatch = normalized.match(/\b([a-z0-9](?:[a-z0-9-]{0,38})?)\/([a-z0-9._-]{1,100})\b/i);
  if (repoMatch && context && !/^(?:https?|ftp)$/i.test(repoMatch[1])) {
    const repo = repoMatch[2].replace(/[.,;:!?)]+$/g, '').replace(/\.git$/i, '');
    if (repo && !/^(?:repos?|repositories|search)$/i.test(repo)) {
      return { type: 'github', mode: 'repo', owner: repoMatch[1], repo };
    }
  }
  const searchPatterns = [
    /\bgithub(?:\s+(?:repos?|repositories|projects?|libraries|library))?\s+(?:for|about|called|named|matching|with|that)\s+(.+?)\??$/i,
    /\b(?:find|search)\s+(?:github\s+)?(?:repos?|repositories)\s+(?:for|about)\s+(.+?)\??$/i,
    /\bgithub\s+(?:repos?|repositories|projects?)\s+(.+?)\??$/i,
    /\bgithub\s+(.+?)\??$/i
  ];
  for (const pattern of searchPatterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    let query = cleanQuery(match[1]).replace(/^(?:repos?|repositories|projects?)\s+(?:for|about)\s+/i, '');
    if (!query || /^(?:repos?|repositories|projects?|website|site|com|page)$/i.test(query) || /^(?:what|which|who)\b/i.test(query)) continue;
    return { type: 'github', mode: 'search', query };
  }
  return null;
}

function parseBooks(lower, normalized) {
  const isbnMatch = normalized.match(/\b(97[89][\d-]{10,}|\d{9}[\dXx])\b/);
  if (isbnMatch && /\bisbn\b|\b97[89][\d-]{10,}/i.test(normalized)) {
    return { type: 'books', query: isbnMatch[1].replace(/[-\s]/g, '') };
  }
  if (!/\b(book|books|novel|novels|author|isbn|first published)\b/.test(lower)) return null;
  const patterns = [
    /\bbooks?\s+by\s+(.+?)\??$/i,
    /\bbooks?\s+about\s+(.+?)\??$/i,
    /\b(?:book|novel)\s+(?:called|named|titled)\s+(.+?)\??$/i,
    /\b(?:about|summary of|plot of)\s+(?:the\s+)?(?:book|novel)\s+(.+?)\??$/i,
    /\b(?:tell me about|what is|what's|find)\s+(?:the\s+)?(?:book|novel)\s+(.+?)\??$/i,
    /\b(?:book|novel)\s+(.+?)\??$/i,
    /^(.+?)\s+(?:book|novel)\??$/i
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const query = cleanQuery(match[1]);
    if (query && !/^(?:summary|review|recommendations?|is|was|are|about)$/i.test(query) && !/^(?:what|which|who|how|where|when|why|is|are|does|do|can|should|will)\b/i.test(query)) {
      return { type: 'books', query: query.slice(0, 120) };
    }
  }
  return null;
}

const FACT_PATTERNS = [
  { property: 'P1082', propKind: 'population', re: /^(?:what(?:'s| is) the )?population of (.+?)\??$/i },
  { property: 'P1082', propKind: 'population', re: /^how many people (?:live|are there) in (.+?)\??$/i },
  { property: 'P36', propKind: 'capital', re: /^(?:what(?:'s| is) the )?capital (?:city )?of (.+?)\??$/i },
  { property: 'P569', propKind: 'born', re: /^when (?:and where )?(?:was|were) (.+?) born\??$/i },
  { property: 'P570', propKind: 'died', re: /^when did (.+?) die\??$/i },
  { property: 'P112', propKind: 'foundedBy', re: /^who founded (.+?)\??$/i },
  { property: 'P571', altProperties: ['P577'], propKind: 'inception', re: /^when (?:was|were) (.+?) (?:founded|created|established|started|built|released|published|invented|made)\??$/i },
  { property: 'P2048', propKind: 'height', re: /^how (?:tall|high) is (.+?)\??$/i },
  { property: 'P50', propKind: 'author', re: /^who (?:wrote|is the author of) (.+?)\??$/i },
  { property: 'P57', propKind: 'director', re: /^who directed (.+?)\??$/i },
  { property: 'P17', propKind: 'country', re: /^what country is (.+?) in\??$/i }
];

function parseFact(normalized) {
  for (const rule of FACT_PATTERNS) {
    const match = normalized.match(rule.re);
    if (!match) continue;
    const topic = cleanQuery(match[1]);
    if (topic) return { type: 'fact', property: rule.property, altProperties: rule.altProperties || [], propKind: rule.propKind, topic: topic.slice(0, 120) };
  }
  return null;
}

// Decides the question type and which source should answer it.
export function classifyQuestion(question) {
  const normalized = normalizeQuestion(question);
  if (!normalized) return { type: 'none', note: 'Ask a question first.' };
  const lower = normalized.toLowerCase();
  const currency = parseCurrency(lower);
  if (currency) return currency;
  const weather = parseWeather(lower, normalized);
  if (weather) return weather;
  const instant = parseInstant(normalized);
  if (instant) return instant;
  const npm = parseNpm(lower, normalized);
  if (npm) return npm;
  const github = parseGithub(lower, normalized);
  if (github) return github;
  const books = parseBooks(lower, normalized);
  if (books) return books;
  const fact = parseFact(normalized);
  if (fact) return fact;
  if (!/[a-z0-9]/i.test(normalized)) return { type: 'none', note: 'Ask a question first.' };
  return { type: 'general', query: normalized.replace(/[?!.]+$/g, '').trim() };
}

// ---------- Fetch helpers ----------

class LookupFetchError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'LookupFetchError';
    this.status = status;
  }
}

async function fetchJson(fetchImpl, url, { timeoutMs = 9000, okStatuses = [] } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response;
    try {
      response = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
    } catch (error) {
      if (error && error.name === 'AbortError') throw new LookupFetchError('The source timed out.');
      throw new LookupFetchError('The source could not be reached.');
    }
    if (!response || (!response.ok && !(response && okStatuses.includes(response.status)))) {
      throw new LookupFetchError(`The source returned HTTP ${response ? response.status : 0}.`, response ? response.status : 0);
    }
    try {
      return await response.json();
    } catch {
      throw new LookupFetchError('The source returned a reply that was not JSON.');
    }
  } finally {
    clearTimeout(timer);
  }
}

function wikiSearchQuery(question) {
  let q = String(question ?? '').replace(/[?!]+$/g, '').trim();
  q = q.replace(/^(?:who|what|where|when|why|how)\s+(?:is|are|was|were|does|do|did|can|could|should|would|will|has|have|had)\s+/i, '');
  q = q.replace(/^(?:tell me about|tell me|explain|define|describe|give me|show me|find|search for|look up)\s+/i, '');
  q = q.replace(/^(?:the|a|an)\s+/i, '');
  q = q.replace(/\b(?:meaning|definition|history|biography|summary|overview)\s+of\s+/i, '');
  return q.trim();
}

function wikiSummaryUrl(title) {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(String(title).replace(/ /g, '_'))}`;
}

// ---------- Source adapters ----------

async function wikipediaLookup(query, opts) {
  const searchQuery = wikiSearchQuery(query);
  if (!searchQuery) return null;
  let title = '';
  try {
    const search = await fetchJson(opts.fetchImpl, `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchQuery)}&srlimit=1&format=json&origin=*`, opts);
    title = search && search.query && Array.isArray(search.query.search) && search.query.search[0] ? search.query.search[0].title : '';
  } catch {
    return null;
  }
  if (!title) return null;
  try {
    const data = await fetchJson(opts.fetchImpl, `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, opts);
    const extract = data && typeof data.extract === 'string' ? data.extract.trim() : '';
    if (extract && data.type !== 'disambiguation') {
      const url = data.content_urls && data.content_urls.desktop && data.content_urls.desktop.page ? data.content_urls.desktop.page : wikiSummaryUrl(data.title || title);
      return { found: true, type: 'wikipedia', answer: extract, source: { label: 'Wikipedia', url, fetchedAt: opts.fetchedAt } };
    }
  } catch {
    // Try the action API extract below.
  }
  try {
    const data = await fetchJson(opts.fetchImpl, `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&titles=${encodeURIComponent(title)}&format=json&origin=*`, opts);
    const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
    const page = pages.find((item) => item && typeof item.extract === 'string' && item.extract.trim());
    if (page) {
      return { found: true, type: 'wikipedia', answer: page.extract.trim(), source: { label: 'Wikipedia', url: wikiSummaryUrl(page.title || title), fetchedAt: opts.fetchedAt } };
    }
  } catch {
    // No summary.
  }
  return null;
}

function wikidataEntities(ids, props, opts) {
  return fetchJson(opts.fetchImpl, `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(ids.join('|'))}&props=${encodeURIComponent(props)}&languages=en&format=json&origin=*`, opts);
}

function usableClaims(entity, property) {
  const claims = entity && entity.claims && Array.isArray(entity.claims[property]) ? entity.claims[property] : [];
  const rank = (claim) => (claim && claim.rank === 'preferred' ? 2 : claim && claim.rank === 'deprecated' ? 0 : 1);
  return claims
    .filter((claim) => claim && claim.mainsnak && claim.mainsnak.snaktype === 'value' && claim.mainsnak.datavalue)
    .sort((a, b) => rank(b) - rank(a));
}

function snakValue(snak) {
  if (!snak || !snak.datavalue) return null;
  const dv = snak.datavalue.value;
  if (dv && typeof dv === 'object') {
    if ('time' in dv) return { type: 'time', time: dv.time, precision: Number.isFinite(dv.precision) ? dv.precision : 11 };
    if ('amount' in dv) return { type: 'quantity', amount: Number(String(dv.amount).replace('+', '')), unit: String(dv.unit || '') };
    if ('id' in dv) return { type: 'entity', id: dv.id };
    if ('text' in dv) return { type: 'text', text: dv.text };
  }
  if (typeof dv === 'string') return { type: 'text', text: dv };
  return null;
}

function formatWikidataTime(time, precision = 11) {
  const match = /^([+-])(\d{4,})-(\d{2})-(\d{2})/.exec(String(time || ''));
  if (!match) return '';
  const sign = match[1];
  const yearNumber = parseInt(match[2], 10);
  const month = parseInt(match[3], 10);
  const day = parseInt(match[4], 10);
  const year = sign === '-' ? `${yearNumber} BC` : String(yearNumber);
  if (precision >= 11) return `${day} ${MONTHS[month - 1] || ''} ${year}`.replace(/\s+/g, ' ').trim();
  if (precision === 10) return `${MONTHS[month - 1] || ''} ${year}`.replace(/\s+/g, ' ').trim();
  return year;
}

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const formatNumber = (value) => numberFormat.format(value);

function unitOf(value) {
  const match = /Q\d+$/.exec(String(value.unit || ''));
  return match ? match[0] : '';
}

function formatFact(propKind, property, label, values, claims, labels) {
  const labelOf = (value) => (value.type === 'entity' ? (labels[value.id] || value.id) : value.type === 'text' ? value.text : '');
  const names = values.map(labelOf).filter(Boolean).slice(0, 2);
  const first = values[0];
  if (propKind === 'population') {
    if (!first || first.type !== 'quantity') return '';
    const qualifier = claims[0] && claims[0].qualifiers && claims[0].qualifiers.P585 ? snakValue(claims[0].qualifiers.P585[0]) : null;
    const asOf = qualifier && qualifier.type === 'time' ? formatWikidataTime(qualifier.time, qualifier.precision) : '';
    return `${label} has a population of about ${formatNumber(first.amount)}${asOf ? ` (${asOf})` : ''}.`;
  }
  if (propKind === 'capital') return names.length ? `The capital of ${label} is ${names.join(' and ')}.` : '';
  if (propKind === 'born' || propKind === 'died') {
    if (!first || first.type !== 'time') return '';
    const when = formatWikidataTime(first.time, first.precision);
    if (!when) return '';
    return propKind === 'born' ? `${label} was born on ${when}.` : `${label} died on ${when}.`;
  }
  if (propKind === 'foundedBy') return names.length ? `${label} was founded by ${names.join(' and ')}.` : '';
  if (propKind === 'inception') {
    if (!first || first.type !== 'time') return '';
    const when = formatWikidataTime(first.time, first.precision);
    if (!when) return '';
    return property === 'P577' ? `${label} was published or released in ${when}.` : `${label} was founded or created in ${when}.`;
  }
  if (propKind === 'height') {
    if (!first || first.type !== 'quantity') return '';
    const unit = unitOf(first);
    let metres = first.amount;
    if (unit === 'Q828224') metres *= 1000;
    else if (unit === 'Q174728') metres /= 100;
    const km = metres >= 1000 ? ` (${(metres / 1000).toFixed(2)} km)` : '';
    return `${label} is ${formatNumber(metres)} m tall${km}.`;
  }
  if (propKind === 'author') return names.length ? `${label} was written by ${names.join(' and ')}.` : '';
  if (propKind === 'director') return names.length ? `${label} was directed by ${names.join(' and ')}.` : '';
  if (propKind === 'country') return names.length ? `${label} is in ${names.join(' and ')}.` : '';
  return '';
}

async function wikidataLookup(classified, opts) {
  let search;
  try {
    search = await fetchJson(opts.fetchImpl, `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(classified.topic)}&language=en&uselang=en&type=item&limit=1&format=json&origin=*`, opts);
  } catch {
    return { found: false, note: 'Wikidata did not answer.' };
  }
  const hit = search && Array.isArray(search.search) ? search.search[0] : null;
  if (!hit || !hit.id) return { found: false };
  let data;
  try {
    data = await wikidataEntities([hit.id], 'claims|labels|descriptions', opts);
  } catch {
    return { found: false, note: 'Wikidata did not answer.' };
  }
  const entity = data && data.entities ? data.entities[hit.id] : null;
  if (!entity) return { found: false };
  const properties = [classified.property, ...(classified.altProperties || [])];
  let usedProperty = '';
  let claims = [];
  for (const property of properties) {
    const found = usableClaims(entity, property);
    if (found.length) { usedProperty = property; claims = found; break; }
  }
  if (!claims.length) return { found: false };
  const values = claims.map((claim) => snakValue(claim.mainsnak)).filter(Boolean);
  if (!values.length) return { found: false };
  const ids = [...new Set(values.filter((value) => value.type === 'entity').map((value) => value.id))];
  const labels = {};
  if (ids.length) {
    try {
      const labelData = await wikidataEntities(ids, 'labels', opts);
      for (const id of ids) {
        const item = labelData && labelData.entities ? labelData.entities[id] : null;
        const en = item && item.labels && item.labels.en ? item.labels.en.value : '';
        if (en) labels[id] = en;
      }
    } catch {
      // Fall back to ids.
    }
  }
  const enLabel = entity.labels && entity.labels.en && entity.labels.en.value ? entity.labels.en.value : (hit.label || hit.id);
  const answer = formatFact(classified.propKind, usedProperty, enLabel, values, claims, labels);
  if (!answer) return { found: false };
  return { found: true, type: 'wikidata', answer, source: { label: 'Wikidata', url: `https://www.wikidata.org/wiki/${hit.id}`, fetchedAt: opts.fetchedAt } };
}

async function booksLookup(classified, opts) {
  let data;
  try {
    data = await fetchJson(opts.fetchImpl, `https://openlibrary.org/search.json?q=${encodeURIComponent(classified.query)}&limit=3&fields=title,author_name,first_publish_year,key`, opts);
  } catch {
    return { found: false, note: 'Open Library did not answer.' };
  }
  const docs = data && Array.isArray(data.docs) ? data.docs.filter((doc) => doc && typeof doc.title === 'string') : [];
  if (!docs.length) return { found: false };
  const lines = docs.map((doc) => {
    const authors = Array.isArray(doc.author_name) ? doc.author_name.slice(0, 2).join(', ') : '';
    const year = doc.first_publish_year ? ` (first published ${doc.first_publish_year})` : '';
    return `“${doc.title}”${authors ? ` by ${authors}` : ''}${year}`;
  });
  const first = docs[0];
  const key = typeof first.key === 'string' && first.key.startsWith('/') ? first.key : '';
  return {
    found: true,
    type: 'openlibrary',
    answer: docs.length === 1 ? `${lines[0]}.` : `Top matches from Open Library:\n- ${lines.join('\n- ')}`,
    source: { label: 'Open Library', url: key ? `https://openlibrary.org${key}` : `https://openlibrary.org/search?q=${encodeURIComponent(classified.query)}`, fetchedAt: opts.fetchedAt }
  };
}

async function npmLookup(classified, opts) {
  const name = classified.name.toLowerCase();
  const urlName = name.startsWith('@') ? name.replace('/', '%2F') : name;
  let data;
  try {
    data = await fetchJson(opts.fetchImpl, `https://registry.npmjs.org/${urlName}/latest`, opts);
  } catch (error) {
    if (error instanceof LookupFetchError && error.status === 404) return { found: false, note: `No npm package named “${name}”.` };
    return { found: false, note: 'The npm registry did not answer.' };
  }
  if (!data || typeof data.version !== 'string') return { found: false };
  const description = typeof data.description === 'string' ? data.description.trim() : '';
  const license = typeof data.license === 'string' ? data.license.trim() : (data.license && typeof data.license.type === 'string' ? data.license.type : '');
  const parts = [`npm package ${name}: latest version ${data.version}.`];
  if (description) parts.push(description.endsWith('.') ? description : `${description}.`);
  if (license) parts.push(`License: ${license}.`);
  return {
    found: true,
    type: 'npm',
    answer: parts.join(' '),
    source: { label: 'npm registry', url: `https://www.npmjs.com/package/${name}`, fetchedAt: opts.fetchedAt }
  };
}

async function githubLookup(classified, opts) {
  if (classified.mode === 'repo') {
    let data;
    try {
      data = await fetchJson(opts.fetchImpl, `https://api.github.com/repos/${encodeURIComponent(classified.owner)}/${encodeURIComponent(classified.repo)}`, opts);
    } catch (error) {
      if (error instanceof LookupFetchError && error.status === 404) return { found: false, note: `No GitHub repository named ${classified.owner}/${classified.repo}.` };
      if (error instanceof LookupFetchError && (error.status === 403 || error.status === 429)) return { found: false, note: 'GitHub’s free request limit is used up for now.' };
      return { found: false, note: 'GitHub did not answer.' };
    }
    if (!data || typeof data.full_name !== 'string') return { found: false };
    const description = typeof data.description === 'string' && data.description.trim() ? `: ${data.description.trim()}` : '';
    const stars = Number.isFinite(data.stargazers_count) ? formatNumber(data.stargazers_count) : '0';
    const forks = Number.isFinite(data.forks_count) ? formatNumber(data.forks_count) : '0';
    const language = typeof data.language === 'string' && data.language ? ` · ${data.language}` : '';
    const pushed = typeof data.pushed_at === 'string' && data.pushed_at ? ` · last push ${data.pushed_at.slice(0, 10)}` : '';
    const archived = data.archived ? ' · archived' : '';
    return {
      found: true,
      type: 'github',
      answer: `${data.full_name}${description} — ${stars} stars, ${forks} forks${language}${pushed}${archived}.`,
      source: { label: 'GitHub', url: /^https:\/\/github\.com\//.test(data.html_url || '') ? data.html_url : `https://github.com/${data.full_name}`, fetchedAt: opts.fetchedAt }
    };
  }
  let data;
  try {
    data = await fetchJson(opts.fetchImpl, `https://api.github.com/search/repositories?q=${encodeURIComponent(classified.query)}&sort=stars&order=desc&per_page=3`, opts);
  } catch (error) {
    if (error instanceof LookupFetchError && (error.status === 403 || error.status === 429)) return { found: false, note: 'GitHub’s free request limit is used up for now.' };
    return { found: false, note: 'GitHub did not answer.' };
  }
  const items = data && Array.isArray(data.items) ? data.items.filter((item) => item && typeof item.full_name === 'string') : [];
  if (!items.length) return { found: false };
  const lines = items.map((item) => {
    const stars = Number.isFinite(item.stargazers_count) ? formatNumber(item.stargazers_count) : '0';
    const description = typeof item.description === 'string' && item.description.trim() ? `: ${item.description.trim()}` : '';
    return `${item.full_name}${description} (${stars} stars)`;
  });
  return {
    found: true,
    type: 'github',
    answer: `Top GitHub repositories for “${classified.query}”:\n- ${lines.join('\n- ')}`,
    source: { label: 'GitHub', url: `https://github.com/search?q=${encodeURIComponent(classified.query)}&type=repositories`, fetchedAt: opts.fetchedAt }
  };
}

async function currencyLookup(classified, opts) {
  if (classified.invalidAmount) return { found: false, note: 'Enter an amount above zero, for example “20 USD to EUR”.' };
  if (classified.same) return { found: false, note: `Both currencies are ${classified.from}. Pick two different currencies.` };
  let data;
  try {
    data = await fetchJson(opts.fetchImpl, `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(classified.from)}&symbols=${encodeURIComponent(classified.to)}`, opts);
  } catch (error) {
    if (error instanceof LookupFetchError && (error.status === 404 || error.status === 422 || error.status === 400)) {
      return { found: false, note: `Frankfurter does not list ${classified.from} to ${classified.to}. Try a major pair such as USD to EUR.` };
    }
    return { found: false, note: 'The exchange-rate source did not answer.' };
  }
  const rate = data && data.rates ? Number(data.rates[classified.to]) : NaN;
  if (!Number.isFinite(rate) || rate <= 0) return { found: false, note: `Frankfurter does not list ${classified.from} to ${classified.to}. Try a major pair such as USD to EUR.` };
  const converted = classified.amount * rate;
  const amountText = formatNumber(classified.amount);
  const convertedText = converted >= 0.01 ? formatNumber(converted) : converted.toPrecision(4).replace(/\.?0+$/, '');
  const rateText = rate >= 1 ? rate.toFixed(4) : rate.toPrecision(5).replace(/0+$/, '').replace(/\.$/, '');
  const rateDate = data && typeof data.date === 'string' ? data.date : opts.fetchedAt;
  return {
    found: true,
    type: 'currency',
    answer: `${amountText} ${classified.from} = ${convertedText} ${classified.to} (rate ${rateText}, rate date ${rateDate}).`,
    source: { label: 'Frankfurter', url: 'https://frankfurter.dev/', fetchedAt: opts.fetchedAt }
  };
}

function describeWeather(code) {
  return WEATHER_CODES[code] || 'unknown conditions';
}

async function weatherLookup(classified, opts) {
  if (!classified.place) {
    return { found: false, note: 'Add a city or place, for example “weather in Paris”.' };
  }
  const candidates = [...new Set([classified.place, classified.place.split(',')[0].trim()].filter(Boolean))];
  let geo = null;
  try {
    for (const name of candidates) {
      const data = await fetchJson(opts.fetchImpl, `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`, opts);
      if (data && Array.isArray(data.results) && data.results[0]) { geo = data.results[0]; break; }
    }
  } catch {
    return { found: false, note: 'The weather source did not answer.' };
  }
  if (!geo) return { found: false, note: `I could not find a place called “${classified.place}”.` };
  let forecast;
  try {
    forecast = await fetchJson(opts.fetchImpl, `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(geo.latitude)}&longitude=${encodeURIComponent(geo.longitude)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto`, opts);
  } catch {
    return { found: false, note: 'The weather source did not answer.' };
  }
  if (!forecast || !forecast.current) return { found: false, note: 'The weather source returned no forecast.' };
  const current = forecast.current;
  const tempUnit = forecast.current_units && forecast.current_units.temperature_2m ? forecast.current_units.temperature_2m : '°C';
  const windUnit = forecast.current_units && forecast.current_units.wind_speed_10m ? forecast.current_units.wind_speed_10m : 'km/h';
  const place = [geo.name, geo.country].filter(Boolean).join(', ');
  const lines = [];
  const pieces = [];
  if (Number.isFinite(current.temperature_2m)) pieces.push(`${formatNumber(current.temperature_2m)}${tempUnit}`);
  if (Number.isFinite(current.apparent_temperature)) pieces.push(`feels like ${formatNumber(current.apparent_temperature)}${tempUnit}`);
  if (Number.isFinite(current.weather_code)) pieces.push(describeWeather(current.weather_code));
  if (Number.isFinite(current.wind_speed_10m)) pieces.push(`wind ${formatNumber(current.wind_speed_10m)} ${windUnit}`);
  if (Number.isFinite(current.relative_humidity_2m)) pieces.push(`humidity ${formatNumber(current.relative_humidity_2m)}%`);
  lines.push(`${place}: now ${pieces.join(', ')}.`);
  const daily = forecast.daily || {};
  const days = Array.isArray(daily.time) ? daily.time.slice(0, 3) : [];
  days.forEach((day, index) => {
    const parts = [];
    const low = daily.temperature_2m_min ? daily.temperature_2m_min[index] : null;
    const high = daily.temperature_2m_max ? daily.temperature_2m_max[index] : null;
    if (Number.isFinite(low) && Number.isFinite(high)) parts.push(`${formatNumber(low)}${tempUnit} to ${formatNumber(high)}${tempUnit}`);
    const chance = daily.precipitation_probability_max ? daily.precipitation_probability_max[index] : null;
    if (Number.isFinite(chance)) parts.push(`${formatNumber(chance)}% chance of rain`);
    const code = daily.weather_code ? daily.weather_code[index] : null;
    if (Number.isFinite(code)) parts.push(describeWeather(code));
    const label = index === 0 ? 'Today' : index === 1 ? `Tomorrow (${day})` : day;
    if (parts.length) lines.push(`${label}: ${parts.join(', ')}.`);
  });
  return {
    found: true,
    type: 'weather',
    answer: lines.join(' '),
    source: { label: 'Open-Meteo', url: 'https://open-meteo.com/', fetchedAt: opts.fetchedAt }
  };
}

async function duckduckgoLookup(query, opts) {
  const q = cleanQuery(query) || normalizeQuestion(query);
  if (!q) return null;
  let data;
  try {
    data = await fetchJson(opts.fetchImpl, `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { ...opts, okStatuses: [200, 202] });
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const heading = typeof data.Heading === 'string' ? data.Heading.trim() : '';
  const abstract = typeof data.AbstractText === 'string' ? data.AbstractText.trim() : '';
  const answer = typeof data.Answer === 'string' ? data.Answer.trim() : '';
  const definition = typeof data.Definition === 'string' ? data.Definition.trim() : '';
  let text = abstract || answer || definition;
  let url = abstract ? data.AbstractURL : definition ? data.DefinitionURL : '';
  if (!text && Array.isArray(data.RelatedTopics)) {
    const first = data.RelatedTopics.find((item) => item && typeof item.Text === 'string' && item.Text.trim() && typeof item.FirstURL === 'string');
    if (first) { text = first.Text.trim(); url = first.FirstURL; }
  }
  if (!text) return null;
  if (!/^https?:\/\//i.test(url || '')) url = `https://duckduckgo.com/?q=${encodeURIComponent(q)}`;
  const answerText = heading && abstract && !text.toLowerCase().startsWith(heading.toLowerCase()) ? `${heading}: ${text}` : text;
  return { found: true, type: 'duckduckgo', answer: answerText, source: { label: 'DuckDuckGo', url, fetchedAt: opts.fetchedAt } };
}

// ---------- Router ----------

async function runSource(classified, normalized, opts) {
  if (classified.type === 'currency') return currencyLookup(classified, opts);
  if (classified.type === 'weather') return weatherLookup(classified, opts);
  if (classified.type === 'npm') {
    if (!classified.name) return { found: false, note: 'Name an npm package, for example “npm package react”.' };
    return npmLookup(classified, opts);
  }
  if (classified.type === 'github') return githubLookup(classified, opts);
  if (classified.type === 'books') return booksLookup(classified, opts);
  if (classified.type === 'fact') return wikidataLookup(classified, opts);
  return { found: false };
}

function fallbackQueries(classified, normalized, result) {
  if (classified.type === 'general') return { wiki: classified.query, ddg: classified.query };
  if (classified.type === 'fact') return { wiki: classified.topic, ddg: normalized };
  if (classified.type === 'books') return { wiki: classified.query, ddg: classified.query || normalized };
  if (classified.type === 'npm' || classified.type === 'github') return { wiki: '', ddg: normalized };
  return { wiki: '', ddg: '' };
}

const safe = async (fn) => {
  try {
    return await fn();
  } catch {
    return null;
  }
};

// Answers one question from the zero-key sources, or says plainly that none fit.
export async function runLookup(question, { fetchImpl = fetch, cache = null, now = () => new Date(), timeoutMs = 9000 } = {}) {
  const normalized = normalizeQuestion(question);
  const classified = classifyQuestion(normalized);
  if (classified.type === 'none') return { found: false, type: 'none', note: classified.note || '' };

  const clock = typeof now === 'function' ? now() : now;
  const date = dateOnly(clock);
  // Instant answers depend on the device's clock and are never cached.
  if (classified.type === 'instant') {
    const instant = answerInstant(classified, { now: clock, fetchedAt: date });
    return instant || { found: false, type: 'instant', note: 'That instant answer could not be worked out.' };
  }
  const ttl = classified.type === 'weather' ? WEATHER_TTL_MS : classified.type === 'currency' ? CURRENCY_TTL_MS : DEFAULT_TTL_MS;
  const cacheKey = `v1:${classified.type}:${normalized.toLowerCase()}`;
  if (cache && typeof cache.get === 'function') {
    const cached = cache.get(cacheKey, ttl);
    if (cached && cached.found) return { ...cached, cached: true };
  }

  const opts = { fetchImpl, timeoutMs, fetchedAt: date };
  const save = (result) => {
    const value = { found: true, type: result.type, answer: result.answer, source: result.source };
    if (cache && typeof cache.set === 'function') cache.set(cacheKey, value);
    return value;
  };

  let result = null;
  try {
    result = await runSource(classified, normalized, opts);
  } catch (error) {
    result = { found: false, note: error instanceof LookupFetchError ? 'The free lookup source did not answer.' : '' };
  }
  if (result && result.found) return save(result);

  const notes = [];
  if (result && result.note) notes.push(result.note);
  const fallback = fallbackQueries(classified, normalized, result);
  if (fallback.wiki) {
    const wiki = await safe(() => wikipediaLookup(fallback.wiki, opts));
    if (wiki && wiki.found) return save(wiki);
  }
  if (fallback.ddg) {
    const ddg = await safe(() => duckduckgoLookup(fallback.ddg, opts));
    if (ddg && ddg.found) return save(ddg);
  }
  return { found: false, type: classified.type, note: notes.join(' ') };
}
