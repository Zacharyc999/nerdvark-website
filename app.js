(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
  const isVisible = (element) => Boolean(
    element &&
    element.isConnected &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== 'hidden'
  );

  /* ---------- Header and mobile menu ---------- */
  const header = $('.site-header');
  const navToggle = $('.nav-toggle');

  const setMenu = (open) => {
    if (!header || !navToggle) return;
    header.classList.toggle('nav-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };

  if (header && navToggle) {
    navToggle.addEventListener('click', () => setMenu(!header.classList.contains('nav-open')));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && header.classList.contains('nav-open')) {
        setMenu(false);
        navToggle.focus();
      }
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 900) setMenu(false);
    });
  }
  $$('.nav-menu a').forEach((link) => link.addEventListener('click', () => setMenu(false)));

  if (header) {
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------- FAQ: one answer open at a time ---------- */
  const faqItems = $$('.faq-item');
  faqItems.forEach((item) => {
    item.addEventListener('toggle', () => {
      if (!item.open) return;
      faqItems.forEach((other) => {
        if (other !== item) other.open = false;
      });
    });
  });

  /* ---------- Reveal on scroll ---------- */
  const revealItems = $$('[data-reveal]');
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -5% 0px' });
    revealItems.forEach((item) => observer.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add('is-visible'));
  }

  /* ---------- Footer year ---------- */
  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());

  /* ---------- Live chat: one shared UI for every page ---------- */
  const CHAT_UI = `
  <button class="chat-launcher" type="button" data-chat-open>
    <span class="chat-launcher-face" aria-hidden="true">
      <svg class="face chat-launcher-svg" viewBox="0 0 64 64"><use href="#i-face"></use></svg>
    </span>
    <span class="chat-launcher-copy">
      <span class="chat-launcher-kicker">Got a question?</span>
      <span class="chat-launcher-label">Ask Nerdvark</span>
    </span>
    <span class="chat-launcher-spark" aria-hidden="true"><svg class="icon"><use href="#i-star"></use></svg></span>
  </button>

  <dialog class="chat-dialog" id="chat-dialog" aria-labelledby="chat-title">
    <div class="chat-shell">
      <header class="chat-head">
        <div class="chat-head-who">
          <span class="chat-face-wrap" aria-hidden="true">
            <svg class="face chat-head-face" viewBox="0 0 64 64"><use href="#i-face"></use></svg>
            <span class="chat-face-dot"></span>
          </span>
          <div class="chat-head-text">
            <p class="chat-kicker">
              <span>Nerdvark</span>
              <span class="chat-kicker-sep" aria-hidden="true">/</span>
              <span class="chat-state" id="chat-state"><span id="chat-state-text">Checking…</span></span>
            </p>
            <h2 class="chat-title" id="chat-title">Ask me <span class="serif">anything.</span></h2>
          </div>
        </div>
        <div class="chat-head-actions">
          <button class="chat-icon-btn" id="chat-keys-toggle" type="button" aria-label="Settings and keys" title="Settings / Keys" aria-expanded="false" aria-controls="chat-keys">
            <svg class="icon" aria-hidden="true"><use href="#i-key"></use></svg>
          </button>
          <button class="chat-icon-btn" id="new-chat" type="button" aria-label="Start a new chat" title="New chat">
            <svg class="icon" aria-hidden="true"><use href="#i-replay"></use></svg>
          </button>
          <button class="chat-icon-btn chat-close" id="chat-close" type="button" aria-label="Close chat" title="Close">
            <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
          </button>
        </div>
      </header>

      <section class="chat-keys" id="chat-keys" aria-labelledby="chat-keys-title" hidden>
        <div class="chat-keys-head">
          <h3 id="chat-keys-title">Settings / Keys</h3>
          <button class="chat-keys-done" id="chat-keys-done" type="button">Done</button>
        </div>
        <p class="chat-keys-intro">Use your own AI keys, or the keys this site already has ready. Add Gemini, Groq, OpenRouter, Anthropic or OpenAI to chat, and Exa, Tavily or Serper for web search. Your keys stay in this browser only and go with each question to make that one answer. The server does not save or log them.</p>
        <p class="chat-server-keys" id="chat-server-keys" role="status" hidden></p>
        <div class="chat-guide" id="chat-guide">
          <p class="chat-guide-title">New here? Set up in 3 steps.</p>
          <ol class="chat-guide-steps">
            <li><strong>Pick one provider.</strong> Choose one below. A key from any answer provider turns chat on; more keys add fallbacks.</li>
            <li><strong>Get a key.</strong> Open the provider page, create a key and copy it.</li>
            <li><strong>Test, then save.</strong> Paste it in the matching field, press <strong>Test</strong>, then <strong>Save keys</strong>.</li>
          </ol>
          <div class="chat-guide-pick" role="group" aria-label="Choose a provider to start">
            <button type="button" class="chat-guide-btn" data-guide-provider="gemini" aria-pressed="true">Gemini</button>
            <button type="button" class="chat-guide-btn" data-guide-provider="groq" aria-pressed="false">Groq</button>
            <button type="button" class="chat-guide-btn" data-guide-provider="openrouter" aria-pressed="false">OpenRouter</button>
            <button type="button" class="chat-guide-btn" data-guide-provider="anthropic" aria-pressed="false">Anthropic</button>
            <button type="button" class="chat-guide-btn" data-guide-provider="openai" aria-pressed="false">OpenAI</button>
          </div>
          <p class="chat-guide-tip" id="chat-guide-tip"></p>
          <a class="chat-key-get chat-guide-link" id="chat-guide-link" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer">Get a free Gemini key</a>
          <details class="chat-guide-tiers">
            <summary>Compare free plans</summary>
            <table>
              <thead><tr><th>Provider</th><th>Free plan</th><th>Use for</th></tr></thead>
              <tbody>
                <tr><td>Gemini</td><td>Free tier for several models; limits vary by model</td><td>Answers and web search</td></tr>
                <tr><td>Groq</td><td>Free plan with daily limits per model</td><td>Fast answers and search</td></tr>
                <tr><td>OpenRouter</td><td>Models with a <code>:free</code> suffix: 50 requests a day, 1,000 after a $10 top-up</td><td>Answers, many models</td></tr>
                <tr><td>Anthropic</td><td>No free tier; pay as you go</td><td>Answers and web search</td></tr>
                <tr><td>OpenAI</td><td>No published free tier; pay as you go</td><td>Answers and web search</td></tr>
                <tr><td>Exa</td><td>$10 credits a month (about 2,500 Lite searches)</td><td>Web search</td></tr>
                <tr><td>Tavily</td><td>1,000 credits a month</td><td>Web search</td></tr>
                <tr><td>Serper</td><td>2,500 queries at signup</td><td>Web search</td></tr>
              </tbody>
            </table>
            <p class="chat-guide-footnote">Plans checked December 2026. Limits can change. A search key only adds web results; it does not turn chat on by itself.</p>
          </details>
        </div>
        <form id="chat-keys-form" novalidate>
          <div class="chat-key-field">
            <label for="key-gemini">Gemini key</label>
            <div class="chat-key-row">
              <input id="key-gemini" data-key-input="gemini" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your Gemini key (starts with AIza or AQ.)">
              <button class="chat-key-test" type="button" data-test-key="gemini">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="gemini">Remove key</button>
            </div>
          </div>
          <div class="chat-key-field">
            <label for="key-groq">Groq key (fallback)</label>
            <div class="chat-key-row">
              <input id="key-groq" data-key-input="groq" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your Groq key (starts with gsk_)">
              <button class="chat-key-test" type="button" data-test-key="groq">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="groq">Remove key</button>
            </div>
          </div>
          <div class="chat-key-field">
            <label for="key-openrouter">OpenRouter key</label>
            <div class="chat-key-row">
              <input id="key-openrouter" data-key-input="openrouter" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your OpenRouter key (starts with sk-or-v1-)">
              <button class="chat-key-test" type="button" data-test-key="openrouter">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="openrouter">Remove key</button>
            </div>
          </div>
          <div class="chat-key-field">
            <label for="key-anthropic">Anthropic key</label>
            <div class="chat-key-row">
              <input id="key-anthropic" data-key-input="anthropic" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your Anthropic key (starts with sk-ant-api)">
              <button class="chat-key-test" type="button" data-test-key="anthropic">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="anthropic">Remove key</button>
            </div>
          </div>
          <div class="chat-key-field">
            <label for="key-openai">OpenAI key</label>
            <div class="chat-key-row">
              <input id="key-openai" data-key-input="openai" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your OpenAI key (starts with sk-)">
              <button class="chat-key-test" type="button" data-test-key="openai">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="openai">Remove key</button>
            </div>
          </div>
          <div class="chat-key-field">
            <label for="key-exa">Exa key (optional)</label>
            <div class="chat-key-row">
              <input id="key-exa" data-key-input="exa" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your Exa key (optional)">
              <button class="chat-key-test" type="button" data-test-key="exa">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="exa">Remove key</button>
            </div>
          </div>
          <div class="chat-key-field">
            <label for="key-tavily">Tavily key (web search)</label>
            <div class="chat-key-row">
              <input id="key-tavily" data-key-input="tavily" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your Tavily key (starts with tvly-)">
              <button class="chat-key-test" type="button" data-test-key="tavily">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="tavily">Remove key</button>
            </div>
          </div>
          <div class="chat-key-field">
            <label for="key-serper">Serper key (web search)</label>
            <div class="chat-key-row">
              <input id="key-serper" data-key-input="serper" type="password" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Paste your Serper key (40 letters or numbers)">
              <button class="chat-key-test" type="button" data-test-key="serper">Test</button>
              <button class="chat-key-remove" type="button" data-remove-key="serper">Remove key</button>
            </div>
          </div>
          <details class="chat-models" id="chat-models">
            <summary>Model choices (optional)</summary>
            <p class="chat-models-hint">Leave a field blank to use the provider default. Model names can use letters, numbers, dots, dashes, underscores, slashes and colons. Press Test with a key to check a model.</p>
            <div class="chat-key-field">
              <label for="model-gemini">Gemini model</label>
              <input id="model-gemini" data-model-input="gemini" type="text" autocomplete="off" spellcheck="false" maxlength="100" placeholder="Default: gemini-3.5-flash-lite">
            </div>
            <div class="chat-key-field">
              <label for="model-groq">Groq model</label>
              <input id="model-groq" data-model-input="groq" type="text" autocomplete="off" spellcheck="false" maxlength="100" placeholder="Default: openai/gpt-oss-20b">
            </div>
            <div class="chat-key-field">
              <label for="model-openrouter">OpenRouter model</label>
              <input id="model-openrouter" data-model-input="openrouter" type="text" autocomplete="off" spellcheck="false" maxlength="100" placeholder="Default: openrouter/auto">
            </div>
            <div class="chat-key-field">
              <label for="model-anthropic">Anthropic model</label>
              <input id="model-anthropic" data-model-input="anthropic" type="text" autocomplete="off" spellcheck="false" maxlength="100" placeholder="Default: claude-sonnet-5-5">
            </div>
            <div class="chat-key-field">
              <label for="model-openai">OpenAI model</label>
              <input id="model-openai" data-model-input="openai" type="text" autocomplete="off" spellcheck="false" maxlength="100" placeholder="Default: gpt-6.1-terra">
            </div>
          </details>
          <p class="chat-key-message" id="chat-key-message" role="status" hidden></p>
          <div class="chat-keys-actions">
            <button class="btn btn-primary chat-keys-save" type="submit">Save keys</button>
            <a class="chat-key-get" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer">Get a free Gemini key</a>
            <a class="chat-key-get" href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">Get a Groq key</a>
            <a class="chat-key-get" href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">Get an OpenRouter key</a>
            <a class="chat-key-get" href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noopener noreferrer">Get an Anthropic key</a>
            <a class="chat-key-get" href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">Get an OpenAI key</a>
            <a class="chat-key-get" href="https://dashboard.exa.ai" target="_blank" rel="noopener noreferrer">Get an Exa key</a>
            <a class="chat-key-get" href="https://app.tavily.com" target="_blank" rel="noopener noreferrer">Get a Tavily key</a>
            <a class="chat-key-get" href="https://serper.dev" target="_blank" rel="noopener noreferrer">Get a Serper key</a>
          </div>
          <p class="chat-keys-note" id="chat-keys-note">Saved on this device only. Keys are never stored on the server. Testing a key makes one small request to that provider.</p>
        </form>
      </section>

      <div class="chat-body">
        <div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-relevant="additions text" aria-label="Chat with Nerdvark" tabindex="0"></div>
        <div class="chat-compose">
          <div class="chat-starters" id="chat-starters" role="group" aria-label="Suggested questions">
            <button class="chat-chip" type="button" data-prompt="What is Nerdvark?">What is Nerdvark?</button>
            <button class="chat-chip" type="button" data-prompt="What can you help me with?">What can you do?</button>
            <button class="chat-chip" type="button" data-prompt="What’s new in AI this week? Give me three updates with sources.">What’s new in AI this week?</button>
            <button class="chat-chip" type="button" data-prompt="How do you research an answer and check your sources?">How do you research?</button>
          </div>
          <div class="chat-setup" id="chat-setup" hidden>
            <p><strong>Add your own AI key to chat.</strong> Paste a Gemini, Groq, OpenRouter, Anthropic or OpenAI key under Keys. Add Exa, Tavily or Serper if you want web search. Keys stay in this browser only.</p>
            <div class="chat-setup-actions">
              <button class="chat-setup-btn" id="chat-setup-keys" type="button">Open Keys</button>
              <a class="chat-key-get" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer">Get a free Gemini key</a>
            </div>
          </div>
          <p class="chat-note" id="chat-note" role="alert" hidden></p>
          <form class="chat-form" id="chat-form" novalidate>
            <label class="sr-only" for="chat-input">Ask Nerdvark a question</label>
            <textarea class="chat-input" id="chat-input" name="message" rows="1" maxlength="1500" placeholder="Ask anything…" autocomplete="off" enterkeyhint="send" aria-describedby="chat-footnote"></textarea>
            <button class="btn btn-primary chat-send" id="chat-send" type="submit">
              <span id="chat-send-label">Dig in</span>
              <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg>
            </button>
          </form>
          <p class="chat-footnote" id="chat-footnote">Live AI answers can be wrong. Check important facts and sources. Chats are not saved.</p>
        </div>
      </div>
    </div>
  </dialog>`;

  document.body.insertAdjacentHTML('beforeend', CHAT_UI);

  const chatEls = {
    dialog: $('#chat-dialog'),
    form: $('#chat-form'),
    input: $('#chat-input'),
    send: $('#chat-send'),
    sendLabel: $('#chat-send-label'),
    log: $('#chat-log'),
    note: $('#chat-note'),
    newChat: $('#new-chat'),
    close: $('#chat-close'),
    starters: $('#chat-starters'),
    state: $('#chat-state'),
    stateText: $('#chat-state-text'),
    launcher: $('.chat-launcher'),
    suggestions: $$('#chat-starters .chat-chip'),
    triggers: $$('[data-chat-open]'),
    keysToggle: $('#chat-keys-toggle'),
    keysPanel: $('#chat-keys'),
    keysForm: $('#chat-keys-form'),
    keysDone: $('#chat-keys-done'),
    keyInputs: $$('[data-key-input]'),
    keyRemoves: $$('[data-remove-key]'),
    keyTests: $$('[data-test-key]'),
    modelInputs: $$('[data-model-input]'),
    serverKeys: $('#chat-server-keys'),
    guideButtons: $$('[data-guide-provider]'),
    guideTip: $('#chat-guide-tip'),
    guideLink: $('#chat-guide-link'),
    keyMessage: $('#chat-key-message'),
    setup: $('#chat-setup'),
    setupKeys: $('#chat-setup-keys')
  };

  chatEls.triggers.forEach((trigger) => {
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'chat-dialog');
  });

  const GREETING = 'Hi, I’m Nerdvark. Ask me anything — a quick fact, a stubborn bug, a messy plan. I’ll search the web when it helps, show my sources and tell you what I can’t check.';
  const ERROR_MESSAGE = 'Nerdvark could not answer just now. Please try again in a moment.';
  const HEALTH_NOTE = 'Chat is not available right now. Please try again soon.';
  const KEY_STORE = 'nerdvark.chat.keys';
  const MODEL_STORE = 'nerdvark.chat.models';
  const SAVED_PLACEHOLDER = 'Saved on this device only — paste a new key to replace';
  const KEY_RULES = {
    gemini: { label: 'Gemini', pattern: /^(?:AIza[0-9A-Za-z_-]{20,120}|AQ\.[0-9A-Za-z_.~-]{20,120})$/, hint: 'It should start with AIza or AQ.', empty: 'Paste your Gemini key (starts with AIza or AQ.)', saved: SAVED_PLACEHOLDER },
    groq: { label: 'Groq', pattern: /^gsk_[0-9A-Za-z]{20,200}$/, hint: 'It should start with gsk_.', empty: 'Paste your Groq key (starts with gsk_)', saved: SAVED_PLACEHOLDER },
    openrouter: { label: 'OpenRouter', pattern: /^sk-or-v1-[0-9a-f]{64}$/, hint: 'It should start with sk-or-v1- and have 64 lowercase letters or numbers after it.', empty: 'Paste your OpenRouter key (starts with sk-or-v1-)', saved: SAVED_PLACEHOLDER },
    anthropic: { label: 'Anthropic', pattern: /^sk-ant-api[0-9]{2}-[0-9A-Za-z_-]{20,200}$/, hint: 'It should start with sk-ant-api (not an admin key).', empty: 'Paste your Anthropic key (starts with sk-ant-api)', saved: SAVED_PLACEHOLDER },
    openai: { label: 'OpenAI', pattern: /^sk-(?!admin-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,200}$/, hint: 'It should start with sk- (not an admin key).', empty: 'Paste your OpenAI key (starts with sk-)', saved: SAVED_PLACEHOLDER },
    exa: { label: 'Exa', pattern: /^[0-9A-Za-z_-]{16,200}$/, hint: 'Check the key and try again.', empty: 'Paste your Exa key (optional)', saved: SAVED_PLACEHOLDER },
    tavily: { label: 'Tavily', pattern: /^tvly-[0-9A-Za-z_-]{16,200}$/, hint: 'It should start with tvly-.', empty: 'Paste your Tavily key (starts with tvly-)', saved: SAVED_PLACEHOLDER },
    serper: { label: 'Serper', pattern: /^[0-9a-fA-F]{40}$/, hint: 'It should be 40 letters or numbers (hex).', empty: 'Paste your Serper key (40 letters or numbers)', saved: SAVED_PLACEHOLDER }
  };
  const KEY_NAMES = Object.keys(KEY_RULES);
  const LLM_KEY_NAMES = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai'];
  const SERVER_LLM_KEY_NAMES = [...LLM_KEY_NAMES, 'freebuff'];
  const MODEL_KEY_NAMES = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai'];
  const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
  const PROVIDER_LABELS = { gemini: 'Gemini', groq: 'Groq', openrouter: 'OpenRouter', anthropic: 'Anthropic', openai: 'OpenAI', freebuff: 'Freebuff API', exa: 'Exa', tavily: 'Tavily', serper: 'Serper' };
  const GUIDE_PROVIDERS = {
    gemini: { url: 'https://aistudio.google.com/app/apikey', link: 'Get a free Gemini key', tip: 'Gemini has a free tier for several models. Use it for answers and web search.' },
    groq: { url: 'https://console.groq.com/keys', link: 'Get a Groq key', tip: 'Groq has a free plan with daily limits. It makes fast answers and fallbacks.' },
    openrouter: { url: 'https://openrouter.ai/keys', link: 'Get an OpenRouter key', tip: 'OpenRouter gives one key for many models, with some free models.' },
    anthropic: { url: 'https://platform.claude.com/keys/api-keys', link: 'Get an Anthropic key', tip: 'Anthropic is pay as you go. Create an API key, not an admin key.' },
    openai: { url: 'https://platform.openai.com/api-keys', link: 'Get an OpenAI key', tip: 'OpenAI is pay as you go. Create a project key that can use the Responses API.' }
  };
  const MAX_HISTORY = 10;
  const MAX_HISTORY_CHARS = 15000;
  const MAX_INPUT_HEIGHT = 120;
  const MAX_SOURCES = 10;
  const MAX_SUGGESTION_CHARS = 50000;

  const chat = {
    messages: [],
    busy: false,
    ready: false,
    serviceOk: false,
    serverKeys: []
  };
  let lastTrigger = null;

  const loadStoredKeys = () => {
    const keys = {};
    try {
      const parsed = JSON.parse(window.localStorage.getItem(KEY_STORE) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const name of KEY_NAMES) {
          const value = typeof parsed[name] === 'string' ? parsed[name].trim() : '';
          if (value && KEY_RULES[name].pattern.test(value)) keys[name] = value;
        }
      }
    } catch {
      return {};
    }
    return keys;
  };

  const storeKeys = (keys) => {
    try {
      if (Object.keys(keys).length) window.localStorage.setItem(KEY_STORE, JSON.stringify(keys));
      else window.localStorage.removeItem(KEY_STORE);
      return true;
    } catch {
      return false;
    }
  };

  const loadStoredModels = () => {
    const models = {};
    try {
      const parsed = JSON.parse(window.localStorage.getItem(MODEL_STORE) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const name of MODEL_KEY_NAMES) {
          const value = typeof parsed[name] === 'string' ? parsed[name].trim() : '';
          if (value && MODEL_NAME_PATTERN.test(value)) models[name] = value;
        }
      }
    } catch {
      return {};
    }
    return models;
  };

  const storeModels = (models) => {
    try {
      if (Object.keys(models).length) window.localStorage.setItem(MODEL_STORE, JSON.stringify(models));
      else window.localStorage.removeItem(MODEL_STORE);
      return true;
    } catch {
      return false;
    }
  };

  let storedKeys = loadStoredKeys();
  let storedModels = loadStoredModels();
  const hasServerLlmKey = () => chat.serverKeys.some((name) => SERVER_LLM_KEY_NAMES.includes(name));
  const hasAnyKey = () => LLM_KEY_NAMES.some((name) => Boolean(storedKeys[name])) || hasServerLlmKey();

  const inlineFormat = (value) => value
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  const formatReply = (text) => {
    const lines = escapeHtml(String(text).trim()).split('\n').map((line) => line.trim());
    const blocks = [];
    let paragraph = [];
    let list = null;

    const flushParagraph = () => {
      if (!paragraph.length) return;
      blocks.push(`<p>${paragraph.map((line) => inlineFormat(line.replace(/^#{1,4}\s+/, ''))).join('<br>')}</p>`);
      paragraph = [];
    };

    const flushList = () => {
      if (!list) return;
      blocks.push(`<${list.type}>${list.items.map((item) => `<li>${inlineFormat(item)}</li>`).join('')}</${list.type}>`);
      list = null;
    };

    lines.forEach((line) => {
      if (!line) {
        flushParagraph();
        flushList();
        return;
      }

      const bullet = line.match(/^[-*•]\s+(.*)$/);
      const numbered = line.match(/^\d+[.)]\s+(.*)$/);

      if (bullet || numbered) {
        flushParagraph();
        const type = bullet ? 'ul' : 'ol';
        if (!list || list.type !== type) {
          flushList();
          list = { type, items: [] };
        }
        list.items.push(bullet ? bullet[1] : numbered[1]);
        return;
      }

      flushList();
      paragraph.push(line);
    });

    flushParagraph();
    flushList();
    return blocks.join('');
  };

  const cleanSources = (value) => {
    if (!Array.isArray(value)) return [];
    const sources = [];
    const seen = new Set();
    for (const item of value) {
      if (!item || typeof item.url !== 'string' || sources.length >= MAX_SOURCES) continue;
      let url;
      try {
        url = new URL(item.url);
      } catch {
        continue;
      }
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || seen.has(url.href)) continue;
      seen.add(url.href);
      const rawTitle = typeof item.title === 'string' ? item.title.trim() : '';
      sources.push({
        title: (rawTitle || url.hostname.replace(/^www\./, '')).slice(0, 120),
        url: url.href
      });
    }
    return sources;
  };

  const cleanSuggestionHtml = (value) => (
    typeof value === 'string' && value.length <= MAX_SUGGESTION_CHARS ? value : ''
  );

  const scrollLogToEnd = () => {
    chatEls.log.scrollTop = chatEls.log.scrollHeight;
  };

  const scrollMessageIntoView = (article) => {
    const logRect = chatEls.log.getBoundingClientRect();
    const msgRect = article.getBoundingClientRect();
    if (msgRect.height > logRect.height - 24) {
      chatEls.log.scrollTop += msgRect.top - logRect.top - 14;
      return;
    }
    scrollLogToEnd();
  };

  const addResearch = (article, { sources = [], suggestionsHtml = '', researchUnavailable = false } = {}) => {
    if (!sources.length && !suggestionsHtml && !researchUnavailable) return;
    const wrap = document.createElement('div');
    wrap.className = 'chat-research';

    if (researchUnavailable) {
      const note = document.createElement('p');
      note.className = 'chat-research-note';
      note.textContent = 'Web research was unavailable, so this answer uses Nerdvark’s own knowledge and may be out of date.';
      wrap.appendChild(note);
    }

    if (sources.length) {
      const block = document.createElement('div');
      block.className = 'chat-sources';
      const title = document.createElement('p');
      title.className = 'chat-sources-title';
      title.textContent = `Sources checked (${sources.length})`;
      const list = document.createElement('ol');
      list.className = 'chat-sources-list';
      sources.forEach((source) => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = source.title;
        item.appendChild(link);
        list.appendChild(item);
      });
      block.append(title, list);
      wrap.appendChild(block);
    }

    if (suggestionsHtml) {
      const host = document.createElement('div');
      host.className = 'chat-search-suggestions';
      host.attachShadow({ mode: 'open' }).innerHTML = suggestionsHtml;
      wrap.appendChild(host);
    }

    article.appendChild(wrap);
  };

  const addMessage = (role, text, options = {}) => {
    const assistant = role === 'assistant';
    const article = document.createElement('article');
    article.className = `chat-msg is-${role}${options.error ? ' is-error' : ''}`;
    const avatar = assistant
      ? '<svg class="face chat-avatar" viewBox="0 0 64 64" aria-hidden="true"><use href="#i-face"></use></svg>'
      : '';
    const fallbackTag = options.error ? 'Not sent' : (options.researched ? 'Web research' : 'Live answer');
    const tag = assistant
      ? `<span class="chat-tag">${escapeHtml(options.tag || fallbackTag)}</span>`
      : '';
    const body = assistant && !options.error ? formatReply(text) : `<p>${escapeHtml(text)}</p>`;
    article.innerHTML = `<div class="chat-meta">${avatar}<span>${assistant ? 'Nerdvark' : 'You'}</span>${tag}</div><div class="chat-bubble">${body}</div>`;
    if (assistant && !options.error && options.answerMeta) {
      const metaLine = document.createElement('p');
      metaLine.className = 'chat-answer-meta';
      metaLine.textContent = options.answerMeta;
      article.appendChild(metaLine);
    }
    if (assistant && !options.error) addResearch(article, options);
    chatEls.log.appendChild(article);
    scrollMessageIntoView(article);
    return article;
  };

  const addGreeting = () => {
    addMessage('assistant', GREETING, { tag: 'Intro' });
  };

  const addPending = () => {
    const article = document.createElement('article');
    article.className = 'chat-msg is-assistant is-pending';
    article.setAttribute('aria-label', 'Nerdvark is digging');
    article.innerHTML = '<div class="chat-bubble"><div class="chat-pending"><span class="pending-spinner" aria-hidden="true"><svg class="icon"><use href="#i-star"></use></svg></span><span>Nerdvark is digging…</span></div></div>';
    chatEls.log.appendChild(article);
    scrollLogToEnd();
    return article;
  };

  const showNote = (text) => {
    chatEls.note.textContent = text;
    chatEls.note.hidden = false;
  };

  const hideNote = () => {
    chatEls.note.textContent = '';
    chatEls.note.hidden = true;
  };

  const setKeyMessage = (text, isError) => {
    chatEls.keyMessage.textContent = text || '';
    chatEls.keyMessage.hidden = !text;
    chatEls.keyMessage.classList.toggle('is-error', Boolean(isError));
  };

  const refreshKeyUi = () => {
    for (const name of KEY_NAMES) {
      const saved = Boolean(storedKeys[name]);
      const input = chatEls.keyInputs.find((item) => item.dataset.keyInput === name);
      const remove = chatEls.keyRemoves.find((item) => item.dataset.removeKey === name);
      if (input) input.placeholder = saved ? KEY_RULES[name].saved : KEY_RULES[name].empty;
      if (remove) remove.disabled = !saved;
    }
    for (const input of chatEls.modelInputs) {
      input.value = storedModels[input.dataset.modelInput] || '';
    }
    const serverNames = chat.serverKeys.filter((name) => SERVER_LLM_KEY_NAMES.includes(name)).map((name) => PROVIDER_LABELS[name] || name);
    if (chatEls.serverKeys) {
      chatEls.serverKeys.hidden = serverNames.length === 0;
      chatEls.serverKeys.textContent = serverNames.length
        ? `This site already has a key ready: ${serverNames.join(', ')}. You can chat now, or add your own key below.`
        : '';
    }
  };

  let guideProvider = 'gemini';
  const selectGuideProvider = (name) => {
    const guide = GUIDE_PROVIDERS[name];
    if (!guide) return;
    guideProvider = name;
    chatEls.guideButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.guideProvider === name));
    });
    if (chatEls.guideTip) chatEls.guideTip.textContent = guide.tip;
    if (chatEls.guideLink) {
      chatEls.guideLink.href = guide.url;
      chatEls.guideLink.textContent = guide.link;
    }
    const input = chatEls.keyInputs.find((item) => item.dataset.keyInput === name);
    if (input) input.focus({ preventScroll: true });
  };

  const setKeysOpen = (open) => {
    chatEls.keysPanel.hidden = !open;
    chatEls.keysToggle.setAttribute('aria-expanded', String(open));
    if (open) {
      setKeyMessage('');
      const first = chatEls.keyInputs.find((input) => !storedKeys[input.dataset.keyInput]) || chatEls.keysDone;
      if (first) first.focus({ preventScroll: true });
    }
  };

  const updateStarters = () => {
    chatEls.starters.hidden = chat.messages.length > 0;
  };

  const autoGrow = () => {
    chatEls.input.style.height = 'auto';
    chatEls.input.style.height = `${Math.min(chatEls.input.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  };

  const setBusy = (busy) => {
    chat.busy = busy;
    const disabled = busy || !chat.ready;
    chatEls.input.disabled = disabled;
    chatEls.send.disabled = disabled;
    chatEls.newChat.disabled = busy;
    chatEls.suggestions.forEach((button) => { button.disabled = disabled; });
    chatEls.log.setAttribute('aria-busy', String(busy));
    chatEls.sendLabel.textContent = busy ? 'Digging…' : 'Dig in';
  };

  const applyReadiness = () => {
    const ready = chat.serviceOk && hasAnyKey();
    chat.ready = ready;
    chatEls.state.classList.toggle('is-live', ready);
    chatEls.state.classList.toggle('is-off', !ready);
    chatEls.stateText.textContent = ready ? 'Live now' : (chat.serviceOk ? 'Add a key' : 'Unavailable');
    chatEls.setup.hidden = ready || !chat.serviceOk;
    if (!chat.serviceOk) showNote(HEALTH_NOTE);
    else if (chatEls.note.textContent === HEALTH_NOTE) hideNote();
    setBusy(false);
  };

  const focusInput = () => {
    if (chat.ready && chatEls.dialog.open) chatEls.input.focus({ preventScroll: true });
  };

  const handleDialogClose = () => {
    document.documentElement.classList.remove('chat-open');
    const target = isVisible(lastTrigger) ? lastTrigger : chatEls.launcher;
    target.focus({ preventScroll: true });
  };

  const openChat = (trigger) => {
    lastTrigger = trigger;
    document.documentElement.classList.add('chat-open');
    chatEls.dialog.showModal();
    autoGrow();
    if (chat.serviceOk && !hasAnyKey() && chatEls.keysPanel.hidden) setKeysOpen(true);
    focusInput();
  };

  const closeChat = () => {
    if (chatEls.dialog.open) chatEls.dialog.close();
  };

  chatEls.dialog.addEventListener('close', handleDialogClose);
  chatEls.dialog.addEventListener('click', (event) => {
    if (event.target === chatEls.dialog) closeChat();
  });
  chatEls.close.addEventListener('click', closeChat);
  chatEls.triggers.forEach((trigger) => {
    trigger.addEventListener('click', () => {
      setMenu(false);
      openChat(trigger);
    });
  });

  const resetChat = () => {
    chat.messages = [];
    chatEls.log.innerHTML = '';
    addGreeting();
    hideNote();
    chatEls.input.value = '';
    autoGrow();
    updateStarters();
    focusInput();
  };

  const buildHistory = () => {
    const history = chat.messages.slice(-MAX_HISTORY);
    let totalChars = history.reduce((sum, message) => sum + message.content.length, 0);
    while (history.length > 1 && totalChars > MAX_HISTORY_CHARS) {
      totalChars -= history.shift().content.length;
    }
    while (history.length && history[0].role !== 'user') history.shift();
    return history;
  };

  const sendMessage = async (rawText) => {
    const text = String(rawText).trim();
    if (chat.busy || !chat.ready) return;

    if (!text) {
      showNote('Type a question first.');
      chatEls.input.focus();
      return;
    }

    hideNote();
    chat.messages.push({ role: 'user', content: text });
    addMessage('user', text);
    chatEls.input.value = '';
    autoGrow();
    updateStarters();
    setBusy(true);
    const pending = addPending();

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          messages: buildHistory(),
          keys: { ...storedKeys },
          ...(Object.keys(storedModels).length ? { models: { ...storedModels } } : {})
        })
      });

      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (!response.ok || !data || typeof data.reply !== 'string' || !data.reply.trim()) {
        const message = response.status === 429
          ? 'Too many questions just now. Please wait a few minutes and try again.'
          : (typeof data?.error === 'string' ? data.error : ERROR_MESSAGE);
        const failure = new Error(message);
        failure.code = data?.code || '';
        throw failure;
      }

      pending.remove();
      const reply = data.reply.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ').trim();
      const sources = cleanSources(data.sources);
      const suggestionsHtml = cleanSuggestionHtml(data.searchSuggestions);
      const researched = data.researched === true || sources.length > 0;
      const researchUnavailable = data.researchUnavailable === true;
      const metaParts = [];
      if (typeof data.provider === 'string' && data.provider) {
        const label = PROVIDER_LABELS[data.provider] || data.provider;
        metaParts.push(`Answered by ${label}${typeof data.model === 'string' && data.model ? ` (${data.model})` : ''}`);
      }
      if (typeof data.costUsd === 'number' && Number.isFinite(data.costUsd)) {
        const cost = data.costUsd;
        const shown = cost === 0 ? '$0.00' : (cost < 0.001 ? `$${cost.toFixed(6)}` : (cost < 0.1 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`));
        metaParts.push(`rough cost ~${shown}`);
      } else if (data.usage && Number.isFinite(data.usage.inputTokens) && Number.isFinite(data.usage.outputTokens)) {
        metaParts.push(`${Math.round(data.usage.inputTokens + data.usage.outputTokens)} tokens`);
      }
      const answerMeta = metaParts.join(' · ');
      chat.messages.push({ role: 'assistant', content: reply });
      addMessage('assistant', reply, { researched, sources, suggestionsHtml, researchUnavailable, answerMeta });
    } catch (error) {
      pending.remove();
      const message = error instanceof TypeError ? ERROR_MESSAGE : (error.message || ERROR_MESSAGE);
      addMessage('assistant', message, { error: true });
      showNote(message);
      if (error.code === 'missing_ai_key') setKeysOpen(true);
    } finally {
      setBusy(false);
      focusInput();
    }
  };

  chatEls.form.addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage(chatEls.input.value);
  });

  chatEls.input.addEventListener('input', () => {
    autoGrow();
    hideNote();
  });

  chatEls.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      chatEls.form.requestSubmit();
    }
  });

  chatEls.newChat.addEventListener('click', resetChat);

  chatEls.suggestions.forEach((button) => {
    button.addEventListener('click', () => {
      sendMessage(button.dataset.prompt || button.textContent);
    });
  });

  chatEls.keysToggle.addEventListener('click', () => {
    const open = chatEls.keysPanel.hidden;
    setKeysOpen(open);
    if (!open) chatEls.keysToggle.focus({ preventScroll: true });
  });

  chatEls.keysDone.addEventListener('click', () => {
    setKeysOpen(false);
    chatEls.keysToggle.focus({ preventScroll: true });
    focusInput();
  });

  chatEls.setupKeys.addEventListener('click', () => setKeysOpen(true));

  chatEls.keysForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const next = { ...storedKeys };
    let changed = false;
    for (const input of chatEls.keyInputs) {
      const name = input.dataset.keyInput;
      const value = input.value.trim();
      if (!value) continue;
      if (!KEY_RULES[name].pattern.test(value)) {
        setKeyMessage(`That ${KEY_RULES[name].label} key does not look valid. ${KEY_RULES[name].hint}`, true);
        input.focus();
        return;
      }
      next[name] = value;
      changed = true;
    }
    const nextModels = { ...storedModels };
    let modelsChanged = false;
    for (const input of chatEls.modelInputs) {
      const name = input.dataset.modelInput;
      const value = input.value.trim();
      if (value) {
        if (!MODEL_NAME_PATTERN.test(value)) {
          setKeyMessage('Model names can only use letters, numbers, dots, dashes, underscores, slashes and colons (100 characters or fewer).', true);
          input.focus();
          return;
        }
        if (nextModels[name] !== value) {
          nextModels[name] = value;
          modelsChanged = true;
        }
      } else if (nextModels[name]) {
        delete nextModels[name];
        modelsChanged = true;
      }
    }
    if (!changed && !modelsChanged) {
      setKeyMessage(hasAnyKey() ? 'No new key was entered. Paste a key to replace a saved one, or use Remove key.' : 'Paste at least one key first.', true);
      return;
    }
    if (changed && !storeKeys(next)) {
      setKeyMessage('This browser would not save the keys. Check that site storage is allowed and try again.', true);
      return;
    }
    if (modelsChanged && !storeModels(nextModels)) {
      setKeyMessage('This browser would not save the model choices. Check that site storage is allowed and try again.', true);
      return;
    }
    storedKeys = next;
    storedModels = nextModels;
    chatEls.keyInputs.forEach((input) => { input.value = ''; });
    refreshKeyUi();
    applyReadiness();
    setKeyMessage('Saved on this device only.', false);
  });

  const testKey = async (name, button) => {
    const rule = KEY_RULES[name];
    if (!rule) return;
    const input = chatEls.keyInputs.find((item) => item.dataset.keyInput === name);
    const typed = input ? input.value.trim() : '';
    const key = typed || storedKeys[name] || '';
    if (!key) {
      setKeyMessage(storedKeys[name] ? `Could not read the saved ${rule.label} key. Paste it again to test it.` : `Paste your ${rule.label} key first, then press Test.`, true);
      if (input) input.focus();
      return;
    }
    if (!rule.pattern.test(key)) {
      setKeyMessage(`That ${rule.label} key does not look valid. ${rule.hint}`, true);
      if (input) input.focus();
      return;
    }
    const modelInput = chatEls.modelInputs.find((item) => item.dataset.modelInput === name);
    const model = modelInput ? modelInput.value.trim() : '';
    if (model && !MODEL_NAME_PATTERN.test(model)) {
      setKeyMessage('Model names can only use letters, numbers, dots, dashes, underscores, slashes and colons.', true);
      if (modelInput) modelInput.focus();
      return;
    }
    const original = button.textContent;
    button.disabled = true;
    button.textContent = 'Testing…';
    setKeyMessage(`Checking your ${rule.label} key…`, false);
    try {
      const response = await fetch('/api/test-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ provider: name, key, model })
      });
      let data = null;
      try { data = await response.json(); } catch { data = null; }
      const ok = Boolean(response.ok && data && data.ok === true);
      const message = data && typeof data.message === 'string' && data.message.trim()
        ? data.message.trim()
        : (ok ? `${rule.label} key works.` : `${rule.label} key check failed. Try again.`);
      setKeyMessage(message, !ok);
    } catch {
      setKeyMessage(`Could not check your ${rule.label} key. Check your connection and try again.`, true);
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  };

  chatEls.keyTests.forEach((button) => {
    button.addEventListener('click', () => testKey(button.dataset.testKey, button));
  });

  chatEls.guideButtons.forEach((button) => {
    button.addEventListener('click', () => selectGuideProvider(button.dataset.guideProvider));
  });

  chatEls.keyRemoves.forEach((button) => {
    button.addEventListener('click', () => {
      const name = button.dataset.removeKey;
      const next = { ...storedKeys };
      delete next[name];
      if (!storeKeys(next)) {
        setKeyMessage('This browser would not update the saved keys. Check that site storage is allowed and try again.', true);
        return;
      }
      storedKeys = next;
      const input = chatEls.keyInputs.find((item) => item.dataset.keyInput === name);
      if (input) input.value = '';
      refreshKeyUi();
      applyReadiness();
      setKeyMessage(`${KEY_RULES[name].label} key removed from this browser.`, false);
      if (chat.serviceOk) hideNote();
      if (chatEls.dialog.open) focusInput();
    });
  });

  const checkHealth = async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('/api/health', {
        headers: { 'Accept': 'application/json' },
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) throw new Error('Health check failed');
      const data = await response.json();
      chat.serviceOk = data?.chat === true;
      chat.serverKeys = Array.isArray(data?.serverKeys) ? data.serverKeys.filter((name) => typeof name === 'string') : [];
      refreshKeyUi();
      applyReadiness();
    } catch {
      chat.serviceOk = false;
      chat.serverKeys = [];
      applyReadiness();
    } finally {
      window.clearTimeout(timer);
    }
  };

  addGreeting();
  autoGrow();
  updateStarters();
  if (chatEls.guideTip) chatEls.guideTip.textContent = GUIDE_PROVIDERS[guideProvider].tip;
  refreshKeyUi();
  setBusy(false);
  checkHealth();
})();
