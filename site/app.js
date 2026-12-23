// Nerdvark static client. Everything runs in the browser: no Nerdvark server,
// no site-owned keys. Keys live in localStorage and go only to the AI provider.

import {
  PROVIDERS, getProvider, normalizeFallbackOrder, buildProviderChain, describeChain,
  modelFor, testProviderKey
} from './src/providers.js';
import {
  loadSettings, updateSettings, loadKeys, setKey, removeKey, loadProfile, saveProfile,
  loadChats, saveChats, clearChats, activeChat, emptyChat, makeId, titleFromQuestion,
  exportChatsJson, exportChatsMarkdown, MAX_CUSTOM_INSTRUCTIONS, PROFILE_COLORS, MAX_CHATS
} from './src/storage.js';
import { createLookupCache } from './src/lookup.js';
import { answerQuestion } from './src/chat-core.js';
import { formatCost } from './src/pricing.js';

const PANEL_KEY = 'nerdvark.panelOpen.v1';

const PROFILE_SWATCHES = { lime: '#d6ff3f', sky: '#7cc7ff', coral: '#ff8a66', violet: '#c9a6ff', gold: '#ffd84d', slate: '#8a9a92' };

const SUGGESTIONS = [
  'What is Nerdvark?',
  'Weather in Paris',
  '100 USD to EUR',
  'npm package react',
  'Who is Ada Lovelace?'
];

const ICON = {
  face: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="31" fill="#d6ff3f"/><circle cx="32" cy="32" r="31" fill="none" stroke="#132018" stroke-width="2"/><path d="M24 18c1.5-4.5 5-6.5 8.5-4.5 3-3.5 8-2 9 2.5" fill="none" stroke="#132018" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="23" cy="32" r="8.5" fill="#fffdf7" stroke="#132018" stroke-width="2.5"/><circle cx="42" cy="32" r="8.5" fill="#fffdf7" stroke="#132018" stroke-width="2.5"/><path d="M31.5 32h2" fill="none" stroke="#132018" stroke-width="2.5" stroke-linecap="round"/><circle cx="24.5" cy="33" r="2" fill="#132018"/><circle cx="40.5" cy="33" r="2" fill="#132018"/><path d="M27 45c3 3 7 3 10 0" fill="none" stroke="#132018" stroke-width="2.5" stroke-linecap="round"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 5.5h16v11H9.5L4 20V5.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h15m-5.5-5.5L19 12l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M4 12h16M4 17h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.8v2.4M12 18.8v2.4M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M2.8 12h2.4M18.8 12h2.4M4.9 19.1l1.7-1.7M17.4 6.6l1.7-1.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
};

const state = {
  settings: loadSettings(window.localStorage),
  keys: loadKeys(window.localStorage),
  profile: loadProfile(window.localStorage),
  chats: loadChats(window.localStorage),
  library: null,
  libraryPromise: null,
  prices: null,
  pricesPromise: null,
  lookupCache: null,
  panelOpen: false,
  settingsOpen: false,
  historyOpen: false,
  busy: false,
  abort: null,
  status: '',
  liveChat: emptyChat(),
  keyDrafts: {},
  keyStatus: {},
  lastTrigger: null,
  settingsTrigger: null,
  chatNoticeTimer: null,
  settingsStatusTimer: null
};

let els = {};

// ---------- Small helpers ----------

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
const escapeAttr = escapeHtml;

