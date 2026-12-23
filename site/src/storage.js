// Browser-only storage: settings, keys, profile and chats in localStorage.
// No Nerdvark server. Keys never leave this browser except to the AI provider.

import { PROVIDER_IDS, normalizeFallbackOrder } from './providers.js';

export const SETTINGS_KEY = 'nerdvark.settings.v1';
export const KEYS_KEY = 'nerdvark.keys.v1';
export const CHATS_KEY = 'nerdvark.chats.v1';
export const PROFILE_KEY = 'nerdvark.profile.v1';

export const THEMES = ['system', 'light', 'dark'];
export const ACCENTS = ['lime', 'contrast'];
export const TEXT_SIZES = ['sm', 'md', 'lg'];
export const VOICE_LEVELS = ['quiet', 'normal', 'full'];
export const SEND_KEYS = ['enter', 'ctrl-enter'];
export const PROFILE_COLORS = ['lime', 'sky', 'coral', 'violet', 'gold', 'slate'];
export const MAX_CUSTOM_INSTRUCTIONS = 500;
export const MAX_CHATS = 30;
export const MAX_MESSAGES_PER_CHAT = 200;

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'system',
  accent: 'lime',
  textSize: 'md',
  reduceMotion: false,
  defaultProvider: 'gemini',
  models: {},
  fallbackOrder: PROVIDER_IDS.slice(),
  sendKey: 'enter',
  showModel: true,
  showCost: true,
  autoScroll: true,
  voice: 'normal',
  customInstructions: '',
  keepChats: true,
  temporaryChat: false,
  generic: { baseUrl: '', model: '' }
});

export const DEFAULT_PROFILE = Object.freeze({ name: '', color: 'lime' });

function safeGet(storage, key) {
  try {
    return storage && typeof storage.getItem === 'function' ? storage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSet(storage, key, value) {
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(key, value);
      return true;
    }
  } catch {
    // Storage can be disabled or full; the UI keeps working in memory.
  }
  return false;
}

function safeRemove(storage, key) {
  try {
    if (storage && typeof storage.removeItem === 'function') storage.removeItem(key);
  } catch {
    // Ignore.
  }
}

function parseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// ---------- Settings ----------

