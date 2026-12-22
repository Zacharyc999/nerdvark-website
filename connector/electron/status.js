(function () {
  'use strict';

  const bridge = window.connectorBridge;
  const $ = (id) => document.getElementById(id);

  const KEY_FIELDS = [
    { name: 'gemini', label: 'Gemini', empty: 'Paste your Gemini key (starts with AIza or AQ.)' },
    { name: 'groq', label: 'Groq', empty: 'Paste your Groq key (starts with gsk_)' },
    { name: 'openrouter', label: 'OpenRouter', empty: 'Paste your OpenRouter key (starts with sk-or-v1-)' },
    { name: 'anthropic', label: 'Anthropic', empty: 'Paste your Anthropic key (starts with sk-ant-api)' },
    { name: 'openai', label: 'OpenAI', empty: 'Paste your OpenAI key (starts with sk- or sk-proj-)' },
    { name: 'exa', label: 'Exa', empty: 'Paste your Exa key' },
    { name: 'tavily', label: 'Tavily', empty: 'Paste your Tavily key (starts with tvly-)' },
    { name: 'serper', label: 'Serper', empty: 'Paste your Serper key (40 letters or numbers)' }
  ];
  const LLM_NAMES = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai'];
  const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
  const SAVED_PLACEHOLDER = 'Saved on this device only \u2014 paste a new key to replace';

  let snapshot = null;
  let formDirty = false;
  let modelsDirty = false;
  let localDirty = false;
  let localModels = [];
  let updateResult = null;

  function formatTime(ms) {
    try {
      return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function showKeyMessage(text, isError) {
    const box = $('key-message');
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${isError ? 'error' : 'info'}`;
  }

  function showFolderMessage(text, isError) {
    const box = $('folder-message');
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${isError ? 'error' : 'info'}`;
  }

  function showLocalMessage(text, isError) {
    const box = $('local-ollama-message');
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${isError ? 'error' : 'info'}`;
  }

  function renderLocalForm() {
    const saved = (snapshot && snapshot.localModel) || { enabled: false, model: '' };
    const list = localModels.slice();
    if (saved.model && !list.includes(saved.model)) list.unshift(saved.model);
    const select = $('local-ollama-model');
    const enabledBox = $('local-ollama-enabled');
    const previous = select.value;
    select.textContent = '';
    if (!list.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'Press Check Ollama first';
      select.appendChild(option);
      select.disabled = true;
      enabledBox.checked = false;
      enabledBox.disabled = true;
      return;
    }
    for (const model of list) {
      const option = document.createElement('option');
      option.value = model;
      option.textContent = model;
      select.appendChild(option);
    }
    select.disabled = Boolean(snapshot && snapshot.busy);
    if (previous && list.includes(previous)) select.value = previous;
    else if (saved.model && list.includes(saved.model)) select.value = saved.model;
    else select.value = list[0];
    enabledBox.disabled = Boolean(snapshot && snapshot.busy) || !select.value;
    if (!localDirty) enabledBox.checked = Boolean(saved.enabled && saved.model === select.value);
  }

  function setUpdateStatus(text, isError) {
    $('update-status').textContent = text || '';
    $('update-status').classList.toggle('error-text', Boolean(isError));
  }

  function showUpdate(update) {
    if (!update) return;
    setUpdateStatus(update.ok === false ? (update.error || 'Could not check for updates.') : (update.message || ''), update.ok === false);
    const available = Boolean(update.available);
    $('open-update').hidden = !available;
    if (available) $('open-update').dataset.url = update.downloadUrl || update.releaseUrl || '';
  }

  function formatLogTime(ms) {
    try {
      return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return 'time unknown';
    }
  }

  function showActivityMessage(text, isError) {
    const box = $('activity-message');
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${isError ? 'error' : 'info'}`;
  }

  function logTitle(row) {
    if (row.kind === 'pairing') return 'Pairing started';
    if (row.kind === 'background') return 'Polls and heartbeats';
    if (row.decision === 'allow_once') return row.fields?.localReply ? 'Allow once: local Ollama answer (signed)' : 'Allow once (signed result)';
    if (row.decision === 'deny') return 'Deny (signed result)';
    if (row.decision === 'no_matches') return 'No matches (signed result)';
    return 'Signed result';
  }

  function renderActivityLog(rows) {
    const list = $('activity-list');
    const empty = $('activity-empty');
    if (!list) return;
    list.textContent = '';
    const items = Array.isArray(rows) ? rows.slice().reverse() : [];
    empty.hidden = items.length > 0;
    for (const row of items) {
      const item = document.createElement('li');
      item.className = 'log-item';
      const head = document.createElement('div');
      head.className = 'log-head';
      const title = document.createElement('strong');
      title.textContent = logTitle(row);
      const meta = document.createElement('span');
      meta.className = 'log-meta';
      const bytes = row.kind === 'background'
        ? `${row.count || 1} event${(row.count || 1) === 1 ? '' : 's'} · ${row.bodyBytes || 0} bytes total`
        : `${row.bodyBytes || 0} bytes sent`;
      meta.textContent = `${formatLogTime(row.at)} · ${bytes}`;
      head.append(title, meta);
      item.appendChild(head);
      const addLine = (text, className = 'log-line') => {
        if (!text) return;
        const line = document.createElement('p');
        line.className = className;
        line.textContent = text;
        item.appendChild(line);
      };
      if (row.kind === 'pairing') {
        addLine(`Computer: ${row.fields?.deviceName || '(not set)'} · Folder label: ${row.fields?.folderLabel || '(not set)'}`);
      } else if (row.kind === 'background') {
        addLine(`One rolling row for background polls and heartbeats. Last: ${row.fields?.lastEndpoint === 'heartbeat' ? 'heartbeat' : 'poll'}.`);
      } else {
        if (Array.isArray(row.files) && row.files.length) addLine(`Files: ${row.files.join(', ')}`);
        if (row.decision !== 'allow_once') addLine('No snippets and no AI key were sent.');
        if (Array.isArray(row.snippets) && row.snippets.length) {
          for (const snippet of row.snippets) {
            addLine(`Snippet from ${snippet.file}:`, 'log-label');
            const pre = document.createElement('pre');
            pre.className = 'log-snippet';
            pre.textContent = snippet.text;
            item.appendChild(pre);
          }
        }
        if (row.fields?.localReply) {
          addLine(`Local model answer (${row.fields.localReply.model || 'local model'}):`, 'log-label');
          const pre = document.createElement('pre');
          pre.className = 'log-snippet';
          pre.textContent = row.fields.localReply.reply || '';
          item.appendChild(pre);
          if (row.fields.localReply.usage) addLine(`${row.fields.localReply.usage.inputTokens || 0} in / ${row.fields.localReply.usage.outputTokens || 0} out tokens · cost $0.00`);
        }
        if (row.fields?.models && Object.keys(row.fields.models).length) {
          addLine(`Model choices sent: ${Object.entries(row.fields.models).map(([name, value]) => `${name}=${value}`).join(', ')}`);
        }
        if (row.keyNote) {
          addLine(row.keyNote, 'log-key-note');
        }
        addLine('Signature hidden');
      }
      list.appendChild(item);
    }
  }

  function render() {
    if (!snapshot) return;
    $('hub-url').value = snapshot.hubUrl || '';
    $('device-name').value = snapshot.deviceName || '';
    formDirty = false;

    const folderBox = $('folder-path');
    folderBox.textContent = snapshot.folder || 'No folder chosen yet';
    folderBox.classList.toggle('empty', !snapshot.folder);

    const badge = $('paired-badge');
    badge.textContent = snapshot.paired ? 'Paired' : 'Not paired';
    badge.className = `badge ${snapshot.paired ? 'online' : 'offline'}`;

    const pairingBox = $('pairing-box');
    if (snapshot.pairing && snapshot.pairing.userCode) {
      pairingBox.hidden = false;
      $('pairing-code').textContent = snapshot.pairing.userCode;
      $('pairing-expiry').textContent = snapshot.pairing.expiresAt ? `Expires around ${formatTime(snapshot.pairing.expiresAt)}` : '';
    } else {
      pairingBox.hidden = true;
    }

    const errorBox = $('error-message');
    if (snapshot.error) {
      errorBox.textContent = snapshot.error;
      errorBox.hidden = false;
    } else {
      errorBox.textContent = '';
      errorBox.hidden = true;
    }

    const pairButton = $('pair-button');
    if (snapshot.busy) {
      pairButton.disabled = true;
      pairButton.textContent = snapshot.pairing ? 'Waiting for approval in your browser…' : 'Starting pairing…';
    } else {
      pairButton.disabled = false;
      pairButton.textContent = snapshot.paired ? 'Pair again with a new code' : 'Pair this computer';
    }
    $('choose-folder').disabled = Boolean(snapshot.busy);
    $('sample-folder').disabled = Boolean(snapshot.busy);
    $('hub-url').disabled = Boolean(snapshot.busy);
    $('device-name').disabled = Boolean(snapshot.busy);
    $('open-hub').disabled = !snapshot.pairing;

    const keyStatus = snapshot.aiKeyStatus || {};
    for (const field of KEY_FIELDS) {
      const saved = Boolean(keyStatus[field.name]);
      $('key-' + field.name).disabled = Boolean(snapshot.busy);
      $('key-' + field.name).placeholder = saved ? SAVED_PLACEHOLDER : field.empty;
      $('remove-' + field.name).disabled = !saved || Boolean(snapshot.busy);
      $('test-' + field.name).disabled = Boolean(snapshot.busy);
    }
    $('save-keys').disabled = Boolean(snapshot.busy);

    const modelInputs = Array.from(document.querySelectorAll('[data-model]'));
    for (const input of modelInputs) {
      input.disabled = Boolean(snapshot.busy);
      if (!modelsDirty) input.value = (snapshot.models && snapshot.models[input.dataset.model]) || '';
    }

    const runningStatus = $('running-status');
    if (snapshot.running) {
      runningStatus.textContent = 'Running. Waiting for questions from your Hub.';
      runningStatus.className = 'status-line good';
    } else if (snapshot.paired) {
      runningStatus.textContent = 'Paired, but not running right now.';
      runningStatus.className = 'status-line warn';
    } else {
      runningStatus.textContent = 'Not paired. Choose a folder and pair this computer.';
      runningStatus.className = 'status-line';
    }
    $('activity').textContent = snapshot.lastEvent || '';
    $('local-ollama-check').disabled = Boolean(snapshot.busy);
    $('local-ollama-save').disabled = Boolean(snapshot.busy);
    renderLocalForm();
    renderActivityLog(snapshot.activityLog || []);
    if (!updateResult && snapshot.update) showUpdate(snapshot.update);
  }

  $('activity-refresh').addEventListener('click', async () => {
    const button = $('activity-refresh');
    button.disabled = true;
    try {
      const result = await bridge.getActivityLog();
      if (!result || !result.ok) {
        showActivityMessage((result && result.error) || 'Could not read the receipt log.', true);
        return;
      }
      renderActivityLog(result.rows || []);
      if (snapshot) snapshot.activityLog = result.rows || [];
      showActivityMessage('Receipt log refreshed from this computer.', false);
    } catch {
      showActivityMessage('Could not read the receipt log.', true);
    } finally {
      button.disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  $('activity-clear').addEventListener('click', async () => {
    if (!window.confirm('Clear the receipt log on this computer? This cannot be undone. It never affects the Hub.')) return;
    const button = $('activity-clear');
    button.disabled = true;
    try {
      const result = await bridge.clearActivityLog();
      if (!result || !result.ok) {
        showActivityMessage((result && result.error) || 'Could not clear the receipt log.', true);
        return;
      }
      renderActivityLog([]);
      if (snapshot) snapshot.activityLog = [];
      showActivityMessage(`Receipt log cleared on this computer. ${result.cleared || 0} row${(result.cleared || 0) === 1 ? '' : 's'} removed.`, false);
    } catch {
      showActivityMessage('Could not clear the receipt log.', true);
    } finally {
      button.disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  $('local-ollama-check').addEventListener('click', async () => {
    const button = $('local-ollama-check');
    const original = button.textContent;
    button.disabled = true;
    button.textContent = 'Checking\u2026';
    showLocalMessage('Checking Ollama at http://127.0.0.1:11434\u2026', false);
    try {
      const result = await bridge.checkOllama();
      if (result && result.ok) {
        localModels = Array.isArray(result.models) ? result.models : [];
        localDirty = false;
        renderLocalForm();
        showLocalMessage(result.message || 'Ollama is running on this computer.', false);
      } else {
        localModels = [];
        localDirty = false;
        renderLocalForm();
        showLocalMessage((result && result.message) || 'Could not reach Ollama at http://127.0.0.1:11434. Check that Ollama is running and try again.', true);
      }
    } catch {
      showLocalMessage('Could not check Ollama. Check that it is running on this computer and try again.', true);
    } finally {
      button.textContent = original;
      button.disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  $('local-ollama-model').addEventListener('change', () => {
    localDirty = true;
  });

  $('local-ollama-enabled').addEventListener('change', () => {
    localDirty = true;
  });

  $('local-ollama-save').addEventListener('click', async () => {
    const model = $('local-ollama-model').value;
    const enabled = $('local-ollama-enabled').checked;
    if (enabled && !model) {
      showLocalMessage('Press Check Ollama and choose a model before turning on Use Ollama on this computer.', true);
      return;
    }
    const button = $('local-ollama-save');
    button.disabled = true;
    try {
      const result = await bridge.saveLocalModel({ enabled, model });
      if (!result || !result.ok) {
        showLocalMessage((result && result.error) || 'Could not save the local model choice.', true);
        return;
      }
      if (snapshot) snapshot.localModel = result.localModel || { enabled: false, model: '' };
      localDirty = false;
      renderLocalForm();
      showLocalMessage(enabled ? 'Saved on this computer only. Ollama is used after you press Allow once.' : 'Saved. Ollama is off; answers use your AI keys.', false);
    } finally {
      button.disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  $('choose-folder').addEventListener('click', async () => {
    showFolderMessage('', false);
    const result = await bridge.chooseFolder();
    if (result && result.ok) {
      formDirty = false;
      showFolderMessage('Folder chosen. The connector only reads plain-text files in this folder.', false);
    } else if (result && !result.canceled) {
      showFolderMessage((result && result.error) || 'Could not use that folder.', true);
    }
  });

  $('sample-folder').addEventListener('click', async () => {
    showFolderMessage('', false);
    $('sample-folder').disabled = true;
    try {
      const result = await bridge.createSampleFolder();
      if (!result || !result.ok) {
        showFolderMessage((result && result.error) || 'Could not create the sample folder.', true);
        return;
      }
      formDirty = false;
      showFolderMessage('Sample folder ready. Ask: What is the launch date?', false);
    } finally {
      $('sample-folder').disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  $('pair-button').addEventListener('click', async () => {
    const hubUrl = $('hub-url').value.trim();
    const deviceName = $('device-name').value.trim();
    const errorBox = $('error-message');
    errorBox.hidden = true;
    if (!hubUrl) {
      errorBox.textContent = 'Enter the Hub address first, for example https://hub.example.com.';
      errorBox.hidden = false;
      $('hub-url').focus();
      return;
    }
    if (!deviceName) {
      errorBox.textContent = 'Give this computer a name first.';
      errorBox.hidden = false;
      $('device-name').focus();
      return;
    }
    if (!snapshot || !snapshot.folder) {
      errorBox.textContent = 'Choose one allowed folder first.';
      errorBox.hidden = false;
      return;
    }
    if (snapshot.paired && !window.confirm('Pair again with a new code? The old pairing on the Hub will be replaced by this computer\u2019s new pairing. You can disconnect the old one from your Hub account.')) {
      return;
    }
    await bridge.startPairing({ hubUrl, deviceName });
  });

  $('open-hub').addEventListener('click', async () => {
    if (!snapshot || !snapshot.pairing || !snapshot.pairing.verificationUrl) return;
    await bridge.openExternal(snapshot.pairing.verificationUrl);
  });

  $('save-keys').addEventListener('click', async () => {
    const input = {};
    for (const field of KEY_FIELDS) input[field.name] = $('key-' + field.name).value.trim();
    const hasInput = KEY_FIELDS.some((field) => input[field.name]);
    const keyStatus = (snapshot && snapshot.aiKeyStatus) || {};
    const hasSavedLlm = LLM_NAMES.some((name) => Boolean(keyStatus[name]));
    if (!hasInput && !hasSavedLlm) {
      showKeyMessage('Paste at least one AI key first (Gemini, Groq, OpenRouter, Anthropic or OpenAI).', true);
      $('key-gemini').focus();
      return;
    }
    const models = {};
    for (const name of LLM_NAMES) {
      const value = $('model-' + name).value.trim();
      if (!value) continue;
      if (!MODEL_NAME_PATTERN.test(value)) {
        showKeyMessage('Model names can only use letters, numbers, dots, dashes, underscores, slashes and colons (100 characters or fewer).', true);
        $('model-' + name).focus();
        return;
      }
      models[name] = value;
    }
    const button = $('save-keys');
    button.disabled = true;
    try {
      const result = await bridge.saveAiKeys(input);
      if (!result || !result.ok) {
        showKeyMessage((result && result.error) || 'Could not save the keys.', true);
        return;
      }
      const savedModels = await bridge.saveModels(models);
      if (!savedModels || !savedModels.ok) {
        if (snapshot) snapshot.aiKeyStatus = result.aiKeyStatus;
        showKeyMessage((savedModels && savedModels.error) || 'Keys were saved, but the model choices could not be saved.', true);
        return;
      }
      for (const field of KEY_FIELDS) $('key-' + field.name).value = '';
      if (snapshot) {
        snapshot.aiKeyStatus = result.aiKeyStatus;
        snapshot.models = savedModels.models || {};
      }
      modelsDirty = false;
      render();
      showKeyMessage('Saved on this device only. Keys are sent only when you press Allow once.', false);
    } finally {
      button.disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  const modelInputs = Array.from(document.querySelectorAll('[data-model]'));
  modelInputs.forEach((input) => {
    input.addEventListener('input', () => {
      modelsDirty = true;
    });
  });

  KEY_FIELDS.forEach((field) => {
    $(`test-${field.name}`).addEventListener('click', async () => {
      const input = $(`key-${field.name}`);
      const key = input.value.trim();
      const model = LLM_NAMES.includes(field.name) ? $(`model-${field.name}`).value.trim() : '';
      if (model && !MODEL_NAME_PATTERN.test(model)) {
        showKeyMessage('Model names can only use letters, numbers, dots, dashes, underscores, slashes and colons (100 characters or fewer).', true);
        $(`model-${field.name}`).focus();
        return;
      }
      const button = $(`test-${field.name}`);
      const original = button.textContent;
      button.disabled = true;
      button.textContent = 'Testing\u2026';
      showKeyMessage(`Checking your ${field.label} key\u2026`, false);
      try {
        const result = await bridge.testAiKey({ provider: field.name, key, model });
        const ok = Boolean(result && result.ok === true);
        showKeyMessage((result && result.message) || (ok ? `${field.label} key works.` : `${field.label} key check failed. Try again.`), !ok);
      } catch {
        showKeyMessage(`Could not check your ${field.label} key. Try again.`, true);
      } finally {
        button.disabled = Boolean(snapshot && snapshot.busy);
        button.textContent = original;
      }
    });

    $(`remove-${field.name}`).addEventListener('click', async () => {
      const result = await bridge.removeAiKey(field.name);
      if (!result || !result.ok) {
        showKeyMessage((result && result.error) || 'Could not remove the key.', true);
        return;
      }
      $(`key-${field.name}`).value = '';
      if (snapshot) snapshot.aiKeyStatus = result.aiKeyStatus;
      render();
      showKeyMessage(`${field.label} key removed from this computer.`, false);
    });
  });

  $('check-updates').addEventListener('click', async () => {
    const button = $('check-updates');
    button.disabled = true;
    setUpdateStatus('Checking for updates\u2026', false);
    try {
      const result = await bridge.checkUpdates();
      updateResult = result || { ok: false, error: 'Could not check for updates.' };
      showUpdate(updateResult);
    } catch {
      updateResult = { ok: false, error: 'Could not check for updates. Try again later.' };
      showUpdate(updateResult);
    } finally {
      button.disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  $('open-update').addEventListener('click', async () => {
    const url = $('open-update').dataset.url || '';
    if (url) await bridge.openUpdate(url);
  });

  $('hub-url').addEventListener('input', () => {
    formDirty = true;
  });
  $('device-name').addEventListener('input', () => {
    formDirty = true;
  });

  bridge.onState((next) => {
    snapshot = next;
    if (next.update) updateResult = null;
    if (!formDirty || snapshot.busy) render();
  });

  (async () => {
    snapshot = await bridge.getState();
    render();
  })();
})();