function renderRichText(text) {
  const escaped = escapeHtml(text);
  return escaped.split(/\n{2,}/).map((block) => {
    const lines = block.split('\n').filter((line) => line.trim().length);
    if (!lines.length) return '';
    if (lines.every((line) => /^\s*[-•]\s+/.test(line))) {
      return `<ul>${lines.map((line) => `<li>${inlineMd(line.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    }
    return `<p>${lines.map(inlineMd).join('<br>')}</p>`;
  }).join('');
}

function inlineMd(line) {
  return line
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function formatWhen(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  try {
    return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

function isPersisting() {
  return state.settings.keepChats && !state.settings.temporaryChat;
}

function currentChat() {
  if (isPersisting()) return activeChat(state.chats);
  return state.liveChat;
}

function chatById(id) {
  if (isPersisting()) return state.chats.chats.find((chat) => chat.id === id) || null;
  return state.liveChat && state.liveChat.id === id ? state.liveChat : null;
}

function ensureChat() {
  if (isPersisting()) {
    let chat = activeChat(state.chats);
    if (!chat) {
      chat = emptyChat();
      state.chats.chats.push(chat);
      state.chats.activeId = chat.id;
    }
    return chat;
  }
  if (!state.liveChat) state.liveChat = emptyChat();
  return state.liveChat;
}

function persistChats() {
  if (!isPersisting()) return;
  state.chats.chats = state.chats.chats.filter((chat) => chat.messages.length > 0 || chat.id === state.chats.activeId);
  while (state.chats.chats.length > MAX_CHATS) {
    const index = state.chats.chats.findIndex((chat) => chat.id !== state.chats.activeId && chat.messages.length);
    state.chats.chats.splice(index >= 0 ? index : 0, 1);
  }
  state.chats = saveChats(window.localStorage, state.chats);
  if (!state.chats.chats.some((chat) => chat.messages.length)) state.chats.activeId = state.chats.activeId || '';
}

function commitSettings(patch) {
  updateSettings(window.localStorage, patch);
  state.settings = loadSettings(window.localStorage);
  return state.settings;
}

function announceSettings(text, isError = false) {
  clearTimeout(state.settingsStatusTimer);
  if (!els.settingsStatus) return;
  els.settingsStatus.textContent = text;
  els.settingsStatus.classList.toggle('is-ok', Boolean(text) && !isError);
  els.settingsStatus.classList.toggle('is-err', Boolean(text) && isError);
  if (text) state.settingsStatusTimer = setTimeout(() => { if (els.settingsStatus && els.settingsStatus.textContent === text) { els.settingsStatus.textContent = ''; els.settingsStatus.classList.remove('is-ok', 'is-err'); } }, 5000);
}

function announceChat(text) {
  if (state.busy) return;
  clearTimeout(state.chatNoticeTimer);
  setStatus(text);
  state.chatNoticeTimer = setTimeout(() => { if (!state.busy && state.status === text) setStatus(''); }, 3500);
}

// ---------- Data loading ----------

function ensureLibrary() {
  if (state.library) return Promise.resolve(state.library);
  if (!state.libraryPromise) {
    state.libraryPromise = fetch('/library.json', { headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('bad response'))))
      .then((data) => {
        state.library = { entries: data && Array.isArray(data.entries) ? data.entries : [] };
        return state.library;
      })
      .catch(() => {
        state.library = { entries: [] };
        return state.library;
      });
  }
  return state.libraryPromise;
}

function ensurePrices() {
  if (state.prices) return Promise.resolve(state.prices);
  if (!state.pricesPromise) {
    state.pricesPromise = fetch('/model-prices.json', { headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('bad response'))))
      .then((data) => {
        state.prices = data && typeof data === 'object' ? data : null;
        return state.prices;
      })
      .catch(() => {
        state.prices = null;
        return null;
      });
  }
  return state.pricesPromise;
}

// ---------- Appearance ----------

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function effectiveTheme() {
  if (state.settings.theme === 'system') return darkQuery.matches ? 'dark' : 'light';
  return state.settings.theme;
}

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = effectiveTheme();
  root.dataset.accent = state.settings.accent;
  root.dataset.text = state.settings.textSize;
  root.dataset.motion = state.settings.reduceMotion ? 'reduce' : 'auto';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', root.dataset.theme === 'dark' ? '#0c1410' : '#f3eee2');
  if (state.settings.reduceMotion) {
    document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('is-visible'));
  }
}

if (typeof darkQuery.addEventListener === 'function') {
  darkQuery.addEventListener('change', () => {
    if (state.settings.theme === 'system') applyAppearance();
  });
}

// ---------- Templates ----------

function chatTemplate() {
  return `
    <button class="nv-launcher" type="button" data-nv-launcher aria-label="Open Nerdvark chat" aria-expanded="false" aria-controls="nv-chat">${ICON.face}</button>
    <section class="nv-chat" id="nv-chat" role="dialog" aria-modal="false" aria-labelledby="nv-chat-title" hidden>
      <header class="nv-chat-head">
        <div class="nv-chat-id">
          <span class="nv-avatar" aria-hidden="true">${ICON.face}</span>
          <div>
            <h2 id="nv-chat-title">Nerdvark</h2>
            <p class="nv-chain" data-nv-chain></p>
          </div>
        </div>
        <div class="nv-chat-tools">
          <button type="button" class="nv-icon-btn" data-nv-chats aria-label="Saved chats" title="Saved chats" aria-expanded="false">${ICON.list}</button>
          <button type="button" class="nv-icon-btn" data-nv-new aria-label="New chat" title="New chat (Alt+N)">${ICON.plus}</button>
          <button type="button" class="nv-icon-btn" data-nv-settings-open aria-label="Settings" title="Settings (Alt+S)">${ICON.gear}</button>
          <button type="button" class="nv-icon-btn" data-nv-close aria-label="Close chat" title="Close chat (Esc)">${ICON.x}</button>
        </div>
      </header>
      <p class="nv-temp" data-nv-temp hidden>Temporary chat — nothing is saved on this device.</p>
      <div class="nv-chat-body">
        <div class="nv-history" data-nv-history hidden></div>
        <div class="nv-scroll" data-nv-scroll>
          <div class="nv-messages" data-nv-messages role="log" aria-live="off" aria-label="Conversation"></div>
          <p class="nv-status" data-nv-status role="status" aria-live="polite" hidden></p>
        </div>
      </div>
      <div class="nv-composer">
        <div class="nv-suggest" data-nv-suggest aria-label="Example questions"></div>
        <form class="nv-form" data-nv-form novalidate>
          <label class="nv-sr" for="nv-input">Ask Nerdvark a question</label>
          <textarea id="nv-input" data-nv-input rows="1" maxlength="2000" placeholder="Ask a question…" autocomplete="off" spellcheck="true" enterkeyhint="send"></textarea>
          <button class="nv-send" type="submit" data-nv-send aria-label="Send question">Dig in ${ICON.arrow}</button>
        </form>
        <div class="nv-composer-meta">
          <span class="nv-badge" data-nv-badge></span>
          <span class="nv-hint" data-nv-hint></span>
        </div>
      </div>
    </section>`;
}

function colorOptionsHtml() {
  return PROFILE_COLORS.map((color) => (
    `<label><input type="radio" name="nv-profile-color" value="${color}"><span class="swatch" style="background:${PROFILE_SWATCHES[color]}" title="${color}"></span><span class="nv-sr">${color}</span></label>`
  )).join('');
}

function settingsTemplate() {
  return `
    <div class="nv-settings-layer" data-nv-settings-layer hidden>
      <div class="nv-scrim" data-nv-settings-close aria-hidden="true"></div>
      <aside class="nv-settings" id="nv-settings" role="dialog" aria-modal="true" aria-labelledby="nv-settings-title" tabindex="-1">
        <header class="nv-settings-head">
          <h2 id="nv-settings-title">Settings</h2>
          <button class="nv-icon-btn" type="button" data-nv-settings-close aria-label="Close settings">${ICON.x}</button>
        </header>
        <p class="nv-settings-status" data-nv-settings-status role="status" aria-live="polite"></p>
        <div class="nv-settings-body" data-nv-settings-body>

          <details class="nv-group" data-group="appearance" open>
            <summary>Appearance</summary>
            <div class="nv-group-body">
              <div class="nv-field">
                <span class="nv-label" id="nv-theme-label">Theme</span>
                <div class="nv-seg" role="radiogroup" aria-labelledby="nv-theme-label">
                  <label><input type="radio" name="nv-theme" value="light"><span>Light</span></label>
                  <label><input type="radio" name="nv-theme" value="dark"><span>Dark</span></label>
                  <label><input type="radio" name="nv-theme" value="system"><span>System</span></label>
                </div>
              </div>
              <div class="nv-field">
                <span class="nv-label" id="nv-accent-label">Accent</span>
                <div class="nv-seg" role="radiogroup" aria-labelledby="nv-accent-label">
                  <label><input type="radio" name="nv-accent" value="lime"><span>Lime</span></label>
                  <label><input type="radio" name="nv-accent" value="contrast"><span>Contrast</span></label>
                </div>
                <span class="nv-help">Lime is the house look. Contrast uses a brighter yellow and stronger borders.</span>
              </div>
              <div class="nv-field">
                <span class="nv-label" id="nv-size-label">Text size</span>
                <div class="nv-seg" role="radiogroup" aria-labelledby="nv-size-label">
                  <label><input type="radio" name="nv-size" value="sm"><span>Small</span></label>
                  <label><input type="radio" name="nv-size" value="md"><span>Normal</span></label>
                  <label><input type="radio" name="nv-size" value="lg"><span>Large</span></label>
                </div>
              </div>
              <label class="nv-switch"><span><span class="nv-label">Reduce motion</span><span class="nv-help">Turn off the ticker, reveals and soft animations.</span></span><input type="checkbox" data-nv-reduce-motion></label>
            </div>
          </details>

          <details class="nv-group" data-group="chat">
            <summary>Chat</summary>
            <div class="nv-group-body">
              <div class="nv-field">
                <label class="nv-label" for="nv-default-provider">Default model</label>
                <select id="nv-default-provider" data-nv-default-provider></select>
                <span class="nv-help">Tried first when the free steps do not fit. Pick each provider’s model under Keys.</span>
              </div>
              <div class="nv-field">
                <span class="nv-label">Fallback order</span>
                <span class="nv-help">After the default, Nerdvark tries providers in this order and skips any without a key. Drag a row, or use the arrows.</span>
                <ol class="nv-order" data-nv-order="chat" aria-label="Fallback order"></ol>
              </div>
              <div class="nv-field">
                <label class="nv-label" for="nv-send-key">Send key</label>
                <select id="nv-send-key" data-nv-send-key>
                  <option value="enter">Enter sends · Shift+Enter adds a line</option>
                  <option value="ctrl-enter">Ctrl+Enter sends · Enter adds a line</option>
                </select>
              </div>
              <label class="nv-switch"><span class="nv-label">Show which model answered</span><input type="checkbox" data-nv-show-model></label>
              <label class="nv-switch"><span class="nv-label">Show cost estimate</span><input type="checkbox" data-nv-show-cost></label>
              <label class="nv-switch"><span class="nv-label">Auto-scroll to new replies</span><input type="checkbox" data-nv-auto-scroll></label>
              <div class="nv-field">
                <label class="nv-label" for="nv-voice">Personality / voice level</label>
                <select id="nv-voice" data-nv-voice>
                  <option value="quiet">Quiet — plain and calm</option>
                  <option value="normal">Normal — a little witty</option>
                  <option value="full">Full nerd — playful, still clear</option>
                </select>
                <span class="nv-help">Sets the tone of the AI system prompt. Never overdone.</span>
              </div>
              <div class="nv-field">
                <label class="nv-label" for="nv-custom">Custom instructions</label>
                <textarea id="nv-custom" data-nv-custom maxlength="500" placeholder="Optional. For example: “Answer in short paragraphs and show the formula.”"></textarea>
                <span class="nv-counter" data-nv-custom-count>0 / 500</span>
              </div>
            </div>
          </details>

          <details class="nv-group" data-group="privacy">
            <summary>Privacy and data</summary>
            <div class="nv-group-body">
              <label class="nv-switch"><span><span class="nv-label">Keep chats on this device</span><span class="nv-help">When off, new chats live only until you close the page.</span></span><input type="checkbox" data-nv-keep-chats></label>
              <label class="nv-switch"><span><span class="nv-label">Temporary chat</span><span class="nv-help">Saves nothing: no messages, no title. Chat history is hidden while it is on.</span></span><input type="checkbox" data-nv-temp-chat></label>
              <div class="nv-btn-row">
                <button type="button" class="nv-btn nv-btn-quiet" data-nv-clear-chats>Clear saved chats</button>
                <button type="button" class="nv-btn" data-nv-export-md>Export Markdown</button>
                <button type="button" class="nv-btn" data-nv-export-json>Export JSON</button>
              </div>
              <div class="nv-btn-row">
                <button type="button" class="nv-btn nv-btn-quiet" data-nv-clear-cache>Clear web lookup cache</button>
              </div>
              <span class="nv-help">Exports include saved chats only and never include keys. The lookup cache only holds public answers and their source lines.</span>
            </div>
          </details>

          <details class="nv-group" data-group="keys">
            <summary>Keys</summary>
            <div class="nv-group-body">
              <span class="nv-help">Paste a key, press Test to check it, then Save. Keys stay in this browser’s localStorage and go only to that provider. Drag a card by its handle (or drag a row in the list) to set the fallback order.</span>
              <div class="nv-keys" data-nv-keys></div>
              <div class="nv-field">
                <span class="nv-label">Fallback order</span>
                <ol class="nv-order" data-nv-order="keys" aria-label="Fallback order"></ol>
              </div>
            </div>
          </details>

          <details class="nv-group" data-group="account">
            <summary>Account</summary>
            <div class="nv-group-body">
              <div class="nv-account-row">
                <span class="nv-avatar-preview" data-nv-avatar aria-hidden="true">N</span>
                <div class="nv-field" style="flex:1">
                  <label class="nv-label" for="nv-profile-name">Display name</label>
                  <input type="text" id="nv-profile-name" data-nv-profile-name maxlength="40" placeholder="Nerd in residence" autocomplete="nickname">
                </div>
              </div>
              <div class="nv-field">
                <span class="nv-label" id="nv-color-label">Avatar color</span>
                <div class="nv-colors" role="radiogroup" aria-labelledby="nv-color-label">${colorOptionsHtml()}</div>
              </div>
              <span class="nv-help">This is an on-device profile only. There is no login and no Nerdvark account in this version.</span>
            </div>
          </details>

          <details class="nv-group" data-group="faq">
            <summary>FAQ</summary>
            <div class="nv-group-body">
              <div class="nv-faq">
                <div><h4>How does Nerdvark work?</h4><p>It answers in order: the free library, free no-key web lookups, your default AI provider, then your backup providers. Every reply shows which step answered.</p></div>
                <div><h4>What happens to my key?</h4><p>It stays in this browser’s localStorage and goes only to the AI provider you picked. There is no Nerdvark server to send it to. Remove it any time under Keys.</p></div>
                <div><h4>What does it not do?</h4><p>It does not open your files, run code, read private accounts, log missed questions, show ads or use site-owned AI keys. It cannot promise a model or a public source is right.</p></div>
                <div><h4>What does “show its work” mean?</h4><p>Every reply carries a receipt: the step, the source link or model name, the check or fetch date, and a rough cost estimate for AI answers.</p></div>
              </div>
              <a href="/answers/">Read the full FAQ and answer library →</a>
            </div>
          </details>

          <details class="nv-group" data-group="shortcuts">
            <summary>Shortcuts</summary>
            <div class="nv-group-body">
              <ul class="nv-shortcuts">
                <li><span>Open settings</span><kbd>Alt</kbd> + <kbd>S</kbd></li>
                <li><span>New chat</span><kbd>Alt</kbd> + <kbd>N</kbd></li>
                <li><span>Close settings, chat list or chat</span><kbd>Esc</kbd></li>
                <li><span>Send a question</span><kbd>Enter</kbd> or <kbd>Ctrl</kbd> + <kbd>Enter</kbd> (see Send key)</li>
              </ul>
            </div>
          </details>

        </div>
      </aside>
    </div>`;
}

function mountUi() {
  const root = document.createElement('div');
  root.id = 'nv-root';
  root.innerHTML = chatTemplate() + settingsTemplate();
  document.body.appendChild(root);

  els = {
    root,
    chat: root.querySelector('[data-nv-launcher]') ? root.querySelector('.nv-chat') : null,
    launcher: root.querySelector('[data-nv-launcher]'),
    chain: root.querySelector('[data-nv-chain]'),
    chatsBtn: root.querySelector('[data-nv-chats]'),
    newBtn: root.querySelector('[data-nv-new]'),
    settingsOpenBtn: root.querySelector('[data-nv-settings-open]'),
    closeBtn: root.querySelector('[data-nv-close]'),
    temp: root.querySelector('[data-nv-temp]'),
    history: root.querySelector('[data-nv-history]'),
    scroll: root.querySelector('[data-nv-scroll]'),
    messages: root.querySelector('[data-nv-messages]'),
    status: root.querySelector('[data-nv-status]'),
    suggest: root.querySelector('[data-nv-suggest]'),
    form: root.querySelector('[data-nv-form]'),
    input: root.querySelector('[data-nv-input]'),
    send: root.querySelector('[data-nv-send]'),
    badge: root.querySelector('[data-nv-badge]'),
    hint: root.querySelector('[data-nv-hint]'),
    settingsLayer: root.querySelector('[data-nv-settings-layer]'),
    settings: root.querySelector('#nv-settings'),
    settingsBody: root.querySelector('[data-nv-settings-body]'),
    settingsStatus: root.querySelector('[data-nv-settings-status]'),
    reduceMotion: root.querySelector('[data-nv-reduce-motion]'),
    defaultProvider: root.querySelector('[data-nv-default-provider]'),
    sendKey: root.querySelector('[data-nv-send-key]'),
    showModel: root.querySelector('[data-nv-show-model]'),
    showCost: root.querySelector('[data-nv-show-cost]'),
    autoScroll: root.querySelector('[data-nv-auto-scroll]'),
    voice: root.querySelector('[data-nv-voice]'),
    custom: root.querySelector('[data-nv-custom]'),
    customCount: root.querySelector('[data-nv-custom-count]'),
    keepChats: root.querySelector('[data-nv-keep-chats]'),
    tempChat: root.querySelector('[data-nv-temp-chat]'),
    profileName: root.querySelector('[data-nv-profile-name]'),
    avatar: root.querySelector('[data-nv-avatar]'),
    keys: root.querySelector('[data-nv-keys]'),
    orderChat: root.querySelector('[data-nv-order="chat"]'),
    orderKeys: root.querySelector('[data-nv-order="keys"]')
  };
  els.avatar.style.background = PROFILE_SWATCHES[state.profile.color] || PROFILE_SWATCHES.lime;
}

// ---------- Page setup ----------

function setupPage() {
  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  const header = document.querySelector('.site-header');
  if (header) {
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  const toggle = document.querySelector('.nav-toggle');
  const menu = document.getElementById('nav-menu');
  if (toggle && menu) {
    const closeMenu = () => {
      menu.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open menu');
    };
    toggle.addEventListener('click', () => {
      const open = !menu.classList.contains('is-open');
      menu.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
    menu.addEventListener('click', (event) => { if (event.target.closest('a')) closeMenu(); });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menu.classList.contains('is-open')) {
        closeMenu();
        toggle.focus();
      }
    });
  }

  document.addEventListener('click', (event) => {
    const opener = event.target.closest('[data-chat-open]');
    if (!opener) return;
    event.preventDefault();
    openChat({ trigger: opener });
  });

  const revealEls = [...document.querySelectorAll('[data-reveal]')];
  if (!revealEls.length) return;
  const showAll = () => revealEls.forEach((el) => el.classList.add('is-visible'));
  const reduceSystem = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (state.settings.reduceMotion || reduceSystem || !('IntersectionObserver' in window)) {
    showAll();
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  revealEls.forEach((el) => observer.observe(el));
}

function handleAskParam() {
  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    return;
  }
  const ask = params.get('ask');
  if (!ask || !ask.trim()) return;
  const question = ask.replace(/\s+/g, ' ').trim().slice(0, 2000);
  openChat({ prefill: question });
  params.delete('ask');
  const query = params.toString();
  const next = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  try {
    window.history.replaceState(null, '', next);
  } catch {
    // Ignore history errors on odd hosts.
  }
}

// ---------- Chat rendering ----------

function setStatus(message) {
  state.status = message;
  if (!els.status) return;
  els.status.textContent = message;
  els.status.hidden = !message;
  if (message && state.panelOpen && state.settings.autoScroll) scrollToBottom(false);
}

function stepMessage(step, info) {
  if (step === 'lookup') return 'Digging through free sources…';
  if (step === 'provider') return `Asking ${info || 'your AI provider'}…`;
  if (step === 'provider-failed' && info) {
    return info.cors
      ? `The browser blocked the direct call to ${info.providerLabel} (CORS). Trying the next provider…`
      : `${info.providerLabel} did not answer. Trying the next provider…`;
  }
  return '';
}

function scrollToBottom(force = false) {
  if (!state.panelOpen) return;
  if (!force && !state.settings.autoScroll) return;
  requestAnimationFrame(() => {
    if (els.scroll) els.scroll.scrollTop = els.scroll.scrollHeight;
  });
}

function renderMessageHtml(message) {
  if (message.role === 'user') {
    return `<div class="nv-msg nv-msg-user"><div class="nv-bubble">${escapeHtml(message.text)}</div></div>`;
  }
  const meta = message.meta || {};
  const note = meta.note ? `<p class="nv-note">${escapeHtml(meta.note)}</p>` : '';
  let receipt = '';
  if (meta.step === 'library') {
    const src = meta.source || {};
    receipt = `<div class="nv-receipt"><span class="nv-receipt-step">Step 1 · Free library</span>${src.fetchedAt ? `<span>checked ${escapeHtml(src.fetchedAt)}</span>` : ''}<a href="${escapeAttr(src.url || '/answers/')}">Read the answer</a></div>`;
  } else if (meta.step === 'lookup') {
    const src = meta.source || {};
    const instant = meta.lookupType === 'instant';
    const bits = [src.label || (instant ? 'Nerdvark instant answer' : 'Public source')];
    if (instant) {
      bits.push('worked out on this device');
    } else {
      if (meta.cached) bits.push('cached');
      if (src.fetchedAt) bits.push(`fetched ${src.fetchedAt}`);
    }
    receipt = `<div class="nv-receipt"><span class="nv-receipt-step">${instant ? 'Step 2 · Instant answer' : 'Step 2 · Web lookup'}</span><span>${escapeHtml(bits.join(' · '))}</span>${src.url ? `<a href="${escapeAttr(src.url)}" target="_blank" rel="noopener noreferrer">Open source ↗</a>` : ''}</div>`;
  } else if (meta.step === 'provider') {
    const parts = ['<span class="nv-receipt-step">Step 3 · AI</span>'];
    const names = [meta.providerLabel, state.settings.showModel ? meta.model : ''].filter(Boolean);
    if (names.length) parts.push(`<span>${escapeHtml(names.join(' · '))}</span>`);
    if (state.settings.showCost) parts.push(`<span>est. ${escapeHtml(Number.isFinite(meta.costUsd) ? formatCost(meta.costUsd) : 'price not listed')}</span>`);
    if (Array.isArray(meta.sources) && meta.sources.length) {
      for (const source of meta.sources.slice(0, 4)) {
        if (source && typeof source.url === 'string' && /^https?:\/\//i.test(source.url)) {
          parts.push(`<a href="${escapeAttr(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title || 'Source')} ↗</a>`);
        }
      }
    }
    if (Array.isArray(meta.attempts) && meta.attempts.length) {
      parts.push(`<span class="nv-tried">Tried first: ${escapeHtml(meta.attempts.map((attempt) => `${attempt.providerLabel} (${attempt.code || 'failed'})`).join(', '))}</span>`);
    }
    receipt = `<div class="nv-receipt">${parts.join('')}</div>`;
  } else if (meta.step === 'key') {
    receipt = `<div class="nv-receipt"><span class="nv-receipt-step">Free steps</span><span>no key saved</span></div><button type="button" class="nv-linkbtn" data-nv-open-keys>Open Settings → Keys</button>`;
  } else if (meta.step === 'failed') {
    receipt = `<div class="nv-receipt"><span class="nv-receipt-step">AI providers</span><span>none answered</span></div>`;
  }
  return `<div class="nv-msg nv-msg-assistant"><span class="nv-msg-who">Nerdvark</span><div class="nv-bubble">${note}${renderRichText(message.text)}${receipt}</div></div>`;
}

function renderMessages() {
  if (!els.messages) return;
  const chat = currentChat();
  const messages = chat ? chat.messages : [];
  if (!messages.length) {
    els.messages.innerHTML = `<div class="nv-welcome">${ICON.face}<h3>Curiosity in. <span class="serif">Clarity out.</span></h3><p>Ask me anything. I check the free library first, then free public sources, then your own AI — and I show which step answered.</p><ul class="nv-welcome-steps"><li>Free library and guides</li><li>Instant answers on your device</li><li>No-key web lookups with a source line</li><li>Your AI provider, only if it needs one</li></ul></div>`;
  } else {
    els.messages.innerHTML = messages.map(renderMessageHtml).join('');
  }
  renderSuggestions();
  updateTempBanner();
}

function renderSuggestions() {
  if (!els.suggest) return;
  const chat = currentChat();
  const empty = !chat || !chat.messages.length;
  els.suggest.hidden = !empty || state.busy;
  els.suggest.innerHTML = empty ? SUGGESTIONS.map((text) => `<button type="button" class="nv-chip" data-nv-suggest="${escapeAttr(text)}">${escapeHtml(text)}</button>`).join('') : '';
}

function updateTempBanner() {
  if (els.temp) els.temp.hidden = !state.settings.temporaryChat;
}

function updateComposer() {
  if (!els.send) return;
  const busy = state.busy;
  els.send.classList.toggle('is-stop', busy);
  els.send.setAttribute('aria-label', busy ? 'Stop generating' : 'Send question');
  els.send.innerHTML = busy ? `Stop ${ICON.stop}` : `Dig in ${ICON.arrow}`;
  els.input.setAttribute('aria-busy', String(busy));
}

function updateChainUi() {
  const chain = buildProviderChain({ settings: state.settings, keys: state.keys });
  if (els.chain) els.chain.textContent = describeChain(chain);
  if (els.badge) {
    els.badge.textContent = chain.length ? `${chain[0].provider.label} · ${chain[0].model}` : 'No key · free layers only';
    els.badge.title = chain.length ? `Default model: ${chain[0].provider.label} ${chain[0].model}` : 'The free answer library and free web lookups work without a key';
  }
  if (els.hint) els.hint.textContent = state.settings.sendKey === 'enter' ? 'Enter sends · Shift+Enter for a new line' : 'Ctrl+Enter sends';
  updateTempBanner();
}

function renderHistory() {
  if (!els.history) return;
  if (!state.historyOpen) {
    els.history.hidden = true;
    return;
  }
  els.history.hidden = false;
  const persisting = isPersisting();
  const chats = persisting ? state.chats.chats.filter((chat) => chat.messages.length) : [];
  const sorted = [...chats].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const active = persisting ? activeChat(state.chats) : null;
  const activeId = active ? active.id : '';
  const items = sorted.map((chat) => {
    const when = formatWhen(chat.updatedAt);
    const label = `${chat.messages.length} message${chat.messages.length === 1 ? '' : 's'}${when ? ` · ${when}` : ''}`;
    return `<div class="nv-history-item${chat.id === activeId ? ' is-active' : ''}">
      <button type="button" class="nv-history-load" data-nv-load-chat="${escapeAttr(chat.id)}"><strong>${escapeHtml(chat.title)}</strong><span>${escapeHtml(label)}</span></button>
      <button type="button" class="nv-history-del" data-nv-delete-chat="${escapeAttr(chat.id)}" aria-label="Delete chat: ${escapeAttr(chat.title)}">Delete</button>
    </div>`;
  }).join('');
  let note = '';
  if (state.settings.temporaryChat) note = 'Temporary chat is on. Nothing is saved, so there are no saved chats to show.';
  else if (!state.settings.keepChats) note = 'Chats are not saved because “Keep chats on this device” is off.';
  els.history.innerHTML = `<div class="nv-history-head"><h3>Saved chats</h3><button type="button" class="nv-btn nv-btn-dark" data-nv-history-new>New chat</button></div>${note ? `<p class="nv-history-note">${escapeHtml(note)}</p>` : ''}${items || (!note ? '<p class="nv-history-note">No saved chats yet. Ask something and it will show up here.</p>' : '')}`;
}

function toggleHistory(force) {
  const next = typeof force === 'boolean' ? force : !state.historyOpen;
  state.historyOpen = next;
  els.chatsBtn.setAttribute('aria-expanded', String(next));
  renderHistory();
  if (next) {
    const first = els.history.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  } else if (state.panelOpen) {
    els.input.focus({ preventScroll: true });
  }
}

// ---------- Chat open / close / send ----------

function setInput(value) {
  if (!els.input) return;
  els.input.value = value;
  autosizeInput();
}

function autosizeInput() {
  if (!els.input) return;
  els.input.style.height = 'auto';
  els.input.style.height = `${Math.min(els.input.scrollHeight || 42, 140)}px`;
}

function openChat({ trigger = null, prefill = '', focus = true } = {}) {
  if (state.panelOpen) {
    if (prefill) setInput(prefill);
    if (focus) els.input.focus({ preventScroll: true });
    return;
  }
  state.lastTrigger = trigger && trigger !== document.body ? trigger : null;
  state.panelOpen = true;
  renderMessages();
  updateChainUi();
  renderHistory();
  updateComposer();
  els.chat.hidden = false;
  els.launcher.hidden = true;
  els.launcher.setAttribute('aria-expanded', 'true');
  document.documentElement.classList.add('nv-chat-open');
  try { sessionStorage.setItem(PANEL_KEY, '1'); } catch { /* ignore */ }
  if (prefill) setInput(prefill);
  ensureLibrary().catch(() => {});
  ensurePrices().catch(() => {});
  scrollToBottom(true);
  if (focus) {
    setTimeout(() => {
      if (state.panelOpen && !state.settingsOpen) els.input.focus({ preventScroll: true });
    }, 30);
  }
}

function closeChat() {
  if (!state.panelOpen) return;
  if (state.settingsOpen) closeSettings();
  state.panelOpen = false;
  if (state.historyOpen) {
    state.historyOpen = false;
    els.chatsBtn.setAttribute('aria-expanded', 'false');
    els.history.hidden = true;
  }
  els.chat.hidden = true;
  els.launcher.hidden = false;
  els.launcher.setAttribute('aria-expanded', 'false');
  document.documentElement.classList.remove('nv-chat-open');
  try { sessionStorage.removeItem(PANEL_KEY); } catch { /* ignore */ }
  const target = state.lastTrigger;
  state.lastTrigger = null;
  if (target && document.contains(target) && typeof target.focus === 'function') target.focus({ preventScroll: true });
  else els.launcher.focus({ preventScroll: true });
}

function stopGeneration() {
  if (!state.busy || !state.abort) return;
  const controller = state.abort;
  state.abort = null;
  state.busy = false;
  controller.abort();
  updateComposer();
  renderSuggestions();
  clearTimeout(state.chatNoticeTimer);
  setStatus('Stopped.');
  const notice = 'Stopped.';
  state.chatNoticeTimer = setTimeout(() => {
    if (!state.busy && state.status === notice) setStatus('');
  }, 2500);
}

function newChat({ open = true } = {}) {
  if (open && !state.panelOpen) openChat();
  if (state.busy) stopGeneration();
  if (state.historyOpen) {
    state.historyOpen = false;
    els.chatsBtn.setAttribute('aria-expanded', 'false');
    els.history.hidden = true;
  }
  if (isPersisting()) {
    state.chats.chats = state.chats.chats.filter((chat) => chat.messages.length);
    const chat = emptyChat();
    state.chats.chats.push(chat);
    state.chats.activeId = chat.id;
    state.chats = saveChats(window.localStorage, state.chats);
  } else {
    state.liveChat = emptyChat();
  }
  clearTimeout(state.chatNoticeTimer);
  setStatus('');
  renderHistory();
  renderMessages();
  updateComposer();
  scrollToBottom(true);
  if (state.panelOpen) els.input.focus({ preventScroll: true });
  announceChat('New chat.');
}

function loadChat(id) {
  if (!isPersisting()) return;
  if (state.busy) stopGeneration();
  if (!state.chats.chats.some((chat) => chat.id === id)) return;
  state.chats.activeId = id;
  state.chats = saveChats(window.localStorage, state.chats);
  state.historyOpen = false;
  els.chatsBtn.setAttribute('aria-expanded', 'false');
  renderHistory();
  clearTimeout(state.chatNoticeTimer);
  setStatus('');
  renderMessages();
  updateComposer();
  scrollToBottom(true);
  els.input.focus({ preventScroll: true });
}

function deleteChat(id) {
  const chat = state.chats.chats.find((item) => item.id === id);
  if (!chat) return;
  state.chats.chats = state.chats.chats.filter((item) => item.id !== id);
  if (state.chats.activeId === id) {
    const last = state.chats.chats[state.chats.chats.length - 1];
    state.chats.activeId = last ? last.id : '';
  }
  state.chats = saveChats(window.localStorage, state.chats);
  renderHistory();
  renderMessages();
  announceChat('Chat deleted.');
  const first = els.history.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}

async function sendQuestion(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) {
    els.input.focus();
    return;
  }
  if (state.busy) return;
  if (!state.panelOpen) openChat();
  if (state.historyOpen) {
    state.historyOpen = false;
    els.chatsBtn.setAttribute('aria-expanded', 'false');
    els.history.hidden = true;
  }
  const chat = ensureChat();
  const history = chat.messages.slice();
  chat.messages.push({ id: makeId('msg'), role: 'user', text: text.slice(0, 2000), at: Date.now(), meta: {} });
  if (!chat.title || chat.title === 'New chat') chat.title = titleFromQuestion(text);
  chat.updatedAt = Date.now();
  persistChats();
  els.input.value = '';
  autosizeInput();
  clearTimeout(state.chatNoticeTimer);
  state.busy = true;
  const controller = new AbortController();
  state.abort = controller;
  updateComposer();
  renderMessages();
  setStatus('Checking the free library…');
  scrollToBottom(true);

  try {
    const [library, prices] = await Promise.all([ensureLibrary(), ensurePrices()]);
    const result = await answerQuestion(text, {
      library,
      prices,
      settings: state.settings,
      keys: state.keys,
      cache: state.lookupCache,
      history,
      signal: controller.signal,
      now: () => new Date(),
      onStep: (step, info) => {
        if (controller.signal.aborted) return;
        const message = stepMessage(step, info);
        if (message) setStatus(message);
      }
    });
    if (controller.signal.aborted) return;
    const target = chatById(chat.id);
    if (!target) return;
    target.messages.push({ id: makeId('msg'), role: 'assistant', text: result.text, at: Date.now(), meta: result.meta || {} });
    target.updatedAt = Date.now();
    persistChats();
    setStatus('');
    renderMessages();
    scrollToBottom(false);
  } catch (error) {
    if (controller.signal.aborted) return;
    const target = chatById(chat.id);
    if (target) {
      target.messages.push({
        id: makeId('msg'),
        role: 'assistant',
        text: 'Something went wrong before an answer came back. Check your connection and try again. The free library and free lookups still work without a key.',
        at: Date.now(),
        meta: { step: 'failed' }
      });
      target.updatedAt = Date.now();
      persistChats();
    }
    setStatus('');
    renderMessages();
    scrollToBottom(false);
  } finally {
    if (state.abort === controller) {
      state.abort = null;
      state.busy = false;
      updateComposer();
      renderSuggestions();
    }
  }
}

