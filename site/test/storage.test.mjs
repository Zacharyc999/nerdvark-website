import assert from 'node:assert/strict';
import test from 'node:test';
import { PROVIDER_IDS } from '../src/providers.js';
import {
  SETTINGS_KEY, KEYS_KEY, CHATS_KEY, PROFILE_KEY, DEFAULT_SETTINGS, MAX_CUSTOM_INSTRUCTIONS,
  sanitizeSettings, loadSettings, saveSettings, updateSettings,
  sanitizeKeys, loadKeys, saveKeys, setKey, removeKey,
  sanitizeProfile, loadProfile, saveProfile,
  emptyChat, sanitizeChats, loadChats, saveChats, clearChats, activeChat, messageCount, titleFromQuestion,
  exportChatsJson, exportChatsMarkdown
} from '../src/storage.js';
import { memoryStorage, assertNoSecrets } from './helpers.mjs';

const sampleState = () => ({
  activeId: 'chat_a',
  chats: [
    {
      id: 'chat_a',
      title: 'Iceland and more',
      createdAt: 1000,
      updatedAt: 5000,
      messages: [
        { id: 'm1', role: 'user', text: 'How many people live in Iceland?', at: 1000, meta: {} },
        {
          id: 'm2', role: 'assistant', text: 'About 393,396 people (2024).', at: 2000,
          meta: {
            step: 'lookup', cached: false, lookupType: 'wikidata',
            source: { label: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q189', fetchedAt: '2026-12-23' },
            injected: 'should be dropped', key: 'AIzaSHOULDNEVERBEEXPORTED123'
          }
        },
        { id: 'm3', role: 'user', text: 'What is Nerdvark?', at: 3000, meta: {} },
        {
          id: 'm4', role: 'assistant', text: 'A static site that digs deeper and shows its work.', at: 4000,
          meta: {
            step: 'library',
            source: { label: 'Nerdvark free library', url: '/answers/what-is-nerdvark/', fetchedAt: '2026-12-23' }
          }
        },
        {
          id: 'm5', role: 'assistant', text: 'Here is an AI reply.', at: 4500,
          meta: {
            step: 'provider', providerId: 'groq', providerLabel: 'Groq', model: 'openai/gpt-oss-20b',
            costUsd: 0.0004, costKnown: true, estimatedTokens: false, inputTokens: 120, outputTokens: 40,
            attempts: [{ providerId: 'gemini', providerLabel: 'Gemini', error: 'Gemini returned HTTP 500.', code: 'server', hint: 'dropped hint' }],
            sources: [{ title: 'Example source', url: 'https://example.org/source' }]
          }
        }
      ]
    },
    {
      id: 'chat_b',
      title: '',
      createdAt: 6000,
      updatedAt: 6000,
      messages: [{ id: 'm6', role: 'user', text: 'A very long question that should become the chat title for the saved conversation', at: 6000, meta: {} }]
    }
  ]
});

test('settings default to the documented groups and fallback order', () => {
  const storage = memoryStorage();
  const settings = loadSettings(storage);
  assert.deepEqual(settings.fallbackOrder, PROVIDER_IDS);
  assert.equal(settings.theme, 'system');
  assert.equal(settings.accent, 'lime');
  assert.equal(settings.textSize, 'md');
  assert.equal(settings.reduceMotion, false);
  assert.equal(settings.defaultProvider, 'gemini');
  assert.equal(settings.sendKey, 'enter');
  assert.equal(settings.showModel, true);
  assert.equal(settings.showCost, true);
  assert.equal(settings.autoScroll, true);
  assert.equal(settings.voice, 'normal');
  assert.equal(settings.customInstructions, '');
  assert.equal(settings.keepChats, true);
  assert.equal(settings.temporaryChat, false);
  assert.deepEqual(settings.generic, { baseUrl: '', model: '' });
  assert.equal(Object.isFrozen(DEFAULT_SETTINGS), true);
  assert.equal(MAX_CUSTOM_INSTRUCTIONS, 500);
});

test('settings sanitize bad values from storage and cap custom instructions at 500 chars', () => {
  const clean = sanitizeSettings({
    theme: 'neon', accent: 'pink', textSize: 'xl', reduceMotion: 'yes', defaultProvider: 'nope',
    sendKey: 'space', voice: 'loud', customInstructions: `  ${'x'.repeat(600)}  `,
    fallbackOrder: ['groq', 'groq', 'bogus', 'gemini'],
    models: { gemini: '  gemini-2.5-flash-lite  ', groq: 42, 'not-a-provider': 'x' },
    generic: { baseUrl: 'ftp://bad', model: 'my-model' },
    showModel: 'no', showCost: 0, autoScroll: null, keepChats: 'nope', temporaryChat: 1
  });
  assert.equal(clean.theme, 'system');
  assert.equal(clean.accent, 'lime');
  assert.equal(clean.textSize, 'md');
  assert.equal(clean.reduceMotion, false);
  assert.equal(clean.defaultProvider, 'gemini');
  assert.equal(clean.sendKey, 'enter');
  assert.equal(clean.voice, 'normal');
  assert.equal(clean.customInstructions.length, 500);
  assert.equal(clean.fallbackOrder.length, 13);
  assert.deepEqual(clean.fallbackOrder.slice(0, 2), ['groq', 'gemini']);
  assert.equal(new Set(clean.fallbackOrder).size, 13);
  assert.deepEqual(clean.models, { gemini: 'gemini-2.5-flash-lite' });
  assert.deepEqual(clean.generic, { baseUrl: '', model: 'my-model' });
  assert.equal(clean.showModel, true);
  assert.equal(clean.showCost, true);
  assert.equal(clean.autoScroll, true);
  assert.equal(clean.keepChats, true);
  assert.equal(clean.temporaryChat, false);

  const local = sanitizeSettings({ generic: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'local' } });
  assert.deepEqual(local.generic, { baseUrl: 'http://127.0.0.1:1234/v1', model: 'local' });

  assert.deepEqual(sanitizeSettings(null), { ...DEFAULT_SETTINGS, fallbackOrder: PROVIDER_IDS });
  assert.deepEqual(sanitizeSettings('junk').theme, 'system');
});

