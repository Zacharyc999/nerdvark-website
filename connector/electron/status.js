(function () {
  'use strict';

  const bridge = window.connectorBridge;
  const $ = (id) => document.getElementById(id);

  const KEY_FIELDS = [
    { name: 'gemini', label: 'Gemini', empty: 'Paste your Gemini key (starts with AIza or AQ.)' },
    { name: 'groq', label: 'Groq', empty: 'Paste your Groq key (starts with gsk_)' },
    { name: 'openrouter', label: 'OpenRouter', empty: 'Paste your OpenRouter key (starts with sk-or-v1-)' },
    { name: 'anthropic', label: 'Anthropic', empty: 'Paste your Anthropic key (starts with sk-ant-api)' },
    { name: 'tavily', label: 'Tavily', empty: 'Paste your Tavily key (starts with tvly-)' }
  ];
  const SAVED_PLACEHOLDER = 'Saved on this device only \u2014 paste a new key to replace';

  let snapshot = null;
  let formDirty = false;
  let lastPairingCode = '';

  function formatTime(ms) {
    try {
      return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (error) {
      return '';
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
      lastPairingCode = snapshot.pairing.userCode;
    } else {
      pairingBox.hidden = true;
      lastPairingCode = '';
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
    $('hub-url').disabled = Boolean(snapshot.busy);
    $('device-name').disabled = Boolean(snapshot.busy);
    $('open-hub').disabled = !snapshot.pairing;

    const keyStatus = snapshot.aiKeyStatus || {};
    for (const field of KEY_FIELDS) {
      const saved = Boolean(keyStatus[field.name]);
      $('key-' + field.name).disabled = Boolean(snapshot.busy);
      $('key-' + field.name).placeholder = saved ? SAVED_PLACEHOLDER : field.empty;
      $('remove-' + field.name).disabled = !saved || Boolean(snapshot.busy);
    }
    $('save-keys').disabled = Boolean(snapshot.busy);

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
  }

  $('choose-folder').addEventListener('click', async () => {
    const result = await bridge.chooseFolder();
    if (result && result.ok) formDirty = false;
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

  function showKeyMessage(text, isError) {
    const box = $('key-message');
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${isError ? 'error' : 'info'}`;
  }

  $('save-keys').addEventListener('click', async () => {
    const input = {};
    for (const field of KEY_FIELDS) input[field.name] = $('key-' + field.name).value.trim();
    const hasInput = KEY_FIELDS.some((field) => input[field.name]);
    const hasSaved = Boolean(snapshot && KEY_FIELDS.some((field) => snapshot.aiKeyStatus?.[field.name]));
    if (!hasInput && !hasSaved) {
      showKeyMessage('Paste at least one key first.', true);
      $('key-gemini').focus();
      return;
    }
    const button = $('save-keys');
    button.disabled = true;
    try {
      const result = await bridge.saveAiKeys(input);
      if (!result || !result.ok) {
        showKeyMessage((result && result.error) || 'Could not save the keys.', true);
        return;
      }
      for (const field of KEY_FIELDS) $('key-' + field.name).value = '';
      if (snapshot) snapshot.aiKeyStatus = result.aiKeyStatus;
      render();
      showKeyMessage('Saved on this device only. Keys are sent only when you press Allow once.', false);
    } finally {
      button.disabled = Boolean(snapshot && snapshot.busy);
    }
  });

  KEY_FIELDS.forEach((field) => {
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

  $('hub-url').addEventListener('input', () => {
    formDirty = true;
  });
  $('device-name').addEventListener('input', () => {
    formDirty = true;
  });

  bridge.onState((next) => {
    snapshot = next;
    if (!formDirty || snapshot.busy) render();
  });

  (async () => {
    snapshot = await bridge.getState();
    render();
  })();
})();