// ---------- Settings: dynamic pieces ----------

function defaultProviderOptions() {
  const chain = buildProviderChain({ settings: state.settings, keys: state.keys });
  const ready = new Set(chain.map((entry) => entry.providerId));
  return PROVIDERS.map((provider) => {
    const model = provider.generic ? (state.settings.generic.model || 'no model set') : modelFor(provider, state.settings);
    const suffix = ready.has(provider.id) ? '' : ' (no key)';
    return `<option value="${escapeAttr(provider.id)}">${escapeHtml(provider.label)} · ${escapeHtml(model)}${suffix}</option>`;
  }).join('');
}

function refreshDefaultSelect() {
  if (!els.defaultProvider) return;
  els.defaultProvider.innerHTML = defaultProviderOptions();
  els.defaultProvider.value = state.settings.defaultProvider;
}

function orderItemHtml(id, index, total) {
  const provider = getProvider(id);
  if (!provider) return '';
  const isDefault = state.settings.defaultProvider === id;
  const ready = provider.generic ? Boolean(state.settings.generic.baseUrl && state.settings.generic.model) : Boolean(state.keys[id]);
  const status = [ready ? 'ready' : 'no key', isDefault ? 'default, tried first' : ''].filter(Boolean).join(' · ');
  return `<li draggable="true" data-id="${escapeAttr(id)}">
    <span class="nv-order-grip" aria-hidden="true">⋮⋮</span>
    <span class="nv-order-name">${escapeHtml(provider.label)}<small>${escapeHtml(status)}</small></span>
    <span class="nv-order-btns">
      <button type="button" data-nv-move="up" data-id="${escapeAttr(id)}" aria-label="Move ${escapeHtml(provider.label)} up" ${index === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" data-nv-move="down" data-id="${escapeAttr(id)}" aria-label="Move ${escapeHtml(provider.label)} down" ${index === total - 1 ? 'disabled' : ''}>↓</button>
    </span>
  </li>`;
}