test('settings persist across reloads and partial updates merge nested models/generic', () => {
  const storage = memoryStorage();
  updateSettings(storage, {
    theme: 'dark', accent: 'contrast', textSize: 'lg', voice: 'full', sendKey: 'ctrl-enter',
    showModel: false, showCost: false, autoScroll: false, reduceMotion: true,
    customInstructions: 'Keep answers to three sentences.',
    defaultProvider: 'groq', fallbackOrder: ['groq', 'gemini'],
    generic: { baseUrl: 'https://api.example.com/v1', model: 'example-1' }
  });
  updateSettings(storage, { models: { gemini: 'gemini-2.5-flash-lite' } });
  updateSettings(storage, { models: { groq: 'openai/gpt-oss-120b' } });
  updateSettings(storage, { generic: { model: 'example-2' } });

  assert.ok(storage.getItem(SETTINGS_KEY));
  const reloaded = loadSettings(storage);
  assert.equal(reloaded.theme, 'dark');
  assert.equal(reloaded.accent, 'contrast');
  assert.equal(reloaded.textSize, 'lg');
  assert.equal(reloaded.voice, 'full');
  assert.equal(reloaded.sendKey, 'ctrl-enter');
  assert.equal(reloaded.showModel, false);
  assert.equal(reloaded.showCost, false);
  assert.equal(reloaded.autoScroll, false);
  assert.equal(reloaded.reduceMotion, true);
  assert.equal(reloaded.customInstructions, 'Keep answers to three sentences.');
  assert.equal(reloaded.defaultProvider, 'groq');
  assert.deepEqual(reloaded.fallbackOrder.slice(0, 2), ['groq', 'gemini']);
  assert.deepEqual(reloaded.models, { gemini: 'gemini-2.5-flash-lite', groq: 'openai/gpt-oss-120b' });
  assert.deepEqual(reloaded.generic, { baseUrl: 'https://api.example.com/v1', model: 'example-2' });

  // Corrupt JSON falls back to defaults instead of throwing.
  storage.setItem(SETTINGS_KEY, '{not json');
  assert.deepEqual(loadSettings(storage).fallbackOrder, PROVIDER_IDS);
  // A blocked or missing storage never throws.
  assert.equal(loadSettings(null).theme, 'system');
  assert.equal(loadSettings({ getItem() { throw new Error('blocked'); } }).theme, 'system');
});

