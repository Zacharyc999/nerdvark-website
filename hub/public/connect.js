(function () {
  'use strict';

  const { api, formatDateTime, setBusy, setMessage } = window.NVHub;
  const $ = (id) => document.getElementById(id);
  const SECTIONS = ['connect-loading', 'connect-code', 'connect-signin', 'connect-error', 'connect-confirm', 'connect-done'];

  const params = new URLSearchParams(window.location.search);
  const rawCode = (params.get('code') || '').trim();
  const code = rawCode.toUpperCase();

  function show(id) {
    for (const section of SECTIONS) $(section).hidden = section !== id;
  }

  function showError(message) {
    $('connect-error-text').textContent = message;
    show('connect-error');
  }

  function showSignIn(linkCode) {
    $('signin-link').href = '/?next=' + encodeURIComponent('/connect?code=' + encodeURIComponent(linkCode));
    show('connect-signin');
  }

  function showCodeForm(message) {
    show('connect-code');
    const input = $('pair-code');
    if (code && !input.value) input.value = code;
    setMessage($('code-message'), message || '', 'error');
    if (!message) input.focus();
  }

  $('code-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = $('pair-code').value.trim();
    if (!value) {
      setMessage($('code-message'), 'Enter the 8-character code shown in the connector window.', 'error');
      $('pair-code').focus();
      return;
    }
    window.location.assign('/connect?code=' + encodeURIComponent(value));
  });

  $('try-another').addEventListener('click', () => {
    window.history.replaceState(null, '', '/connect');
    $('pair-code').value = '';
    showCodeForm('');
  });

  async function init() {
    if (!code) {
      showCodeForm('');
      return;
    }
    if (code.length > 20 || /[^A-Z0-9-]/.test(code)) {
      showError('That pairing code does not look right. Check the code in the connector window and try again.');
      return;
    }
    try {
      await api('/api/me');
    } catch (error) {
      if (error.status === 401) {
        showSignIn(rawCode);
        return;
      }
      showError(error.message || 'Could not reach the Hub. Check your connection and try again.');
      return;
    }

    let info;
    try {
      info = await api('/api/devices/pair/lookup', { method: 'POST', body: { code: code } });
    } catch (error) {
      if (error.status === 401) {
        showSignIn(rawCode);
        return;
      }
      showError(error.message || 'This pairing code is not valid or has expired. Start again from the connector on your computer.');
      return;
    }

    const normalized = code.replace(/[^A-Z0-9]/g, '');
    $('confirm-name').textContent = info.deviceName;
    $('confirm-folder').textContent = info.folderLabel || 'Not shared with the Hub (stays on your computer)';
    $('confirm-code').textContent = normalized.length === 8 ? `${normalized.slice(0, 4)}-${normalized.slice(4)}` : code;
    $('confirm-expires').textContent = formatDateTime(info.expiresAt);
    const approveButton = $('approve-button');
    if (info.status === 'approved') {
      setMessage($('confirm-message'), 'This computer was already approved from your account. If the connector did not finish connecting, press Approve connection again.', 'info');
    }
    show('connect-confirm');

    approveButton.addEventListener('click', async () => {
      setBusy(approveButton, true, 'Approving\u2026');
      try {
        await api('/api/devices/pair/approve', { method: 'POST', body: { code: code } });
        $('done-text').textContent = `${info.deviceName} is now linked to your account. Finish connecting in the Nerdvark Connector window on that computer.`;
        show('connect-done');
      } catch (error) {
        if (error.status === 401) {
          showSignIn(rawCode);
          return;
        }
        setMessage($('confirm-message'), error.message || 'Could not approve this computer. Start again from the connector.', 'error');
        setBusy(approveButton, false);
      }
    });
  }

  init();
})();