function renderOrderLists() {
  const order = state.settings.fallbackOrder;
  const html = order.map((id, index) => orderItemHtml(id, index, order.length)).join('');
  if (els.orderChat) els.orderChat.innerHTML = html;
  if (els.orderKeys) els.orderKeys.innerHTML = html;
}

function modelSelectHtml(provider) {
  const current = modelFor(provider, state.settings);
  const options = [...provider.models];
  if (current && !options.includes(current)) options.unshift(current);
  if (!options.length) options.push(current || '');
  return options.map((model) => `<option value="${escapeAttr(model)}"${model === current ? ' selected' : ''}>${escapeHtml(model)}</option>`).join('');
}

function keyCardHtml(provider) {
  const id = provider.id;
  const generic = Boolean(provider.generic);
  const stored = Boolean(state.keys[id]);
  const draft = state.keyDrafts[id] || '';
  const status = state.keyStatus[id] || null;
  const configured = generic ? Boolean(state.settings.generic.baseUrl && state.settings.generic.model) : stored;
  const placeholder = stored ? 'Key saved — paste a new one to replace' : (generic ? 'optional for local servers' : (provider.keyHint || 'Paste your key'));
  const statusClass = status ? (status.ok === true ? ' is-ok' : status.ok === false ? ' is-err' : '') : '';
  const statusText = status ? status.text : '';
  const link = generic
    ? '<a href="/answers/provider-openai-compatible/" target="_blank" rel="noopener noreferrer">Setup guide ↗</a>'
    : (provider.keyUrl ? `<a href="${escapeAttr(provider.keyUrl)}" target="_blank" rel="noopener noreferrer">Get a key ↗</a>` : '');
  let fields;
  if (generic) {
    const baseDraft = state.keyDrafts.genericBase !== undefined ? state.keyDrafts.genericBase : state.settings.generic.baseUrl;
    const modelDraft = state.keyDrafts.genericModel !== undefined ? state.keyDrafts.genericModel : state.settings.generic.model;
    fields = `
      <div class="nv-field">
        <label class="nv-label" for="nv-base-${id}">Base URL</label>
        <input type="url" id="nv-base-${id}" data-nv-generic-base inputmode="url" placeholder="https://api.example.com/v1" value="${escapeAttr(baseDraft || '')}" autocomplete="off" spellcheck="false">
      </div>
      <div class="nv-field">
        <label class="nv-label" for="nv-model-${id}">Model name</label>
        <input type="text" id="nv-model-${id}" data-nv-generic-model placeholder="the model name your endpoint uses" value="${escapeAttr(modelDraft || '')}" autocomplete="off" spellcheck="false">
      </div>
      <div class="nv-field">
        <label class="nv-label" for="nv-key-${id}">API key (optional)</label>
        <div class="nv-key-input"><input type="password" id="nv-key-${id}" data-nv-key-input="${id}" placeholder="${escapeAttr(placeholder)}" autocomplete="off" spellcheck="false" value="${escapeAttr(draft)}"><button type="button" data-nv-toggle-key="${id}" aria-label="Show or hide key">Show</button></div>
      </div>`;
  } else {
    fields = `
      <div class="nv-field">
        <label class="nv-label" for="nv-key-${id}">API key</label>
        <div class="nv-key-input"><input type="password" id="nv-key-${id}" data-nv-key-input="${id}" placeholder="${escapeAttr(placeholder)}" autocomplete="off" spellcheck="false" value="${escapeAttr(draft)}"><button type="button" data-nv-toggle-key="${id}" aria-label="Show or hide key">Show</button></div>
      </div>
      <div class="nv-field">
        <label class="nv-label" for="nv-model-${id}">Model</label>
        <select id="nv-model-${id}" data-nv-model="${id}">${modelSelectHtml(provider)}</select>
      </div>`;
  }
  return `<article class="nv-key-card${configured ? ' is-saved' : ''}" data-key-card="${id}">
    <header class="nv-key-head">
      <h3><span class="nv-order-grip" data-nv-card-grip title="Drag to reorder" aria-hidden="true">⋮⋮</span>${escapeHtml(provider.label)} <span class="nv-pill${configured ? ' is-on' : ''}">${configured ? 'Ready' : 'No key'}</span></h3>
      ${link}
    </header>
    ${fields}
    <div class="nv-key-actions">
      <button type="button" class="nv-btn nv-btn-dark" data-nv-save-key="${id}">Save</button>
      <button type="button" class="nv-btn" data-nv-test-key="${id}">Test</button>
      <button type="button" class="nv-btn nv-btn-quiet" data-nv-remove-key="${id}">Remove</button>
    </div>
    <p class="nv-key-status${statusClass}" role="status" data-nv-key-status="${id}">${escapeHtml(statusText)}</p>
  </article>`;
}