export function sanitizeSettings(raw) {
  const input = isObject(raw) ? raw : {};
  const settings = {
    theme: THEMES.includes(input.theme) ? input.theme : DEFAULT_SETTINGS.theme,
    accent: ACCENTS.includes(input.accent) ? input.accent : DEFAULT_SETTINGS.accent,
    textSize: TEXT_SIZES.includes(input.textSize) ? input.textSize : DEFAULT_SETTINGS.textSize,
    reduceMotion: input.reduceMotion === true,
    defaultProvider: PROVIDER_IDS.includes(input.defaultProvider) ? input.defaultProvider : DEFAULT_SETTINGS.defaultProvider,
    models: {},
    fallbackOrder: normalizeFallbackOrder(input.fallbackOrder ?? DEFAULT_SETTINGS.fallbackOrder),
    sendKey: SEND_KEYS.includes(input.sendKey) ? input.sendKey : DEFAULT_SETTINGS.sendKey,
    showModel: input.showModel !== false,
    showCost: input.showCost !== false,
    autoScroll: input.autoScroll !== false,
    voice: VOICE_LEVELS.includes(input.voice) ? input.voice : DEFAULT_SETTINGS.voice,
    customInstructions: typeof input.customInstructions === 'string' ? input.customInstructions.trim().slice(0, MAX_CUSTOM_INSTRUCTIONS) : '',
    keepChats: input.keepChats !== false,
    temporaryChat: input.temporaryChat === true,
    generic: { baseUrl: '', model: '' }
  };
  if (isObject(input.models)) {
    for (const id of PROVIDER_IDS) {
      const value = input.models[id];
      if (typeof value === 'string' && value.trim()) settings.models[id] = value.trim().slice(0, 120);
    }
  }
  if (isObject(input.generic)) {
    const baseUrl = typeof input.generic.baseUrl === 'string' ? input.generic.baseUrl.trim().slice(0, 300) : '';
    const model = typeof input.generic.model === 'string' ? input.generic.model.trim().slice(0, 120) : '';
    settings.generic = { baseUrl: /^https?:\/\//i.test(baseUrl) ? baseUrl : '', model };
  }
  return settings;
}

export function loadSettings(storage) {
  return sanitizeSettings(parseJson(safeGet(storage, SETTINGS_KEY), {}));
}

export function saveSettings(storage, settings) {
  const clean = sanitizeSettings(settings);
  safeSet(storage, SETTINGS_KEY, JSON.stringify(clean));
  return clean;
}

export function updateSettings(storage, patch) {
  const current = loadSettings(storage);
  const changes = isObject(patch) ? patch : {};
  const next = { ...current, ...changes };
  if (isObject(changes.models)) next.models = { ...current.models, ...changes.models };
  if (isObject(changes.generic)) next.generic = { ...current.generic, ...changes.generic };
  return saveSettings(storage, next);
}

// ---------- Keys ----------

export function sanitizeKeys(raw) {
  const keys = {};
  if (!isObject(raw)) return keys;
  for (const id of PROVIDER_IDS) {
    const value = raw[id];
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (trimmed.length > 8192 || /\s/.test(trimmed)) continue;
    keys[id] = trimmed;
  }
  return keys;
}

export function loadKeys(storage) {
  return sanitizeKeys(parseJson(safeGet(storage, KEYS_KEY), {}));
}

export function saveKeys(storage, keys) {
  const clean = sanitizeKeys(keys);
  if (Object.keys(clean).length) safeSet(storage, KEYS_KEY, JSON.stringify(clean));
  else safeRemove(storage, KEYS_KEY);
  return clean;
}

export function setKey(storage, providerId, key) {
  if (!PROVIDER_IDS.includes(providerId)) return { ok: false, error: 'Unknown provider.' };
  const trimmed = String(key ?? '').trim();
  if (!trimmed) return { ok: false, error: 'Paste a key first.' };
  if (trimmed.length > 8192) return { ok: false, error: 'That key is too long. Copy it again.' };
  if (/\s/.test(trimmed)) return { ok: false, error: 'That key has a space in it. Copy the key again without spaces.' };
  const keys = loadKeys(storage);
  keys[providerId] = trimmed;
  saveKeys(storage, keys);
  return { ok: true, keys };
}

export function removeKey(storage, providerId) {
  const keys = loadKeys(storage);
  if (!Object.hasOwn(keys, providerId)) return { ok: true, keys };
  delete keys[providerId];
  saveKeys(storage, keys);
  return { ok: true, keys };
}

// ---------- Profile ----------

export function sanitizeProfile(raw) {
  const input = isObject(raw) ? raw : {};
  return {
    name: typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '',
    color: PROFILE_COLORS.includes(input.color) ? input.color : DEFAULT_PROFILE.color
  };
}

export function loadProfile(storage) {
  return sanitizeProfile(parseJson(safeGet(storage, PROFILE_KEY), {}));
}

export function saveProfile(storage, profile) {
  const clean = sanitizeProfile(profile);
  safeSet(storage, PROFILE_KEY, JSON.stringify(clean));
  return clean;
}

// ---------- Chats ----------

let idCounter = 0;
export function makeId(prefix = 'id') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function titleFromQuestion(text, fallback = 'New chat') {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  return clean.length > 64 ? `${clean.slice(0, 61).trimEnd()}…` : clean;
}

function sanitizeSource(raw) {
  if (!isObject(raw)) return null;
  const source = {};
  for (const field of ['label', 'url', 'fetchedAt', 'title']) {
    if (typeof raw[field] === 'string' && raw[field]) source[field] = raw[field].slice(0, 800);
  }
  return source.label || source.url ? source : null;
}

function sanitizeMeta(raw) {
  if (!isObject(raw)) return {};
  const meta = {};
  for (const field of ['step', 'providerId', 'providerLabel', 'model', 'note', 'voice', 'errorCode', 'lookupType', 'libraryId']) {
    if (typeof raw[field] === 'string' && raw[field]) meta[field] = raw[field].slice(0, 600);
  }
  for (const field of ['cached', 'estimatedTokens', 'costKnown']) {
    if (typeof raw[field] === 'boolean') meta[field] = raw[field];
  }
  if (Number.isFinite(raw.costUsd)) meta.costUsd = raw.costUsd;
  if (Number.isFinite(raw.inputTokens)) meta.inputTokens = raw.inputTokens;
  if (Number.isFinite(raw.outputTokens)) meta.outputTokens = raw.outputTokens;
  const source = sanitizeSource(raw.source);
  if (source) meta.source = source;
  if (Array.isArray(raw.sources)) {
    meta.sources = raw.sources.slice(0, 5).map(sanitizeSource).filter(Boolean);
  }
  if (Array.isArray(raw.attempts)) {
    meta.attempts = raw.attempts.slice(0, 10).map((item) => (isObject(item) ? {
      providerId: typeof item.providerId === 'string' ? item.providerId.slice(0, 60) : '',
      providerLabel: typeof item.providerLabel === 'string' ? item.providerLabel.slice(0, 80) : '',
      error: typeof item.error === 'string' ? item.error.slice(0, 300) : '',
      code: typeof item.code === 'string' ? item.code.slice(0, 40) : ''
    } : null)).filter(Boolean);
  }
  return meta;
}

function sanitizeMessage(raw) {
  if (!isObject(raw)) return null;
  if (raw.role !== 'user' && raw.role !== 'assistant') return null;
  if (typeof raw.text !== 'string') return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('msg'),
    role: raw.role,
    text: raw.text.slice(0, 100000),
    at: Number.isFinite(raw.at) ? raw.at : 0,
    meta: raw.role === 'assistant' ? sanitizeMeta(raw.meta) : {}
  };
}

