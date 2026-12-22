(function () {
  'use strict';

  const bridge = window.hubBridge;
  const $ = (id) => document.getElementById(id);
  let snapshot = null;
  let formDirty = false;

  function showMessage(id, text, isError) {
    const box = $(id);
    if (!box) return;
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${isError ? 'error' : 'info'}`;
  }

  function badgeClass(ok, warning) {
    if (ok) return 'badge online';
    if (warning) return 'badge warning';
    return 'badge offline';
  }

  function render() {
    if (!snapshot) return;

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
    const tokenInput = $('tunnel-token');
    tokenInput.placeholder = snapshot.tunnelTokenSaved
      ? 'Saved on this device only — paste a new token to replace'
      : 'Paste the tunnel token from Cloudflare';
    $('token-hint').textContent = snapshot.tunnelTokenSaved
      ? 'A tunnel token is saved encrypted on this PC. Leave this box blank to keep it, or paste a new token to replace it.'
      : 'The token is stored encrypted on this PC with Windows protection. The app starts cloudflared with the named tunnel token. No router port forward is needed.';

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

  $('hub-address').addEventListener('input', () => { formDirty = true; });
  $('tunnel-token').addEventListener('input', () => { formDirty = true; });

  $('save-settings').addEventListener('click', async () => {
    showMessage('settings-message', '', false);
    const button = $('save-settings');
    button.disabled = true;
    try {
      const result = await bridge.saveSettings({
        hubAddress: $('hub-address').value.trim(),
        tunnelToken: $('tunnel-token').value.trim()
      });
      if (!result || !result.ok) {
        if (result && result.canceled) return;
        showMessage('settings-message', (result && result.error) || 'Could not save settings.', true);
        if (result && result.field === 'address') $('hub-address').focus();
        if (result && result.field === 'token') $('tunnel-token').focus();
        return;
      }
      formDirty = false;
      $('tunnel-token').value = '';
      await refresh();
      showMessage('settings-message', 'Settings saved. The Hub and tunnel are starting.', false);
    } catch (error) {
      showMessage('settings-message', 'Could not save settings. Try again.', true);
    } finally {
      button.disabled = false;
    }
  });

  $('open-hub').addEventListener('click', () => { bridge.openHub(); });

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
    } catch (error) {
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
