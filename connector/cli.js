#!/usr/bin/env node
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { Connector, ConnectorError } from './src/connector.js';
import { aiKeysForRequest, mergeAiKeyInput, mergeModelsInput, modelsForRequest } from './src/ai-keys.js';
import { mergeLocalModelInput, normalizeLocalModel } from './src/local-model.js';
import { ActivityLog } from './src/activity-log.js';
import { resolveAllowedFolder } from './src/search.js';
import { defaultStateFile, loadStateFile, saveStateFile } from './src/state-file.js';

const USAGE = `Nerdvark Connector (headless CLI)

Usage:
  node cli.js pair   --hub URL --name "My PC" --folder PATH [--state FILE] [--activity-log FILE]
  node cli.js run    --folder PATH [--state FILE] [--activity-log FILE] [--hub URL] [--gemini-key KEY] [--groq-key KEY] [--openrouter-key KEY] [--anthropic-key KEY] [--openai-key KEY] [--exa-key KEY] [--tavily-key KEY] [--serper-key KEY] [--gemini-model NAME] [--groq-model NAME] [--openrouter-model NAME] [--anthropic-model NAME] [--openai-model NAME] [--ollama-model NAME]
  node cli.js status [--state FILE] [--activity-log FILE]

This CLI is a test harness for the same core the desktop app uses.
The folder is searched read-only. Nothing is sent until you type "allow" at the prompt.
AI keys given to "run" stay in memory only and are never written to the state file.
`;

const parseArgs = (argv) => {
  const [command = '', ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const item = rest[i];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    const value = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : 'true';
    flags[key] = value;
  }
  return { command, flags };
};

const formatTime = (ms) => new Date(ms).toLocaleTimeString();
const activityLogPathFor = (flags, stateFile) => (flags['activity-log'] ? path.resolve(flags['activity-log']) : path.join(path.dirname(stateFile), 'activity-log.json'));

async function commandPair(flags) {
  const hub = flags.hub || '';
  const name = flags.name || os.hostname() || 'My computer';
  const folder = flags.folder || '';
  const stateFile = path.resolve(flags.state || defaultStateFile());
  const activityLog = new ActivityLog({ filePath: activityLogPathFor(flags, stateFile) });
  if (!hub || !folder) {
    console.error('pair needs --hub URL and --folder PATH. Run with --help for usage.');
    return 1;
  }
  const resolvedFolder = await resolveAllowedFolder(folder);
  const state = {
    hubUrl: hub,
    deviceName: name,
    folder: resolvedFolder
  };
  console.log(`Nerdvark Connector CLI`);
  console.log(`Computer name: ${name}`);
  console.log(`Allowed folder: ${resolvedFolder} (read-only)`);
  console.log(`State file: ${stateFile} (private key stays on this computer, mode 600)`);
  console.log('');
  console.log('Waiting for Hub pairing code…');

  const connector = new Connector({
    hubUrl: hub,
    folder: resolvedFolder,
    deviceName: name,
    state,
    persist: async (nextState) => {
      await saveStateFile(stateFile, nextState);
    },
    approver: async () => 'deny',
    activityLog,
    onStatus: (event) => {
      if (event.type === 'unpaired') console.log(`\n${event.message}`);
    }
  });
  const result = await connector.pair({
    onCode: ({ userCode, verificationUrl, deviceName }) => {
      console.log('');
      console.log('------------------------------------------------------------');
      console.log(`  Pairing code: ${userCode}`);
      console.log(`  Open in your browser and sign in as yourself:`);
      console.log(`  ${verificationUrl}`);
      console.log(`  Approve "${deviceName}" there. This code expires in 10 minutes.`);
      console.log('------------------------------------------------------------');
      console.log('Waiting for approval…');
    }
  });
  console.log(`\nPaired. Computer "${result.deviceName}" is now linked to your Hub account.`);
  console.log('Run the "run" command with the same state file and folder to start answering questions.');
  return 0;
}

