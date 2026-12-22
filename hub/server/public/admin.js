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
    'admin.data_deleted': 'Deleted data',
    'admin.misses_cleared': 'Cleared missed questions',
    'site.update_committed': 'Updated site',
    'site.update_commit_failed': 'Site update failed',
    'site.update_rolled_back': 'Rolled back site update',
    'site.update_rollback_failed': 'Site rollback failed'
  };

  let recheckExpiresAt = 0;
  let siteState = null;
  let sitePreview = null;
  let siteBusy = false;
  let buildPollTimer = null;
  let buildPollCount = 0;
  let buildPollSha = '';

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
    if (entry.action === 'site.update_committed' || entry.action === 'site.update_rolled_back') {
      const shortSha = typeof meta.commitSha === 'string' ? meta.commitSha.slice(0, 7) : '';
      return shortSha ? `${base}: ${shortSha}` : base;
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
    } catch {
      // Signing out locally still leaves the page; the server session will expire on its own.
    }
    window.location.assign('/');
  }

  // ---------- Missed questions (last 7 days, anonymous) ----------

  function renderMisses(data) {
    const list = $('misses-list');
    const empty = $('misses-empty');
    const clear = $('clear-misses');
    const box = $('misses-message');
    list.textContent = '';
    const misses = Array.isArray(data && data.misses) ? data.misses : [];
    if (!data || data.connected === false) {
      empty.hidden = true;
      clear.disabled = true;
      setMessage(box, (data && data.message) || 'Missed-question storage is not connected. Set SITE_MISSES_URL and MISSES_ADMIN_TOKEN on the Hub.', 'info');
      return;
    }
    if (box.dataset.keep !== '1') box.hidden = true;
    box.dataset.keep = '';
    for (const miss of misses) {
      const item = document.createElement('li');
      const question = document.createElement('span');
      question.className = 'miss-question';
      question.textContent = miss.question;
      const meta = document.createElement('span');
      meta.className = 'muted';
      const when = miss.lastAskedAt ? formatDateTime(miss.lastAskedAt) : 'time unknown';
      meta.textContent = `${miss.count} ${miss.count === 1 ? 'time' : 'times'} · last asked ${when}`;
      item.append(question, meta);
      list.appendChild(item);
    }
    empty.hidden = misses.length > 0;
    clear.disabled = misses.length === 0;
  }

  async function loadMisses() {
    const box = $('misses-message');
    try {
      const data = await api('/api/admin/misses');
      renderMisses(data);
    } catch (error) {
      if (error && error.status === 401) {
        window.location.assign('/?next=%2Fadmin');
        return;
      }
      renderMisses({ connected: false, misses: [], message: (error && error.message) || 'Could not load missed questions.' });
    }
  }

  async function clearMisses(button) {
    const box = $('misses-message');
    const ok = window.confirm('Clear all missed questions? This cannot be undone. It needs your passkey and is written to the admin action log.');
    if (!ok) return;
    setBusy(button, true, 'Clearing…');
    await runProtected(async () => {
      const result = await api('/api/admin/misses', { method: 'DELETE', body: withDevice({}) });
      await loadMisses();
      setMessage(box, `Cleared ${result.deleted} ${result.deleted === 1 ? 'missed question' : 'missed questions'}.`, 'ok');
      await loadOverview();
    });
    setBusy(button, false);
  }

  // ---------- Site updates ----------

  const SITE_PREVIEW_LIMIT_BYTES = 25 * 1024 * 1024;
  const GITHUB_URL_PATTERN = /^https:\/\/github\.com\//;

  function siteMessageBox() {
    return $('site-message');
  }

  function handleSiteError(error) {
    if (error && error.status === 401) {
      window.location.assign('/?next=%2Fadmin');
      return;
    }
    if (error && error.status === 403 && error.code === 'owner_only') {
      window.location.replace('/');
      return;
    }
    setMessage(siteMessageBox(), (error && error.message) || 'The site update action failed. Try again.', 'error');
  }

  async function runSiteProtected(work) {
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
          handleSiteError(retryError);
          return false;
        }
      }
      handleSiteError(error);
      return false;
    }
  }

  function formatBytes(value) {
    if (!Number.isFinite(value)) return 'Unknown';
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  }

  function bytesToBase64(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  }

  function setSiteLink(anchor, url, text) {
    if (!anchor) return;
    if (url && GITHUB_URL_PATTERN.test(url)) {
      anchor.href = url;
      anchor.textContent = text;
      anchor.hidden = false;
    } else {
      anchor.removeAttribute('href');
      anchor.hidden = true;
    }
  }

  function updateSiteControls() {
    const tokenReady = Boolean(siteState && siteState.tokenSaved);
    const hasChanges = Boolean(sitePreview && sitePreview.summary && (sitePreview.summary.added + sitePreview.summary.changed) > 0);
    $('site-file').disabled = siteBusy || !tokenReady;
    $('site-commit-message').disabled = siteBusy || !hasChanges;
    $('site-update-button').disabled = siteBusy || !hasChanges;
    $('site-update-button').textContent = siteBusy ? 'Working…' : 'Update site';
    $('site-rollback-button').disabled = siteBusy || !(siteState && siteState.rollback && siteState.rollback.available);
    $('site-refresh-button').disabled = siteBusy;
  }

  function renderSitePreview() {
    const container = $('site-preview-result');
    const body = $('site-preview-body');
    body.replaceChildren();
    if (!sitePreview) {
      container.hidden = true;
      $('site-preview-summary').textContent = '';
      updateSiteControls();
      return;
    }
    const summary = sitePreview.summary || { added: 0, changed: 0, unchanged: 0, totalBytes: 0 };
    const labels = { added: 'New', changed: 'Changed', unchanged: 'Unchanged' };
    for (const file of sitePreview.files || []) {
      const row = el('tr');
      row.append(
        el('td', 'site-path', file.path),
        el('td', '', labels[file.change] || file.change),
        el('td', '', file.change === 'unchanged' ? formatBytes(file.newSize) : `${file.oldSize === null ? '—' : formatBytes(file.oldSize)} → ${formatBytes(file.newSize)}`)
      );
      body.append(row);
    }
    $('site-preview-summary').textContent = `${summary.added} new, ${summary.changed} changed, ${summary.unchanged} unchanged · ${sitePreview.files.length} ${sitePreview.files.length === 1 ? 'file' : 'files'} · ${formatBytes(summary.totalBytes)} total`;
    container.hidden = false;
    updateSiteControls();
  }

  function clearSitePreview() {
    sitePreview = null;
    $('site-commit-message').value = '';
    renderSitePreview();
  }

  function buildBadge(build) {
    if (!build) return { text: 'Unknown', className: 'badge offline' };
    if (build.status === 'completed' && build.conclusion === 'success') return { text: 'Deployed', className: 'badge online' };
    if (build.status === 'completed' && build.conclusion === 'failure') return { text: 'Failed', className: 'badge failed' };
    if (build.status === 'completed') return { text: build.conclusion === 'cancelled' ? 'Cancelled' : 'Finished', className: 'badge offline' };
    if (build.status === 'in_progress') return { text: 'Deploying', className: 'badge new' };
    if (build.status === 'queued' || build.status === 'waiting') return { text: 'Queued', className: 'badge new' };
    return { text: 'Unavailable', className: 'badge offline' };
  }

  function renderSiteBuild() {
    const box = $('site-build-box');
    const entry = siteState && siteState.latestEntry;
    if (!entry) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const kind = entry.kind === 'rollback' ? 'Rollback' : 'Update';
    const bits = [
      `${kind} ${entry.commitSha.slice(0, 7)}`,
      formatDateTime(entry.createdAt),
      `${entry.fileCount} ${entry.fileCount === 1 ? 'file' : 'files'}`,
      entry.actorUsername
    ];
    if (entry.rolledBackAt) bits.push('Rolled back');
    $('site-build-summary').textContent = bits.join(' · ');
    const build = siteState.latestBuild || null;
    const badge = buildBadge(build);
    const badgeEl = $('site-build-badge');
    badgeEl.textContent = badge.text;
    badgeEl.className = badge.className;
    $('site-build-message').textContent = build ? build.message : 'No build status yet.';
    setSiteLink($('site-commit-link'), entry.commitUrl, `View commit ${entry.commitSha.slice(0, 7)} on GitHub`);
    setSiteLink($('site-build-link'), build && build.runUrl, 'Open workflow run in GitHub');
  }

  function renderSiteLog(updates) {
    const list = $('site-update-log');
    list.replaceChildren();
    $('site-log-empty').hidden = updates.length > 0;
    for (const entry of updates) {
      const item = el('li', 'item');
      const main = el('div', 'item-main');
      const title = el('div', 'item-title');
      title.append(el('span', `badge ${entry.kind === 'rollback' ? 'new' : 'owner'}`, entry.kind === 'rollback' ? 'Rollback' : 'Update'));
      const link = el('a', 'site-log-link', `${entry.commitSha.slice(0, 7)} ${entry.message}`);
      if (entry.commitUrl && GITHUB_URL_PATTERN.test(entry.commitUrl)) link.href = entry.commitUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      title.append(link);
      if (entry.rolledBackAt) title.append(el('span', 'badge removed', 'Rolled back'));
      main.append(title);
      main.append(el('div', 'item-meta', `${formatDateTime(entry.createdAt)} · ${entry.actorUsername} · ${entry.fileCount} ${entry.fileCount === 1 ? 'file' : 'files'} · ${formatBytes(entry.totalBytes)}`));
      if (Array.isArray(entry.files) && entry.files.length) {
        main.append(el('div', 'item-meta', entry.files.map((file) => `${file.path} (${file.change})`).join(', ')));
      }
      if (entry.rollbackCommitSha) {
        const line = el('div', 'item-meta', `Rolled back by commit ${entry.rollbackCommitSha.slice(0, 7)}`);
        main.append(line);
      }
      item.append(main);
      list.append(item);
    }
  }

  function renderSiteState() {
    if (!siteState) {
      updateSiteControls();
      return;
    }
    const tokenStatus = $('site-token-status');
    tokenStatus.textContent = siteState.tokenSaved
      ? `GitHub token saved in the desktop app. Repository: ${siteState.repo} · branch ${siteState.branch} · Pages project ${siteState.pagesProject}.`
      : 'No GitHub token is saved. Open the Nerdvark Hub desktop app, paste a fine-grained token in the GitHub token panel, and click Save token.';
    tokenStatus.className = `message ${siteState.tokenSaved ? 'ok' : 'error'}`;
    if (siteState.github && siteState.github.error) {
      setMessage(siteMessageBox(), siteState.github.error, 'error');
    }
    renderSiteBuild();
    renderSiteLog(siteState.updates || []);
    const rollback = siteState.rollback || {};
    $('site-rollback-reason').textContent = rollback.available
      ? 'Roll back restores the files from before the last update with a new commit. It never force-pushes.'
      : (rollback.reason || 'Only the latest update on main can be rolled back.');
    updateSiteControls();
  }

  async function loadSiteState() {
    try {
      const data = await api('/api/admin/site-updates');
      siteState = data;
      renderSiteState();
      if (data.latestEntry && data.latestBuild && ['waiting', 'queued', 'in_progress'].includes(data.latestBuild.status)) {
        startBuildPolling(data.latestEntry.commitSha);
      } else if (buildPollSha && data.latestEntry && buildPollSha === data.latestEntry.commitSha && data.latestBuild && data.latestBuild.status === 'completed') {
        stopBuildPolling();
      }
      return data;
    } catch (error) {
      if (error && error.status === 401) {
        window.location.assign('/?next=%2Fadmin');
        return null;
      }
      if (error && error.status === 403 && error.code === 'owner_only') {
        window.location.replace('/');
        return null;
      }
      setMessage(siteMessageBox(), (error && error.message) || 'Could not load site update status. Try again.', 'error');
      return null;
    }
  }

  function stopBuildPolling() {
    if (buildPollTimer) {
      window.clearTimeout(buildPollTimer);
      buildPollTimer = null;
    }
    buildPollSha = '';
    buildPollCount = 0;
  }

  function startBuildPolling(sha) {
    if (!sha) return;
    stopBuildPolling();
    buildPollSha = sha;
    buildPollCount = 0;
    scheduleBuildPoll();
  }

  function scheduleBuildPoll() {
    if (!buildPollSha || buildPollCount >= 24) return;
    buildPollCount += 1;
    buildPollTimer = window.setTimeout(async () => {
      const sha = buildPollSha;
      if (!sha) return;
      try {
        const build = await api(`/api/admin/site-updates/build?sha=${encodeURIComponent(sha)}`);
        if (!siteState || buildPollSha !== sha) return;
        if (siteState.latestEntry && siteState.latestEntry.commitSha === sha) {
          siteState.latestBuild = build;
          renderSiteState();
        }
        if (build.status === 'completed' || build.status === 'unavailable') {
          buildPollSha = '';
          buildPollTimer = null;
        } else {
          scheduleBuildPoll();
        }
      } catch (error) {
        if (error && error.status === 401) window.location.assign('/?next=%2Fadmin');
        else if (error && error.status === 403 && error.code === 'owner_only') window.location.replace('/');
        else {
          buildPollSha = '';
          buildPollTimer = null;
        }
      }
    }, 8000);
  }

  async function previewSiteFile(file) {
    if (!file) return;
    if (file.size > SITE_PREVIEW_LIMIT_BYTES) {
      setMessage(siteMessageBox(), 'The upload must be 25 MB or smaller.', 'error');
      return;
    }
    siteBusy = true;
    clearSitePreview();
    updateSiteControls();
    setMessage(siteMessageBox(), `Reading ${file.name} and comparing it with main…`, 'info');
    try {
      let contentBase64;
      try {
        contentBase64 = bytesToBase64(await file.arrayBuffer());
      } catch {
        setMessage(siteMessageBox(), 'Could not read that file. Choose it again.', 'error');
        return;
      }
      await runSiteProtected(async () => {
        const result = await api('/api/admin/site-updates/preview', {
          method: 'POST',
          body: withDevice({ filename: file.name, contentBase64 })
        });
        sitePreview = result;
        $('site-commit-message').value = result.defaultMessage || 'Update site files from Nerdvark Hub';
        renderSitePreview();
        const summary = result.summary || { added: 0, changed: 0, unchanged: 0 };
        setMessage(siteMessageBox(), `Preview ready: ${summary.added} new, ${summary.changed} changed, ${summary.unchanged} unchanged. Review the table, then press Update site.`, 'ok');
      });
    } finally {
      siteBusy = false;
      updateSiteControls();
    }
  }

  async function updateSite() {
    if (!sitePreview) return;
    const summary = sitePreview.summary || { added: 0, changed: 0 };
    const changedCount = (summary.added || 0) + (summary.changed || 0);
    if (!changedCount) return;
    const ok = window.confirm(`Update nerdvark.com now?\n\nThis commits ${changedCount} changed ${changedCount === 1 ? 'file' : 'files'} to main and starts the Cloudflare Pages deploy.`);
    if (!ok) return;
    siteBusy = true;
    updateSiteControls();
    setMessage(siteMessageBox(), 'Committing to main…', 'info');
    let result = null;
    await runSiteProtected(async () => {
      result = await api('/api/admin/site-updates/commit', {
        method: 'POST',
        body: withDevice({ previewId: sitePreview.previewId, commitMessage: $('site-commit-message').value.trim() })
      });
      clearSitePreview();
      if (siteState) {
        siteState.latestEntry = result.update;
        siteState.latestBuild = result.build;
        siteState.updates = [result.update, ...(siteState.updates || []).filter((entry) => entry.id !== result.update.id)];
      }
      const failed = result.build && result.build.conclusion && result.build.conclusion !== 'success';
      setMessage(siteMessageBox(), `Committed ${result.update.commitSha.slice(0, 7)} to main. ${result.build ? result.build.message : 'Build status is not available yet.'}`, failed ? 'error' : 'ok');
      renderSiteState();
      startBuildPolling(result.update.commitSha);
    });
    siteBusy = false;
    updateSiteControls();
    if (result) {
      const loaded = await loadSiteState();
      if (loaded && result.build) {
        siteState.latestBuild = result.build;
        renderSiteState();
      }
    }
  }

  async function rollbackLastUpdate() {
    if (!siteState || !siteState.rollback || !siteState.rollback.available) return;
    const target = siteState.rollback;
    const ok = window.confirm(`Roll back the last site update (${target.commitSha.slice(0, 7)})?\n\nThis creates a new commit that restores the files from before that update. It does not force-push.`);
    if (!ok) return;
    siteBusy = true;
    updateSiteControls();
    setMessage(siteMessageBox(), 'Creating the rollback commit…', 'info');
    let result = null;
    await runSiteProtected(async () => {
      result = await api('/api/admin/site-updates/rollback', {
        method: 'POST',
        body: withDevice({ confirm: true, updateId: target.updateId })
      });
      clearSitePreview();
      setMessage(siteMessageBox(), `Rolled back with commit ${result.update.commitSha.slice(0, 7)}. ${result.build ? result.build.message : 'Build status is not available yet.'}`, 'ok');
      startBuildPolling(result.update.commitSha);
    });
    siteBusy = false;
    updateSiteControls();
    if (result) await loadSiteState();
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
  $('misses-refresh-button').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, 'Refreshing…');
    try {
      await loadMisses();
    } finally {
      setBusy(button, false);
    }
  });
  $('clear-misses').addEventListener('click', (event) => {
    clearMisses(event.currentTarget);
  });

  $('site-file').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    previewSiteFile(file);
  });
  $('site-update-button').addEventListener('click', () => { updateSite(); });
  $('site-rollback-button').addEventListener('click', () => { rollbackLastUpdate(); });
  $('site-refresh-button').addEventListener('click', async () => {
    siteBusy = true;
    updateSiteControls();
    try {
      const state = await loadSiteState();
      if (state) setMessage(siteMessageBox(), 'Site update status refreshed.', 'ok');
    } finally {
      siteBusy = false;
      updateSiteControls();
    }
  });

  async function init() {
    try {
      const data = await api('/api/admin/overview');
      renderOverview(data);
      $('admin-loading').hidden = true;
      $('admin-view').hidden = false;
      updateRecheckUi();
      window.setInterval(updateRecheckUi, 1000);
      await loadSiteState();
      await loadMisses();
      if (window.location.hash === '#site-updates') {
        const section = $('site-updates');
        if (section) section.scrollIntoView();
      }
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