test('key storage: set, load, replace, remove, validate and never leak into other stores', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadKeys(storage), {});

  const saved = setKey(storage, 'gemini', '  AIza-test-key-12345  ');
  assert.equal(saved.ok, true);
  assert.equal(saved.keys.gemini, 'AIza-test-key-12345');
  assert.deepEqual(loadKeys(storage), { gemini: 'AIza-test-key-12345' });
  const raw = JSON.parse(storage.getItem(KEYS_KEY));
  assert.deepEqual(raw, { gemini: 'AIza-test-key-12345' });

  assert.equal(setKey(storage, 'nope', 'x').ok, false);
  assert.equal(setKey(storage, 'groq', '').ok, false);
  assert.match(setKey(storage, 'groq', 'has a space').error, /space/);
  assert.match(setKey(storage, 'groq', 'x'.repeat(9000)).error, /too long/);
  assert.deepEqual(loadKeys(storage), { gemini: 'AIza-test-key-12345' });

  setKey(storage, 'groq', 'gsk_test_key_123');
  setKey(storage, 'gemini', 'AIza-replaced-key');
  assert.deepEqual(loadKeys(storage), { gemini: 'AIza-replaced-key', groq: 'gsk_test_key_123' });

  assert.deepEqual(sanitizeKeys({ gemini: 'ok-key', groq: 'bad key', openai: 42, anthropic: '  ', nope: 'x' }), { gemini: 'ok-key' });
  assert.deepEqual(sanitizeKeys(null), {});

  const removed = removeKey(storage, 'groq');
  assert.equal(removed.ok, true);
  assert.deepEqual(loadKeys(storage), { gemini: 'AIza-replaced-key' });
  removeKey(storage, 'gemini');
  assert.deepEqual(loadKeys(storage), {});
  assert.equal(storage.getItem(KEYS_KEY), null, 'empty key store is removed');

  saveKeys(storage, { cohere: 'cohere-key-123' });
  storage.setItem(KEYS_KEY, 'not json');
  assert.deepEqual(loadKeys(storage), {});
  storage.removeItem(KEYS_KEY);

  // Keys are stored only under KEYS_KEY. Settings/profile/chats/export never contain them.
  setKey(storage, 'groq', 'gsk_supersecretvalue_123456');
  updateSettings(storage, { customInstructions: 'no keys here' });
  saveProfile(storage, { name: 'Zach', color: 'sky' });
  saveChats(storage, sampleState());
  assert.equal(storage.getItem(SETTINGS_KEY).includes('gsk_supersecretvalue'), false);
  assert.equal(storage.getItem(PROFILE_KEY).includes('gsk_supersecretvalue'), false);
  assert.equal(storage.getItem(CHATS_KEY).includes('gsk_supersecretvalue'), false);
});

test('profile is on-device only and sanitized', () => {
  assert.deepEqual(sanitizeProfile(null), { name: '', color: 'lime' });
  assert.deepEqual(sanitizeProfile({ name: '  Ada   Lovelace  ', color: 'sky' }), { name: 'Ada Lovelace', color: 'sky' });
  assert.equal(sanitizeProfile({ name: 'x'.repeat(80), color: 'neon' }).name.length, 40);
  assert.equal(sanitizeProfile({ name: 'x', color: 'neon' }).color, 'lime');
  const storage = memoryStorage();
  saveProfile(storage, { name: 'Zach', color: 'coral' });
  assert.deepEqual(loadProfile(storage), { name: 'Zach', color: 'coral' });
});

