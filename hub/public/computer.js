(function () {
  'use strict';

  const { api, formatDateTime, setBusy, setMessage } = window.NVHub;
  const $ = (id) => document.getElementById(id);
  const SECTIONS = ['chat-loading', 'chat-signin', 'chat-error', 'chat-view'];
  const DEFAULT_HINT = 'Nothing is shared until you press Allow once on your computer.';

  let devices = [];
  let asking = false;

  function show(id) {
    for (const section of SECTIONS) $(section).hidden = section !== id;
  }

  function updateCounter() {
    $('question-count').textContent = String($('question').value.length);
  }

  function syncAskState() {
    const hasDevice = devices.length > 0;
    $('ask-button').disabled = asking || !hasDevice;
    $('device-select').disabled = asking || !hasDevice;
    $('refresh-devices').disabled = asking;
  }

  function selectedDevice() {
    const id = $('device-select').value;
    return devices.find((device) => device.id === id) || null;
  }

  function updateSummary() {
    const device = selectedDevice();
    const summary = $('device-summary');
    const noDevice = $('no-device');
    if (!device) {
      summary.hidden = true;
      summary.textContent = '';
      noDevice.hidden = false;
      syncAskState();
      return;
    }
    noDevice.hidden = true;
    const status = device.online
      ? 'online and waiting for questions'
      : `offline (last seen ${device.lastSeenAt ? formatDateTime(device.lastSeenAt) : 'never'})`;
    const folder = device.folderLabel ? `Folder label: ${device.folderLabel}` : 'Folder label not shared';
    summary.textContent = `${device.name} is ${status} \u00b7 ${folder} \u00b7 Read-only connector`;
    summary.hidden = false;
    syncAskState();
  }

  function renderDevices() {
    const select = $('device-select');
    const previous = select.value;
    select.replaceChildren();
    for (const device of devices) {
      const option = document.createElement('option');
      option.value = device.id;
      option.textContent = `${device.name} \u2014 ${device.online ? 'online' : 'offline'}`;
      select.append(option);
    }
    if (devices.some((device) => device.id === previous)) select.value = previous;
    updateSummary();
  }

  async function loadDevices() {
    let data;
    try {
      data = await api('/api/devices');
    } catch (error) {
      if (error.status === 401) {
        show('chat-signin');
        return false;
      }
      throw error;
    }
    devices = Array.isArray(data.devices) ? data.devices : [];
    renderDevices();
    return true;
  }

  function showResponse(kind, title, text, options) {
    const opts = options || {};
    const panel = $('response');
    const textBox = $('response-text');
    const meta = $('response-meta');
    panel.hidden = false;
    panel.className = `card response spaced ${kind}`;
    $('response-title').textContent = title;
    textBox.hidden = false;
    if (opts.waiting) {
      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      spinner.setAttribute('aria-hidden', 'true');
      textBox.replaceChildren(spinner, document.createTextNode(text));
    } else {
      textBox.textContent = text;
    }
    if (opts.meta) {
      meta.textContent = opts.meta;
      meta.hidden = false;
    } else {
      meta.textContent = '';
      meta.hidden = true;
    }
    if (kind !== 'waiting') panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
  }

  async function handleAsk(event) {
    event.preventDefault();
    if (asking) return;
    setMessage($('ask-message'), '');
    const device = selectedDevice();
    const questionInput = $('question');
    const question = questionInput.value.trim();
    if (!device) {
      setMessage($('ask-message'), 'No connected computer yet. Open the connector on your computer and pair it first.', 'error');
      return;
    }
    if (!question) {
      setMessage($('ask-message'), 'Type a question first.', 'error');
      questionInput.focus();
      return;
    }
    asking = true;
    const askButton = $('ask-button');
    setBusy(askButton, true, 'Waiting for Allow or Deny\u2026');
    syncAskState();
    $('ask-hint').textContent = 'Keep the connector window open until you press Allow once or Deny on your computer.';
    showResponse('waiting', 'Waiting for your computer', `A window should be open on "${device.name}". Press Allow once or Deny there. This request expires in about 2 minutes.`, { waiting: true });
    try {
      const result = await api('/api/computer/ask', { method: 'POST', body: { deviceId: device.id, question: question } });
      if (result.status === 'answered') {
        const count = Number(result.snippetCount) || 0;
        showResponse('answered', 'Answer', result.reply, {
          meta: `Answered from ${count} approved ${count === 1 ? 'snippet' : 'snippets'} from "${result.device.name}". Approved snippets were cleared after this answer.`
        });
        questionInput.value = '';
        updateCounter();
      } else if (result.status === 'denied') {
        showResponse('problem', 'You denied this request', result.message || 'Nothing was shared.');
      } else if (result.status === 'no_matches') {
        showResponse('problem', 'No matching text found', result.message || 'Nothing was shared.');
      } else if (result.status === 'expired') {
        showResponse('problem', 'No decision came back in time', result.message || 'Nothing was shared.');
      } else {
        showResponse('problem', 'Request cancelled', result.message || 'Nothing was shared.');
      }
    } catch (error) {
      if (error.status === 401) {
        show('chat-signin');
        return;
      }
      showResponse('problem', 'Could not get an answer', error.message || 'Something went wrong. Do not retry until you check what happened on your computer.');
    } finally {
      asking = false;
      setBusy(askButton, false);
      $('ask-hint').textContent = DEFAULT_HINT;
      updateSummary();
    }
  }

  async function handleRefresh() {
    const button = $('refresh-devices');
    setMessage($('ask-message'), '');
    setBusy(button, true, 'Refreshing\u2026');
    try {
      await loadDevices();
    } catch (error) {
      if (error.status === 401) return;
      setMessage($('ask-message'), error.message || 'Could not refresh your computers.', 'error');
    } finally {
      setBusy(button, false);
      syncAskState();
    }
  }

  async function init() {
    try {
      const loaded = await loadDevices();
      if (loaded) show('chat-view');
    } catch (error) {
      $('chat-error-text').textContent = error.message || 'Could not reach the Hub. Check your connection and try again.';
      show('chat-error');
    }
  }

  $('ask-form').addEventListener('submit', handleAsk);
  $('refresh-devices').addEventListener('click', handleRefresh);
  $('device-select').addEventListener('change', updateSummary);
  $('question').addEventListener('input', updateCounter);
  $('retry-load').addEventListener('click', () => {
    show('chat-loading');
    init();
  });

  init();
})();
