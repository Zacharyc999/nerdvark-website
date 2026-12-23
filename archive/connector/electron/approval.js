(function () {
  'use strict';

  const bridge = window.connectorBridge;
  const $ = (id) => document.getElementById(id);

  let current = null;
  let countdownTimer = null;
  let answered = false;

  function setExpiredIfNeeded() {
    if (!current) return false;
    const remaining = Math.max(0, current.expiresAt - Date.now());
    const totalSeconds = Math.ceil(remaining / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    const badge = $('countdown');
    badge.textContent = remaining > 0 ? `Expires in ${minutes}:${seconds}` : 'Expired';
    if (remaining <= 0) {
      badge.className = 'badge offline';
      if (!answered) {
        $('allow-button').disabled = true;
        const message = $('approval-message');
        message.textContent = 'This request has expired. Press Deny or close this window; nothing will be sent.';
        message.className = 'message info';
        message.hidden = false;
      }
      return true;
    }
    return false;
  }

  function finish(decision) {
    if (answered) return;
    answered = true;
    if (countdownTimer) clearInterval(countdownTimer);
    $('allow-button').disabled = true;
    $('deny-button').disabled = true;
    $('approval-message').hidden = true;
    const message = $('approval-message');
    if (decision === 'allow_once') {
      message.textContent = 'Sending only the snippets above…';
    } else {
      message.textContent = 'Denying. Nothing will be sent.';
    }
    message.className = 'message info';
    message.hidden = false;
    bridge.respondApproval(decision);
  }

  function render(payload) {
    current = payload;
    answered = false;
    $('device-line').textContent = `Computer: ${payload.deviceName || 'This computer'} \u00b7 Folder label: ${payload.folderLabel || 'not shared'}`;
    $('question').textContent = payload.question || '';
    const list = $('snippet-list');
    list.replaceChildren();
    const snippets = Array.isArray(payload.snippets) ? payload.snippets : [];
    snippets.forEach((snippet, index) => {
      const card = document.createElement('article');
      card.className = 'snippet-card';
      const head = document.createElement('div');
      head.className = 'snippet-head';
      const file = document.createElement('span');
      file.className = 'snippet-file';
      file.textContent = snippet.file || 'file';
      const number = document.createElement('span');
      number.className = 'snippet-number';
      number.textContent = `Snippet ${index + 1} of ${snippets.length} \u00b7 ${String(snippet.text || '').length} characters`;
      head.append(file, number);
      const text = document.createElement('div');
      text.className = 'snippet-text';
      text.textContent = snippet.text || '';
      card.append(head, text);
      list.append(card);
    });
    $('deny-button').disabled = false;
    $('allow-button').disabled = false;
    $('approval-message').hidden = true;
    setExpiredIfNeeded();
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
      if (setExpiredIfNeeded()) clearInterval(countdownTimer);
    }, 500);
    $('deny-button').focus();
  }

  $('allow-button').addEventListener('click', () => {
    if (setExpiredIfNeeded()) return;
    finish('allow_once');
  });
  $('deny-button').addEventListener('click', () => finish('deny'));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !answered) {
      event.preventDefault();
      finish('deny');
    }
    // Enter does not approve. The safe default (Deny) has focus, and an explicit click on Allow once is required.
    if (event.key === 'Enter' && document.activeElement === $('allow-button') && !answered) {
      event.preventDefault();
      $('allow-button').click();
    }
  });

  bridge.onApproval((payload) => render(payload));
})();