test('chats persist on device, derive a title, sanitize meta and clear cleanly', () => {
  const storage = memoryStorage();
  const state = sampleState();
  saveChats(storage, state);
  const reloaded = loadChats(storage);
  assert.equal(reloaded.chats.length, 2);
  assert.equal(reloaded.activeId, 'chat_a');
  assert.equal(reloaded.chats[0].title, 'Iceland and more');
  assert.equal(reloaded.chats[0].messages.length, 5);
  const lookupMeta = reloaded.chats[0].messages[1].meta;
  assert.equal(lookupMeta.step, 'lookup');
  assert.equal(lookupMeta.lookupType, 'wikidata');
  assert.deepEqual(lookupMeta.source, { label: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q189', fetchedAt: '2026-12-23' });
  assert.equal('injected' in lookupMeta, false);
  assert.equal('key' in lookupMeta, false);
  const providerMeta = reloaded.chats[0].messages[4].meta;
  assert.equal(providerMeta.providerLabel, 'Groq');
  assert.equal(providerMeta.costUsd, 0.0004);
  assert.equal(providerMeta.costKnown, true);
  assert.equal(providerMeta.attempts[0].providerId, 'gemini');
  assert.equal(providerMeta.attempts[0].code, 'server');
  assert.equal('hint' in providerMeta.attempts[0], false);
  assert.deepEqual(providerMeta.sources, [{ title: 'Example source', url: 'https://example.org/source' }]);
  assert.equal(reloaded.chats[1].title, titleFromQuestion('A very long question that should become the chat title for the saved conversation'));
  assert.ok(reloaded.chats[1].title.length <= 64);

  assert.equal(messageCount(reloaded), 6);
  assert.equal(activeChat(reloaded).id, 'chat_a');
  reloaded.activeId = 'missing';
  const fallback = sanitizeChats(reloaded);
  assert.equal(fallback.activeId, 'chat_b', 'unknown activeId falls back to the last chat');

  const cleaned = sanitizeChats({
    activeId: 'x',
    chats: [
      { id: 'x', title: 'Junk', messages: [{ role: 'system', text: 'no' }, { role: 'user', text: 42 }, { role: 'user', text: 'ok' }] },
      null,
      'nope'
    ]
  });
  assert.equal(cleaned.chats.length, 1);
  assert.equal(cleaned.chats[0].messages.length, 1);
  assert.equal(cleaned.chats[0].messages[0].role, 'user');

  const cleared = clearChats(storage);
  assert.deepEqual(cleared, { activeId: '', chats: [] });
  assert.equal(storage.getItem(CHATS_KEY), null);
  assert.deepEqual(loadChats(storage), { activeId: '', chats: [] });

  const chat = emptyChat(1234);
  assert.equal(chat.title, 'New chat');
  assert.deepEqual(chat.messages, []);
  assert.match(chat.id, /^chat_/);
  assert.equal(loadChats(null).chats.length, 0);
});

test('Markdown export labels instant answers without a fetched date', () => {
  const chats = sanitizeChats({
    activeId: 'chat_i',
    chats: [{
      id: 'chat_i', title: 'Instant',
      messages: [
        { id: 'u1', role: 'user', text: 'What is 15% of 80?', at: 1, meta: {} },
        { id: 'a1', role: 'assistant', text: '15% of 80 is 12.', at: 2, meta: { step: 'lookup', lookupType: 'instant', source: { label: 'Nerdvark calculator', url: '', fetchedAt: '2026-12-23' } } }
      ]
    }]
  });
  const md = exportChatsMarkdown(chats, { exportedAt: '2026-12-23T00:00:00.000Z' });
  assert.match(md, /\*\*Nerdvark\*\* \(Instant answer · Nerdvark calculator\):/);
  assert.equal(md.includes('fetched 2026-12-23'), false);
});

test('exported chats as JSON and Markdown include receipts but never keys or settings', () => {
  const storage = memoryStorage();
  setKey(storage, 'groq', 'gsk_supersecretvalue_123456');
  const state = sampleState();
  saveChats(storage, state);
  const chats = loadChats(storage);

  const json = exportChatsJson(chats, { exportedAt: '2026-12-23T00:00:00.000Z' });
  const parsed = JSON.parse(json);
  assert.equal(parsed.app, 'Nerdvark');
  assert.equal(parsed.kind, 'chat-export');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.exportedAt, '2026-12-23T00:00:00.000Z');
  assert.equal(parsed.chats.length, 2);
  assert.equal(parsed.chats[0].title, 'Iceland and more');
  assert.equal(parsed.chats[0].messages.length, 5);
  assert.deepEqual(parsed.chats[0].messages[1], {
    role: 'assistant',
    at: new Date(2000).toISOString(),
    text: 'About 393,396 people (2024).',
    step: 'lookup',
    source: { label: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q189', fetchedAt: '2026-12-23' },
    provider: null,
    model: null,
    costUsd: null
  });
  const providerMessage = parsed.chats[0].messages[4];
  assert.equal(providerMessage.step, 'provider');
  assert.equal(providerMessage.provider, 'Groq');
  assert.equal(providerMessage.model, 'openai/gpt-oss-20b');
  assert.equal(providerMessage.costUsd, 0.0004);
  assert.equal(parsed.chats[0].messages[0].role, 'user');
  assert.equal(parsed.chats[0].messages[0].at, new Date(1000).toISOString());
  assert.equal('meta' in parsed.chats[0].messages[1], false);
  assert.equal(json.includes('lookupType'), false);
  assert.equal(json.includes('gsk_supersecretvalue'), false);
  assert.equal(json.includes('fallbackOrder'), false);
  assert.equal(json.includes('session'), false);
  assertNoSecrets(json);

  const md = exportChatsMarkdown(chats, { exportedAt: '2026-12-23T00:00:00.000Z' });
  assert.match(md, /^# Nerdvark chat export/);
  assert.match(md, /Exported: 2026-12-23T00:00:00\.000Z/);
  assert.match(md, /## Iceland and more/);
  assert.match(md, /\*\*You:\*\*\n\nHow many people live in Iceland\?/);
  assert.match(md, /\*\*Nerdvark\*\* \(Web lookup · Wikidata · fetched 2026-12-23\):/);
  assert.match(md, /\*\*Nerdvark\*\* \(Free library\):/);
  assert.match(md, /\*\*Nerdvark\*\* \(Groq · openai\/gpt-oss-20b · est\. \$0\.0004\):/);
  assert.equal(md.includes('gsk_supersecretvalue'), false);
  assert.equal(md.includes('AIzaSHOULDNEVERBEEXPORTED'), false);
  assertNoSecrets(md);

  // Exports work with a bare array and with empty state.
  assert.equal(JSON.parse(exportChatsJson(chats.chats)).chats.length, 2);
  const emptyMd = exportChatsMarkdown({ chats: [] });
  assert.match(emptyMd, /No saved chats on this device\./);
  assert.deepEqual(JSON.parse(exportChatsJson({ chats: [] })).chats, []);
  const jsonFromArray = JSON.parse(exportChatsJson(chats.chats));
  assert.equal(jsonFromArray.chats[0].messages[1].source.label, 'Wikidata');
});