async function commandStatus(flags) {
  const stateFile = path.resolve(flags.state || defaultStateFile());
  const state = await loadStateFile(stateFile);
  if (!state) {
    console.log(`Not paired. No state file at ${stateFile}.`);
    return 0;
  }
  const fingerprint = state.publicKey
    ? crypto.createHash('sha256').update(state.publicKey).digest('hex').slice(0, 16)
    : 'none';
  console.log(`State file: ${stateFile}`);
  console.log(`Hub: ${state.hubUrl || 'not set'}`);
  console.log(`Computer name: ${state.deviceName || 'not set'}`);
  console.log(`Allowed folder: ${state.folder || 'not set'}`);
  console.log(`Paired: ${state.deviceId && state.deviceToken ? 'yes' : 'no'}`);
  console.log(`Device ID: ${state.deviceId || 'none'}`);
  console.log(`Device key fingerprint: ${fingerprint}`);
  const localModel = normalizeLocalModel(state.localModel);
  console.log(`Ollama on this computer: ${localModel.enabled ? `on (${localModel.model})` : (localModel.model ? `off (last model ${localModel.model})` : 'off')}`);
  console.log(`Receipt log: ${activityLogPathFor(flags, stateFile)} (this computer only; never sent to the Hub)`);
  console.log('AI key: not stored in this state file (the desktop app stores keys encrypted; pass --gemini-key, --groq-key, --openrouter-key, --anthropic-key, --openai-key, --exa-key, --tavily-key or --serper-key to run).');
  return 0;
}

