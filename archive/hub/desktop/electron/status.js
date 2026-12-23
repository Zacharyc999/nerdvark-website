(function () {
  'use strict';

  const bridge = window.hubBridge;
  const $ = (id) => document.getElementById(id);
  let snapshot = null;
  let formDirty = false;
  let pendingAddressChange = null;
  let settingsBusy = false;

  function showMessage(id, text, isError) {
    const box = $(id);
    if (!box) return;
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${isError ? 'error' : 'info'}`;
  }

  function normalizedAddress(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
      const url = new URL(candidate);
      if ((url.pathname && url.pathname !== '/') || url.search || url.hash || url.username || url.password) return '';
      return url.origin.toLowerCase();
    } catch {
      return '';
    }
  }

  function savedAddress() {
    return snapshot && snapshot.hubAddress ? String(snapshot.hubAddress).toLowerCase() : '';
  }

  function updateAddressDiffHint() {
    const hint = $('address-diff-hint');
    if (!hint) return;
    const saved = savedAddress();
    const typed = normalizedAddress($('hub-address').value);
    if (!saved || !typed || typed === saved) {
      hint.hidden = true;
      hint.textContent = '';
      return;
    }
    hint.textContent = `New Hub address: ${typed}. The saved address is ${saved}. Old passkeys and cookies stop working at ${typed}. Click Save settings to review and confirm.`;
    hint.hidden = false;
  }

  function hideAddressConfirm({ restore = false } = {}) {
    pendingAddressChange = null;
    const box = $('address-confirm');
    if (box) box.hidden = true;
    if (restore) {
      formDirty = false;
      $('tunnel-token').value = '';
      if (snapshot) $('hub-address').value = snapshot.hubAddress || '';
    }
  }

  function showAddressConfirm(from, to) {
    pendingAddressChange = {
      hubAddress: $('hub-address').value.trim(),
      tunnelToken: $('tunnel-token').value.trim(),
      from,
      to
    };
    $('address-confirm-title').textContent = `Change the Hub address to ${to}?`;
    $('address-confirm-text').textContent = `The saved address is ${from}. Old passkeys and cookies stop working at ${to}. After the Hub restarts, open ${to} and sign in again. If you do not have a passkey at the new address yet, use the owner setup code shown in this window. The tunnel token stays saved when its box is blank.`;
    $('address-confirm').hidden = false;
    const confirmButton = $('confirm-address-change');
    if (confirmButton) confirmButton.focus();
  }

  function badgeClass(ok, warning) {
    if (ok) return 'badge online';
    if (warning) return 'badge warning';
    return 'badge offline';
  }

  function render() {
    if (!snapshot) return;

    const versionBox = $('app-version');
    if (versionBox) versionBox.textContent = snapshot.version ? `Version ${snapshot.version}` : '';

    const hubBadge = $('hub-badge');
    hubBadge.textContent = snapshot.hub.label;
    hubBadge.className = badgeClass(snapshot.hub.ok, snapshot.configured && snapshot.hub.process === 'running');
    const tunnelBadge = $('tunnel-badge');
    tunnelBadge.textContent = snapshot.tunnel.label;
    tunnelBadge.className = badgeClass(snapshot.tunnel.ok, snapshot.tunnelTokenSaved && snapshot.tunnel.process === 'running');

    const addressBox = $('public-address');
    addressBox.textContent = snapshot.publicUrl || 'Not set yet';
    addressBox.classList.toggle('empty', !snapshot.publicUrl);
    $('open-hub').disabled = !snapshot.publicUrl;
    $('copy-address').disabled = !snapshot.publicUrl;
    $('open-site-updates').disabled = !snapshot.publicUrl;
    $('open-site-updates-browser').disabled = !snapshot.publicUrl;

    $('hub-status').textContent = snapshot.hub.label;
    $('tunnel-status').textContent = snapshot.tunnel.label;
    const hubError = $('hub-error');
    hubError.textContent = snapshot.hub.error || '';
    hubError.hidden = !snapshot.hub.error;
    const tunnelError = $('tunnel-error');
    tunnelError.textContent = snapshot.tunnel.error || '';
    tunnelError.hidden = !snapshot.tunnel.error;
    $('activity').textContent = snapshot.lastEvent || '';

    const platformError = $('platform-error');
    platformError.textContent = snapshot.platformError || '';
    platformError.hidden = !snapshot.platformError;

    if (!formDirty) {
      $('hub-address').value = snapshot.hubAddress || '';
      $('tunnel-token').value = '';
    }
    updateAddressDiffHint();
    const tokenInput = $('tunnel-token');
    tokenInput.placeholder = snapshot.tunnelTokenSaved
      ? 'Saved on this device only — paste a new token to replace'
      : 'Paste the tunnel token from Cloudflare';
    $('token-hint').textContent = snapshot.tunnelTokenSaved
      ? 'A tunnel token is saved encrypted on this PC. Leave this box blank to keep it, or paste a new token to replace it.'
      : 'The token is stored encrypted on this PC with Windows protection. The app starts cloudflared with the named tunnel token. No router port forward is needed.';

    const siteTokenInput = $('site-github-token');
    siteTokenInput.placeholder = snapshot.siteGithubTokenSaved
      ? 'Saved on this device only — paste a new token to replace'
      : 'Paste the fine-grained GitHub token';
    $('site-token-hint').textContent = snapshot.siteGithubTokenSaved
      ? 'A GitHub token is saved encrypted on this PC. The Hub uses it only from its child process. Leave this box blank to keep it, or paste a new token to replace it.'
      : 'The token is stored encrypted on this PC with Windows protection. It is passed only to the local Hub child process and is never sent to this page.';
    $('clear-site-token').disabled = !snapshot.siteGithubTokenSaved;

    const ownerPanel = $('owner-panel');
    const showOwner = Boolean(snapshot.ownerSetupCode);
    ownerPanel.hidden = !showOwner;
    $('owner-code').textContent = snapshot.ownerSetupCode || '';

    $('auto-start').checked = Boolean(snapshot.autoStart);

    $('backup-path').textContent = snapshot.paths.backupDir || '';
    $('data-path').textContent = snapshot.paths.dataDir || '';
    $('backup-now').disabled = Boolean(snapshot.backup.busy) || !snapshot.configured;
    $('backup-now').textContent = snapshot.backup.busy ? 'Making backup…' : 'Backup now';
  }

  async function refresh() {
    snapshot = await bridge.getState();
    render();
  }

  $('hub-address').addEventListener('input', () => {
    formDirty = true;
    if (pendingAddressChange) hideAddressConfirm();
    updateAddressDiffHint();
  });
  $('tunnel-token').addEventListener('input', () => {
    formDirty = true;
    if (pendingAddressChange) hideAddressConfirm();
  });

  async function submitSettings({ confirmAddressChange = false } = {}) {
    if (settingsBusy) return;
    const addressInput = $('hub-address');
    const tokenInput = $('tunnel-token');
    const saveButton = $('save-settings');
    const confirmButton = $('confirm-address-change');
    const cancelButton = $('cancel-address-change');
    settingsBusy = true;
    showMessage('settings-message', '', false);
    hideAddressConfirm();
    for (const button of [saveButton, confirmButton, cancelButton]) {
      if (button) button.disabled = true;
    }
    try {
      const result = await bridge.saveSettings({
        hubAddress: addressInput.value.trim(),
        tunnelToken: tokenInput.value.trim(),
        confirmAddressChange
      });
      if (result && result.ok) {
        formDirty = false;
        tokenInput.value = '';
        await refresh();
        showMessage(
          'settings-message',
          result.addressChanged
            ? `Hub address changed to ${result.origin}. The Hub restarted with the new address. Open ${result.origin} and sign in again; if you need a new passkey there, use the owner setup code shown in this window.`
            : 'Settings saved. The Hub and tunnel are starting.',
          false
        );
        return;
      }
      if (result && result.needsConfirm) {
        showAddressConfirm(result.from, result.to);
        return;
      }
      showMessage('settings-message', (result && result.error) || 'Could not save settings.', true);
      if (result && result.field === 'address') addressInput.focus();
      if (result && result.field === 'token') tokenInput.focus();
    } catch {
      showMessage('settings-message', 'Could not save settings. Try again.', true);
    } finally {
      settingsBusy = false;
      for (const button of [saveButton, confirmButton, cancelButton]) {
        if (button) button.disabled = false;
      }
      if (pendingAddressChange) confirmButton.focus();
    }
  }

  $('save-settings').addEventListener('click', () => { submitSettings({ confirmAddressChange: false }); });

  $('confirm-address-change').addEventListener('click', () => {
    if (!pendingAddressChange) return;
    submitSettings({ confirmAddressChange: true });
  });

  $('cancel-address-change').addEventListener('click', () => {
    if (settingsBusy) return;
    const saved = snapshot ? snapshot.hubAddress : '';
    hideAddressConfirm({ restore: true });
    showMessage(
      'settings-message',
      saved ? `Address change canceled. The Hub address is still ${saved}.` : 'Address change canceled.',
      false
    );
    updateAddressDiffHint();
  });

  $('open-hub').addEventListener('click', () => { bridge.openHub(); });

  $('open-site-updates').addEventListener('click', async () => {
    const result = await bridge.openSiteUpdates();
    if (!result || !result.ok) {
      showMessage('site-updates-message', 'Set the Hub address first, then try Site Updates again.', true);
    }
  });

  $('open-site-updates-browser').addEventListener('click', async () => {
    const result = await bridge.openSiteUpdatesInBrowser();
    if (!result || !result.ok) {
      showMessage('site-updates-message', 'Set the Hub address first, then try Open in browser again.', true);
    }
  });

  $('save-site-token').addEventListener('click', async () => {
    showMessage('site-token-message', '', false);
    const input = $('site-github-token');
    const button = $('save-site-token');
    button.disabled = true;
    try {
      const result = await bridge.saveSiteToken({ token: input.value.trim() });
      if (!result || !result.ok) {
        showMessage('site-token-message', (result && result.error) || 'Could not save the GitHub token.', true);
        input.focus();
        return;
      }
      input.value = '';
      await refresh();
      showMessage('site-token-message', 'GitHub token saved encrypted. The Hub is restarting with it.', false);
    } catch {
      showMessage('site-token-message', 'Could not save the GitHub token. Try again.', true);
    } finally {
      button.disabled = false;
    }
  });

  $('clear-site-token').addEventListener('click', async () => {
    showMessage('site-token-message', '', false);
    const input = $('site-github-token');
    const button = $('clear-site-token');
    button.disabled = true;
    try {
      const result = await bridge.clearSiteToken();
      if (!result || !result.ok) {
        showMessage('site-token-message', (result && result.error) || 'Could not remove the GitHub token.', true);
        return;
      }
      input.value = '';
      await refresh();
      showMessage('site-token-message', 'GitHub token removed. The Hub is restarting without it.', false);
    } catch {
      showMessage('site-token-message', 'Could not remove the GitHub token. Try again.', true);
    } finally {
      button.disabled = Boolean(snapshot && !snapshot.siteGithubTokenSaved);
    }
  });

  $('copy-address').addEventListener('click', async () => {
    const result = await bridge.copyAddress();
    if (result && result.ok) showMessage('settings-message', 'Hub address copied.', false);
  });

  $('copy-owner-code').addEventListener('click', async () => {
    const result = await bridge.copyOwnerCode();
    showMessage('owner-code-message', result && result.ok
      ? 'Setup code copied. Paste it in the Owner setup code field on the Hub signup page.'
      : 'Could not copy the setup code. Select the code and copy it manually.', !(result && result.ok));
  });

  $('backup-now').addEventListener('click', async () => {
    showMessage('backup-message', '', false);
    const button = $('backup-now');
    button.disabled = true;
    try {
      const result = await bridge.backupNow();
      if (!result || !result.ok) {
        showMessage('backup-message', (result && result.error) || 'Backup failed.', true);
        return;
      }
      showMessage('backup-message', `Backup saved: ${result.file} (${result.size} bytes).`, false);
      await refresh();
    } catch {
      showMessage('backup-message', 'Backup failed. Try again.', true);
    } finally {
      button.disabled = Boolean(snapshot && (snapshot.backup.busy || !snapshot.configured));
    }
  });

  $('auto-start').addEventListener('change', async (event) => {
    const wanted = Boolean(event.target.checked);
    const result = await bridge.setAutoStart(wanted);
    if (!result || !result.ok) {
      event.target.checked = !wanted;
      showMessage('settings-message', (result && result.error) || 'Could not change the startup setting.', true);
    }
  });

  bridge.onState((next) => {
    snapshot = next;
    render();
  });

  refresh().catch(() => {});
})();
