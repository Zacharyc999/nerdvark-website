(function () {
  'use strict';

  const { api, formatDateTime, setBusy, setMessage } = window.NVHub;
  const $ = (id) => document.getElementById(id);
  const SECTIONS = ['chat-loading', 'chat-signin', 'chat-error', 'chat-view'];
  const DEFAULT_HINT = 'Nothing is shared until you press Allow once on your computer.';
  const BROWSER_HINT = 'Nothing is sent until you review the snippets and press Allow once.';
  const KEY_STORE = 'nerdvark.hub.keys';
  const MODEL_STORE = 'nerdvark.hub.models';
  const SAVED_PLACEHOLDER = 'Saved on this device only \u2014 paste a new key to replace';
  const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
  const KEY_RULES = {
    gemini: { label: 'Gemini', pattern: /^(?:AIza[0-9A-Za-z_-]{20,120}|AQ\.[0-9A-Za-z_.~-]{20,120})$/, hint: 'It should start with AIza or AQ.', empty: 'Paste your Gemini key (starts with AIza or AQ.)', saved: SAVED_PLACEHOLDER },
    groq: { label: 'Groq', pattern: /^gsk_[0-9A-Za-z]{20,200}$/, hint: 'It should start with gsk_.', empty: 'Paste your Groq key (starts with gsk_)', saved: SAVED_PLACEHOLDER },
    openrouter: { label: 'OpenRouter', pattern: /^sk-or-v1-[0-9a-f]{64}$/, hint: 'It should start with sk-or-v1- and have 64 lowercase letters or numbers after it.', empty: 'Paste your OpenRouter key (starts with sk-or-v1-)', saved: SAVED_PLACEHOLDER },
    anthropic: { label: 'Anthropic', pattern: /^sk-ant-api[0-9]{2}-[0-9A-Za-z_-]{20,200}$/, hint: 'It should start with sk-ant-api (not an admin key).', empty: 'Paste your Anthropic key (starts with sk-ant-api)', saved: SAVED_PLACEHOLDER },
    openai: { label: 'OpenAI', pattern: /^sk-(?!admin-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,200}$/, hint: 'It should start with sk- or sk-proj- (not an admin key).', empty: 'Paste your OpenAI key (starts with sk-proj- or sk-)', saved: SAVED_PLACEHOLDER },
    exa: { label: 'Exa', pattern: /^[0-9A-Za-z_-]{16,200}$/, hint: 'It should have 16 or more letters, numbers, dashes or underscores.', empty: 'Paste your Exa key', saved: SAVED_PLACEHOLDER },
    tavily: { label: 'Tavily', pattern: /^tvly-[0-9A-Za-z_-]{16,200}$/, hint: 'It should start with tvly-.', empty: 'Paste your Tavily key (starts with tvly-)', saved: SAVED_PLACEHOLDER },
    serper: { label: 'Serper', pattern: /^[0-9a-fA-F]{40}$/, hint: 'It should be 40 letters or numbers (0-9, a-f).', empty: 'Paste your Serper key (40 letters or numbers)', saved: SAVED_PLACEHOLDER }
  };
  const KEY_NAMES = Object.keys(KEY_RULES);
  const LLM_KEY_NAMES = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai'];
  const ANSWER_KEY_NAMES = [...LLM_KEY_NAMES, 'freebuff'];
  const PROVIDER_LABELS = {
    gemini: 'Gemini', groq: 'Groq', openrouter: 'OpenRouter', anthropic: 'Anthropic',
    openai: 'OpenAI', freebuff: 'Freebuff', exa: 'Exa', tavily: 'Tavily', serper: 'Serper', fake: 'Test AI'
  };
  const GUIDE = {
    gemini: [
      'Open Google AI Studio (link below) and sign in with a Google account.',
      'Press "Create API key" and copy the key.',
      'Paste it into Gemini key above, press Save keys and models, then press Test.',
      'Leave the Gemini model blank to use gemini-3.5-flash-lite. It has a free tier.'
    ],
    groq: [
      'Open the Groq console (link below) and sign in.',
      'Create an API key and copy it. It starts with gsk_.',
      'Paste it into Groq key above, save, then press Test.',
      'Leave the Groq model blank to use openai/gpt-oss-20b. The free tier has daily limits.'
    ],
    openrouter: [
      'Open OpenRouter (link below) and create an account.',
      'Create a key. It starts with sk-or-v1-.',
      'Paste it into OpenRouter key above, save, then press Test.',
      'For a $0 start, set the OpenRouter model to a model marked :free (about 50 requests a day). Leave it blank for openrouter/auto.'
    ],
    tavily: [
      'Open Tavily (link below) and sign up.',
      'Copy your API key. It starts with tvly-.',
      'Paste it into Tavily key above, save, then press Test. The test uses one search credit.',
      'The free plan has about 1,000 search credits a month.'
    ],
    exa: [
      'Open Exa (link below) and sign up.',
      'Copy your API key from the dashboard.',
      'Paste it into Exa key above, save, then press Test. The test uses one search.',
      'The free plan gives about $10 of credits a month.'
    ],
    serper: [
      'Open Serper (link below) and sign up.',
      'Copy your API key from the dashboard. It has 40 letters or numbers.',
      'Paste it into Serper key above, save, then press Test. The test uses one query.',
      'The free plan gives 2,500 search queries once.'
    ],
    openai: [
      'Open the OpenAI platform (link below), sign in and add billing.',
      'Create a project API key and copy it. It starts with sk-proj-.',
      'Paste it into OpenAI key above, save, then press Test.',
      'Leave the OpenAI model blank for gpt-6.1-terra, or try another model from the cost note above. Paid only.'
    ],
    anthropic: [
      'Open the Anthropic console (link below), sign in and add billing.',
      'Create an API key and copy it. It starts with sk-ant-api.',
      'Paste it into Anthropic key above, save, then press Test.',
      'Leave the Anthropic model blank for claude-sonnet-5-5, or set claude-haiku-5-5 for a lower cost. Paid only.'
    ]
  };

  const keyInputs = Array.from(document.querySelectorAll('[data-key-input]'));
  const keyRemoves = Array.from(document.querySelectorAll('[data-remove-key]'));
  const keyTests = Array.from(document.querySelectorAll('[data-test-key]'));
  const modelInputs = Array.from(document.querySelectorAll('[data-model-input]'));
  const modeInputs = Array.from(document.querySelectorAll('input[name="ask-mode"]'));

  let devices = [];
  let asking = false;
  let testingKey = false;
  let serverKeys = [];
  let localFolder = null;
  let pendingLocal = null;

  function loadStoredKeys() {
    const keys = {};
    try {
      const parsed = JSON.parse(window.localStorage.getItem(KEY_STORE) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const name of KEY_NAMES) {
          const value = typeof parsed[name] === 'string' ? parsed[name].trim() : '';
          if (value && KEY_RULES[name].pattern.test(value)) keys[name] = value;
        }
      }
    } catch (error) {
      return {};
    }
    return keys;
  }

  function loadStoredModels() {
    const models = {};
    try {
      const parsed = JSON.parse(window.localStorage.getItem(MODEL_STORE) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const name of LLM_KEY_NAMES) {
          const value = typeof parsed[name] === 'string' ? parsed[name].trim() : '';
          if (value && MODEL_PATTERN.test(value)) models[name] = value;
        }
      }
    } catch (error) {
      return {};
    }
    return models;
  }

  let storedKeys = loadStoredKeys();
  let storedModels = loadStoredModels();

  function hasAnyKey() {
    return LLM_KEY_NAMES.some((name) => Boolean(storedKeys[name]))
      || ANSWER_KEY_NAMES.some((name) => serverKeys.includes(name));
  }

  function storeKeys(keys) {
    try {
      if (Object.keys(keys).length) window.localStorage.setItem(KEY_STORE, JSON.stringify(keys));
      else window.localStorage.removeItem(KEY_STORE);
      return true;
    } catch (error) {
      return false;
    }
  }

  function storeModels(models) {
    try {
      if (Object.keys(models).length) window.localStorage.setItem(MODEL_STORE, JSON.stringify(models));
      else window.localStorage.removeItem(MODEL_STORE);
      return true;
    } catch (error) {
      return false;
    }
  }

  function setKeyMessage(text, kind) {
    const box = $('key-message');
    box.textContent = text || '';
    box.hidden = !text;
    box.className = `message ${kind || 'ok'}`;
  }

  function readModels() {
    const models = {};
    for (const name of LLM_KEY_NAMES) {
      const input = modelInputs.find((item) => item.dataset.modelInput === name);
      const value = input ? input.value.trim() : '';
      if (!value) continue;
      if (!MODEL_PATTERN.test(value)) {
        return { error: `That ${KEY_RULES[name].label} model name is not valid. Use letters, numbers, dots, dashes, underscores, slashes or colons (100 characters at most).` };
      }
      models[name] = value;
    }
    return { models };
  }

  function refreshKeyUi() {
    for (const name of KEY_NAMES) {
      const saved = Boolean(storedKeys[name]);
      const input = keyInputs.find((item) => item.dataset.keyInput === name);
      const remove = keyRemoves.find((item) => item.dataset.removeKey === name);
      if (input) input.placeholder = saved ? KEY_RULES[name].saved : KEY_RULES[name].empty;
      if (remove) remove.disabled = !saved;
    }
  }

  function refreshServerNote() {
    const note = $('server-key-note');
    if (serverKeys.length) {
      const names = serverKeys.map((name) => PROVIDER_LABELS[name] || name).join(', ');
      note.textContent = `Server keys ready on this Hub: ${names}. You can ask now. Your own key replaces a server key for the same provider.`;
    } else {
      note.textContent = 'This Hub has no server keys ready. Add your own AI key below before you ask.';
    }
    note.hidden = false;
  }

  function saveKeys() {
    const next = { ...storedKeys };
    let changed = false;
    for (const input of keyInputs) {
      const name = input.dataset.keyInput;
      const value = input.value.trim();
      if (!value) continue;
      if (!KEY_RULES[name].pattern.test(value)) {
        setKeyMessage(`That ${KEY_RULES[name].label} key does not look valid. ${KEY_RULES[name].hint}`, 'error');
        input.focus();
        return;
      }
      next[name] = value;
      changed = true;
    }
    const modelCheck = readModels();
    if (modelCheck.error) {
      setKeyMessage(modelCheck.error, 'error');
      return;
    }
    const modelsChanged = JSON.stringify(modelCheck.models) !== JSON.stringify(storedModels);
    if (!changed && !modelsChanged) {
      setKeyMessage(hasAnyKey() || Object.keys(storedModels).length ? 'No new key or model was entered. Paste a key to replace a saved one, or use Remove key.' : 'Paste at least one key first.', 'error');
      return;
    }
    if (!storeKeys(next) || !storeModels(modelCheck.models)) {
      setKeyMessage('This browser would not save the keys. Check that site storage is allowed and try again.', 'error');
      return;
    }
    storedKeys = next;
    storedModels = modelCheck.models;
    keyInputs.forEach((input) => { input.value = ''; });
    refreshKeyUi();
    syncAskState();
    setKeyMessage('Saved on this device only.', 'ok');
  }

  function removeKey(name) {
    const next = { ...storedKeys };
    delete next[name];
    if (!storeKeys(next)) {
      setKeyMessage('This browser would not update the saved keys. Check that site storage is allowed and try again.', 'error');
      return;
    }
    storedKeys = next;
    const input = keyInputs.find((item) => item.dataset.keyInput === name);
    if (input) input.value = '';
    refreshKeyUi();
    syncAskState();
    setKeyMessage(`${KEY_RULES[name].label} key removed from this browser.`, 'ok');
  }

  async function testKey(provider, button) {
    if (testingKey) return;
    const rule = KEY_RULES[provider];
    const input = keyInputs.find((item) => item.dataset.keyInput === provider);
    const key = (input && input.value.trim()) || storedKeys[provider] || '';
    if (!key) {
      setKeyMessage(`Paste or save a ${rule.label} key first.`, 'error');
      if (input) input.focus();
      return;
    }
    if (!rule.pattern.test(key)) {
      setKeyMessage(`That ${rule.label} key does not look valid. ${rule.hint}`, 'error');
      if (input) input.focus();
      return;
    }
    const payload = { provider, key };
    if (LLM_KEY_NAMES.includes(provider)) {
      const modelInput = modelInputs.find((item) => item.dataset.modelInput === provider);
      const model = modelInput ? modelInput.value.trim() : '';
      if (model) {
        if (!MODEL_PATTERN.test(model)) {
          setKeyMessage(`That ${rule.label} model name is not valid.`, 'error');
          return;
        }
        payload.model = model;
      }
    }
    testingKey = true;
    setBusy(button, true, 'Testing\u2026');
    try {
      const data = await api('/api/test-key', { method: 'POST', body: payload });
      setKeyMessage(data.message || (data.ok ? 'Key works.' : 'That key did not work.'), data.ok ? 'ok' : 'error');
    } catch (error) {
      if (error.status === 401) {
        show('chat-signin');
        return;
      }
      setKeyMessage(error.message || 'Could not test that key. Try again.', 'error');
    } finally {
      testingKey = false;
      setBusy(button, false);
    }
  }

  function updateGuide() {
    const select = $('guide-provider');
    const provider = select && GUIDE[select.value] ? select.value : 'gemini';
    const list = $('guide-steps');
    list.replaceChildren();
    for (const step of GUIDE[provider]) {
      const item = document.createElement('li');
      item.textContent = step;
      list.append(item);
    }
  }

  function currentMode() {
    const checked = modeInputs.find((input) => input.checked);
    return checked ? checked.value : 'computer';
  }

  function show(id) {
    for (const section of SECTIONS) $(section).hidden = section !== id;
  }

  function updateCounter() {
    $('question-count').textContent = String($('question').value.length);
  }

  function updateFolderStatus() {
    const status = $('folder-status');
    const pick = $('pick-folder');
    const forget = $('forget-folder');
    const supported = Boolean(window.NVLocalFolder && window.NVLocalFolder.supported());
    if (!supported) {
      pick.disabled = true;
      forget.hidden = true;
      status.textContent = 'Folder mode needs Chrome or Edge on a secure page (HTTPS or localhost). You can use a connected computer instead.';
    } else {
      pick.disabled = asking;
      if (localFolder) {
        forget.hidden = false;
        const extra = localFolder.truncated ? ' Only the first 300 files were read.' : '';
        status.textContent = `${localFolder.name}: ${localFolder.files.length} plain-text ${localFolder.files.length === 1 ? 'file' : 'files'} read in this browser tab.${extra} Nothing was uploaded.`;
      } else {
        forget.hidden = true;
        status.textContent = 'No folder chosen yet. Files stay in this tab until you approve snippets.';
      }
    }
    syncAskState();
  }

  function syncAskState() {
    const mode = currentMode();
    const button = $('ask-button');
    const hasKey = hasAnyKey();
    if (mode === 'browser') {
      button.disabled = asking || !localFolder || !localFolder.files.length || !hasKey;
      if (!asking) {
        button.textContent = 'Ask this folder';
        button.dataset.originalText = 'Ask this folder';
      }
    } else {
      button.disabled = asking || devices.length === 0 || !hasKey;
      if (!asking) {
        button.textContent = 'Ask this computer';
        button.dataset.originalText = 'Ask this computer';
      }
    }
    $('device-select').disabled = asking || devices.length === 0;
    $('refresh-devices').disabled = asking;
    if (!asking) $('ask-hint').textContent = mode === 'browser' ? BROWSER_HINT : DEFAULT_HINT;
    const pick = $('pick-folder');
    if (pick && window.NVLocalFolder && window.NVLocalFolder.supported()) pick.disabled = asking;
  }

  function updateMode() {
    const mode = currentMode();
    $('device-fields').hidden = mode === 'browser';
    $('browser-fields').hidden = mode === 'computer';
    setMessage($('ask-message'), '');
    if (mode === 'browser') {
      updateFolderStatus();
    } else {
      updateSummary();
    }
  }

  function selectedDevice() {
    const id = $('device-select').value;
    return devices.find((device) => device.id === id) || null;
  }

  function updateSummary() {
    if (currentMode() === 'browser') {
      $('device-summary').hidden = true;
      $('no-device').hidden = true;
      syncAskState();
      return;
    }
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

  async function loadServerKeys() {
    try {
      const data = await api('/healthz');
      const names = Array.isArray(data.serverKeys) ? data.serverKeys : [];
      serverKeys = names.filter((name) => ANSWER_KEY_NAMES.includes(name) || KEY_NAMES.includes(name));
    } catch (error) {
      serverKeys = [];
    }
    refreshServerNote();
    syncAskState();
  }

  function formatNumber(value) {
    return Number(value).toLocaleString('en-US');
  }

  function formatCost(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'cost not reported';
    if (value === 0) return 'reported cost $0';
    if (value < 0.01) return `about $${value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')} (rough estimate)`;
    return `about $${value.toFixed(2)} (rough estimate)`;
  }

  function formatAnswerMeta(result) {
    const parts = [];
    const provider = result.provider ? (PROVIDER_LABELS[result.provider] || result.provider) : '';
    const model = result.model || '';
    if (provider || model) parts.push(`Model: ${[provider, model].filter(Boolean).join(' \u00b7 ')}`);
    const usage = result.usage;
    if (usage && (usage.inputTokens || usage.outputTokens)) {
      parts.push(`${formatNumber(usage.inputTokens || 0)} in / ${formatNumber(usage.outputTokens || 0)} out tokens`);
    }
    if (provider || 'costUsd' in result) parts.push(formatCost(result.costUsd));
    return parts.length ? `${parts.join(' \u00b7 ')}.` : 'Model details were not reported.';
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

  function clearLocalPreview() {
    pendingLocal = null;
    $('local-preview').hidden = true;
    $('local-preview-list').replaceChildren();
  }

  function showLocalPreview(question, snippets) {
    pendingLocal = { question, snippets };
    const list = $('local-preview-list');
    list.replaceChildren();
    snippets.forEach((snippet, index) => {
      const item = document.createElement('label');
      item.className = 'preview-item';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.dataset.snippetIndex = String(index);
      const body = document.createElement('span');
      body.className = 'preview-body';
      const file = document.createElement('strong');
      file.textContent = snippet.file;
      const text = document.createElement('span');
      text.className = 'preview-text';
      text.textContent = snippet.text;
      body.append(file, text);
      item.append(checkbox, body);
      list.append(item);
    });
    $('local-preview').hidden = false;
    $('local-preview').scrollIntoView({ block: 'nearest' });
  }

  async function handlePickFolder() {
    if (asking || !window.NVLocalFolder) return;
    setMessage($('browser-folder-message'), '');
    clearLocalPreview();
    setBusy($('pick-folder'), true, 'Reading folder\u2026');
    try {
      const folder = await window.NVLocalFolder.pickFolder();
      if (!folder) return;
      localFolder = folder;
      if (!folder.files.length) {
        setMessage($('browser-folder-message'), 'No plain-text files were found in that folder. Try a folder with .txt, .md, .csv or .log files.', 'error');
      } else if (folder.truncated) {
        setMessage($('browser-folder-message'), 'This folder has many files. Only the first 300 plain-text files were read, in this tab only.', 'info');
      }
    } catch (error) {
      setMessage($('browser-folder-message'), error.message || 'Could not read that folder. Try again.', 'error');
    } finally {
      setBusy($('pick-folder'), false);
      updateFolderStatus();
    }
  }

  function handleForgetFolder() {
    if (asking) return;
    localFolder = null;
    clearLocalPreview();
    setMessage($('browser-folder-message'), '');
    setMessage($('ask-message'), '');
    updateFolderStatus();
  }

  async function handleLocalAllow() {
    if (asking || !pendingLocal) return;
    const boxes = Array.from(document.querySelectorAll('#local-preview-list input[type="checkbox"]'));
    const snippets = boxes
      .filter((box) => box.checked)
      .map((box) => pendingLocal.snippets[Number(box.dataset.snippetIndex)])
      .filter(Boolean);
    if (!snippets.length) {
      setMessage($('ask-message'), 'Tick at least one snippet, or press Cancel.', 'error');
      return;
    }
    const modelCheck = readModels();
    if (modelCheck.error) {
      setMessage($('ask-message'), modelCheck.error, 'error');
      return;
    }
    const question = pendingLocal.question;
    const folderName = localFolder ? localFolder.name : '';
    const payload = {
      question,
      snippets,
      folderLabel: folderName,
      aiKeys: { ...storedKeys },
      ...(Object.keys(modelCheck.models).length ? { models: modelCheck.models } : {})
    };
    asking = true;
    setMessage($('ask-message'), '');
    setBusy($('local-allow'), true, 'Asking\u2026');
    syncAskState();
    try {
      const result = await api('/api/computer/ask-local', { method: 'POST', body: payload });
      clearLocalPreview();
      const count = Number(result.snippetCount) || snippets.length;
      showResponse('answered', 'Answer', result.reply, {
        meta: `${formatAnswerMeta(result)} Answered from ${count} approved ${count === 1 ? 'snippet' : 'snippets'} from "${folderName || 'your folder'}". Nothing was saved.`
      });
      $('question').value = '';
      updateCounter();
    } catch (error) {
      if (error.status === 401) {
        clearLocalPreview();
        show('chat-signin');
        return;
      }
      setMessage($('ask-message'), error.message || 'Could not get an answer. Try again.', 'error');
    } finally {
      asking = false;
      setBusy($('local-allow'), false);
      updateFolderStatus();
    }
  }

  function handleLocalCancel() {
    if (asking) return;
    clearLocalPreview();
    setMessage($('ask-message'), '');
  }

  async function handleAsk(event) {
    event.preventDefault();
    if (asking) return;
    setMessage($('ask-message'), '');
    const questionInput = $('question');
    const question = questionInput.value.trim();
    const mode = currentMode();

    if (mode === 'browser') {
      if (!localFolder || !localFolder.files.length) {
        setMessage($('ask-message'), 'Choose a folder with plain-text files first.', 'error');
        return;
      }
      if (!window.NVLocalFolder) {
        setMessage($('ask-message'), 'Folder mode is not available in this browser.', 'error');
        return;
      }
      if (!question) {
        setMessage($('ask-message'), 'Type a question first.', 'error');
        questionInput.focus();
        return;
      }
      const modelCheck = readModels();
      if (modelCheck.error) {
        setMessage($('ask-message'), modelCheck.error, 'error');
        return;
      }
      const snippets = window.NVLocalFolder.findSnippets(localFolder.files, question);
      if (!snippets.length) {
        setMessage($('ask-message'), 'No matching text was found in that folder. Nothing was sent.', 'error');
        return;
      }
      showLocalPreview(question, snippets);
      return;
    }

    const device = selectedDevice();
    if (!device) {
      setMessage($('ask-message'), 'No connected computer yet. Open the connector on your computer and pair it first.', 'error');
      return;
    }
    if (!question) {
      setMessage($('ask-message'), 'Type a question first.', 'error');
      questionInput.focus();
      return;
    }
    const modelCheck = readModels();
    if (modelCheck.error) {
      setMessage($('ask-message'), modelCheck.error, 'error');
      return;
    }
    const payload = {
      deviceId: device.id,
      question,
      aiKeys: { ...storedKeys },
      ...(Object.keys(modelCheck.models).length ? { models: modelCheck.models } : {})
    };
    asking = true;
    const askButton = $('ask-button');
    setBusy(askButton, true, 'Waiting for Allow or Deny\u2026');
    syncAskState();
    $('ask-hint').textContent = 'Keep the connector window open until you press Allow once or Deny on your computer.';
    showResponse('waiting', 'Waiting for your computer', `A window should be open on "${device.name}". Press Allow once or Deny there. This request expires in about 2 minutes.`, { waiting: true });
    try {
      const result = await api('/api/computer/ask', { method: 'POST', body: payload });
      if (result.status === 'answered') {
        const count = Number(result.snippetCount) || 0;
        showResponse('answered', 'Answer', result.reply, {
          meta: `${formatAnswerMeta(result)} Answered from ${count} approved ${count === 1 ? 'snippet' : 'snippets'} from "${result.device.name}". Approved snippets were cleared after this answer.`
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
    refreshKeyUi();
    modelInputs.forEach((input) => {
      input.value = storedModels[input.dataset.modelInput] || '';
    });
    updateGuide();
    updateMode();
    syncAskState();
    await loadServerKeys();
    try {
      const loaded = await loadDevices();
      if (loaded) show('chat-view');
    } catch (error) {
      $('chat-error-text').textContent = error.message || 'Could not reach the Hub. Check your connection and try again.';
      show('chat-error');
    }
  }

  $('ask-form').addEventListener('submit', handleAsk);
  $('save-keys').addEventListener('click', saveKeys);
  keyRemoves.forEach((button) => {
    button.addEventListener('click', () => removeKey(button.dataset.removeKey));
  });
  keyTests.forEach((button) => {
    button.addEventListener('click', () => testKey(button.dataset.testKey, button));
  });
  modeInputs.forEach((input) => input.addEventListener('change', updateMode));
  $('pick-folder').addEventListener('click', handlePickFolder);
  $('forget-folder').addEventListener('click', handleForgetFolder);
  $('local-allow').addEventListener('click', handleLocalAllow);
  $('local-cancel').addEventListener('click', handleLocalCancel);
  $('guide-provider').addEventListener('change', updateGuide);
  $('refresh-devices').addEventListener('click', handleRefresh);
  $('device-select').addEventListener('change', updateSummary);
  $('question').addEventListener('input', updateCounter);
  $('retry-load').addEventListener('click', () => {
    show('chat-loading');
    init();
  });

  init();
})();