export function emptyChat(now = Date.now()) {
  return { id: makeId('chat'), title: 'New chat', createdAt: now, updatedAt: now, messages: [] };
}

export function sanitizeChats(raw) {
  const state = { activeId: '', chats: [] };
  if (!isObject(raw)) return state;
  const list = Array.isArray(raw.chats) ? raw.chats.slice(-MAX_CHATS) : [];
  for (const chat of list) {
    if (!isObject(chat)) continue;
    const messages = (Array.isArray(chat.messages) ? chat.messages : [])
      .map(sanitizeMessage)
      .filter(Boolean)
      .slice(-MAX_MESSAGES_PER_CHAT);
    const firstQuestion = messages.find((message) => message.role === 'user');
    state.chats.push({
      id: typeof chat.id === 'string' && chat.id ? chat.id : makeId('chat'),
      title: typeof chat.title === 'string' && chat.title.trim() ? chat.title.trim().slice(0, 80) : titleFromQuestion(firstQuestion && firstQuestion.text),
      createdAt: Number.isFinite(chat.createdAt) ? chat.createdAt : 0,
      updatedAt: Number.isFinite(chat.updatedAt) ? chat.updatedAt : 0,
      messages
    });
  }
  const wanted = typeof raw.activeId === 'string' && state.chats.some((chat) => chat.id === raw.activeId) ? raw.activeId : '';
  state.activeId = wanted || (state.chats[state.chats.length - 1] ? state.chats[state.chats.length - 1].id : '');
  return state;
}

export function loadChats(storage) {
  return sanitizeChats(parseJson(safeGet(storage, CHATS_KEY), {}));
}

