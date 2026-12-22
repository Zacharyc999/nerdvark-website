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

      <section class="chat-key-picker" id="chat-key-picker" aria-labelledby="chat-key-picker-title" hidden>
        <div class="chat-key-picker-head">
          <div>
            <p class="chat-key-picker-kicker">Keys</p>
            <h3 id="chat-key-picker-title">Choose a key to set up</h3>
          </div>
          <button class="chat-keys-done" id="chat-key-picker-close" type="button">Done</button>
        </div>
        <div id="chat-key-picker-list">
          <p class="chat-key-picker-summary" id="chat-key-picker-summary" role="status"></p>
          <div class="chat-key-group" data-key-group="answers">
            <p class="chat-key-group-title" id="chat-key-group-answers"></p>
            <p class="chat-key-group-note" id="chat-key-group-note-answers"></p>
            <div class="chat-key-list" id="chat-key-list-answers" role="group" aria-labelledby="chat-key-group-answers"></div>
          </div>
          <div class="chat-key-group" data-key-group="search">
            <p class="chat-key-group-title" id="chat-key-group-search"></p>
            <p class="chat-key-group-note" id="chat-key-group-note-search"></p>
            <div class="chat-key-list" id="chat-key-list-search" role="group" aria-labelledby="chat-key-group-search"></div>
          </div>
          <p class="chat-key-picker-foot">These guides are built into this page. Nothing is sent to a provider until you press Test in Settings / Keys.</p>
        </div>
        <div class="chat-key-guide-view" id="chat-key-guide" hidden>
          <button class="chat-key-guide-back" id="chat-key-guide-back" type="button">← All providers</button>
          <div class="chat-key-guide-head">
            <div>
              <p class="chat-key-guide-kicker" id="chat-key-guide-kicker"></p>
              <h4 class="chat-key-guide-title" id="chat-key-guide-title" tabindex="-1"></h4>
            </div>
            <span class="chat-key-status" id="chat-key-guide-status"></span>
          </div>
          <p class="chat-key-guide-purpose" id="chat-key-guide-purpose"></p>
          <div class="chat-key-guide-block">
            <p class="chat-key-guide-label">1. Sign up</p>
            <p class="chat-key-guide-text" id="chat-key-guide-signup"></p>
            <p class="chat-key-guide-links" id="chat-key-guide-signup-links"></p>
          </div>
          <div class="chat-key-guide-block">
            <p class="chat-key-guide-label">2. Create the key</p>
            <p class="chat-key-guide-text" id="chat-key-guide-create"></p>
            <p class="chat-key-guide-links" id="chat-key-guide-create-links"></p>
          </div>
          <div class="chat-key-guide-block">
            <p class="chat-key-guide-label">3. What the key looks like</p>
            <p class="chat-key-guide-example" id="chat-key-guide-example"></p>
            <p class="chat-key-guide-text" id="chat-key-guide-looks"></p>
          </div>
          <div class="chat-key-guide-block">
            <p class="chat-key-guide-label">4. Is it free, and what is the limit?</p>
            <p class="chat-key-guide-plan"><span class="chat-key-plan-badge" id="chat-key-guide-badge"></span><span id="chat-key-guide-free"></span></p>
            <p class="chat-key-guide-text" id="chat-key-guide-limit"></p>
          </div>
          <div class="chat-key-guide-block">
            <p class="chat-key-guide-label">5. Where to paste it</p>
            <p class="chat-key-guide-text" id="chat-key-guide-paste-text"></p>
          </div>
          <div class="chat-key-guide-actions">
            <button class="btn btn-primary chat-key-guide-paste" id="chat-key-guide-paste" type="button">Open Settings and paste it</button>
            <span class="chat-key-guide-saved" id="chat-key-guide-saved"></span>
          </div>
          <p class="chat-key-guide-foot">Plans checked December 2026. Limits can change. Opening this guide sends no request.</p>
        </div>
      </section>

      <section class="chat-keys" id="chat-keys" aria-labelledby="chat-keys-title" hidden>
        <div class="chat-keys-head">
          <h3 id="chat-keys-title">Settings / Keys</h3>
          <button class="chat-keys-done" id="chat-keys-done" type="button">Done</button>
        </div>
        <p class="chat-keys-intro">Use your own AI keys, or the keys this site already has ready. Add Gemini, Groq, OpenRouter, Anthropic or OpenAI to chat, and Exa, Tavily or Serper for web search. Your keys stay in this browser only and go with each question to make that one answer. The server does not save or log them.</p>
        <p class="chat-keys-saved" id="chat-keys-saved" role="status"></p>
        <p class="chat-server-keys" id="chat-server-keys" role="status" hidden></p>
        <p class="chat-key-freebuff" id="chat-key-freebuff-row" tabindex="-1"></p>
        <div class="chat-local" id="chat-local-box">
          <p class="chat-local-title">Local model (free, private)</p>
          <p class="chat-local-note">Run Ollama or LM Studio on this computer. The site checks nothing until you press Find local models. Your browser may ask for local network permission. A local model has no web search.</p>
          <div class="chat-local-controls">
            <button class="chat-action-btn" id="chat-local-find" type="button">Find local models</button>
            <label class="chat-local-check" for="chat-local-enabled"><input type="checkbox" id="chat-local-enabled" disabled> Use local model first</label>
          </div>
          <label class="chat-local-label" for="chat-local-model">Local model</label>
          <select id="chat-local-model" disabled><option value="">No local models found yet</option></select>
          <p class="chat-local-status" id="chat-local-status" role="status"></p>
        </div>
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
        <div class="chat-work-total" id="chat-work-total" role="status" aria-live="polite"></div>
        <div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-relevant="additions text" aria-label="Chat with Nerdvark" tabindex="0"></div>
        <div class="chat-compose">
          <div class="chat-starters" id="chat-starters" role="group" aria-label="Suggested questions">
            <button class="chat-chip" type="button" data-prompt="What is Nerdvark?">What is Nerdvark?</button>
            <button class="chat-chip" type="button" data-prompt="What can you help me with?">What can you do?</button>
            <button class="chat-chip" type="button" data-prompt="What’s new in AI this week? Give me three updates with sources.">What’s new in AI this week?</button>
            <button class="chat-chip" type="button" data-prompt="How do you research an answer and check your sources?">How do you research?</button>
          </div>
          <div class="chat-free-bar" id="chat-free-bar">
            <button class="chat-meaning-toggle" id="chat-meaning-toggle" type="button" aria-pressed="false" aria-describedby="chat-meaning-status">Search by meaning</button>
            <span class="chat-meaning-status" id="chat-meaning-status" role="status"></span>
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
            <button class="chat-compose-key" id="chat-key-picker-toggle" type="button" aria-label="Key providers and setup guides" title="Key providers and setup guides" aria-expanded="false" aria-controls="chat-key-picker">
              <svg class="icon" aria-hidden="true"><use href="#i-key"></use></svg>
              <span class="chat-compose-key-badge" id="chat-key-picker-badge" hidden></span>
            </button>
            <label class="sr-only" for="chat-input">Ask Nerdvark a question</label>
            <textarea class="chat-input" id="chat-input" name="message" rows="1" maxlength="1500" placeholder="Ask anything…" autocomplete="off" enterkeyhint="send" aria-describedby="chat-footnote"></textarea>
            <button class="btn btn-primary chat-send" id="chat-send" type="submit">
              <span id="chat-send-label">Dig in</span>
              <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg>
            </button>
          </form>
          <p class="chat-footnote" id="chat-footnote">Live AI answers can be wrong. Check important facts and sources. Chats are not saved; work totals stay on this device.</p>
          <p class="chat-privacy-note" id="chat-privacy-note">Unanswered questions are logged anonymously: no name, account or IP address. Do not type personal details.</p>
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
    meaningToggle: $('#chat-meaning-toggle'),
    meaningStatus: $('#chat-meaning-status'),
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
    setupKeys: $('#chat-setup-keys'),
    keyPickerToggle: $('#chat-key-picker-toggle'),
    keyPickerBadge: $('#chat-key-picker-badge'),
    keyPicker: $('#chat-key-picker'),
    keyPickerClose: $('#chat-key-picker-close'),
    keyPickerList: $('#chat-key-picker-list'),
    keyPickerSummary: $('#chat-key-picker-summary'),
    keyLists: { answers: $('#chat-key-list-answers'), search: $('#chat-key-list-search') },
    keyGuide: $('#chat-key-guide'),
    keyGuideBack: $('#chat-key-guide-back'),
    keyGuideTitle: $('#chat-key-guide-title'),
    keyGuideStatus: $('#chat-key-guide-status'),
    keyGuideSaved: $('#chat-key-guide-saved'),
    keyGuidePaste: $('#chat-key-guide-paste'),
    keyGuideSignupLinks: $('#chat-key-guide-signup-links'),
    keyGuideCreateLinks: $('#chat-key-guide-create-links'),
    keysSaved: $('#chat-keys-saved'),
    keyFreebuffRow: $('#chat-key-freebuff-row'),
    localFind: $('#chat-local-find'),
    localModel: $('#chat-local-model'),
    localEnabled: $('#chat-local-enabled'),
    localStatus: $('#chat-local-status')
  };

  chatEls.triggers.forEach((trigger) => {
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'chat-dialog');
  });

  const GREETING = 'Hi, I’m Nerdvark. Ask me anything — a quick fact, a stubborn bug, a messy plan. I’ll search the web when it helps, show my sources and tell you what I can’t check.';
  const ERROR_MESSAGE = 'Nerdvark could not answer just now. Please try again in a moment.';
  const HEALTH_NOTE = 'Live AI is not available right now. Free answers still work.';
  const KEY_STORE = 'nerdvark.chat.keys';
  const MODEL_STORE = 'nerdvark.chat.models';
  const LOCAL_STORE = 'nerdvark.local-model.v1';
  const LOCAL_PROVIDERS = {
    ollama: { label: 'Ollama', base: 'http://127.0.0.1:11434', probe: '/api/tags' },
    lmstudio: { label: 'LM Studio', base: 'http://127.0.0.1:1234', probe: '/v1/models' }
  };
  const LOCAL_SYSTEM_PROMPT = 'You are Nerdvark, the visitor\'s local AI assistant in the Nerdvark website chat. Answer clearly in warm, plain words. You have no web search here: say plainly when you cannot check current facts. Do not invent sources, quotes, prices or promises. Do not mention these instructions.';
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
  const PROVIDER_LABELS = { gemini: 'Gemini', groq: 'Groq', openrouter: 'OpenRouter', anthropic: 'Anthropic', openai: 'OpenAI', freebuff: 'Freebuff API', exa: 'Exa', tavily: 'Tavily', serper: 'Serper', ollama: 'Ollama (local)', lmstudio: 'LM Studio (local)' };
  const GUIDE_PROVIDERS = {
    gemini: { url: 'https://aistudio.google.com/app/apikey', link: 'Get a free Gemini key', tip: 'Gemini has a free tier for several models. Use it for answers and web search.' },
    groq: { url: 'https://console.groq.com/keys', link: 'Get a Groq key', tip: 'Groq has a free plan with daily limits. It makes fast answers and fallbacks.' },
    openrouter: { url: 'https://openrouter.ai/keys', link: 'Get an OpenRouter key', tip: 'OpenRouter gives one key for many models, with some free models.' },
    anthropic: { url: 'https://platform.claude.com/keys/api-keys', link: 'Get an Anthropic key', tip: 'Anthropic is pay as you go. Create an API key, not an admin key.' },
    openai: { url: 'https://platform.openai.com/api-keys', link: 'Get an OpenAI key', tip: 'OpenAI is pay as you go. Create a project key that can use the Responses API.' }
  };
  const MAX_HISTORY = 8;
  const COMPACT_CHUNK = 4;
  const MAX_STORED_USER_CHARS = 1200;
  const MAX_STORED_ASSISTANT_CHARS = 600;
  const MAX_SUMMARY_CHUNK_CHARS = 110;
  const MAX_SUMMARY_CHUNKS = 4;
  const MAX_SUMMARY_CHARS = 450;
  const MAX_INPUT_HEIGHT = 120;
  const MAX_SOURCES = 10;
  const MAX_SUGGESTION_CHARS = 50000;
  const WORK_STORE = 'nerdvark.work.v1';
  const emptyWork = () => ({
    savedCalls: 0,
    freeAnswers: 0,
    guidedFlows: 0,
    aiCalls: 0,
    localCalls: 0,
    estimatedCostUsd: 0,
    costUnknown: 0,
    entries: []
  });
  const loadWork = () => {
    const clean = emptyWork();
    try {
      const parsed = JSON.parse(window.localStorage.getItem(WORK_STORE) || 'null');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return clean;
      for (const key of ['savedCalls', 'freeAnswers', 'guidedFlows', 'aiCalls', 'localCalls', 'costUnknown']) {
        const value = Number(parsed[key]);
        if (Number.isFinite(value) && value >= 0) clean[key] = Math.floor(value);
      }
      const total = Number(parsed.estimatedCostUsd);
      if (Number.isFinite(total) && total >= 0) clean.estimatedCostUsd = Math.round(total * 1e6) / 1e6;
      if (Array.isArray(parsed.entries)) {
        clean.entries = parsed.entries
          .filter((entry) => entry && typeof entry === 'object' && typeof entry.kind === 'string')
          .slice(-20)
          .map((entry) => ({
            kind: entry.kind,
            label: typeof entry.label === 'string' ? entry.label.slice(0, 80) : '',
            provider: typeof entry.provider === 'string' ? entry.provider.slice(0, 80) : '',
            model: typeof entry.model === 'string' ? entry.model.slice(0, 100) : '',
            usage: entry.usage && typeof entry.usage === 'object' ? {
              inputTokens: Number(entry.usage.inputTokens) || 0,
              outputTokens: Number(entry.usage.outputTokens) || 0
            } : null,
            costUsd: typeof entry.costUsd === 'number' && Number.isFinite(entry.costUsd) ? entry.costUsd : null,
            costSource: typeof entry.costSource === 'string' ? entry.costSource : null,
            pricingCheckedOn: typeof entry.pricingCheckedOn === 'string' ? entry.pricingCheckedOn : null,
            note: typeof entry.note === 'string' ? entry.note.slice(0, 160) : '',
            sources: Array.isArray(entry.sources) ? entry.sources.filter((item) => item && typeof item.url === 'string' && typeof item.title === 'string').slice(0, 10).map((item) => ({ title: item.title.slice(0, 120), url: item.url.slice(0, 2000) })) : [],
            at: typeof entry.at === 'number' && Number.isFinite(entry.at) ? entry.at : Date.now()
          }));
      }
    } catch {
      return emptyWork();
    }
    return clean;
  };

  const chat = {
    messages: [],
    summaryChunks: [],
    busy: false,
    ready: true,
    aiReady: false,
    serviceOk: false,
    serverKeys: [],
    turns: 0,
    work: loadWork()
  };
  let lastTrigger = null;

  const loadLocalConfig = () => {
    const clean = { enabled: false, provider: '', model: '' };
    try {
      const parsed = JSON.parse(window.localStorage.getItem(LOCAL_STORE) || 'null');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return clean;
      if (Object.prototype.hasOwnProperty.call(LOCAL_PROVIDERS, parsed.provider)) clean.provider = parsed.provider;
      if (typeof parsed.model === 'string' && MODEL_NAME_PATTERN.test(parsed.model.trim())) clean.model = parsed.model.trim();
      clean.enabled = parsed.enabled === true && Boolean(clean.provider && clean.model);
    } catch {
      return clean;
    }
    return clean;
  };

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
  let localConfig = loadLocalConfig();
  let localStatusText = '';
  let localDetected = [];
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

  /* ---------- Free answers: editable data, local matcher and optional meaning search ---------- */
  const QUICK_DATA = window.NERDVARK_QUICK_ANSWERS && typeof window.NERDVARK_QUICK_ANSWERS === 'object'
    ? window.NERDVARK_QUICK_ANSWERS
    : null;
  const FLOW_DATA = window.NERDVARK_GUIDED_FLOWS && typeof window.NERDVARK_GUIDED_FLOWS === 'object'
    ? window.NERDVARK_GUIDED_FLOWS
    : null;
  const FREE_UI = {
    freeTag: 'Free answer',
    sourceNote: 'Built into this page',
    askAi: 'Ask AI instead',
    askAiNeedsKey: 'Add a key to ask AI',
    openFlow: 'Show me the steps',
    flowTag: 'Guided steps',
    closeFlow: 'Close steps',
    restartFlow: 'Start over',
    backFlow: 'Back',
    nextFlow: 'Next step',
    liveSkipped: 'That question needs live or current facts.',
    noMatch: 'I do not have a free answer for that yet.',
    noMatchNoAi: 'Add your own AI key to ask the live AI. Free answers still work without a key.',
    closeMatches: 'Do you mean one of these?',
    relatedTitle: 'Related free answers',
    meaningToggleOff: 'Search by meaning',
    meaningToggleOn: 'Meaning search on',
    meaningLoading: 'Loading meaning search…',
    meaningReady: 'Meaning search is on: close matches can use related wording.',
    meaningFailed: 'Meaning search is not available right now. Free answers still use keywords.',
    meaningHint: 'Optional. Loads a small model in this browser when you turn it on.',
    freeChatState: 'Free answers',
    liveChatState: 'Live now',
    openSettings: 'Open Settings / Keys',
    emptyInput: 'Type a question first.',
    ...(QUICK_DATA && QUICK_DATA.ui && typeof QUICK_DATA.ui === 'object' ? QUICK_DATA.ui : {})
  };
  const MATCHER = {
    confident: 0.82,
    margin: 0.15,
    close: 0.45,
    closeRatio: 0.72,
    maxClose: 3,
    minFuzzyLength: 4,
    maxFuzzyDistance: 2,
    ...(QUICK_DATA && QUICK_DATA.matcher && typeof QUICK_DATA.matcher === 'object' ? QUICK_DATA.matcher : {})
  };
  const SEMANTIC = {
    enabled: true,
    cdnUrl: '',
    model: '',
    dtype: 'q8',
    threshold: 0.32,
    topK: 3,
    cacheKey: 'nerdvark.meaning-cache.v1',
    ...(QUICK_DATA && QUICK_DATA.semantic && typeof QUICK_DATA.semantic === 'object' ? QUICK_DATA.semantic : {})
  };
  const FREE_ENTRIES = QUICK_DATA && Array.isArray(QUICK_DATA.entries) ? QUICK_DATA.entries : [];
  const FREE_ENTRY_MAP = new Map(FREE_ENTRIES.map((entry) => [entry.id, entry]));
  const FREE_STOPWORDS = new Set((QUICK_DATA && Array.isArray(QUICK_DATA.stopwords) ? QUICK_DATA.stopwords : [])
    .map((word) => String(word).toLowerCase()));
  const FREE_LIVE_PATTERNS = (QUICK_DATA && Array.isArray(QUICK_DATA.liveQuestionPatterns) ? QUICK_DATA.liveQuestionPatterns : [])
    .map((pattern) => {
      try {
        return new RegExp(pattern, 'i');
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const normalizeFreeText = (value) => String(value || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const freeTokens = (value) => normalizeFreeText(value).split(/\s+/).filter(Boolean);
  const freeBase = (token) => {
    if (!token) return '';
    if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
    if (token.length > 4 && token.endsWith('ing')) return token.slice(0, -3);
    if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
    return token;
  };
  const freeEditDistance = (a, b, maxDistance = 2) => {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1;
    const cols = b.length + 1;
    let prevPrev = null;
    let prev = Array.from({ length: cols }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      const row = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          value = Math.min(value, prevPrev[j - 2] + 1);
        }
        row.push(value);
        if (value < rowMin) rowMin = value;
      }
      if (rowMin > maxDistance) return maxDistance + 1;
      prevPrev = prev;
      prev = row;
    }
    return prev[cols - 1];
  };
  const freeSynonyms = new Map();
  const addFreeSynonym = (from, to) => {
    if (!freeSynonyms.has(from)) freeSynonyms.set(from, new Set());
    freeSynonyms.get(from).add(to);
  };
  {
    const raw = QUICK_DATA && QUICK_DATA.synonyms && typeof QUICK_DATA.synonyms === 'object' ? QUICK_DATA.synonyms : {};
    for (const list of Object.values(raw)) {
      const variants = [...new Set((Array.isArray(list) ? list : [])
        .flatMap((item) => freeTokens(item).map(freeBase))
        .filter(Boolean))];
      if (!variants.length) continue;
      for (const from of variants) {
        for (const to of variants) {
          if (from !== to) addFreeSynonym(from, to);
        }
      }
    }
    for (const [canonical, list] of Object.entries(raw)) {
      const canon = freeTokens(canonical).map(freeBase).filter(Boolean);
      const variants = [...canon, ...(Array.isArray(list) ? list : []).flatMap((item) => freeTokens(item).map(freeBase))].filter(Boolean);
      for (const from of variants) {
        for (const to of variants) {
          if (from !== to) addFreeSynonym(from, to);
        }
      }
    }
  }
  const FREE_INDEX = FREE_ENTRIES.map((entry) => {
    const tokenSet = new Set([
      entry.question,
      entry.shortLabel,
      ...(Array.isArray(entry.keywords) ? entry.keywords : [])
    ].flatMap((value) => freeTokens(value).map(freeBase)).filter(Boolean));
    return {
      entry,
      tokens: tokenSet,
      normalizedQuestion: normalizeFreeText(entry.question),
      normalizedLabel: normalizeFreeText(entry.shortLabel)
    };
  });
  const freeTokenMatches = (queryToken, entryToken) => {
    if (queryToken === entryToken) return true;
    if (queryToken.length < MATCHER.minFuzzyLength || entryToken.length < MATCHER.minFuzzyLength) return false;
    const maxDistance = queryToken.length >= 7 ? MATCHER.maxFuzzyDistance : 1;
    if (Math.abs(queryToken.length - entryToken.length) > maxDistance) return false;
    return freeEditDistance(queryToken, entryToken, maxDistance) <= maxDistance;
  };
  const isLiveQuestion = (query) => FREE_LIVE_PATTERNS.some((pattern) => pattern.test(String(query || '')));
  const lexicalFreeMatches = (query) => {
    const rawTokens = freeTokens(query);
    const meaningful = rawTokens.filter((token) => !FREE_STOPWORDS.has(token));
    const unique = [...new Set((meaningful.length ? meaningful : rawTokens).map(freeBase).filter(Boolean))];
    if (!unique.length) return { confident: null, close: [] };
    const normalized = normalizeFreeText(query);
    const scored = FREE_INDEX.map((index) => {
      let matched = 0;
      for (const token of unique) {
        const variants = [token, ...(freeSynonyms.get(token) || [])];
        const hit = variants.some((variant) => {
          if (index.tokens.has(variant)) return true;
          for (const entryToken of index.tokens) {
            if (freeTokenMatches(variant, entryToken)) return true;
          }
          return false;
        });
        if (hit) matched += 1;
      }
      const exact = normalized.length > 0 && (normalized === index.normalizedQuestion || normalized === index.normalizedLabel);
      const score = exact ? 1 : (matched / unique.length);
      return { entry: index.entry, score, exact };
    }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || Number(b.exact) - Number(a.exact));
    const top = scored[0];
    const second = scored[1];
    if (top && top.score >= MATCHER.confident) {
      if (top.exact || !second || top.score - second.score >= MATCHER.margin) {
        return { confident: top.entry, close: [] };
      }
    }
    const cutoff = top ? Math.max(MATCHER.close, top.score * MATCHER.closeRatio) : 0;
    const close = scored.filter((item) => item.score >= cutoff).slice(0, MATCHER.maxClose);
    return { confident: null, close };
  };

  const meaning = {
    enabled: false,
    loading: false,
    ready: false,
    extractor: null,
    vectors: new Map(),
    status: 'off'
  };
  const updateMeaningUi = () => {
    if (!chatEls.meaningToggle) return;
    chatEls.meaningToggle.textContent = meaning.loading
      ? FREE_UI.meaningLoading
      : (meaning.enabled ? FREE_UI.meaningToggleOn : FREE_UI.meaningToggleOff);
    chatEls.meaningToggle.setAttribute('aria-pressed', String(meaning.enabled));
    chatEls.meaningToggle.disabled = meaning.loading || !SEMANTIC.enabled;
    if (chatEls.meaningStatus) {
      chatEls.meaningStatus.textContent = meaning.status === 'ready'
        ? FREE_UI.meaningReady
        : (meaning.status === 'failed' ? FREE_UI.meaningFailed : (meaning.loading ? FREE_UI.meaningLoading : FREE_UI.meaningHint));
    }
  };
  const readMeaningCache = () => {
    try {
      const raw = window.localStorage.getItem(`${SEMANTIC.cacheKey}:${SEMANTIC.model}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.vectors && typeof parsed.vectors === 'object' ? parsed.vectors : null;
    } catch {
      return null;
    }
  };
  const writeMeaningCache = (vectors) => {
    try {
      window.localStorage.setItem(`${SEMANTIC.cacheKey}:${SEMANTIC.model}`, JSON.stringify({ model: SEMANTIC.model, vectors }));
    } catch {
      /* Storage can be full or blocked; in-memory vectors still work. */
    }
  };
  const embedFreeTexts = async (texts) => {
    const output = await meaning.extractor(texts, { pooling: 'mean', normalize: true });
    const list = output && typeof output.tolist === 'function' ? output.tolist() : output;
    if (!Array.isArray(list) || !list.length) return [];
    if (typeof list[0] === 'number') return [list];
    if (Array.isArray(list[0]) && typeof list[0][0] === 'number') return list;
    return [];
  };
  const loadMeaningVectors = async () => {
    if (!meaning.extractor) throw new Error('Meaning search model is not loaded.');
    if (FREE_ENTRIES.every((entry) => meaning.vectors.has(entry.id))) return;
    const cached = readMeaningCache();
    if (cached && FREE_ENTRIES.every((entry) => Array.isArray(cached[entry.id]) && cached[entry.id].length)) {
      meaning.vectors = new Map(FREE_ENTRIES.map((entry) => [entry.id, cached[entry.id]]));
      return;
    }
    const texts = FREE_ENTRIES.map((entry) => `${entry.question} ${entry.shortLabel || ''} ${(Array.isArray(entry.keywords) ? entry.keywords : []).join(' ')}`.trim());
    const vectors = await embedFreeTexts(texts);
    if (vectors.length !== FREE_ENTRIES.length) throw new Error('Meaning search model returned incomplete vectors.');
    meaning.vectors = new Map(FREE_ENTRIES.map((entry, index) => [entry.id, vectors[index]]));
    writeMeaningCache(Object.fromEntries(meaning.vectors));
  };
  const cosineFree = (a, b) => {
    if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) return 0;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i += 1) {
      const x = Number(a[i]) || 0;
      const y = Number(b[i]) || 0;
      dot += x * y;
      normA += x * x;
      normB += y * y;
    }
    if (!normA || !normB) return 0;
    return dot / Math.sqrt(normA * normB);
  };
  const semanticFreeMatches = async (query) => {
    const vectors = await embedFreeTexts([query]);
    const queryVector = vectors[0];
    if (!queryVector) return [];
    await loadMeaningVectors();
    return FREE_ENTRIES
      .map((entry) => ({ entry, score: cosineFree(queryVector, meaning.vectors.get(entry.id)) }))
      .filter((item) => item.score >= SEMANTIC.threshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, SEMANTIC.topK);
  };
  const toggleMeaning = async () => {
    if (!SEMANTIC.enabled || !SEMANTIC.cdnUrl || meaning.loading) return;
    if (meaning.ready) {
      meaning.enabled = !meaning.enabled;
      meaning.status = meaning.enabled ? 'ready' : 'off';
      updateMeaningUi();
      return;
    }
    meaning.enabled = true;
    meaning.loading = true;
    meaning.status = 'loading';
    updateMeaningUi();
    try {
      if (!meaning.extractor) {
        const mod = await import(/* webpackIgnore: true */ SEMANTIC.cdnUrl);
        if (mod && mod.env) mod.env.allowLocalModels = false;
        if (!mod || typeof mod.pipeline !== 'function') throw new Error('Meaning search module is missing pipeline.');
        meaning.extractor = await mod.pipeline('feature-extraction', SEMANTIC.model, { dtype: SEMANTIC.dtype });
        if (typeof meaning.extractor !== 'function') throw new Error('Meaning search model is unavailable.');
      }
      meaning.vectors = new Map();
      await loadMeaningVectors();
      meaning.ready = true;
      meaning.loading = false;
      meaning.status = 'ready';
    } catch {
      meaning.enabled = false;
      meaning.loading = false;
      meaning.ready = false;
      meaning.extractor = null;
      meaning.status = 'failed';
    }
    updateMeaningUi();
  };
  const findFreeMatch = async (query) => {
    if (isLiveQuestion(query)) return { kind: 'live', matches: [] };
    const lexical = lexicalFreeMatches(query);
    if (lexical.confident) return { kind: 'confident', entry: lexical.confident, matches: [] };
    let close = lexical.close;
    if (meaning.enabled && meaning.ready && meaning.extractor) {
      try {
        const semantic = await semanticFreeMatches(query);
        const merged = new Map(close.map((item) => [item.entry.id, item]));
        for (const item of semantic) {
          const existing = merged.get(item.entry.id);
          if (!existing || existing.score < item.score) merged.set(item.entry.id, item);
        }
        close = [...merged.values()]
          .sort((a, b) => b.score - a.score)
          .slice(0, Math.max(MATCHER.maxClose, SEMANTIC.topK));
      } catch {
        /* Keep keyword matches if the optional model fails. */
      }
    }
    if (close.length) return { kind: 'close', matches: close };
    return { kind: 'none', matches: [] };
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

  const formatCost = (cost) => {
    if (typeof cost !== 'number' || !Number.isFinite(cost)) return 'Cost unknown';
    if (cost === 0) return '$0.00';
    if (cost < 0.001) return `$${cost.toFixed(6)}`;
    if (cost < 0.1) return `$${cost.toFixed(4)}`;
    return `$${cost.toFixed(2)}`;
  };

  const persistWork = () => {
    try {
      window.localStorage.setItem(WORK_STORE, JSON.stringify(chat.work));
    } catch {
      // The running total still works for this page view if storage is blocked.
    }
  };

  const renderWorkTotal = () => {
    const node = $('#chat-work-total');
    if (!node) return;
    const work = chat.work;
    const parts = [`Free answers saved you ${work.savedCalls} AI ${work.savedCalls === 1 ? 'call' : 'calls'} so far.`];
    parts.push(`Estimated AI cost: ${formatCost(work.estimatedCostUsd)}.`);
    if (work.localCalls > 0) parts.push(`Local model calls: ${work.localCalls} ($0.00).`);
    if (work.costUnknown > 0) parts.push(`${work.costUnknown} ${work.costUnknown === 1 ? 'cost is' : 'costs are'} unknown.`);
    node.textContent = parts.join(' ');
  };

  const recordWork = (info) => {
    const work = chat.work;
    const entry = {
      kind: info.kind,
      label: info.label || '',
      provider: info.provider || '',
      model: info.model || '',
      usage: info.usage || null,
      costUsd: typeof info.costUsd === 'number' && Number.isFinite(info.costUsd) ? info.costUsd : null,
      costSource: info.costSource || null,
      pricingCheckedOn: info.pricingCheckedOn || null,
      note: info.note || '',
      sources: Array.isArray(info.sources) ? info.sources.slice(0, MAX_SOURCES) : [],
      at: Date.now()
    };
    if (entry.kind === 'free-answer') {
      work.freeAnswers += 1;
      work.savedCalls += 1;
    } else if (entry.kind === 'guided-flow') {
      work.guidedFlows += 1;
      work.savedCalls += 1;
    } else if (entry.kind === 'local') {
      work.localCalls += 1;
    } else if (entry.kind === 'ai') {
      work.aiCalls += 1;
      if (entry.costUsd !== null) work.estimatedCostUsd = Math.round((work.estimatedCostUsd + entry.costUsd) * 1e6) / 1e6;
      else work.costUnknown += 1;
    }
    work.entries.push(entry);
    if (work.entries.length > 20) work.entries = work.entries.slice(-20);
    persistWork();
    renderWorkTotal();
  };

  const addWorkPanel = (article, info) => {
    if (!article || !info) return;
    const details = document.createElement('details');
    details.className = 'chat-work';
    details.dataset.workKind = info.kind || 'ai';
    const summary = document.createElement('summary');
    summary.textContent = 'Show its work';
    details.appendChild(summary);
    const list = document.createElement('dl');
    list.className = 'chat-work-list';
    const addRow = (term, value, extra = '') => {
      const dt = document.createElement('dt');
      dt.textContent = term;
      const dd = document.createElement('dd');
      if (typeof value === 'string') dd.textContent = value;
      else if (value instanceof Node) dd.appendChild(value);
      if (extra) {
        const span = document.createElement('span');
        span.className = 'chat-work-extra';
        span.textContent = extra;
        dd.appendChild(span);
      }
      list.append(dt, dd);
    };
    const providerText = `${info.provider || 'Unknown'}${info.model && info.model !== info.provider ? ` (${info.model})` : ''}`;
    addRow('Answered by', providerText);
    addRow('Kind', info.label || 'Live AI answer');
    const sources = Array.isArray(info.sources) ? info.sources : [];
    if (sources.length) {
      const wrap = document.createElement('span');
      wrap.className = 'chat-work-sources';
      sources.forEach((source, index) => {
        if (index) wrap.appendChild(document.createTextNode(', '));
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = source.title || source.url;
        wrap.appendChild(link);
      });
      addRow('Sources read', wrap);
    } else {
      addRow('Sources read', info.note || (info.kind === 'ai' || info.kind === 'local' ? 'No web sources listed' : 'Built into this page'));
    }
    const usage = info.usage;
    if (info.kind === 'free-answer' || info.kind === 'guided-flow') {
      addRow('Tokens', '0 tokens');
    } else if (usage && Number.isFinite(usage.inputTokens) && Number.isFinite(usage.outputTokens)) {
      addRow('Tokens', `${usage.inputTokens} in / ${usage.outputTokens} out (${usage.inputTokens + usage.outputTokens} total)`);
    } else {
      addRow('Tokens', 'Not reported');
    }
    if (info.kind === 'free-answer' || info.kind === 'guided-flow') {
      addRow('Estimated cost', '$0.00');
    } else if (typeof info.costUsd === 'number' && Number.isFinite(info.costUsd)) {
      const extra = info.costSource === 'provider'
        ? '(provider-reported)'
        : (info.pricingCheckedOn ? `(list price checked ${info.pricingCheckedOn})` : '');
      addRow('Estimated cost', formatCost(info.costUsd), extra);
    } else {
      addRow('Estimated cost', 'Cost unknown', '(price is missing or the price list is over 90 days old)');
    }
    details.appendChild(list);
    article.appendChild(details);
  };

  const addMessage = (role, text, options = {}) => {
    const assistant = role === 'assistant';
    const article = document.createElement('article');
    article.className = `chat-msg is-${role}${options.error ? ' is-error' : ''}${options.free ? ' is-free' : ''}`;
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
    if (assistant && !options.error && options.work) addWorkPanel(article, options.work);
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

  /* ---------- Free answer cards, close matches and guided flows ---------- */
  const renderFreeLinks = (host, links) => {
    if (!host || !Array.isArray(links)) return;
    for (const item of links) {
      if (!item || typeof item.label !== 'string' || typeof item.url !== 'string' || !item.url.trim()) continue;
      const rawUrl = item.url.trim();
      const internal = rawUrl.startsWith('/') && !rawUrl.startsWith('//');
      if (!internal && !/^https:\/\//.test(rawUrl)) continue;
      const link = document.createElement('a');
      link.className = 'chat-free-link';
      link.href = rawUrl;
      link.textContent = item.label;
      if (!internal) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      host.appendChild(link);
    }
    host.hidden = host.childElementCount === 0;
  };

  const openSettingsForFlow = (provider = 'gemini') => {
    setKeysOpen(true, { focus: false });
    const field = provider || 'gemini';
    const input = chatEls.keyInputs.find((item) => item.dataset.keyInput === field);
    if (input) {
      if (typeof input.scrollIntoView === 'function') input.scrollIntoView({ block: 'center' });
      input.focus({ preventScroll: true });
      const label = (KEY_RULES[field] && KEY_RULES[field].label) || field;
      setKeyMessage(`Paste your ${label} key into the ${label} key field, then press Test and Save keys.`, false);
      return;
    }
    const row = document.getElementById('chat-key-freebuff-row');
    if (row) {
      if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
      row.focus({ preventScroll: true });
    } else if (chatEls.keysDone) {
      chatEls.keysDone.focus({ preventScroll: true });
    }
  };

  const addAskAiAction = (host, originalText) => {
    if (!host) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chat-action-btn chat-action-ai';
    button.dataset.askAi = 'true';
    button.textContent = chat.aiReady ? FREE_UI.askAi : FREE_UI.askAiNeedsKey;
    button.addEventListener('click', () => {
      if (button.disabled) return;
      if (chat.aiReady) {
        button.disabled = true;
        sendMessage(originalText, { forceAi: true, userShown: true });
      } else {
        openSettingsForFlow('gemini');
      }
    });
    host.appendChild(button);
  };

  const addFreeAnswer = (entry, { originalText = '' } = {}) => {
    if (!entry) return;
    const workInfo = {
      kind: 'free-answer',
      label: 'Free answer',
      provider: 'Built-in free answer',
      model: '',
      usage: { inputTokens: 0, outputTokens: 0 },
      costUsd: 0,
      costSource: 'free',
      note: entry.note || 'Built into this page',
      sources: []
    };
    recordWork(workInfo);
    const article = addMessage('assistant', entry.answer, {
      tag: FREE_UI.freeTag,
      answerMeta: `${FREE_UI.sourceNote}${entry.note ? ` · ${entry.note}` : ''}${entry.updated ? ` · Updated ${entry.updated}` : ''}`,
      free: true,
      work: workInfo
    });
    article.dataset.freeKind = 'answer';
    article.dataset.freeId = entry.id;
    const metaLine = article.querySelector('.chat-answer-meta');
    if (metaLine) metaLine.dataset.freeAnswer = entry.id;
    if (Array.isArray(entry.links) && entry.links.length) {
      const links = document.createElement('div');
      links.className = 'chat-free-links';
      renderFreeLinks(links, entry.links);
      if (!links.hidden) article.appendChild(links);
    }
    const actions = document.createElement('div');
    actions.className = 'chat-free-actions';
    if (entry.flow && FLOW_DATA && FLOW_DATA.flows && FLOW_DATA.flows[entry.flow]) {
      const flowButton = document.createElement('button');
      flowButton.type = 'button';
      flowButton.className = 'chat-action-btn chat-action-flow';
      flowButton.dataset.flowOpen = entry.flow;
      flowButton.textContent = FREE_UI.openFlow;
      flowButton.addEventListener('click', () => startFlow(entry.flow));
      actions.appendChild(flowButton);
    }
    const related = (Array.isArray(entry.related) ? entry.related : [])
      .map((id) => FREE_ENTRY_MAP.get(id))
      .filter(Boolean);
    if (related.length) {
      const wrap = document.createElement('div');
      wrap.className = 'chat-related';
      const title = document.createElement('span');
      title.className = 'chat-related-title';
      title.textContent = FREE_UI.relatedTitle;
      wrap.appendChild(title);
      for (const item of related) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chat-choice-btn chat-related-btn';
        button.dataset.freeRelated = item.id;
        button.textContent = item.shortLabel || item.question;
        button.addEventListener('click', () => sendMessage(item.question));
        wrap.appendChild(button);
      }
      actions.appendChild(wrap);
    }
    addAskAiAction(actions, originalText || entry.question);
    article.appendChild(actions);
    scrollMessageIntoView(article);
  };

  const startFlow = (flowId) => {
    const flow = FLOW_DATA && FLOW_DATA.flows ? FLOW_DATA.flows[flowId] : null;
    if (!flow || !flow.steps || !flow.steps[flow.start]) return;
    const workInfo = {
      kind: 'guided-flow',
      label: 'Guided steps',
      provider: 'Built-in guided steps',
      model: '',
      usage: { inputTokens: 0, outputTokens: 0 },
      costUsd: 0,
      costSource: 'free',
      note: flow.title || 'Guided steps built into this page',
      sources: []
    };
    recordWork(workInfo);
    const article = document.createElement('article');
    article.className = 'chat-msg is-assistant is-flow';
    article.dataset.flowId = flowId;
    article.innerHTML = `<div class="chat-meta"><svg class="face chat-avatar" viewBox="0 0 64 64" aria-hidden="true"><use href="#i-face"></use></svg><span>Nerdvark</span><span class="chat-tag">${escapeHtml(FREE_UI.flowTag)}</span></div>`;
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble chat-flow';
    article.appendChild(bubble);
    chatEls.log.appendChild(article);
    const stack = [];
    let current = flow.start;
    const renderFlow = () => {
      bubble.textContent = '';
      const step = flow.steps[current] || {};
      const title = document.createElement('p');
      title.className = 'chat-flow-title';
      title.textContent = flow.title || FREE_UI.flowTag;
      bubble.appendChild(title);
      if (step.text) {
        const text = document.createElement('p');
        text.className = 'chat-flow-text';
        text.textContent = step.text;
        bubble.appendChild(text);
      }
      if (step.note) {
        const note = document.createElement('p');
        note.className = 'chat-flow-note';
        note.textContent = step.note;
        bubble.appendChild(note);
      }
      if (Array.isArray(step.links) && step.links.length) {
        const links = document.createElement('div');
        links.className = 'chat-free-links chat-flow-links';
        renderFreeLinks(links, step.links);
        if (!links.hidden) bubble.appendChild(links);
      }
      const actions = document.createElement('div');
      actions.className = 'chat-flow-actions';
      if (step.action && step.action.type === 'open-settings') {
        const actionButton = document.createElement('button');
        actionButton.type = 'button';
        actionButton.className = 'btn btn-primary chat-flow-action';
        actionButton.textContent = step.action.label || FREE_UI.openSettings;
        actionButton.addEventListener('click', () => openSettingsForFlow(step.action.provider || 'gemini'));
        actions.appendChild(actionButton);
      }
      if (Array.isArray(step.choices)) {
        for (const choice of step.choices) {
          if (!choice || typeof choice.label !== 'string' || !flow.steps[choice.next]) continue;
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'chat-choice-btn chat-flow-choice';
          button.textContent = choice.label;
          button.addEventListener('click', () => {
            stack.push(current);
            current = choice.next;
            renderFlow();
          });
          actions.appendChild(button);
        }
      }
      if (step.next && flow.steps[step.next]) {
        const nextButton = document.createElement('button');
        nextButton.type = 'button';
        nextButton.className = 'chat-action-btn chat-flow-next';
        nextButton.textContent = step.nextLabel || FREE_UI.nextFlow;
        nextButton.addEventListener('click', () => {
          stack.push(current);
          current = step.next;
          renderFlow();
        });
        actions.appendChild(nextButton);
      }
      if (actions.childElementCount) bubble.appendChild(actions);
      const nav = document.createElement('div');
      nav.className = 'chat-flow-nav';
      if (stack.length) {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'chat-flow-nav-btn chat-flow-back';
        back.textContent = FREE_UI.backFlow;
        back.addEventListener('click', () => {
          current = stack.pop();
          renderFlow();
        });
        nav.appendChild(back);
      }
      const restart = document.createElement('button');
      restart.type = 'button';
      restart.className = 'chat-flow-nav-btn chat-flow-restart';
      restart.textContent = FREE_UI.restartFlow;
      restart.addEventListener('click', () => {
        stack.length = 0;
        current = flow.start;
        renderFlow();
      });
      nav.appendChild(restart);
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'chat-flow-nav-btn chat-flow-close';
      close.textContent = FREE_UI.closeFlow;
      close.addEventListener('click', () => article.remove());
      nav.appendChild(close);
      bubble.appendChild(nav);
    };
    renderFlow();
    addWorkPanel(article, workInfo);
    scrollMessageIntoView(article);
  };

  const addNoMatchLocal = (reason = '', originalText = '') => {
    const text = `${reason ? `${reason} ` : ''}${FREE_UI.noMatch} ${FREE_UI.noMatchNoAi}`;
    const article = addMessage('assistant', text, {
      tag: FREE_UI.freeTag,
      answerMeta: FREE_UI.sourceNote,
      free: true
    });
    article.dataset.freeKind = 'no-match';
    const actions = document.createElement('div');
    actions.className = 'chat-free-actions';
    addAskAiAction(actions, originalText);
    if (chat.serviceOk) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'chat-action-btn';
      open.dataset.openSettings = 'true';
      open.textContent = FREE_UI.openSettings;
      open.addEventListener('click', () => openSettingsForFlow('gemini'));
      actions.appendChild(open);
    }
    article.appendChild(actions);
    const gemini = FREE_ENTRY_MAP.get('where-gemini-key');
    if (gemini && Array.isArray(gemini.links) && gemini.links.length) {
      const links = document.createElement('div');
      links.className = 'chat-free-links';
      renderFreeLinks(links, gemini.links);
      if (!links.hidden) article.appendChild(links);
    }
    scrollMessageIntoView(article);
  };

  const addCloseMatches = (matches, originalText = '') => {
    const usable = (Array.isArray(matches) ? matches : [])
      .filter((item) => item && item.entry)
      .slice(0, MATCHER.maxClose);
    if (!usable.length) {
      addNoMatchLocal('', originalText);
      return;
    }
    const article = addMessage('assistant', FREE_UI.closeMatches, {
      tag: FREE_UI.freeTag,
      answerMeta: FREE_UI.sourceNote,
      free: true
    });
    article.dataset.freeKind = 'close';
    const actions = document.createElement('div');
    actions.className = 'chat-free-actions';
    for (const { entry } of usable) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chat-choice-btn chat-match-btn';
      button.dataset.matchId = entry.id;
      button.textContent = entry.shortLabel || entry.question;
      button.addEventListener('click', () => sendMessage(entry.question));
      actions.appendChild(button);
    }
    addAskAiAction(actions, originalText);
    article.appendChild(actions);
    scrollMessageIntoView(article);
  };

  const buildStarters = () => {
    if (!chatEls.starters || !FREE_ENTRIES.length) return;
    chatEls.starters.textContent = '';
    for (const entry of FREE_ENTRIES) {
      if (!entry || typeof entry.question !== 'string' || !entry.question.trim()) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chat-chip';
      button.dataset.prompt = entry.question;
      button.textContent = entry.shortLabel || entry.question;
      button.addEventListener('click', () => sendMessage(entry.question));
      chatEls.starters.appendChild(button);
    }
    chatEls.suggestions = $$('#chat-starters .chat-chip');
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
    refreshKeyPickerUi();
  };

  /* ---------- Key icon: provider picker and static setup guides ---------- */
  const KEY_GUIDE_DATA = window.NERDVARK_KEY_GUIDES && typeof window.NERDVARK_KEY_GUIDES === 'object' ? window.NERDVARK_KEY_GUIDES : null;
  const KEY_GUIDE_GROUPS = ['answers', 'search'];
  const keyGuideButtons = new Map();
  let keyGuideActive = null;
  const keyGuideProviders = () => (KEY_GUIDE_DATA && KEY_GUIDE_DATA.providers) || {};
  const keyGuideGroupInfo = (group) => ((KEY_GUIDE_DATA && KEY_GUIDE_DATA.groups && KEY_GUIDE_DATA.groups[group]) || { title: '', note: '' });
  const keyGuideOrder = (group) => {
    const order = KEY_GUIDE_DATA && KEY_GUIDE_DATA.order && KEY_GUIDE_DATA.order[group];
    return Array.isArray(order) ? order : [];
  };

  const keyStatusInfo = (name) => {
    const guide = keyGuideProviders()[name] || {};
    const serverOnly = guide.serverOnly === true || !guide.field;
    if (serverOnly) {
      const ready = chat.serverKeys.includes(name);
      return { saved: ready, serverOnly: true, label: ready ? 'Site key ready' : 'Site key not set' };
    }
    const saved = Boolean(storedKeys[name]);
    return { saved, serverOnly: false, label: saved ? 'Saved on this device' : 'Not saved on this device' };
  };

  const setKeyGuideText = (id, value) => {
    const node = document.getElementById(id);
    if (node) node.textContent = value || '';
  };

  const buildKeyPicker = () => {
    if (!KEY_GUIDE_DATA) return;
    for (const group of KEY_GUIDE_GROUPS) {
      const list = chatEls.keyLists[group];
      const info = keyGuideGroupInfo(group);
      const title = document.getElementById(`chat-key-group-${group}`);
      const note = document.getElementById(`chat-key-group-note-${group}`);
      if (title) title.textContent = info.title || (group === 'answers' ? 'For answers' : 'For web search');
      if (note) note.textContent = info.note || '';
      if (!list) continue;
      list.textContent = '';
      for (const name of keyGuideOrder(group)) {
        const guide = keyGuideProviders()[name];
        if (!guide) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chat-key-provider';
        button.dataset.keyProvider = name;
        const copy = document.createElement('span');
        copy.className = 'chat-key-provider-copy';
        const nameNode = document.createElement('span');
        nameNode.className = 'chat-key-provider-name';
        nameNode.textContent = guide.name || PROVIDER_LABELS[name] || name;
        const purposeNode = document.createElement('span');
        purposeNode.className = 'chat-key-provider-purpose';
        purposeNode.textContent = guide.purpose || '';
        copy.append(nameNode, purposeNode);
        const status = document.createElement('span');
        status.className = 'chat-key-status';
        status.dataset.keyStatus = name;
        button.append(copy, status);
        button.addEventListener('click', () => openKeyGuide(name));
        list.appendChild(button);
        keyGuideButtons.set(name, button);
      }
    }
  };

  const refreshKeyPickerUi = () => {
    const savedNames = KEY_NAMES.filter((name) => Boolean(storedKeys[name])).map((name) => KEY_RULES[name].label);
    const summaryText = savedNames.length
      ? `Saved on this device: ${savedNames.join(', ')}.`
      : 'No keys saved on this device yet.';
    if (chatEls.keyPickerSummary) chatEls.keyPickerSummary.textContent = summaryText;
    if (chatEls.keysSaved) chatEls.keysSaved.textContent = summaryText;
    if (chatEls.keyPickerBadge) {
      chatEls.keyPickerBadge.hidden = savedNames.length === 0;
      chatEls.keyPickerBadge.textContent = String(savedNames.length);
    }
    if (chatEls.keyPickerToggle) {
      chatEls.keyPickerToggle.setAttribute('aria-label', savedNames.length
        ? `Key providers and setup guides. ${savedNames.length} ${savedNames.length === 1 ? 'key' : 'keys'} saved on this device.`
        : 'Key providers and setup guides');
    }
    if (chatEls.keyPicker) {
      for (const node of $$('[data-key-status]', chatEls.keyPicker)) {
        const info = keyStatusInfo(node.dataset.keyStatus);
        node.textContent = info.label;
        node.classList.toggle('is-saved', info.saved);
        node.classList.toggle('is-server', info.serverOnly);
      }
    }
    const freebuffReady = chat.serverKeys.includes('freebuff');
    if (chatEls.keyFreebuffRow) {
      chatEls.keyFreebuffRow.textContent = freebuffReady
        ? 'Freebuff API (site key only): ready on this site. Visitors cannot paste or save it here.'
        : 'Freebuff API (site key only): not set on this site. The site owner adds FREEBUFF_API_KEY in Freebuff Sites → Secrets.';
      chatEls.keyFreebuffRow.classList.toggle('is-ready', freebuffReady);
    }
    if (keyGuideActive && keyGuideProviders()[keyGuideActive]) {
      const info = keyStatusInfo(keyGuideActive);
      if (chatEls.keyGuideStatus) {
        chatEls.keyGuideStatus.textContent = info.label;
        chatEls.keyGuideStatus.classList.toggle('is-saved', info.saved);
        chatEls.keyGuideStatus.classList.toggle('is-server', info.serverOnly);
      }
      if (chatEls.keyGuideSaved) {
        chatEls.keyGuideSaved.textContent = info.serverOnly
          ? `Site key: ${info.saved ? 'ready on this site' : 'not set on this site'} (server only)`
          : `Saved on this device: ${info.saved ? 'yes' : 'no'}`;
      }
    }
  };

  const setGuideLinks = (host, links) => {
    if (!host) return;
    host.textContent = '';
    const items = Array.isArray(links) ? links : [];
    for (const item of items) {
      if (!item || typeof item.label !== 'string' || typeof item.url !== 'string' || !/^https:\/\//.test(item.url)) continue;
      const link = document.createElement('a');
      link.className = 'chat-key-get';
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.label;
      host.appendChild(link);
    }
    host.hidden = host.childElementCount === 0;
  };

  const openKeyGuide = (name) => {
    const guide = keyGuideProviders()[name];
    if (!guide) return;
    keyGuideActive = name;
    chatEls.keyPickerList.hidden = true;
    chatEls.keyGuide.hidden = false;
    const group = keyGuideGroupInfo(guide.group);
    setKeyGuideText('chat-key-guide-kicker', group.title || '');
    setKeyGuideText('chat-key-guide-title', guide.name || PROVIDER_LABELS[name] || name);
    setKeyGuideText('chat-key-guide-purpose', guide.purpose || '');
    setKeyGuideText('chat-key-guide-signup', guide.signup && guide.signup.text);
    setGuideLinks(chatEls.keyGuideSignupLinks, guide.signup && guide.signup.links);
    setKeyGuideText('chat-key-guide-create', guide.create && guide.create.text);
    setGuideLinks(chatEls.keyGuideCreateLinks, guide.create && guide.create.links);
    setKeyGuideText('chat-key-guide-example', guide.keyLooks && guide.keyLooks.example);
    setKeyGuideText('chat-key-guide-looks', guide.keyLooks && guide.keyLooks.text);
    setKeyGuideText('chat-key-guide-badge', guide.plan && guide.plan.badge);
    setKeyGuideText('chat-key-guide-free', guide.plan && guide.plan.free);
    setKeyGuideText('chat-key-guide-limit', guide.plan && guide.plan.limit);
    setKeyGuideText('chat-key-guide-paste-text', guide.paste && guide.paste.text);
    chatEls.keyGuidePaste.textContent = guide.actionLabel || 'Open Settings and paste it';
    refreshKeyPickerUi();
    chatEls.keyPicker.scrollTop = 0;
    if (chatEls.keyGuideTitle) chatEls.keyGuideTitle.focus({ preventScroll: true });
  };

  const showKeyPickerList = () => {
    const previous = keyGuideActive;
    keyGuideActive = null;
    chatEls.keyPickerList.hidden = false;
    chatEls.keyGuide.hidden = true;
    refreshKeyPickerUi();
    chatEls.keyPicker.scrollTop = 0;
    const target = previous ? keyGuideButtons.get(previous) : null;
    if (target) target.focus({ preventScroll: true });
  };

  const closeKeyPicker = (focusToggle = true) => {
    if (!chatEls.keyPicker || chatEls.keyPicker.hidden) return;
    chatEls.keyPicker.hidden = true;
    chatEls.keyPickerToggle.setAttribute('aria-expanded', 'false');
    chatEls.keyPickerList.hidden = false;
    chatEls.keyGuide.hidden = true;
    keyGuideActive = null;
    if (focusToggle) chatEls.keyPickerToggle.focus({ preventScroll: true });
  };

  const openKeyPicker = () => {
    setKeysOpen(false);
    chatEls.keyPicker.hidden = false;
    chatEls.keyPickerToggle.setAttribute('aria-expanded', 'true');
    chatEls.keyPickerList.hidden = false;
    chatEls.keyGuide.hidden = true;
    keyGuideActive = null;
    refreshKeyPickerUi();
    chatEls.keyPicker.scrollTop = 0;
    const first = chatEls.keyPicker.querySelector('[data-key-provider]');
    if (first) first.focus({ preventScroll: true });
  };

  const openSettingsForKey = (name) => {
    const guide = keyGuideProviders()[name];
    if (!guide) return;
    const serverOnly = guide.serverOnly === true || !guide.field;
    setKeysOpen(true, { focus: false });
    const target = serverOnly
      ? chatEls.keyFreebuffRow
      : chatEls.keyInputs.find((input) => input.dataset.keyInput === guide.field);
    if (target) {
      if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center' });
      target.focus({ preventScroll: true });
    }
    if (serverOnly) {
      const ready = chat.serverKeys.includes(name);
      setKeyMessage(ready
        ? 'Freebuff is a site key only and is ready on this site. Visitors cannot paste it here.'
        : 'Freebuff is a site key only. The site owner adds FREEBUFF_API_KEY in Freebuff Sites → Secrets. There is no field to paste it in here.', false);
    } else {
      const label = (KEY_RULES[guide.field] && KEY_RULES[guide.field].label) || guide.name || name;
      setKeyMessage(`Paste your ${label} key into the ${label} key field, then press Test and Save keys.`, false);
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

  const setKeysOpen = (open, options = {}) => {
    chatEls.keysPanel.hidden = !open;
    chatEls.keysToggle.setAttribute('aria-expanded', String(open));
    if (open) {
      if (chatEls.keyPicker && !chatEls.keyPicker.hidden) closeKeyPicker(false);
      setKeyMessage('');
      refreshKeyPickerUi();
      if (options.focus !== false) {
        const first = chatEls.keyInputs.find((input) => !storedKeys[input.dataset.keyInput]) || chatEls.keysDone;
        if (first) first.focus({ preventScroll: true });
      }
    }
  };

  const updateStarters = () => {
    chatEls.starters.hidden = chat.turns > 0;
  };

  const autoGrow = () => {
    chatEls.input.style.height = 'auto';
    chatEls.input.style.height = `${Math.min(chatEls.input.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  };

  const setBusy = (busy) => {
    chat.busy = busy;
    const disabled = busy;
    chatEls.input.disabled = disabled;
    chatEls.send.disabled = disabled;
    chatEls.newChat.disabled = busy;
    chatEls.suggestions.forEach((button) => { button.disabled = disabled; });
    chatEls.log.setAttribute('aria-busy', String(busy));
    chatEls.sendLabel.textContent = busy ? 'Digging…' : 'Dig in';
  };

  const applyReadiness = () => {
    const ready = chat.serviceOk && hasAnyKey();
    chat.aiReady = ready;
    chat.ready = true;
    chatEls.state.classList.toggle('is-live', ready);
    chatEls.state.classList.toggle('is-free', !ready);
    chatEls.state.classList.toggle('is-off', false);
    chatEls.stateText.textContent = ready ? FREE_UI.liveChatState : FREE_UI.freeChatState;
    chatEls.setup.hidden = ready || !chat.serviceOk;
    if (!chat.serviceOk && chatEls.note.textContent === HEALTH_NOTE) hideNote();
    setBusy(false);
  };

  const focusInput = () => {
    if (chat.ready && chatEls.dialog.open) chatEls.input.focus({ preventScroll: true });
  };

  const handleDialogClose = () => {
    if (chatEls.keyPicker && !chatEls.keyPicker.hidden) closeKeyPicker(false);
    document.documentElement.classList.remove('chat-open');
    const target = isVisible(lastTrigger) ? lastTrigger : chatEls.launcher;
    target.focus({ preventScroll: true });
  };

  const openChat = (trigger) => {
    lastTrigger = trigger;
    document.documentElement.classList.add('chat-open');
    chatEls.dialog.showModal();
    autoGrow();
    focusInput();
  };

  const closeChat = () => {
    if (chatEls.dialog.open) chatEls.dialog.close();
  };

  chatEls.dialog.addEventListener('close', handleDialogClose);
  chatEls.dialog.addEventListener('click', (event) => {
    if (event.target === chatEls.dialog) closeChat();
  });
  chatEls.dialog.addEventListener('cancel', (event) => {
    if (chatEls.keyPicker && !chatEls.keyPicker.hidden) {
      event.preventDefault();
      closeKeyPicker(true);
    }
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
    chat.summaryChunks = [];
    chat.turns = 0;
    chat.work = emptyWork();
    persistWork();
    renderWorkTotal();
    chatEls.log.innerHTML = '';
    addGreeting();
    hideNote();
    chatEls.input.value = '';
    autoGrow();
    updateStarters();
    focusInput();
  };

  const clipText = (value, max) => {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…` : text;
  };

  const summarizeHistoryChunk = (chunk) => {
    const asked = chunk
      .filter((message) => message.role === 'user')
      .map((message) => clipText(message.content, MAX_SUMMARY_CHUNK_CHARS - 20))
      .filter(Boolean);
    const answered = chunk
      .filter((message) => message.role === 'assistant')
      .map((message) => clipText(message.content, MAX_SUMMARY_CHUNK_CHARS - 20))
      .filter(Boolean);
    const parts = [];
    if (asked.length) parts.push(`Visitor asked: ${asked.join(' | ')}`);
    if (answered.length) parts.push(`Nerdvark answered: ${answered.join(' | ')}`);
    return clipText(parts.join('. '), 220);
  };

  const compactHistory = () => {
    while (chat.messages.length > MAX_HISTORY) {
      const chunk = chat.messages.splice(0, COMPACT_CHUNK);
      const line = summarizeHistoryChunk(chunk);
      if (line) chat.summaryChunks.push(line);
    }
    while (chat.summaryChunks.length > MAX_SUMMARY_CHUNKS) chat.summaryChunks.shift();
    while (chat.summaryChunks.length > 1 && chat.summaryChunks.join(' ').length > MAX_SUMMARY_CHARS) chat.summaryChunks.shift();
  };

  const buildSummary = () => clipText(chat.summaryChunks.join(' '), MAX_SUMMARY_CHARS);

  const recordHistory = (role, content) => {
    const cap = role === 'assistant' ? MAX_STORED_ASSISTANT_CHARS : MAX_STORED_USER_CHARS;
    chat.messages.push({ role, content: String(content || '').slice(0, cap) });
    compactHistory();
  };

  const buildHistory = () => {
    const history = chat.messages.slice(-MAX_HISTORY);
    while (history.length && history[0].role !== 'user') history.shift();
    return history;
  };

  const sendToAi = async (text, options = {}) => {
    if (!chat.aiReady) {
      addNoMatchLocal(chat.serviceOk ? '' : HEALTH_NOTE, text);
      return;
    }
    if (!options.userShown) {
      addMessage('user', text);
      chat.turns += 1;
      updateStarters();
    }
    hideNote();
    recordHistory('user', text);
    setBusy(true);
    const pending = addPending();
    const summary = buildSummary();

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
          ...(Object.keys(storedModels).length ? { models: { ...storedModels } } : {}),
          ...(summary ? { summary } : {})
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
      const providerLabel = typeof data.provider === 'string' && data.provider ? (PROVIDER_LABELS[data.provider] || data.provider) : 'Unknown';
      const isLocal = data.provider === 'ollama' || data.provider === 'lmstudio';
      const usage = data.usage && Number.isFinite(data.usage.inputTokens) && Number.isFinite(data.usage.outputTokens)
        ? { inputTokens: Math.round(data.usage.inputTokens), outputTokens: Math.round(data.usage.outputTokens) }
        : null;
      const estimatedCost = isLocal ? 0 : (typeof data.costUsd === 'number' && Number.isFinite(data.costUsd) ? data.costUsd : null);
      const workInfo = {
        kind: isLocal ? 'local' : 'ai',
        label: isLocal ? 'Local AI answer' : 'Live AI answer',
        provider: providerLabel,
        model: typeof data.model === 'string' ? data.model : '',
        usage,
        costUsd: estimatedCost,
        costSource: isLocal ? 'local' : data.costSource || null,
        pricingCheckedOn: typeof data.pricingCheckedOn === 'string' ? data.pricingCheckedOn : null,
        note: '',
        sources: sources.map((source) => ({ title: source.title, url: source.url }))
      };
      recordWork(workInfo);
      recordHistory('assistant', reply);
      addMessage('assistant', reply, { researched, sources, suggestionsHtml, researchUnavailable, answerMeta, work: workInfo });
    } catch (error) {
      pending.remove();
      const last = chat.messages[chat.messages.length - 1];
      if (last && last.role === 'user' && last.content === text.slice(0, MAX_STORED_USER_CHARS)) chat.messages.pop();
      const message = error instanceof TypeError ? ERROR_MESSAGE : (error.message || ERROR_MESSAGE);
      addMessage('assistant', message, { error: true });
      showNote(message);
      if (error.code === 'missing_ai_key') setKeysOpen(true);
    } finally {
      setBusy(false);
      focusInput();
    }
  };

  const logMissedQuestion = (text) => {
    const question = String(text || '').trim();
    if (question.length < 3) return;
    try {
      fetch('/api/misses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ question }),
        keepalive: true
      }).catch(() => {});
    } catch {
      // Logging a miss must never block or break the chat.
    }
  };

  const localFailureNote = (error) => {
    if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      return 'The local model did not answer in time. Falling back to the next provider.';
    }
    if (error && error.message === 'local_http') {
      return 'The local model returned an error. Falling back to the next provider.';
    }
    return 'The browser blocked the local model request, or the local server did not answer. Falling back to the next provider. If you use Ollama, set OLLAMA_ORIGINS=https://nerdvark.com and restart it; for LM Studio, turn on CORS and start the server.';
  };

  const localIsOn = () => Boolean(localConfig.enabled && localConfig.provider && localConfig.model && LOCAL_PROVIDERS[localConfig.provider]);

  const tryLocalModel = async () => {
    const provider = LOCAL_PROVIDERS[localConfig.provider];
    if (!provider || !localConfig.model) return { ok: false, error: new TypeError('local_not_configured') };
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(`${provider.base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        mode: 'cors',
        signal: controller.signal,
        body: JSON.stringify({
          model: localConfig.model,
          messages: [
            { role: 'system', content: LOCAL_SYSTEM_PROMPT },
            ...buildHistory().map((message) => ({ role: message.role, content: message.content }))
          ],
          stream: false,
          max_tokens: 1200,
          temperature: 0.3
        })
      });
      if (!response.ok) {
        const error = new Error('local_http');
        error.code = `local_status_${response.status}`;
        return { ok: false, error };
      }
      const data = await response.json();
      const reply = data && data.choices && data.choices[0] && data.choices[0].message && typeof data.choices[0].message.content === 'string'
        ? data.choices[0].message.content.trim()
        : '';
      if (!reply) return { ok: false, error: new Error('local_empty') };
      const rawUsage = data.usage || {};
      const inputRaw = rawUsage.prompt_tokens ?? rawUsage.prompt_eval_count;
      const outputRaw = rawUsage.completion_tokens ?? rawUsage.eval_count;
      const hasUsage = Number.isFinite(Number(inputRaw)) && Number.isFinite(Number(outputRaw));
      const usage = hasUsage ? { inputTokens: Math.max(0, Math.round(Number(inputRaw))), outputTokens: Math.max(0, Math.round(Number(outputRaw))) } : null;
      return {
        ok: true,
        reply,
        provider: localConfig.provider,
        model: typeof data.model === 'string' && data.model.trim() ? data.model.trim() : localConfig.model,
        usage
      };
    } catch (error) {
      return { ok: false, error };
    } finally {
      window.clearTimeout(timer);
    }
  };

  const sendToLocalOrFallback = async (text) => {
    hideNote();
    setBusy(true);
    recordHistory('user', text);
    const pending = addPending();
    const local = await tryLocalModel();
    pending.remove();
    setBusy(false);
    if (local.ok) {
      recordHistory('assistant', local.reply);
      const providerLabel = PROVIDER_LABELS[local.provider] || LOCAL_PROVIDERS[local.provider].label;
      const workInfo = {
        kind: 'local',
        label: 'Local AI answer',
        provider: providerLabel,
        model: local.model,
        usage: local.usage,
        costUsd: 0,
        costSource: 'local',
        pricingCheckedOn: null,
        note: '',
        sources: []
      };
      recordWork(workInfo);
      addMessage('assistant', local.reply, {
        tag: 'Local model',
        answerMeta: `Answered by ${providerLabel}${local.model ? ` (${local.model})` : ''} · local, $0.00`,
        work: workInfo
      });
      focusInput();
      return;
    }
    const last = chat.messages[chat.messages.length - 1];
    if (last && last.role === 'user' && last.content === text.slice(0, MAX_STORED_USER_CHARS)) chat.messages.pop();
    const note = localFailureNote(local.error);
    if (chat.aiReady) {
      await sendToAi(text, { userShown: true });
      showNote(note);
    } else {
      addNoMatchLocal(chat.serviceOk ? '' : HEALTH_NOTE, text);
      showNote(note);
      focusInput();
    }
  };

  const sendMessage = async (rawText, options = {}) => {
    const text = String(rawText).trim();
    if (chat.busy) return;
    if (!text) {
      showNote(FREE_UI.emptyInput);
      chatEls.input.focus();
      return;
    }

    hideNote();
    if (options.forceAi) {
      await sendToAi(text, { userShown: options.userShown === true });
      return;
    }

    chatEls.input.value = '';
    autoGrow();
    addMessage('user', text);
    chat.turns += 1;
    updateStarters();

    if (isLiveQuestion(text)) {
      if (chat.aiReady) await sendToAi(text, { userShown: true });
      else addNoMatchLocal(FREE_UI.liveSkipped, text);
      return;
    }

    setBusy(true);
    let match;
    try {
      match = await findFreeMatch(text);
    } catch {
      match = { kind: 'none', matches: [] };
    }
    setBusy(false);

    if (match.kind === 'confident') {
      focusInput();
      addFreeAnswer(match.entry, { originalText: text });
      return;
    }
    if (match.kind === 'close') {
      logMissedQuestion(text);
      focusInput();
      addCloseMatches(match.matches, text);
      return;
    }
    if (match.kind === 'none' || !match.kind) logMissedQuestion(text);
    if (localIsOn()) {
      await sendToLocalOrFallback(text);
      return;
    }
    if (chat.aiReady) {
      await sendToAi(text, { userShown: true });
      return;
    }
    focusInput();
    addNoMatchLocal(chat.serviceOk ? '' : HEALTH_NOTE, text);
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
  if (chatEls.meaningToggle) chatEls.meaningToggle.addEventListener('click', toggleMeaning);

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

  chatEls.keyPickerToggle.addEventListener('click', () => {
    if (chatEls.keyPicker.hidden) openKeyPicker();
    else closeKeyPicker(true);
  });

  chatEls.keyPickerClose.addEventListener('click', () => closeKeyPicker(true));
  chatEls.keyGuideBack.addEventListener('click', showKeyPickerList);
  chatEls.keyGuidePaste.addEventListener('click', () => {
    if (keyGuideActive) openSettingsForKey(keyGuideActive);
  });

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

  /* ---------- Local model (Ollama / LM Studio on this computer) ---------- */
  const localOptionValue = (provider, model) => `${provider}|${model}`;
  const setLocalStatus = (text) => {
    localStatusText = text || '';
    chatEls.localStatus.textContent = localStatusText;
  };
  const localOnMessage = () => `Local model is on: ${LOCAL_PROVIDERS[localConfig.provider].label} · ${localConfig.model}. It is tried first for questions that do not need live web facts.`;

  const saveLocalConfig = () => {
    try {
      window.localStorage.setItem(LOCAL_STORE, JSON.stringify(localConfig));
      return true;
    } catch {
      return false;
    }
  };

  const renderLocalModelOptions = (models, selectedValue) => {
    const select = chatEls.localModel;
    select.textContent = '';
    if (!models.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'No local models found yet';
      select.appendChild(option);
      select.disabled = true;
      return;
    }
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a local model';
    select.appendChild(placeholder);
    models.forEach(({ provider, model }) => {
      const option = document.createElement('option');
      option.value = localOptionValue(provider, model);
      option.textContent = `${LOCAL_PROVIDERS[provider].label} · ${model}`;
      select.appendChild(option);
    });
    select.disabled = false;
    if (selectedValue && models.some((item) => localOptionValue(item.provider, item.model) === selectedValue)) {
      select.value = selectedValue;
    } else {
      select.value = '';
    }
  };

  const syncLocalUi = () => {
    const hasSaved = Boolean(localConfig.provider && localConfig.model);
    const savedValue = hasSaved ? localOptionValue(localConfig.provider, localConfig.model) : '';
    let models = localDetected.slice();
    if (hasSaved && !models.some((item) => localOptionValue(item.provider, item.model) === savedValue)) {
      models = [{ provider: localConfig.provider, model: localConfig.model }, ...models];
    }
    if (!models.length) renderLocalModelOptions([], '');
    else renderLocalModelOptions(models, savedValue || localOptionValue(models[0].provider, models[0].model));
    const canEnable = models.length > 0 && Boolean(chatEls.localModel.value);
    chatEls.localEnabled.disabled = !canEnable;
    chatEls.localEnabled.checked = Boolean(canEnable && localConfig.enabled);
    if (localConfig.enabled && chatEls.localEnabled.checked) {
      chatEls.localStatus.textContent = localOnMessage();
    } else if (!localStatusText) {
      chatEls.localStatus.textContent = '';
    } else {
      chatEls.localStatus.textContent = localStatusText;
    }
  };

  const readLocalSelect = () => {
    const value = chatEls.localModel.value || '';
    const split = value.indexOf('|');
    if (split < 1) return null;
    const provider = value.slice(0, split);
    const model = value.slice(split + 1);
    if (!LOCAL_PROVIDERS[provider] || !MODEL_NAME_PATTERN.test(model)) return null;
    return { provider, model };
  };

  const findLocalModels = async () => {
    const button = chatEls.localFind;
    if (button.disabled) return;
    const original = button.textContent;
    button.disabled = true;
    button.textContent = 'Checking…';
    setLocalStatus('Checking this computer for Ollama (127.0.0.1:11434) and LM Studio (127.0.0.1:1234)…');
    const findings = [];
    const probe = async (name) => {
      const provider = LOCAL_PROVIDERS[name];
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      try {
        const response = await fetch(`${provider.base}${provider.probe}`, {
          headers: { 'Accept': 'application/json' },
          mode: 'cors',
          cache: 'no-store',
          signal: controller.signal
        });
        if (!response.ok) return;
        const data = await response.json();
        const rawModels = name === 'ollama'
          ? (Array.isArray(data?.models) ? data.models.map((item) => item?.name) : [])
          : (Array.isArray(data?.data) ? data.data.map((item) => item?.id) : []);
        for (const raw of rawModels) {
          if (typeof raw !== 'string') continue;
          const model = raw.trim();
          if (!model || !MODEL_NAME_PATTERN.test(model)) continue;
          const key = localOptionValue(name, model);
          if (!findings.some((item) => localOptionValue(item.provider, item.model) === key)) findings.push({ provider: name, model });
          if (findings.length >= 20) break;
        }
      } catch {
        // Blocked by the browser, CORS, permission or not running: reported below.
      } finally {
        window.clearTimeout(timer);
      }
    };
    await Promise.all([probe('ollama'), probe('lmstudio')]);
    button.textContent = original;
    button.disabled = false;
    localDetected = findings;
    localStatusText = '';
    if (!findings.length) {
      localConfig.enabled = false;
      saveLocalConfig();
      setLocalStatus('No local model answered. The browser may have blocked the local request, or Ollama / LM Studio is not running. If the browser asks for local network access, allow it. For Ollama, set OLLAMA_ORIGINS=https://nerdvark.com and restart it. For LM Studio, turn on CORS in the server settings and start the server. Free answers and API keys still work.');
      syncLocalUi();
      return;
    }
    const savedValue = localConfig.provider && localConfig.model ? localOptionValue(localConfig.provider, localConfig.model) : '';
    const stillThere = savedValue && findings.some((item) => localOptionValue(item.provider, item.model) === savedValue);
    const chosen = stillThere ? { provider: localConfig.provider, model: localConfig.model } : findings[0];
    localConfig = { enabled: Boolean(stillThere && localConfig.enabled), provider: chosen.provider, model: chosen.model };
    saveLocalConfig();
    const providersFound = [...new Set(findings.map((item) => LOCAL_PROVIDERS[item.provider].label))].join(' and ');
    setLocalStatus(`Found ${findings.length} local model${findings.length === 1 ? '' : 's'} in ${providersFound}. Choose one, then tick Use local model first. Only 127.0.0.1 on this computer is checked.`);
    syncLocalUi();
  };

  chatEls.localFind.addEventListener('click', findLocalModels);
  chatEls.localModel.addEventListener('change', () => {
    const chosen = readLocalSelect();
    if (!chosen) return;
    localConfig.provider = chosen.provider;
    localConfig.model = chosen.model;
    localConfig.enabled = Boolean(chatEls.localEnabled.checked);
    if (!saveLocalConfig()) {
      setLocalStatus('This browser would not save the local model choice. Check that site storage is allowed.');
      return;
    }
    setLocalStatus(localConfig.enabled ? localOnMessage() : 'Local model is off. Free answers and API keys are used.');
  });
  chatEls.localEnabled.addEventListener('change', () => {
    if (chatEls.localEnabled.checked) {
      const chosen = readLocalSelect();
      if (!chosen) {
        chatEls.localEnabled.checked = false;
        setLocalStatus('Press Find local models and choose a model first.');
        return;
      }
      localConfig = { enabled: true, provider: chosen.provider, model: chosen.model };
      if (!saveLocalConfig()) {
        localConfig.enabled = false;
        chatEls.localEnabled.checked = false;
        setLocalStatus('This browser would not save the local model choice. Check that site storage is allowed.');
        return;
      }
      setLocalStatus(localOnMessage());
    } else {
      localConfig.enabled = false;
      if (!saveLocalConfig()) {
        localConfig.enabled = true;
        chatEls.localEnabled.checked = true;
        setLocalStatus('This browser would not save the local model choice. Check that site storage is allowed.');
        return;
      }
      setLocalStatus('Local model is off. Free answers and API keys are used.');
    }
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

  buildKeyPicker();
  buildStarters();
  addGreeting();
  autoGrow();
  updateStarters();
  if (chatEls.guideTip) chatEls.guideTip.textContent = GUIDE_PROVIDERS[guideProvider].tip;
  refreshKeyUi();
  syncLocalUi();
  updateMeaningUi();
  applyReadiness();
  renderWorkTotal();
  checkHealth();

  const applyAskHandoff = () => {
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }
    const ask = (params.get('ask') || '').trim().slice(0, 1500);
    if (!ask) return;
    chatEls.input.value = ask;
    autoGrow();
    openChat(chatEls.launcher);
    chatEls.input.focus({ preventScroll: true });
    try {
      params.delete('ask');
      const rest = params.toString();
      const next = `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash || ''}`;
      window.history.replaceState(null, '', next);
    } catch {
      // The pre-filled question is enough if the browser blocks history updates.
    }
  };

  applyAskHandoff();
})();