function renderKeys() {
  if (!els.keys) return;
  const order = state.settings.fallbackOrder.map((id) => getProvider(id)).filter(Boolean);
  els.keys.innerHTML = order.map(keyCardHtml).join('');
}

function refreshDefaultAndKeys() {
  refreshDefaultSelect();
  renderOrderLists();
  renderKeys();
  updateChainUi();
}

function refreshDerived({ rebuildDefault = true } = {}) {
  if (rebuildDefault) refreshDefaultSelect();
  renderOrderLists();
  renderKeys();
  updateChainUi();
  renderHistory();
}

function updateAvatarPreview() {
  if (!els.avatar) return;
  const name = (state.profile.name || '').trim();
  els.avatar.textContent = name ? name.charAt(0).toUpperCase() : 'N';
  els.avatar.style.background = PROFILE_SWATCHES[state.profile.color] || PROFILE_SWATCHES.lime;
}

function syncSettingsFromState() {
  const s = state.settings;
  const setRadio = (name, value) => {
    document.querySelectorAll(`input[name="${name}"]`).forEach((input) => { input.checked = input.value === value; });
  };
  setRadio('nv-theme', s.theme);
  setRadio('nv-accent', s.accent);
  setRadio('nv-size', s.textSize);
  setRadio('nv-profile-color', state.profile.color);
  els.reduceMotion.checked = s.reduceMotion;
  els.sendKey.value = s.sendKey;
  els.showModel.checked = s.showModel;
  els.showCost.checked = s.showCost;
  els.autoScroll.checked = s.autoScroll;
  els.voice.value = s.voice;
  els.custom.value = s.customInstructions;
  els.customCount.textContent = `${s.customInstructions.length} / ${MAX_CUSTOM_INSTRUCTIONS}`;
  els.keepChats.checked = s.keepChats;
  els.tempChat.checked = s.temporaryChat;
  els.profileName.value = state.profile.name;
  updateAvatarPreview();
  refreshDefaultAndKeys();
}