async function commandRun(flags) {
  const stateFile = path.resolve(flags.state || defaultStateFile());
  const state = await loadStateFile(stateFile);
  if (!state) {
    console.error(`This computer is not paired yet. Run "node cli.js pair" first (no state at ${stateFile}).`);
    return 1;
  }
  const folder = flags.folder || state.folder || '';
  const hub = flags.hub || state.hubUrl || '';
  if (!folder) {
    console.error('Pass --folder PATH or pair again with a folder.');
    return 1;
  }
  if (!hub) {
    console.error('Pass --hub URL or pair again.');
    return 1;
  }
  const resolvedFolder = await resolveAllowedFolder(folder);
  state.folder = resolvedFolder;
  state.hubUrl = hub;
  const activityLogPath = activityLogPathFor(flags, stateFile);
  const activityLog = new ActivityLog({ filePath: activityLogPath });

  const keyFlags = {
    gemini: flags['gemini-key'] || '',
    groq: flags['groq-key'] || '',
    openrouter: flags['openrouter-key'] || '',
    anthropic: flags['anthropic-key'] || '',
    openai: flags['openai-key'] || '',
    exa: flags['exa-key'] || '',
    tavily: flags['tavily-key'] || '',
    serper: flags['serper-key'] || ''
  };
  const suppliedKeys = Object.values(keyFlags).some(Boolean) ? mergeAiKeyInput(keyFlags, {}) : { keys: {}, error: '' };
  if (suppliedKeys.error) {
    console.error(suppliedKeys.error);
    return 1;
  }
  const runAiKeys = aiKeysForRequest(suppliedKeys.keys);

  const modelFlags = {
    gemini: flags['gemini-model'] || '',
    groq: flags['groq-model'] || '',
    openrouter: flags['openrouter-model'] || '',
    anthropic: flags['anthropic-model'] || '',
    openai: flags['openai-model'] || ''
  };
  const suppliedModels = Object.values(modelFlags).some(Boolean) ? mergeModelsInput(modelFlags, {}) : { models: {}, error: '' };
  if (suppliedModels.error) {
    console.error(suppliedModels.error);
    return 1;
  }
  const runModels = modelsForRequest(suppliedModels.models);

  const localFlag = flags['ollama-model'] || '';
  const mergedLocal = localFlag
    ? mergeLocalModelInput({ enabled: true, model: localFlag }, state.localModel || {})
    : { localModel: normalizeLocalModel(state.localModel || {}), error: '' };
  if (mergedLocal.error) {
    console.error(mergedLocal.error);
    return 1;
  }
  const runLocalModel = mergedLocal.localModel;

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  rl.on('close', () => {
    closed = true;
  });
  const questionAsync = (prompt) => new Promise((resolve) => {
    if (closed) {
      resolve('');
      return;
    }
    rl.question(prompt, (answer) => resolve(answer));
  });

  const approver = async ({ requestId, question, snippets, expiresAt, folderLabel }) => {
    console.log('');
    console.log('============================================================');
    console.log('  Nerdvark Connector: a question is waiting for your decision');
    console.log('============================================================');
    console.log(`Request: ${requestId}`);
    console.log(`Allowed folder label: ${folderLabel || '(not shared)'}`);
    console.log(`Expires at: ${formatTime(expiresAt)}`);
    console.log('');
    console.log('Question from the Hub:');
    console.log(`  ${question}`);
    console.log('');
    console.log(`${snippets.length} short snippet${snippets.length === 1 ? '' : 's'} found (max 4, 1,500 characters total):`);
    snippets.forEach((snippet, index) => {
      console.log('');
      console.log(`  [${index + 1}] ${snippet.file}`);
      console.log(`      ${snippet.text}`);
    });
    console.log('');
    console.log('Only the snippets shown above would be sent. Files never leave this computer.');
    const answer = await questionAsync('Type "allow" + Enter to Allow once. Press Enter (or type anything else) to Deny: ');
    const allow = /^(?:a|allow|allow once|yes|y)$/i.test(answer.trim());
    console.log(allow ? '→ Allow once: sending only the snippets above.' : '→ Deny: nothing will be sent.');
    return allow ? 'allow_once' : 'deny';
  };

  const connector = new Connector({
    hubUrl: hub,
    folder: resolvedFolder,
    deviceName: state.deviceName || os.hostname(),
    state: {
      ...state,
      ...(runAiKeys ? { aiKeys: runAiKeys } : {}),
      ...(runModels ? { models: runModels } : {}),
      localModel: runLocalModel
    },
    localModel: runLocalModel,
    activityLog,
    persist: async (nextState) => saveStateFile(stateFile, nextState),
    approver,
    onStatus: (event) => {
      if (event.type === 'request') console.log(`\n[connector] Request ${event.requestId} arrived. Searching locally…`);
      if (event.type === 'result') {
        if (event.decision === 'allow_once' && event.local) {
          console.log(`[connector] Sent signed local Ollama answer (${event.model || 'local model'}) with ${event.snippetCount || 0} approved snippet${event.snippetCount === 1 ? '' : 's'}. Snippets cleared.`);
        } else {
          console.log(`[connector] Sent signed result: ${event.decision}${event.snippetCount ? ` (${event.snippetCount} snippet${event.snippetCount === 1 ? '' : 's'})` : ''}. Snippets cleared.`);
        }
      }
      if (event.type === 'result_failed') console.log(`[connector] Could not send the result: ${event.message}`);
      if (event.type === 'approval_error') console.log('[connector] The approval prompt failed. Treating the request as denied.');
      if (event.type === 'local_fallback') console.log('[connector] Ollama did not answer, so this request fell back to the AI key path.');
      if (event.type === 'expired') console.log(`[connector] Request ${event.requestId} had already expired. Ignored.`);
      if (event.type === 'error') console.log(`[connector] ${event.message} Retrying in ${Math.round(event.retryInMs / 1000)}s…`);
      if (event.type === 'unpaired') console.log(`[connector] ${event.message}`);
    }
  });

  const controller = new AbortController();
  const stop = () => {
    controller.abort();
    if (!closed) rl.close();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  console.log('Nerdvark Connector CLI is running.');
  console.log(`Hub: ${connector.api.baseUrl}`);
  console.log(`Allowed folder: ${resolvedFolder} (read-only, never uploaded)`);
  console.log(`Folder label shared with the Hub: ${connector.folderLabel() || '(none)'}`);
  console.log(`AI key for answers: ${runAiKeys ? 'supplied for this run (in memory only, never saved to the state file)' : 'none supplied. Pass --gemini-key, --groq-key, --openrouter-key, --anthropic-key or --openai-key KEY (and optional --exa-key, --tavily-key or --serper-key) so the Hub can answer.'}`);
  console.log(`Model choices for this run: ${runModels ? JSON.stringify(runModels) : 'provider defaults'}`);
  console.log(`Ollama on this computer: ${runLocalModel.enabled ? `on (${runLocalModel.model}) at http://127.0.0.1:11434; tried after Allow once, before AI keys` : 'off (pass --ollama-model NAME to opt in for this run)'}`);
  console.log(`Receipt log: ${activityLogPath} (this computer only; never sent to the Hub)`);
  console.log('Keep this window open. Press Ctrl+C to stop. Every request will ask here first.');
  console.log('');

  try {
    await connector.run({ signal: controller.signal });
    console.log('\nConnector stopped.');
    return 0;
  } catch (error) {
    if (error instanceof ConnectorError && error.code === 'device_unauthenticated') {
      console.error('\nThis computer was disconnected on the Hub. Run "node cli.js pair" again to reconnect.');
      return 2;
    }
    console.error(`\nConnector stopped with an error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    if (!closed) rl.close();
  }
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!command || command === '--help' || command === 'help' || flags.help === 'true') {
    console.log(USAGE);
    return command ? 0 : 1;
  }
  try {
    if (command === 'pair') return await commandPair(flags);
    if (command === 'run') return await commandRun(flags);
    if (command === 'status') return await commandStatus(flags);
    console.error(`Unknown command "${command}".\n\n${USAGE}`);
    return 1;
  } catch (error) {
    if (error instanceof ConnectorError) {
      console.error(`Pairing failed: ${error.message}`);
      return 1;
    }
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

main().then((code) => {
  process.exitCode = code;
});
