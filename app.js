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
          <button class="chat-icon-btn" id="new-chat" type="button" aria-label="Start a new chat" title="New chat">
            <svg class="icon" aria-hidden="true"><use href="#i-replay"></use></svg>
          </button>
          <button class="chat-icon-btn chat-close" id="chat-close" type="button" aria-label="Close chat" title="Close">
            <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
          </button>
        </div>
      </header>

      <div class="chat-body">
        <div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-relevant="additions text" aria-label="Chat with Nerdvark" tabindex="0"></div>
        <div class="chat-compose">
          <div class="chat-starters" id="chat-starters" role="group" aria-label="Suggested questions">
            <button class="chat-chip" type="button" data-prompt="What is Nerdvark?">What is Nerdvark?</button>
            <button class="chat-chip" type="button" data-prompt="What can you help me with?">What can you do?</button>
            <button class="chat-chip" type="button" data-prompt="What’s new in AI this week? Give me three updates with sources.">What’s new in AI this week?</button>
            <button class="chat-chip" type="button" data-prompt="How do you research an answer and check your sources?">How do you research?</button>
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
    suggestions: $$('.chat-chip'),
    triggers: $$('[data-chat-open]')
  };

  chatEls.triggers.forEach((trigger) => {
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'chat-dialog');
  });

  const GREETING = 'Hi, I’m Nerdvark. Ask me anything — a quick fact, a stubborn bug, a messy plan. I’ll search the web when it helps, show my sources and tell you what I can’t check.';
  const ERROR_MESSAGE = 'Nerdvark could not answer just now. Please try again in a moment.';
  const MAX_HISTORY = 10;
  const MAX_HISTORY_CHARS = 15000;
  const MAX_INPUT_HEIGHT = 120;
  const MAX_SOURCES = 10;
  const MAX_SUGGESTION_CHARS = 50000;

  const chat = {
    messages: [],
    busy: false,
    ready: false
  };
  let lastTrigger = null;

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

  const setReady = (ready) => {
    chat.ready = ready;
    chatEls.state.classList.toggle('is-live', ready);
    chatEls.state.classList.toggle('is-off', !ready);
    chatEls.stateText.textContent = ready ? 'Live now' : 'Unavailable';
    if (!ready) showNote('Chat is not available right now. Please try again soon.');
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
        body: JSON.stringify({ messages: buildHistory() })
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
        throw new Error(message);
      }

      pending.remove();
      const reply = data.reply.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ').trim();
      const sources = cleanSources(data.sources);
      const suggestionsHtml = cleanSuggestionHtml(data.searchSuggestions);
      const researched = data.researched === true || sources.length > 0;
      const researchUnavailable = data.researchUnavailable === true;
      chat.messages.push({ role: 'assistant', content: reply });
      addMessage('assistant', reply, { researched, sources, suggestionsHtml, researchUnavailable });
    } catch (error) {
      pending.remove();
      const message = error instanceof TypeError ? ERROR_MESSAGE : (error.message || ERROR_MESSAGE);
      addMessage('assistant', message, { error: true });
      showNote(message);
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
      setReady(data?.chat === true);
    } catch {
      setReady(false);
    } finally {
      window.clearTimeout(timer);
    }
  };

  addGreeting();
  autoGrow();
  updateStarters();
  setBusy(false);
  checkHealth();
})();