// ---------- Settings open / close ----------

function openSettings(group = 'appearance', trigger = null) {
  state.settingsTrigger = trigger && trigger !== document.body ? trigger : null;
  clearTimeout(state.settingsStatusTimer);
  els.settingsStatus.textContent = '';
  els.settingsStatus.classList.remove('is-ok', 'is-err');
  syncSettingsFromState();
  els.settingsLayer.hidden = false;
  state.settingsOpen = true;
  document.documentElement.classList.add('nv-modal-open');
  const groups = [...els.settings.querySelectorAll('details.nv-group')];
  let target = null;
  for (const details of groups) {
    details.open = details.dataset.group === group;
    if (details.dataset.group === group) target = details;
  }
  els.settings.scrollTop = 0;
  if (target) target.scrollIntoView({ block: 'start' });
  setTimeout(() => {
    if (!state.settingsOpen) return;
    const focusTarget = target ? target.querySelector('summary') : els.settings;
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }, 20);
}

function closeSettings() {
  if (!state.settingsOpen) return;
  state.settingsOpen = false;
  els.settingsLayer.hidden = true;
  document.documentElement.classList.remove('nv-modal-open');
  const target = state.settingsTrigger;
  state.settingsTrigger = null;
  if (target && document.contains(target) && typeof target.focus === 'function') target.focus({ preventScroll: true });
  else if (state.panelOpen) els.input.focus({ preventScroll: true });
  else els.launcher.focus({ preventScroll: true });
}

function toggleSettings() {
  if (state.settingsOpen) closeSettings();
  else openSettings('appearance', document.activeElement);
}

// ---------- Keys, order and data actions ----------

function moveProvider(id, direction, button) {
  const order = [...state.settings.fallbackOrder];
  const index = order.indexOf(id);
  const next = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || next < 0 || next >= order.length) return;
  [order[index], order[next]] = [order[next], order[index]];
  const provider = getProvider(id);
  commitSettings({ fallbackOrder: normalizeFallbackOrder(order) });
  const listName = button && button.closest('[data-nv-order]') ? button.closest('[data-nv-order]').dataset.nvOrder : 'keys';
  refreshDerived({ rebuildDefault: false });
  const primary = document.querySelector(`[data-nv-order="${listName}"] button[data-nv-move="${direction}"][data-id="${id}"]`);
  const fallback = document.querySelector(`[data-nv-order="${listName}"] button[data-nv-move][data-id="${id}"]:not([disabled])`);
  const focusTarget = primary && !primary.disabled ? primary : fallback;
  if (focusTarget) focusTarget.focus({ preventScroll: true });
  announceSettings(`Moved ${provider ? provider.label : id} ${direction === 'up' ? 'up' : 'down'}. Fallback order saved.`);
}

function applyOrderFromIds(ids) {
  commitSettings({ fallbackOrder: normalizeFallbackOrder(ids) });
  refreshDerived({ rebuildDefault: false });
}

function setKeyStatus(id, ok, text) {
  state.keyStatus[id] = { ok, text };
  const el = els.keys.querySelector(`[data-nv-key-status="${id}"]`);
  if (el) {
    el.textContent = text;
    el.classList.toggle('is-ok', ok === true);
    el.classList.toggle('is-err', ok === false);
  }
}

