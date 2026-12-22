(function () {
  'use strict';

  const { api, deviceInfo, passkeyErrorMessage, formatDateTime, safeNextPath, setBusy, setMessage, el } = window.NVHub;
  const $ = (id) => document.getElementById(id);
  const swa = window.SimpleWebAuthnBrowser;

  const loadingView = $('loading');
  const authView = $('auth-view');
  const dashboard = $('dashboard');
  const authMessage = $('auth-message');
  const dashMessage = $('dash-message');
  const recoveryPanel = $('recovery-panel');
  const recoveryList = $('recovery-list');
  const continueLink = $('recovery-continue');

  let shownRecoveryCodes = [];
  let pendingNext = safeNextPath();

  const AUTH_TABS = [
    { name: 'signin', tab: 'tab-signin', panel: 'panel-signin', input: 'signin-username' },
    { name: 'signup', tab: 'tab-signup', panel: 'panel-signup', input: 'signup-username' },
    { name: 'recovery', tab: 'tab-recovery', panel: 'panel-recovery', input: 'recovery-username' }
  ];

  function showAuthTab(name) {
    for (const item of AUTH_TABS) {
      const active = item.name === name;
      const tab = $(item.tab);
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      $(item.panel).hidden = !active;
    }
    setMessage(authMessage, '');
  }

  function enterAuth(message, kind) {
    loadingView.hidden = true;
    dashboard.hidden = true;
    authView.hidden = false;
    setMessage(authMessage, message || '', kind || 'info');
  }

  function hideRecoveryPanel() {
    shownRecoveryCodes = [];
    recoveryList.replaceChildren();
    recoveryPanel.hidden = true;
    continueLink.hidden = true;
  }

  function resetSignedOut(message, kind) {
    hideRecoveryPanel();
    $('device-list').replaceChildren();
    $('passkey-list').replaceChildren();
    $('audit-list').replaceChildren();
    $('delete-confirm').value = '';
    $('signin-username').value = '';
    $('signup-owner-code').value = '';
    setMessage(dashMessage, '');
    showAuthTab('signin');
    enterAuth(message || '', kind || 'info');
  }

  function redirectAfterAuth() {
    if (pendingNext) {
      window.location.assign(pendingNext);
      return true;
    }
    return false;
  }

  function showRecoveryCodes(codes, isNew) {
    shownRecoveryCodes = codes.slice();
    recoveryList.replaceChildren();
    for (const code of codes) recoveryList.append(el('code', '', code));
    recoveryPanel.hidden = false;
    if (isNew && pendingNext) {
      continueLink.href = pendingNext;
      continueLink.hidden = false;
    } else {
      continueLink.hidden = true;
    }
    if (isNew) recoveryPanel.scrollIntoView({ block: 'start' });
  }

  // ---------- Passkey and recovery auth ----------

  async function handleSignIn(event) {
    event.preventDefault();
    const input = $('signin-username');
    const username = input.value.trim();
    setMessage(authMessage, '');
    if (!username) {
      setMessage(authMessage, 'Enter your username first.', 'error');
      input.focus();
      return;
    }
    if (!swa || typeof swa.startAuthentication !== 'function') {
      setMessage(authMessage, 'The passkey helper did not load. Reload the page and try again.', 'error');
      return;
    }
    const button = $('signin-button');
    setBusy(button, true, 'Waiting for your passkey\u2026');
    try {
      const start = await api('/api/auth/login/options', { method: 'POST', body: { username: username } });
      let assertion;
      try {
        assertion = await swa.startAuthentication({ optionsJSON: start.options });
      } catch (error) {
        setMessage(authMessage, passkeyErrorMessage(error, 'The passkey sign-in did not finish. Try again.'), 'error');
        return;
      }
      await api('/api/auth/login/verify', { method: 'POST', body: Object.assign(deviceInfo(), { flowId: start.flowId, response: assertion }) });
      if (!redirectAfterAuth()) await loadDashboard();
    } catch (error) {
      setMessage(authMessage, error.message || 'Sign in failed. Try again.', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleSignUp(event) {
    event.preventDefault();
    const input = $('signup-username');
    const username = input.value.trim();
    setMessage(authMessage, '');
    if (!username) {
      setMessage(authMessage, 'Choose a username first.', 'error');
      input.focus();
      return;
    }
    if (!swa || typeof swa.startRegistration !== 'function') {
      setMessage(authMessage, 'The passkey helper did not load. Reload the page and try again.', 'error');
      return;
    }
    const ownerCode = $('signup-owner-code').value.trim();
    const button = $('signup-button');
    setBusy(button, true, 'Creating your passkey\u2026');
    try {
      const start = await api('/api/auth/register/options', { method: 'POST', body: Object.assign(deviceInfo(), { username: username, ownerSetupCode: ownerCode || undefined }) });
      let attestation;
      try {
        attestation = await swa.startRegistration({ optionsJSON: start.options });
      } catch (error) {
        setMessage(authMessage, passkeyErrorMessage(error, 'Passkey setup did not finish. Try again.'), 'error');
        return;
      }
      const result = await api('/api/auth/register/verify', { method: 'POST', body: Object.assign(deviceInfo(), { flowId: start.flowId, response: attestation }) });
      setMessage(authMessage, '');
      const loaded = await loadDashboard();
      if (loaded) {
        setMessage(dashMessage, 'Welcome! Your account is ready. Save your recovery codes below.', 'ok');
        showRecoveryCodes(result.recoveryCodes, true);
      }
    } catch (error) {
      setMessage(authMessage, error.message || 'Account creation failed. Try again.', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleRecovery(event) {
    event.preventDefault();
    const username = $('recovery-username').value.trim();
    const code = $('recovery-code').value.trim();
    setMessage(authMessage, '');
    if (!username || !code) {
      setMessage(authMessage, 'Enter your username and one recovery code.', 'error');
      (username ? $('recovery-code') : $('recovery-username')).focus();
      return;
    }
    const button = $('recovery-button');
    setBusy(button, true, 'Checking code\u2026');
    try {
      await api('/api/auth/recovery', { method: 'POST', body: Object.assign(deviceInfo(), { username: username, code: code }) });
      $('recovery-code').value = '';
      if (!redirectAfterAuth()) {
        await loadDashboard();
        setMessage(dashMessage, 'Signed in with a recovery code. That code will not work again.', 'ok');
      }
    } catch (error) {
      setMessage(authMessage, error.message || 'That recovery code did not work. Try again.', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleLogout() {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch {
      // Signing out locally still clears the screen; the server session will expire on its own.
    }
    pendingNext = null;
    resetSignedOut('You are signed out.', 'info');
  }

  // ---------- Dashboard ----------

  function describeAudit(event) {
    const meta = event.meta || {};
    const count = Number(meta.snippetCount) || 0;
    const plural = count === 1 ? 'snippet' : 'snippets';
    const deviceSuffix = meta.deviceName ? `: ${meta.deviceName}` : '';
    const reasons = {
      device_revoked: 'the computer was disconnected',
      account_deleted: 'the account was deleted',
      client_closed: 'the page was closed',
      server_closed: 'the Hub restarted'
    };
    const providers = { gemini: 'Gemini', groq: 'Groq', fake: 'test provider', ollama: 'Ollama (local)' };
    switch (event.type) {
      case 'account.created':
        return 'Account created';
      case 'account.owner_granted':
        return 'Owner role granted';
      case 'admin.recheck':
        return 'Owner passkey check passed';
      case 'session.login':
        return 'Signed in with a passkey';
      case 'session.recovery_used':
        return 'Signed in with a recovery code';
      case 'session.logout':
        return 'Signed out';
      case 'passkey.added':
        return 'Passkey added';
      case 'passkey.removed':
        return 'Passkey removed';
      case 'recovery_codes.regenerated':
        return 'New recovery codes generated';
      case 'device.pairing_approved':
        return `Computer pairing approved${deviceSuffix}`;
      case 'device.paired':
        return `Computer connected${deviceSuffix}`;
      case 'device.revoked':
        return `Computer disconnected${deviceSuffix}`;
      case 'question.asked':
        return 'Question sent to your computer';
      case 'question.approved':
        return `You approved ${count} ${plural} to share`;
      case 'question.denied':
        return 'You denied a request; nothing shared';
      case 'question.no_matches':
        return 'No matching text found; nothing shared';
      case 'question.expired':
        return 'Request expired; nothing shared';
      case 'question.cancelled':
        return `Request cancelled (${reasons[meta.reason] || 'stopped'}); nothing shared`;
      case 'question.answered':
        return `Answer made from ${count} approved ${plural}${meta.provider ? ` via ${providers[meta.provider] || meta.provider}` : ''}`;
      case 'question.ai_failed':
        return 'Answer service failed; approved snippets cleared';
      case 'question.result_rejected':
        return 'A connector result was rejected';
      default:
        return 'Account event';
    }
  }

  function renderAudit(events) {
    const list = $('audit-list');
    list.replaceChildren();
    $('audit-empty').hidden = events.length > 0;
    for (const event of events) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      main.append(
        el('div', 'item-title', describeAudit(event)),
        el('div', 'item-meta', formatDateTime(event.createdAt))
      );
      item.append(main);
      list.append(item);
    }
  }

  function renderDevices(devices) {
    const list = $('device-list');
    list.replaceChildren();
    $('devices-empty').hidden = devices.length > 0;
    if (devices.length === 0) $('how-connect').open = true;
    for (const device of devices) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      const title = el('div', 'item-title');
      title.append(document.createTextNode(device.name));
      title.append(el('span', `badge ${device.online ? 'online' : 'offline'}`, device.online ? 'Online' : 'Offline'));
      const details = [];
      details.push(device.folderLabel ? `Folder label: ${device.folderLabel}` : 'Folder label not shared');
      details.push(device.lastSeenAt ? `Last seen ${formatDateTime(device.lastSeenAt)}` : 'Not seen yet');
      main.append(title, el('div', 'item-meta', details.join(' \u00b7 ')));
      const button = el('button', 'link-danger', 'Disconnect');
      button.type = 'button';
      button.addEventListener('click', () => disconnectDevice(device, button));
      item.append(main, button);
      list.append(item);
    }
  }

  function renderMe(me) {
    $('hello').textContent = `Hello, ${me.user.username}`;
    const passkeyCount = me.passkeys.length;
    $('account-meta').textContent = `Member since ${formatDateTime(me.user.createdAt)} \u00b7 ${passkeyCount} ${passkeyCount === 1 ? 'passkey' : 'passkeys'} \u00b7 ${me.recoveryCodesRemaining} recovery ${me.recoveryCodesRemaining === 1 ? 'code' : 'codes'} left`;
    const existingAdminLink = $('admin-link');
    if (me.user.role === 'owner') {
      if (!existingAdminLink) {
        const adminLink = el('a', 'button secondary', 'Owner admin');
        adminLink.id = 'admin-link';
        adminLink.href = '/admin';
        const logoutButton = $('logout-button');
        logoutButton.parentNode.insertBefore(adminLink, logoutButton);
      }
    } else if (existingAdminLink) {
      existingAdminLink.remove();
    }
    const list = $('passkey-list');
    list.replaceChildren();
    for (const passkey of me.passkeys) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      main.append(
        el('div', 'item-title', passkey.backedUp ? 'Synced passkey' : 'Device passkey'),
        el('div', 'item-meta', `Added ${formatDateTime(passkey.createdAt)} \u00b7 Last used ${passkey.lastUsedAt ? formatDateTime(passkey.lastUsedAt) : 'never'}`)
      );
      item.append(main);
      if (me.passkeys.length > 1) {
        const button = el('button', 'link-danger', 'Remove');
        button.type = 'button';
        button.addEventListener('click', () => removePasskey(passkey, button));
        item.append(button);
      }
      list.append(item);
    }
    if (me.passkeys.length <= 1) {
      list.append(el('li', 'item-meta', 'You need at least one passkey. Add another before removing this one.'));
    }
    $('recovery-remaining').textContent = me.recoveryCodesRemaining === 0
      ? 'No recovery codes left. Generate a new set now so you do not lose access.'
      : `${me.recoveryCodesRemaining} of 10 one-time recovery codes left.`;
  }

  async function loadDashboard(preloadedMe) {
    let me = preloadedMe;
    if (!me) {
      try {
        me = await api('/api/me');
      } catch (error) {
        if (error.status === 401) {
          resetSignedOut('Your session ended. Sign in again.', 'info');
          return false;
        }
        throw error;
      }
    }
    loadingView.hidden = true;
    authView.hidden = true;
    dashboard.hidden = false;
    renderMe(me);
    try {
      const [deviceData, auditData] = await Promise.all([api('/api/devices'), api('/api/audit?limit=50')]);
      renderDevices(deviceData.devices);
      renderAudit(auditData.events);
      return true;
    } catch (error) {
      if (error.status === 401) {
        resetSignedOut('Your session ended. Sign in again.', 'info');
        return false;
      }
      setMessage(dashMessage, `Some account details could not load: ${error.message}`, 'error');
      return false;
    }
  }

  async function disconnectDevice(device, button) {
    const ok = window.confirm(`Disconnect "${device.name}"? Pending questions will stop, and the connector must be paired again to reconnect.`);
    if (!ok) return;
    setBusy(button, true, 'Disconnecting\u2026');
    try {
      await api(`/api/devices/${encodeURIComponent(device.id)}`, { method: 'DELETE' });
      setMessage(dashMessage, `"${device.name}" was disconnected.`, 'ok');
      await loadDashboard();
    } catch (error) {
      if (error.status === 401) return resetSignedOut('Your session ended. Sign in again.', 'info');
      setMessage(dashMessage, error.message || 'Could not disconnect that computer.', 'error');
      setBusy(button, false);
    }
  }

  async function removePasskey(passkey, button) {
    const ok = window.confirm('Remove this passkey from your account? You will need another passkey or a recovery code to sign in.');
    if (!ok) return;
    setBusy(button, true, 'Removing\u2026');
    try {
      await api(`/api/account/passkeys/${encodeURIComponent(passkey.id)}`, { method: 'DELETE' });
      setMessage(dashMessage, 'The passkey was removed.', 'ok');
      await loadDashboard();
    } catch (error) {
      if (error.status === 401) return resetSignedOut('Your session ended. Sign in again.', 'info');
      setMessage(dashMessage, error.message || 'Could not remove that passkey.', 'error');
      setBusy(button, false);
    }
  }

  async function handleAddPasskey() {
    if (!swa || typeof swa.startRegistration !== 'function') {
      setMessage(dashMessage, 'The passkey helper did not load. Reload the page and try again.', 'error');
      return;
    }
    const button = $('add-passkey');
    setBusy(button, true, 'Waiting for your new passkey\u2026');
    setMessage(dashMessage, '');
    try {
      const start = await api('/api/auth/passkey/options', { method: 'POST', body: {} });
      let attestation;
      try {
        attestation = await swa.startRegistration({ optionsJSON: start.options });
      } catch (error) {
        setMessage(dashMessage, passkeyErrorMessage(error, 'The new passkey was not created. Try again.'), 'error');
        return;
      }
      await api('/api/auth/passkey/verify', { method: 'POST', body: { flowId: start.flowId, response: attestation } });
      setMessage(dashMessage, 'A new passkey was added to your account.', 'ok');
      await loadDashboard();
    } catch (error) {
      if (error.status === 401) return resetSignedOut('Your session ended. Sign in again.', 'info');
      setMessage(dashMessage, error.message || 'Could not add a passkey.', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleRegenerateRecovery() {
    const ok = window.confirm('Generate 10 new recovery codes? All old recovery codes will stop working immediately.');
    if (!ok) return;
    const button = $('regenerate-recovery');
    setBusy(button, true, 'Generating\u2026');
    try {
      const result = await api('/api/account/recovery-codes', { method: 'POST', body: {} });
      const loaded = await loadDashboard();
      if (loaded) {
        setMessage(dashMessage, 'New recovery codes are ready. Old codes no longer work.', 'ok');
        showRecoveryCodes(result.recoveryCodes, false);
      }
    } catch (error) {
      if (error.status === 401) return resetSignedOut('Your session ended. Sign in again.', 'info');
      setMessage(dashMessage, error.message || 'Could not generate new recovery codes.', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleDeleteAccount(event) {
    event.preventDefault();
    const confirmInput = $('delete-confirm');
    const confirm = confirmInput.value.trim();
    setMessage(dashMessage, '');
    if (!confirm) {
      setMessage(dashMessage, 'Type your username to confirm deletion.', 'error');
      confirmInput.focus();
      return;
    }
    const ok = window.confirm('Delete your account permanently? This removes your passkeys, recovery codes, connected computers and audit log. This cannot be undone.');
    if (!ok) return;
    const button = $('delete-form').querySelector('button[type="submit"]');
    setBusy(button, true, 'Deleting\u2026');
    try {
      await api('/api/account/delete', { method: 'POST', body: { confirm: confirm } });
      pendingNext = null;
      resetSignedOut('Your account was deleted. Connected computers were disconnected.', 'ok');
    } catch (error) {
      if (error.status === 401) return resetSignedOut('Your session ended. Sign in again.', 'info');
      setMessage(dashMessage, error.message || 'Could not delete the account.', 'error');
      setBusy(button, false);
    }
  }

  async function handleCopyRecovery() {
    if (shownRecoveryCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(shownRecoveryCodes.join('\n'));
      setMessage(dashMessage, 'Recovery codes copied to the clipboard. Paste them somewhere safe and offline.', 'ok');
    } catch (error) {
      setMessage(dashMessage, 'Could not copy automatically. Select the codes and copy them manually.', 'error');
    }
  }

  function handleDismissRecovery() {
    hideRecoveryPanel();
    if (pendingNext) {
      const target = pendingNext;
      pendingNext = null;
      window.location.assign(target);
    } else {
      setMessage(dashMessage, 'Recovery codes hidden. They will not be shown again.', 'info');
    }
  }

  // ---------- Wiring ----------

  for (const item of AUTH_TABS) {
    $(item.tab).addEventListener('click', () => {
      showAuthTab(item.name);
      $(item.input).focus();
    });
  }

  $('panel-signin').addEventListener('submit', handleSignIn);
  $('panel-signup').addEventListener('submit', handleSignUp);
  $('panel-recovery').addEventListener('submit', handleRecovery);
  $('logout-button').addEventListener('click', handleLogout);
  $('add-passkey').addEventListener('click', handleAddPasskey);
  $('regenerate-recovery').addEventListener('click', handleRegenerateRecovery);
  $('delete-form').addEventListener('submit', handleDeleteAccount);
  $('copy-recovery').addEventListener('click', handleCopyRecovery);
  $('dismiss-recovery').addEventListener('click', handleDismissRecovery);
  $('refresh-devices').addEventListener('click', async () => {
    try {
      const data = await api('/api/devices');
      renderDevices(data.devices);
    } catch (error) {
      if (error.status === 401) return resetSignedOut('Your session ended. Sign in again.', 'info');
      setMessage(dashMessage, error.message || 'Could not refresh computers.', 'error');
    }
  });
  $('refresh-audit').addEventListener('click', async () => {
    try {
      const data = await api('/api/audit?limit=50');
      renderAudit(data.events);
    } catch (error) {
      if (error.status === 401) return resetSignedOut('Your session ended. Sign in again.', 'info');
      setMessage(dashMessage, error.message || 'Could not refresh the audit log.', 'error');
    }
  });

  async function init() {
    try {
      const me = await api('/api/me');
      await loadDashboard(me);
    } catch (error) {
      loadingView.hidden = true;
      if (error.status === 401) {
        enterAuth('', 'info');
      } else {
        enterAuth(error.message || 'Could not load the Hub. Try again.', 'error');
      }
    }
  }

  init();
})();
