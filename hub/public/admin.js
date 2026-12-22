(function () {
  'use strict';

  const { api, deviceInfo, passkeyErrorMessage, formatDateTime, setBusy, setMessage, el } = window.NVHub;
  const $ = (id) => document.getElementById(id);
  const swa = window.SimpleWebAuthnBrowser;
  const message = $('admin-message');

  const ACTION_LABELS = {
    'admin.viewed': 'Viewed admin page',
    'admin.recheck': 'Confirmed passkey',
    'admin.settings_changed': 'Changed settings',
    'admin.user_removed': 'Removed user',
    'admin.device_removed': 'Removed device',
    'admin.data_deleted': 'Deleted data'
  };

  let recheckExpiresAt = 0;

  // Owner-action logs read the device label; the random key marks new sign-in devices.
  function withDevice(body) {
    return Object.assign(deviceInfo(), body || {});
  }

  function handleAdminError(error) {
    if (error && error.status === 401) {
      window.location.assign('/?next=%2Fadmin');
      return;
    }
    if (error && error.status === 403 && error.code === 'owner_only') {
      window.location.replace('/');
      return;
    }
    setMessage(message, (error && error.message) || 'The owner action failed. Try again.', 'error');
  }

  // ---------- Passkey re-check ----------

  function updateRecheckUi() {
    const status = $('recheck-status');
    const bar = status.closest('.recheck-bar');
    const button = $('recheck-button');
    const remaining = recheckExpiresAt - Date.now();
    if (remaining > 0) {
      const seconds = Math.ceil(remaining / 1000);
      const mins = Math.floor(seconds / 60);
      const secs = String(seconds % 60).padStart(2, '0');
      status.textContent = `Unlocked for ${mins}:${secs}. Owner actions work without another passkey prompt until then.`;
      bar.classList.add('unlocked');
      button.textContent = 'Confirm again';
    } else {
      recheckExpiresAt = 0;
      status.textContent = 'Locked. Confirm with your passkey before you change settings, remove data or delete records.';
      bar.classList.remove('unlocked');
      button.textContent = 'Confirm with passkey';
    }
  }

  async function confirmPasskey() {
    if (!swa || typeof swa.startAuthentication !== 'function') {
      setMessage(message, 'The passkey helper did not load. Reload the page and try again.', 'error');
      return false;
    }
    const button = $('recheck-button');
    setBusy(button, true, 'Waiting for your passkey…');
    try {
      const start = await api('/api/admin/recheck/options', { method: 'POST', body: withDevice({}) });
      let assertion;
      try {
        assertion = await swa.startAuthentication({ optionsJSON: start.options });
      } catch (error) {
        setMessage(message, passkeyErrorMessage(error, 'The passkey check did not finish. Try again.'), 'error');
        return false;
      }
      const result = await api('/api/admin/recheck/verify', { method: 'POST', body: withDevice({ flowId: start.flowId, response: assertion }) });
      recheckExpiresAt = result.expiresAt || (Date.now() + (result.ttlMs || 0));
      const minutes = Math.max(1, Math.round((result.ttlMs || 0) / 60000));
      setMessage(message, `Passkey confirmed. Owner actions are unlocked for ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`, 'ok');
      return true;
    } catch (error) {
      if (error && (error.status === 401 || error.code === 'owner_only')) {
        handleAdminError(error);
      } else {
        setMessage(message, (error && error.message) || 'The passkey check did not finish. Try again.', 'error');
      }
      return false;
    } finally {
      setBusy(button, false);
      updateRecheckUi();
    }
  }

  async function ensureRecheck(force) {
    if (!force && recheckExpiresAt > Date.now()) return true;
    return confirmPasskey();
  }

  async function runProtected(work) {
    if (!(await ensureRecheck(false))) return false;
    try {
      await work();
      return true;
    } catch (error) {
      if (error && error.code === 'recheck_required') {
        recheckExpiresAt = 0;
        updateRecheckUi();
        setMessage(message, 'The passkey check expired. Confirm with your passkey again.', 'info');
        if (!(await ensureRecheck(true))) return false;
        try {
          await work();
          return true;
        } catch (retryError) {
          handleAdminError(retryError);
          return false;
        }
      }
      handleAdminError(error);
      return false;
    }
  }

  // ---------- Rendering ----------

  function renderUsers(users) {
    const list = $('user-list');
    list.replaceChildren();
    $('users-empty').hidden = users.length > 0;
    for (const user of users) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      const title = el('div', 'item-title');
      title.append(document.createTextNode(user.username));
      title.append(el('span', `badge ${user.role === 'owner' ? 'owner' : 'user'}`, user.role === 'owner' ? 'Owner' : 'User'));
      const meta = `Joined ${formatDateTime(user.createdAt)} · ${user.passkeys} ${user.passkeys === 1 ? 'passkey' : 'passkeys'} · ${user.activeDevices} active ${user.activeDevices === 1 ? 'computer' : 'computers'}`;
      main.append(title, el('div', 'item-meta', meta));
      item.append(main);
      if (user.role !== 'owner') {
        const button = el('button', 'link-danger', 'Remove');
        button.type = 'button';
        button.addEventListener('click', () => removeUser(user, button));
        item.append(button);
      }
      list.append(item);
    }
  }

  function renderDevices(devices) {
    const list = $('admin-device-list');
    list.replaceChildren();
    $('admin-devices-empty').hidden = devices.length > 0;
    for (const device of devices) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      const title = el('div', 'item-title');
      title.append(document.createTextNode(device.name));
      if (device.revokedAt) title.append(el('span', 'badge removed', 'Removed'));
      else title.append(el('span', `badge ${device.online ? 'online' : 'offline'}`, device.online ? 'Online' : 'Offline'));
      const details = [`Account: ${device.username}`];
      details.push(device.folderLabel ? `Folder label: ${device.folderLabel}` : 'Folder label not shared');
      if (device.revokedAt) details.push(`Removed ${formatDateTime(device.revokedAt)}`);
      else details.push(device.lastSeenAt ? `Last seen ${formatDateTime(device.lastSeenAt)}` : 'Not seen yet');
      main.append(title, el('div', 'item-meta', details.join(' · ')));
      item.append(main);
      if (!device.revokedAt) {
        const button = el('button', 'link-danger', 'Disconnect');
        button.type = 'button';
        button.addEventListener('click', () => removeDevice(device, button));
        item.append(button);
      }
      list.append(item);
    }
  }

  function renderLogins(logins) {
    const list = $('login-list');
    list.replaceChildren();
    $('login-empty').hidden = logins.length > 0;
    for (const login of logins) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      const title = el('div', 'item-title');
      title.append(document.createTextNode(login.username));
      if (login.newDevice) title.append(el('span', 'badge new', 'New device'));
      const method = login.method === 'recovery' ? 'Recovery code' : 'Passkey';
      const meta = `${login.deviceLabel} · IP ${login.ip} · ${method} · ${formatDateTime(login.createdAt)}`;
      main.append(title, el('div', 'item-meta', meta));
      item.append(main);
      list.append(item);
    }
  }

  function describeAction(entry) {
    const meta = entry.meta || {};
    const base = ACTION_LABELS[entry.action] || entry.action;
    if (entry.action === 'admin.settings_changed') {
      const changed = Array.isArray(meta.changed) && meta.changed.length ? meta.changed.join(', ') : 'no change';
      return `${base}: ${changed}`;
    }
    if (entry.action === 'admin.user_removed') return meta.username ? `${base}: ${meta.username}` : base;
    if (entry.action === 'admin.device_removed') {
      const who = meta.username ? ` (${meta.username})` : '';
      return meta.deviceName ? `${base}: ${meta.deviceName}${who}` : base;
    }
    if (entry.action === 'admin.data_deleted') {
      return `${base}: ${meta.scope || 'data'} (${meta.deleted === undefined ? 0 : meta.deleted} rows)`;
    }
    return base;
  }

  function renderActions(actions) {
    const list = $('admin-action-list');
    list.replaceChildren();
    $('actions-empty').hidden = actions.length > 0;
    for (const entry of actions) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      const meta = `${formatDateTime(entry.createdAt)} · ${entry.deviceLabel} · IP ${entry.ip}`;
      main.append(
        el('div', 'item-title', describeAction(entry)),
        el('div', 'item-meta', meta)
      );
      item.append(main);
      list.append(item);
    }
  }

  function renderOverview(data) {
    $('admin-owner-meta').textContent = `Signed in as ${data.owner.username}. Only the owner sees this page.`;
    $('setting-registration').checked = Boolean(data.settings.registrationOpen);
    $('setting-pairing').checked = Boolean(data.settings.pairingOpen);
    $('setting-max-devices').value = String(data.settings.maxDevicesPerUser);
    renderUsers(data.users);
    renderDevices(data.devices);
    renderLogins(data.logins);
    renderActions(data.adminActions);
  }

  async function loadOverview() {
    const data = await api('/api/admin/overview');
    renderOverview(data);
  }

  // ---------- Owner actions ----------

  async function saveSettings(event) {
    event.preventDefault();
    const maxDevices = Number($('setting-max-devices').value);
    if (!Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 20) {
      setMessage(message, 'Max connected computers must be a whole number from 1 to 20.', 'error');
      return;
    }
    const payload = {
      registrationOpen: $('setting-registration').checked,
      pairingOpen: $('setting-pairing').checked,
      maxDevicesPerUser: maxDevices
    };
    const button = $('save-settings');
    setBusy(button, true, 'Saving…');
    await runProtected(async () => {
      await api('/api/admin/settings', { method: 'PATCH', body: withDevice(payload) });
      setMessage(message, 'Settings saved.', 'ok');
      await loadOverview();
    });
    setBusy(button, false);
  }

  async function removeUser(user, button) {
    const ok = window.confirm(`Remove "${user.username}"? This deletes the account, its passkeys, recovery codes, connected computers and login history. This cannot be undone.`);
    if (!ok) return;
    setBusy(button, true, 'Removing…');
    const done = await runProtected(async () => {
      await api(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE', body: withDevice({}) });
      setMessage(message, `User "${user.username}" was removed.`, 'ok');
      await loadOverview();
    });
    if (!done) setBusy(button, false);
  }

  async function removeDevice(device, button) {
    const ok = window.confirm(`Disconnect "${device.name}" from ${device.username}? Pending questions stop immediately.`);
    if (!ok) return;
    setBusy(button, true, 'Disconnecting…');
    const done = await runProtected(async () => {
      await api(`/api/admin/devices/${encodeURIComponent(device.id)}`, { method: 'DELETE', body: withDevice({}) });
      setMessage(message, `"${device.name}" was disconnected.`, 'ok');
      await loadOverview();
    });
    if (!done) setBusy(button, false);
  }

  async function deleteData(scope, label, button) {
    const ok = window.confirm(`${label}? This cannot be undone. The action needs your passkey and is written to the admin action log.`);
    if (!ok) return;
    setBusy(button, true, 'Deleting…');
    await runProtected(async () => {
      const result = await api('/api/admin/data/delete', { method: 'POST', body: withDevice({ scope: scope }) });
      setMessage(message, `Deleted ${result.deleted} ${result.deleted === 1 ? 'row' : 'rows'} (${scope}).`, 'ok');
      await loadOverview();
    });
    setBusy(button, false);
  }

  async function handleLogout() {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch (error) {
      // Signing out locally still leaves the page; the server session will expire on its own.
    }
    window.location.assign('/');
  }

  // ---------- Wiring ----------

  $('recheck-button').addEventListener('click', () => {
    ensureRecheck(true);
  });
  $('settings-form').addEventListener('submit', saveSettings);
  $('delete-logins').addEventListener('click', (event) => {
    deleteData('login_events', 'Delete all login history', event.currentTarget);
  });
  $('delete-revoked-devices').addEventListener('click', (event) => {
    deleteData('revoked_devices', 'Delete all removed device records', event.currentTarget);
  });
  $('refresh-button').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, 'Refreshing…');
    try {
      await loadOverview();
      setMessage(message, 'Admin data refreshed.', 'ok');
    } catch (error) {
      handleAdminError(error);
    } finally {
      setBusy(button, false);
    }
  });
  $('logout-button').addEventListener('click', handleLogout);

  async function init() {
    try {
      const data = await api('/api/admin/overview');
      renderOverview(data);
      $('admin-loading').hidden = true;
      $('admin-view').hidden = false;
      updateRecheckUi();
      window.setInterval(updateRecheckUi, 1000);
    } catch (error) {
      if (error && error.status === 401) {
        window.location.assign('/?next=%2Fadmin');
        return;
      }
      if (error && error.status === 403 && error.code === 'owner_only') {
        window.location.replace('/');
        return;
      }
      $('admin-loading-text').textContent = (error && error.message) || 'Could not load the owner admin page. Refresh and try again.';
    }
  }

  init();
})();