function saveKeyCard(id) {
  const provider = getProvider(id);
  if (!provider) return;
  const draft = String(state.keyDrafts[id] || '').trim();
  if (provider.generic) {
    const baseUrl = String(state.keyDrafts.genericBase !== undefined ? state.keyDrafts.genericBase : state.settings.generic.baseUrl).trim();
    const model = String(state.keyDrafts.genericModel !== undefined ? state.keyDrafts.genericModel : state.settings.generic.model).trim();
    if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) { setKeyStatus(id, false, 'The base URL must start with https:// (or http:// for a local server).'); return; }
    if (!model) { setKeyStatus(id, false, 'Enter the model name your endpoint uses.'); return; }
    if (draft) {
      const result = setKey(window.localStorage, id, draft);
      if (!result.ok) { setKeyStatus(id, false, result.error); return; }
      state.keys = loadKeys(window.localStorage);
    }
    commitSettings({ generic: { baseUrl, model } });
    delete state.keyDrafts[id];
    delete state.keyDrafts.genericBase;
    delete state.keyDrafts.genericModel;
    state.keyStatus[id] = { ok: true, text: draft ? 'Saved in this browser. Press Test to check it.' : 'Endpoint saved in this browser.' };
    refreshDerived();
    renderMessages();
    announceSettings('OpenAI-compatible settings saved on this device.');
    return;
  }
  const select = els.keys.querySelector(`select[data-nv-model="${id}"]`);
  const model = select ? select.value : modelFor(provider, state.settings);
  const hasStored = Boolean(state.keys[id]);
  if (!draft && !hasStored) { setKeyStatus(id, false, `Paste a ${provider.label} key first.`); return; }
  if (draft) {
    const result = setKey(window.localStorage, id, draft);
    if (!result.ok) { setKeyStatus(id, false, result.error); return; }
    state.keys = loadKeys(window.localStorage);
    delete state.keyDrafts[id];
  }
  commitSettings({ models: { [id]: model } });
  state.keyStatus[id] = { ok: true, text: draft ? 'Saved in this browser. Press Test to check it.' : 'Model saved in this browser.' };
  refreshDerived();
  announceSettings(`${provider.label} saved on this device.`);
}

async function testKeyCard(id, button) {
  const provider = getProvider(id);
  if (!provider) return;
  if (button.disabled) return;
  const draft = String(state.keyDrafts[id] || '').trim();
  const key = draft || state.keys[id] || '';
  const generic = Boolean(provider.generic);
  const baseUrl = generic ? String(state.keyDrafts.genericBase !== undefined ? state.keyDrafts.genericBase : state.settings.generic.baseUrl).trim() : '';
  const model = generic ? String(state.keyDrafts.genericModel !== undefined ? state.keyDrafts.genericModel : state.settings.generic.model).trim() : modelFor(provider, state.settings);
  if (!generic && !key) { setKeyStatus(id, false, `Paste a ${provider.label} key first.`); return; }
  if (generic && (!baseUrl || !model)) { setKeyStatus(id, false, 'Enter the base URL and model name first.'); return; }
  setKeyStatus(id, null, 'Testing…');
  const original = button.textContent;
  button.disabled = true;
  button.textContent = 'Testing…';
  try {
    const result = await testProviderKey({ providerId: id, key, model, baseUrl });
    if (result.ok) setKeyStatus(id, true, `Works — the model replied: ${result.reply || 'OK'}.`);
    else setKeyStatus(id, false, `${result.error}${result.hint ? ` ${result.hint}` : ''}`);
  } catch (error) {
    setKeyStatus(id, false, 'The test could not run. Check your connection and try again.');
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = original;
    }
  }
}

function removeKeyCard(id) {
  const provider = getProvider(id);
  if (!provider) return;
  removeKey(window.localStorage, id);
  state.keys = loadKeys(window.localStorage);
  if (provider.generic) {
    commitSettings({ generic: { baseUrl: '', model: '' } });
    delete state.keyDrafts.genericBase;
    delete state.keyDrafts.genericModel;
  }
  delete state.keyDrafts[id];
  state.keyStatus[id] = { ok: null, text: 'Removed from this browser.' };
  refreshDerived();
  renderMessages();
  announceSettings(`${provider.label} removed from this browser.`);
}

function toggleKeyVisibility(button) {
  const id = button.dataset.nvToggleKey;
  const card = button.closest('[data-key-card]');
  const input = card ? card.querySelector(`[data-nv-key-input="${id}"]`) : null;
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  button.textContent = show ? 'Hide' : 'Show';
  button.setAttribute('aria-label', show ? 'Hide key' : 'Show key');
}

let clearConfirmTimer = null;
function handleClearChats(button) {
  if (!button.dataset.armed) {
    button.dataset.armed = '1';
    button.classList.add('is-danger');
    button.textContent = 'Click again to clear all chats';
    clearTimeout(clearConfirmTimer);
    clearConfirmTimer = setTimeout(() => {
      delete button.dataset.armed;
      button.classList.remove('is-danger');
      button.textContent = 'Clear saved chats';
    }, 4500);
    return;
  }
  clearTimeout(clearConfirmTimer);
  delete button.dataset.armed;
  button.classList.remove('is-danger');
  button.textContent = 'Clear saved chats';
  state.chats = clearChats(window.localStorage);
  if (!isPersisting()) state.liveChat = emptyChat();
  renderHistory();
  renderMessages();
  announceSettings('All saved chats cleared from this device.');
  announceChat('Chats cleared.');
}

function downloadFile(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportSaved(kind) {
  const saved = state.chats.chats.filter((chat) => chat.messages.length);
  if (!saved.length) {
    announceSettings('No saved chats to export yet.', true);
    return;
  }
  const stamp = new Date().toISOString().slice(0, 10);
  if (kind === 'md') {
    downloadFile(`nerdvark-chats-${stamp}.md`, exportChatsMarkdown(state.chats), 'text/markdown;charset=utf-8');
    announceSettings(`Exported ${saved.length} saved chat${saved.length === 1 ? '' : 's'} as Markdown.`);
  } else {
    downloadFile(`nerdvark-chats-${stamp}.json`, exportChatsJson(state.chats), 'application/json;charset=utf-8');
    announceSettings(`Exported ${saved.length} saved chat${saved.length === 1 ? '' : 's'} as JSON.`);
  }
}

// ---------- Event binding: chat ----------

function bindChat() {
  els.launcher.addEventListener('click', () => openChat({ trigger: els.launcher }));
  els.closeBtn.addEventListener('click', closeChat);
  els.chatsBtn.addEventListener('click', () => toggleHistory());
  els.newBtn.addEventListener('click', () => newChat());
  els.settingsOpenBtn.addEventListener('click', () => openSettings('appearance', els.settingsOpenBtn));

  els.form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.busy) stopGeneration();
    else sendQuestion(els.input.value);
  });

  els.input.addEventListener('input', autosizeInput);
  els.input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    if (event.shiftKey) return;
    const modifier = event.ctrlKey || event.metaKey;
    const wantsSend = state.settings.sendKey === 'ctrl-enter' ? modifier : !(modifier || event.altKey);
    if (!wantsSend) return;
    event.preventDefault();
    if (state.busy) stopGeneration();
    else sendQuestion(els.input.value);
  });

  els.suggest.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-nv-suggest]');
    if (!chip) return;
    sendQuestion(chip.dataset.nvSuggest || '');
  });

  els.messages.addEventListener('click', (event) => {
    const keyButton = event.target.closest('[data-nv-open-keys]');
    if (keyButton) {
      openSettings('keys', keyButton);
      return;
    }
    const link = event.target.closest('a');
    if (link && link.getAttribute('href') === '/answers/') closeChat();
  });

  els.history.addEventListener('click', (event) => {
    const load = event.target.closest('[data-nv-load-chat]');
    if (load) { loadChat(load.dataset.nvLoadChat); return; }
    const del = event.target.closest('[data-nv-delete-chat]');
    if (del) { deleteChat(del.dataset.nvDeleteChat); return; }
    if (event.target.closest('[data-nv-history-new]')) newChat();
  });
}

// ---------- Event binding: settings ----------

function onSettingsClick(event) {
  if (event.target.closest('[data-nv-settings-close]')) { closeSettings(); return; }
  const move = event.target.closest('button[data-nv-move]');
  if (move) { moveProvider(move.dataset.id, move.dataset.nvMove, move); return; }
  const save = event.target.closest('[data-nv-save-key]');
  if (save) { saveKeyCard(save.dataset.nvSaveKey); return; }
  const test = event.target.closest('[data-nv-test-key]');
  if (test) { testKeyCard(test.dataset.nvTestKey, test); return; }
  const remove = event.target.closest('[data-nv-remove-key]');
  if (remove) { removeKeyCard(remove.dataset.nvRemoveKey); return; }
  const toggle = event.target.closest('[data-nv-toggle-key]');
  if (toggle) { toggleKeyVisibility(toggle); return; }
  const clear = event.target.closest('[data-nv-clear-chats]');
  if (clear) { handleClearChats(clear); return; }
  if (event.target.closest('[data-nv-export-md]')) { exportSaved('md'); return; }
  if (event.target.closest('[data-nv-export-json]')) { exportSaved('json'); return; }
  if (event.target.closest('[data-nv-clear-cache]')) {
    state.lookupCache.clear();
    announceSettings('Web lookup cache cleared.');
  }
}

function onSettingsInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.matches('[data-nv-custom]')) {
    const value = target.value;
    commitSettings({ customInstructions: value });
    els.customCount.textContent = `${Math.min(value.length, MAX_CUSTOM_INSTRUCTIONS)} / ${MAX_CUSTOM_INSTRUCTIONS}`;
    return;
  }
  if (target.matches('[data-nv-profile-name]')) {
    state.profile = saveProfile(window.localStorage, { name: target.value, color: state.profile.color });
    updateAvatarPreview();
    return;
  }
  if (target.matches('[data-nv-key-input]')) {
    state.keyDrafts[target.dataset.nvKeyInput] = target.value;
    return;
  }
  if (target.matches('[data-nv-generic-base]')) {
    state.keyDrafts.genericBase = target.value;
    return;
  }
  if (target.matches('[data-nv-generic-model]')) {
    state.keyDrafts.genericModel = target.value;
  }
}

function onSettingsChange(event) {
  const t = event.target;
  if (!(t instanceof HTMLElement)) return;

  if (t.name === 'nv-theme' || t.name === 'nv-accent' || t.name === 'nv-size') {
    const key = t.name === 'nv-theme' ? 'theme' : t.name === 'nv-accent' ? 'accent' : 'textSize';
    commitSettings({ [key]: t.value });
    applyAppearance();
    return;
  }
  if (t.name === 'nv-profile-color') {
    state.profile = saveProfile(window.localStorage, { name: state.profile.name, color: t.value });
    updateAvatarPreview();
    return;
  }
  if (t.matches('[data-nv-reduce-motion]')) {
    commitSettings({ reduceMotion: t.checked });
    applyAppearance();
    return;
  }
  if (t.matches('[data-nv-default-provider]')) {
    commitSettings({ defaultProvider: t.value });
    updateChainUi();
    renderOrderLists();
    return;
  }
  if (t.matches('[data-nv-send-key]')) {
    commitSettings({ sendKey: t.value });
    updateChainUi();
    return;
  }
  if (t.matches('[data-nv-voice]')) {
    commitSettings({ voice: t.value });
    return;
  }
  if (t.matches('[data-nv-show-model]')) {
    commitSettings({ showModel: t.checked });
    renderMessages();
    return;
  }
  if (t.matches('[data-nv-show-cost]')) {
    commitSettings({ showCost: t.checked });
    renderMessages();
    return;
  }
  if (t.matches('[data-nv-auto-scroll]')) {
    commitSettings({ autoScroll: t.checked });
    return;
  }
  if (t.matches('[data-nv-keep-chats]')) {
    const wasPersisting = isPersisting();
    commitSettings({ keepChats: t.checked });
    if (wasPersisting && !isPersisting()) state.liveChat = emptyChat();
    if (!wasPersisting && isPersisting()) state.liveChat = emptyChat();
    renderMessages();
    updateChainUi();
    renderHistory();
    announceSettings(t.checked ? 'Saved chats stay on this device again.' : 'Chats are not saved now. New chats last until you close the page.');
    return;
  }
  if (t.matches('[data-nv-temp-chat]')) {
    commitSettings({ temporaryChat: t.checked });
    if (t.checked) {
      state.liveChat = emptyChat();
      state.historyOpen = false;
      els.chatsBtn.setAttribute('aria-expanded', 'false');
    } else if (state.settings.keepChats) {
      state.liveChat = emptyChat();
    }
    renderMessages();
    updateChainUi();
    renderHistory();
    announceSettings(t.checked ? 'Temporary chat on. Nothing will be saved.' : 'Temporary chat off. Chats save on this device again.');
    return;
  }
  if (t.matches('select[data-nv-model]')) {
    const id = t.dataset.nvModel;
    commitSettings({ models: { [id]: t.value } });
    updateChainUi();
    refreshDefaultSelect();
    return;
  }
}

function bindOrderContainer(list) {
  if (!list) return;
  let dragId = null;
  list.addEventListener('dragover', (event) => {
    if (!dragId) return;
    const over = event.target.closest('li[data-id]');
    if (!over) return;
    event.preventDefault();
    if (over.dataset.id === dragId) return;
    const dragging = [...list.querySelectorAll('li[data-id]')].find((li) => li.dataset.id === dragId);
    if (!dragging) return;
    const rect = over.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    list.insertBefore(dragging, after ? over.nextSibling : over);
  });
  list.addEventListener('drop', (event) => { if (dragId) event.preventDefault(); });
  list.addEventListener('dragstart', (event) => {
    const li = event.target.closest('li[data-id]');
    if (!li) return;
    dragId = li.dataset.id;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', dragId); } catch { /* ignore */ }
    }
    li.classList.add('is-dragging');
  });
  list.addEventListener('dragend', () => {
    if (!dragId) return;
    dragId = null;
    const ids = [...list.querySelectorAll('li[data-id]')].map((li) => li.dataset.id);
    applyOrderFromIds(ids);
    announceSettings('Fallback order saved.');
  });
}

function bindKeyCardDrag() {
  let dragId = null;
  els.keys.addEventListener('pointerdown', (event) => {
    const grip = event.target.closest('[data-nv-card-grip]');
    if (!grip) return;
    const card = grip.closest('[data-key-card]');
    if (card) card.draggable = true;
  });
  const release = () => els.keys.querySelectorAll('[data-key-card]').forEach((card) => { card.draggable = false; });
  els.keys.addEventListener('pointerup', release);
  els.keys.addEventListener('pointercancel', release);
  els.keys.addEventListener('dragstart', (event) => {
    const card = event.target.closest('[data-key-card]');
    if (!card || !card.draggable) {
      if (!card || !card.draggable) event.preventDefault();
      return;
    }
    dragId = card.dataset.keyCard;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', dragId); } catch { /* ignore */ }
    }
    card.classList.add('is-dragging');
  });
  els.keys.addEventListener('dragover', (event) => {
    if (!dragId) return;
    const over = event.target.closest('[data-key-card]');
    if (!over) return;
    event.preventDefault();
    if (over.dataset.keyCard === dragId) return;
    const dragging = [...els.keys.querySelectorAll('[data-key-card]')].find((card) => card.dataset.keyCard === dragId);
    if (!dragging) return;
    const rect = over.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    els.keys.insertBefore(dragging, after ? over.nextSibling : over);
  });
  els.keys.addEventListener('drop', (event) => { if (dragId) event.preventDefault(); });
  els.keys.addEventListener('dragend', () => {
    if (!dragId) return;
    dragId = null;
    const ids = [...els.keys.querySelectorAll('[data-key-card]')].map((card) => card.dataset.keyCard);
    applyOrderFromIds(ids);
    announceSettings('Fallback order saved.');
  });
}

function bindSettings() {
  els.settingsLayer.addEventListener('click', onSettingsClick);
  els.settingsBody.addEventListener('input', onSettingsInput);
  els.settingsBody.addEventListener('change', onSettingsChange);
  bindOrderContainer(els.orderChat);
  bindOrderContainer(els.orderKeys);
  bindKeyCardDrag();
  els.settingsLayer.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusables = [...els.settings.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary')]
      .filter((el) => el.getClientRects().length > 0);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === els.settings || !els.settings.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });
}

function bindGlobalKeys() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (state.settingsOpen) { event.preventDefault(); closeSettings(); return; }
      if (state.panelOpen && state.historyOpen) { event.preventDefault(); toggleHistory(false); return; }
      if (state.panelOpen) { event.preventDefault(); closeChat(); return; }
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !(event.getModifierState && event.getModifierState('AltGraph'))) {
      const key = (event.key || '').toLowerCase();
      if (key === 's' || event.code === 'KeyS') {
        event.preventDefault();
        toggleSettings();
      } else if (key === 'n' || event.code === 'KeyN') {
        event.preventDefault();
        newChat();
      }
    }
  });
}

// ---------- Init ----------

function init() {
  state.lookupCache = createLookupCache(window.localStorage);
  mountUi();
  setupPage();
  bindChat();
  bindSettings();
  bindGlobalKeys();
  applyAppearance();
  syncSettingsFromState();
  updateComposer();
  renderMessages();

  let wasOpen = false;
  try { wasOpen = sessionStorage.getItem(PANEL_KEY) === '1'; } catch { /* ignore */ }
  if (wasOpen) openChat({ focus: false });
  handleAskParam();
}

init();