export function saveChats(storage, state) {
  const clean = sanitizeChats(state);
  if (clean.chats.length) safeSet(storage, CHATS_KEY, JSON.stringify(clean));
  else safeRemove(storage, CHATS_KEY);
  return clean;
}

export function clearChats(storage) {
  safeRemove(storage, CHATS_KEY);
  return { activeId: '', chats: [] };
}

export function activeChat(state) {
  if (!state || !Array.isArray(state.chats)) return null;
  return state.chats.find((chat) => chat.id === state.activeId) || state.chats[state.chats.length - 1] || null;
}

export function messageCount(state) {
  if (!state || !Array.isArray(state.chats)) return 0;
  return state.chats.reduce((total, chat) => total + (Array.isArray(chat.messages) ? chat.messages.length : 0), 0);
}

// ---------- Chat export (never includes keys) ----------

function chatsFrom(input) {
  if (Array.isArray(input)) return sanitizeChats({ chats: input }).chats;
  if (isObject(input) && Array.isArray(input.chats)) return sanitizeChats(input).chats;
  return [];
}

function isoOrNull(value) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function exportChatsJson(input, { exportedAt = new Date().toISOString() } = {}) {
  const chats = chatsFrom(input).map((chat) => ({
    title: chat.title,
    createdAt: isoOrNull(chat.createdAt),
    updatedAt: isoOrNull(chat.updatedAt),
    messages: chat.messages.map((message) => ({
      role: message.role,
      at: isoOrNull(message.at),
      text: message.text,
      step: message.meta && message.meta.step ? message.meta.step : null,
      source: message.meta && message.meta.source ? message.meta.source : null,
      provider: message.meta && message.meta.providerLabel ? message.meta.providerLabel : null,
      model: message.meta && message.meta.model ? message.meta.model : null,
      costUsd: message.meta && Number.isFinite(message.meta.costUsd) ? message.meta.costUsd : null
    }))
  }));
  return JSON.stringify({ app: 'Nerdvark', kind: 'chat-export', version: 1, exportedAt, chats }, null, 2);
}

function metaLine(meta) {
  if (!meta) return '';
  const bits = [];
  if (meta.step === 'library') bits.push('Free library');
  else if (meta.step === 'lookup') bits.push(`${meta.lookupType === 'instant' ? 'Instant answer' : 'Web lookup'} · ${meta.source && meta.source.label ? meta.source.label : 'public source'}`);
  else if (meta.step === 'provider') bits.push([meta.providerLabel, meta.model].filter(Boolean).join(' · ') || 'AI provider');
  else if (meta.step === 'failed') bits.push('No answer');
  if (meta.source && meta.source.fetchedAt && meta.step === 'lookup' && meta.lookupType !== 'instant') bits.push(`fetched ${meta.source.fetchedAt}`);
  if (meta.cached) bits.push('cached');
  if (meta.step === 'provider' && Number.isFinite(meta.costUsd)) bits.push(`est. $${meta.costUsd < 0.0001 ? '<0.0001' : meta.costUsd.toFixed(4)}`);
  return bits.join(' · ');
}

export function exportChatsMarkdown(input, { exportedAt = new Date().toISOString() } = {}) {
  const chats = chatsFrom(input);
  const lines = ['# Nerdvark chat export', '', `Exported: ${exportedAt}`, ''];
  if (!chats.length) {
    lines.push('No saved chats on this device.', '');
    return lines.join('\n');
  }
  for (const chat of chats) {
    lines.push(`## ${chat.title}`, '');
    for (const message of chat.messages) {
      if (message.role === 'user') {
        lines.push('**You:**', '', message.text, '');
      } else {
        const meta = metaLine(message.meta);
        lines.push(meta ? `**Nerdvark** (${meta}):` : '**Nerdvark:**', '', message.text, '');
      }
    }
    lines.push('---', '');
  }
  return lines.join('\n');
}
