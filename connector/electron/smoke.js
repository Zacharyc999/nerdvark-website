import fs from 'node:fs/promises';
import path from 'node:path';

const SNIPPET_ONE = 'The launch date is 14 March 2027.';
const SNIPPET_TWO = 'Owner: Priya.';
const SMOKE_OPENROUTER_KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`;
const SMOKE_ANTHROPIC_KEY = 'sk-ant-api03-SmokeTestAnthropicKey1234567890abcdef';
const SMOKE_TAVILY_KEY = 'tvly-SmokeTestTavilyKey1234567890abcdef';
const KEY_IDS = ['key-gemini', 'key-groq', 'key-openrouter', 'key-anthropic', 'key-tavily'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function withTimeout(promise, label, timeoutMs = 10000) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), timeoutMs);
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

const execute = (target, code) => {
  const webContents = target && target.webContents ? target.webContents : target;
  return webContents.executeJavaScript(code, true);
};

async function waitForApproval(getApprovalWindow, question) {
  const win = await waitFor(() => {
    const current = getApprovalWindow();
    if (!current || current.isDestroyed() || current.webContents.isLoading()) return null;
    return current;
  }, 'approval window');
  await waitFor(async () => {
    const rendered = await execute(win, `(() => {
      const questionEl = document.getElementById('question');
      return Boolean(
        questionEl &&
        questionEl.textContent === ${JSON.stringify(question)} &&
        document.querySelectorAll('.snippet-card').length === 2
      );
    })()`);
    return rendered === true;
  }, 'approval window content');
  return win;
}

async function waitForApprovalClosed(getApprovalWindow) {
  await waitFor(() => {
    const current = getApprovalWindow();
    return !current || current.isDestroyed();
  }, 'approval window to close');
}

async function readApprovalUi(win) {
  return execute(win, `(() => {
    const bodyText = document.body ? document.body.innerText : '';
    const buttons = Array.from(document.querySelectorAll('button'));
    return {
      title: document.title,
      question: document.getElementById('question')?.textContent || '',
      deviceLine: document.getElementById('device-line')?.textContent || '',
      allowLabel: document.getElementById('allow-button')?.textContent || '',
      denyLabel: document.getElementById('deny-button')?.textContent || '',
      allowDisabled: Boolean(document.getElementById('allow-button')?.disabled),
      denyDisabled: Boolean(document.getElementById('deny-button')?.disabled),
      focused: document.activeElement ? document.activeElement.id : '',
      files: Array.from(document.querySelectorAll('.snippet-file')).map((el) => el.textContent),
      snippets: Array.from(document.querySelectorAll('.snippet-text')).map((el) => el.textContent),
      noAlwaysAllowButton: !buttons.some((button) => /always/i.test(button.textContent || '')),
      mentionsNoAlwaysAllow: bodyText.includes('There is no always-allow option'),
      bridgeOk: typeof window.connectorBridge?.respondApproval === 'function',
      noNodeGlobals: typeof require === 'undefined' && typeof process === 'undefined' && typeof Buffer === 'undefined'
    };
  })()`);
}

async function clickButton(win, id) {
  try {
    await execute(win, `(() => {
      setTimeout(() => document.getElementById(${JSON.stringify(id)})?.click(), 0);
      return true;
    })()`);
  } catch {
    // The click closes the approval window, which can dispose the frame before the script reply arrives.
  }
}

async function verifyApprovalUi(win, question) {
  const ui = await readApprovalUi(win);
  assert(ui.title.includes('Nerdvark Connector'), `Unexpected approval window title: ${ui.title}`);
  assert(ui.question === question, 'Approval window did not show the question.');
  assert(ui.deviceLine.includes('Smoke Test PC') && ui.deviceLine.includes('docs'), 'Approval window did not show the computer name and folder label.');
  assert(ui.allowLabel.trim() === 'Allow once' && ui.denyLabel.trim() === 'Deny', 'Approval buttons have unexpected labels.');
  assert(!ui.allowDisabled && !ui.denyDisabled, 'Approval buttons should start enabled.');
  assert(ui.focused === 'deny-button', `Deny should have initial focus, got "${ui.focused}".`);
  assert(ui.files.length === 2 && ui.files[0] === 'notes/launch.md' && ui.files[1] === 'notes/plan.txt', 'Approval window did not show the snippet file labels.');
  assert(ui.snippets.length === 2 && ui.snippets[0] === SNIPPET_ONE && ui.snippets[1] === SNIPPET_TWO, 'Approval window did not show the exact snippets.');
  assert(ui.noAlwaysAllowButton && ui.mentionsNoAlwaysAllow, 'Approval window should not offer an always-allow choice.');
  assert(ui.bridgeOk && ui.noNodeGlobals, 'Approval renderer bridge or isolation check failed.');
  return ui;
}

export async function runElectronSmokeTest({ store, requestApproval, getStatusWindow, getApprovalWindow, userDataDir }) {
  console.log('[electron-smoke] starting');

  const statusWin = await waitFor(() => {
    const win = getStatusWindow();
    return win && !win.isDestroyed() && !win.webContents.isLoading() && win.isVisible() ? win : null;
  }, 'status window');

  await waitFor(async () => {
    const ready = await execute(statusWin, `(() => {
      const badge = document.getElementById('paired-badge');
      const activity = document.getElementById('activity');
      return Boolean(
        badge &&
        badge.textContent === 'Not paired' &&
        activity &&
        activity.textContent.startsWith('Not paired yet.') &&
        typeof window.connectorBridge === 'object'
      );
    })()`);
    return ready === true;
  }, 'status window content');

  const statusUi = await execute(statusWin, `(() => ({
    title: document.title,
    badge: document.getElementById('paired-badge')?.textContent || '',
    pairButton: document.getElementById('pair-button')?.textContent || '',
    folderBox: document.getElementById('folder-path')?.textContent || '',
    errorHidden: Boolean(document.getElementById('error-message')?.hidden),
    keyInputsPassword: ['key-gemini', 'key-groq', 'key-openrouter', 'key-anthropic', 'key-tavily'].every((id) => document.getElementById(id)?.type === 'password'),
    keyButtons: Boolean(document.getElementById('save-keys') && ['gemini', 'groq', 'openrouter', 'anthropic', 'tavily'].every((name) => document.getElementById('remove-' + name))),
    keyNote: (document.getElementById('ai-key-note')?.textContent || '').includes('Saved on this device only'),
    keyMessageHidden: Boolean(document.getElementById('key-message')?.hidden),
    bridgeOk: ['getState', 'chooseFolder', 'startPairing', 'saveAiKeys', 'removeAiKey', 'openExternal', 'onState', 'onApproval', 'respondApproval']
      .every((key) => typeof window.connectorBridge?.[key] === 'function'),
    noNodeGlobals: typeof require === 'undefined' && typeof process === 'undefined' && typeof Buffer === 'undefined'
  }))()`);
  assert(statusUi.title === 'Nerdvark Connector', `Unexpected status window title: ${statusUi.title}`);
  assert(statusUi.badge === 'Not paired', `Unexpected pair badge: ${statusUi.badge}`);
  assert(statusUi.pairButton.trim() === 'Pair this computer', `Unexpected pair button: ${statusUi.pairButton}`);
  assert(statusUi.folderBox === 'No folder chosen yet', `Unexpected folder box: ${statusUi.folderBox}`);
  assert(statusUi.errorHidden, 'Status window showed an error before pairing.');
  assert(statusUi.keyInputsPassword && statusUi.keyButtons, 'Settings / Keys controls are missing from the status window.');
  assert(statusUi.keyNote, 'Settings / Keys is missing the saved-on-this-device note.');
  assert(statusUi.keyMessageHidden, 'Settings / Keys showed a message before any key was entered.');
  assert(statusUi.bridgeOk, 'Status preload bridge is incomplete.');
  assert(statusUi.noNodeGlobals, 'Status renderer exposes Node globals.');
  console.log('[electron-smoke] status window rendered with sandboxed preload bridge');

  const storageAvailable = await store.isAvailable();
  if (process.platform === 'win32') {
    assert(storageAvailable, 'Windows safeStorage (DPAPI) is not available.');
  }
  if (storageAvailable) {
    const sample = {
      hubUrl: 'https://hub.example.test',
      deviceName: 'Smoke Test PC',
      folder: path.join(userDataDir, 'docs'),
      deviceId: 'dev_smoke',
      deviceToken: 'smoke-device-token-plaintext',
      publicKey: 'smoke-public-key',
      privateKeyPem: '-----BEGIN PRIVATE KEY-----\nSMOKE-PRIVATE-KEY\n-----END PRIVATE KEY-----',
      pendingPairing: null,
      aiKeys: {
        gemini: 'AIzaSySmokeTestGeminiKey1234567890abcd',
        groq: 'gsk_smoketestgroqkey1234567890abcdef',
        openrouter: SMOKE_OPENROUTER_KEY,
        anthropic: SMOKE_ANTHROPIC_KEY,
        tavily: SMOKE_TAVILY_KEY
      }
    };

    // Save and remove keys through the real preload bridge and IPC handler.
    const keyInput = {
      gemini: sample.aiKeys.gemini,
      groq: '',
      openrouter: SMOKE_OPENROUTER_KEY,
      anthropic: SMOKE_ANTHROPIC_KEY,
      tavily: SMOKE_TAVILY_KEY
    };
    const keySaved = await execute(statusWin, `window.connectorBridge.saveAiKeys(${JSON.stringify(keyInput)})`);
    assert(
      keySaved && keySaved.ok && keySaved.aiKeyStatus?.gemini === true && keySaved.aiKeyStatus?.groq === false
        && keySaved.aiKeyStatus?.openrouter === true && keySaved.aiKeyStatus?.anthropic === true && keySaved.aiKeyStatus?.tavily === true,
      'Saving AI keys through the status bridge failed.'
    );
    await waitFor(async () => {
      const saved = await execute(statusWin, `(() => ({
        geminiPlaceholder: document.getElementById('key-gemini')?.placeholder || '',
        geminiRemoveDisabled: Boolean(document.getElementById('remove-gemini')?.disabled),
        tavilyPlaceholder: document.getElementById('key-tavily')?.placeholder || '',
        tavilyRemoveDisabled: Boolean(document.getElementById('remove-tavily')?.disabled)
      }))()`);
      return saved.geminiPlaceholder.includes('Saved on this device only')
        && saved.geminiRemoveDisabled === false
        && saved.tavilyPlaceholder.includes('Saved on this device only')
        && saved.tavilyRemoveDisabled === false;
    }, 'saved AI key status');
    for (const provider of ['gemini', 'openrouter', 'anthropic', 'tavily']) {
      const keyRemoved = await execute(statusWin, `window.connectorBridge.removeAiKey(${JSON.stringify(provider)})`);
      assert(keyRemoved && keyRemoved.ok && keyRemoved.aiKeyStatus?.[provider] === false, `Removing the ${provider} key through the status bridge failed.`);
    }
    await waitFor(async () => {
      const cleared = await execute(statusWin, `(() => ({
        gemini: document.getElementById('key-gemini')?.placeholder || '',
        tavily: document.getElementById('key-tavily')?.placeholder || ''
      }))()`);
      return cleared.gemini.startsWith('Paste your Gemini key') && cleared.tavily.startsWith('Paste your Tavily key');
    }, 'removed AI key status');
    console.log('[electron-smoke] AI keys saved and removed through the status bridge');

    await store.save(sample);
    const configText = await fs.readFile(path.join(userDataDir, 'config.json'), 'utf8');
    const secretsText = await fs.readFile(path.join(userDataDir, 'secrets.json'), 'utf8');
    assert(!configText.includes(sample.deviceToken) && !configText.includes('BEGIN PRIVATE KEY'), 'config.json leaked secret material.');
    assert(!secretsText.includes(sample.deviceToken) && !secretsText.includes('BEGIN PRIVATE KEY'), 'secrets.json stored plaintext secret material.');
    const plaintextKeyParts = ['SmokeTestGeminiKey', 'smoketestgroqkey', '0123456789abcdef0123456789abcdef', 'SmokeTestAnthropicKey', 'SmokeTestTavilyKey'];
    for (const part of plaintextKeyParts) {
      assert(!configText.includes(part), 'config.json leaked AI keys.');
      assert(!secretsText.includes(part), 'secrets.json stored plaintext AI keys.');
    }
    const storedSecrets = JSON.parse(secretsText);
    assert(typeof storedSecrets.ciphertext === 'string' && storedSecrets.ciphertext.length > 20, 'secrets.json has no ciphertext.');
    const loaded = await store.load();
    assert(loaded.deviceName === sample.deviceName && loaded.hubUrl === sample.hubUrl, 'SecureStore did not restore config.');
    assert(loaded.deviceToken === sample.deviceToken && loaded.privateKeyPem === sample.privateKeyPem, 'SecureStore did not restore encrypted secrets.');
    for (const provider of ['gemini', 'groq', 'openrouter', 'anthropic', 'tavily']) {
      assert(loaded.aiKeys?.[provider] === sample.aiKeys[provider], `SecureStore did not restore the encrypted ${provider} AI key.`);
    }
    console.log('[electron-smoke] secure store encrypted and restored state');
  } else {
    console.log('[electron-smoke] secure store round-trip skipped (no OS encryption on this host)');
  }

  const question = 'Smoke test: what launch date was agreed?';
  const basePayload = {
    deviceName: 'Smoke Test PC',
    folderLabel: 'docs',
    snippets: [
      { file: 'notes/launch.md', text: SNIPPET_ONE },
      { file: 'notes/plan.txt', text: SNIPPET_TWO }
    ]
  };

  // Escape denies. A second request while the window is open is denied without opening another window.
  const escapeQuestion = `${question} (Escape)`;
  const firstDecision = requestApproval({ ...basePayload, requestId: 'smoke-escape', question: escapeQuestion, expiresAt: Date.now() + 120000 });
  const firstWindow = await waitForApproval(getApprovalWindow, escapeQuestion);
  await verifyApprovalUi(firstWindow, escapeQuestion);
  const concurrentDecision = await withTimeout(
    requestApproval({ ...basePayload, requestId: 'smoke-concurrent', question: 'Concurrent request must be denied', expiresAt: Date.now() + 120000 }),
    'concurrent approval denial',
    3000
  );
  assert(concurrentDecision === 'deny', 'A second concurrent approval request was not denied.');
  assert(getApprovalWindow() === firstWindow, 'A second concurrent approval window was opened.');
  try {
    await execute(firstWindow, `(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; })()`);
  } catch {
    // Escape denies and closes the approval window, which can dispose the frame before the script reply arrives.
  }
  const escapeResult = await withTimeout(firstDecision, 'Escape/Deny decision', 5000);
  assert(escapeResult === 'deny', `Escape should deny, got ${escapeResult}.`);
  await waitForApprovalClosed(getApprovalWindow);
  console.log('[electron-smoke] approval Escape denied, concurrent request denied');

  // The Deny button denies.
  const denyQuestion = `${question} (Deny)`;
  const denyDecision = requestApproval({ ...basePayload, requestId: 'smoke-deny', question: denyQuestion, expiresAt: Date.now() + 120000 });
  const denyWindow = await waitForApproval(getApprovalWindow, denyQuestion);
  await verifyApprovalUi(denyWindow, denyQuestion);
  await clickButton(denyWindow, 'deny-button');
  assert((await withTimeout(denyDecision, 'Deny button decision', 5000)) === 'deny', 'Deny button did not deny.');
  await waitForApprovalClosed(getApprovalWindow);
  console.log('[electron-smoke] approval Deny button denied');

  // The Allow once button allows exactly once.
  const allowQuestion = `${question} (Allow once)`;
  const allowDecision = requestApproval({ ...basePayload, requestId: 'smoke-allow', question: allowQuestion, expiresAt: Date.now() + 120000 });
  const allowWindow = await waitForApproval(getApprovalWindow, allowQuestion);
  await verifyApprovalUi(allowWindow, allowQuestion);
  await clickButton(allowWindow, 'allow-button');
  assert((await withTimeout(allowDecision, 'Allow once button decision', 5000)) === 'allow_once', 'Allow once button did not allow.');
  await waitForApprovalClosed(getApprovalWindow);
  console.log('[electron-smoke] approval Allow once allowed');

  return true;
}
