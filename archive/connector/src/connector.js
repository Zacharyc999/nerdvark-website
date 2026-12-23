import path from 'node:path';
import { HubApi } from './api.js';
import { aiKeysForRequest, modelsForRequest } from './ai-keys.js';
import { resolveAllowedFolder, searchFolder } from './search.js';
import { derivePublicKey, generateDeviceKeys, signApproval } from './signer.js';
import { askOllama, normalizeLocalModel, sanitizeLocalReply } from './local-model.js';

export class ConnectorError extends Error {
  constructor(message, code = 'connector_error') {
    super(message);
    this.name = 'ConnectorError';
    this.code = code;
  }
}

const folderLabelFor = (folder) => {
  if (typeof folder !== 'string' || !folder.trim()) return '';
  return (path.basename(path.resolve(folder)) || 'Folder').slice(0, 60);
};

const sleepWithSignal = (ms, signal) => new Promise((resolve) => {
  if (signal?.aborted) {
    resolve();
    return;
  }
  const timer = setTimeout(() => {
    if (signal) signal.removeEventListener('abort', onAbort);
    resolve();
  }, ms);
  const onAbort = () => {
    clearTimeout(timer);
    resolve();
  };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
});

export class Connector {
  constructor({
    hubUrl,
    folder = '',
    deviceName = '',
    state = null,
    persist = async () => {},
    persistError = null,
    approver,
    api = null,
    limits = undefined,
    pollWaitMs = 25000,
    heartbeatMs = 20000,
    pairPollMs = 1500,
    resultTtlMs = 120000,
    localModel = null,
    localTimeoutMs = 120000,
    localFetchImpl = undefined,
    activityLog = null,
    fetchImpl = undefined,
    onStatus = () => {}
  } = {}) {
    this.state = state && typeof state === 'object' ? { ...state } : {};
    this.hubUrl = hubUrl || this.state.hubUrl || '';
    this.folder = folder || this.state.folder || '';
    this.deviceName = deviceName || this.state.deviceName || '';
    this.persistCallback = persist;
    this.persistError = persistError;
    this.approver = approver;
    this.api = api || new HubApi({ hubUrl: this.hubUrl, deviceToken: this.state.deviceToken || null, fetchImpl });
    this.limits = limits;
    this.pollWaitMs = pollWaitMs;
    this.heartbeatMs = heartbeatMs;
    this.pairPollMs = pairPollMs;
    this.resultTtlMs = resultTtlMs;
    this.localModel = normalizeLocalModel(localModel || this.state.localModel || {});
    this.localTimeoutMs = localTimeoutMs;
    this.localFetchImpl = localFetchImpl;
    this.activityLog = activityLog;
    this.fetchImpl = fetchImpl;
    this.onStatus = onStatus;
    this.running = false;
    this.heartbeatFailures = 0;
  }

  get paired() {
    return Boolean(this.state.deviceId && this.state.deviceToken && this.state.privateKeyPem);
  }

  folderLabel() {
    return folderLabelFor(this.folder);
  }

  async persistState() {
    if (this.persistError) throw this.persistError;
    await this.persistCallback({ ...this.state });
  }

  async logActivity(method, payload) {
    if (!this.activityLog || typeof this.activityLog[method] !== 'function') return;
    try {
      await this.activityLog[method](payload);
    } catch {
      // The local receipt log is a convenience. A disk problem must never block pairing or answers.
    }
  }

  setAiKeys(aiKeys) {
    const safe = aiKeysForRequest(aiKeys);
    if (safe) this.state.aiKeys = safe;
    else delete this.state.aiKeys;
  }

  setModels(models) {
    const safe = modelsForRequest(models);
    if (safe) this.state.models = safe;
    else delete this.state.models;
  }

  setLocalModel(localModel) {
    this.localModel = normalizeLocalModel(localModel);
    if (this.localModel.model) this.state.localModel = { ...this.localModel };
    else delete this.state.localModel;
  }

  async pair({ onCode = null, signal = null } = {}) {
    if (!this.hubUrl) throw new ConnectorError('Enter the Hub address first.', 'missing_hub_url');
    if (!this.deviceName || !this.deviceName.trim()) throw new ConnectorError('Give this computer a name first.', 'missing_device_name');
    if (!this.folder) throw new ConnectorError('Choose one allowed folder first.', 'missing_folder');
    await resolveAllowedFolder(this.folder);

    let publicKey = this.state.publicKey;
    let privateKeyPem = this.state.privateKeyPem;
    if (!privateKeyPem || !publicKey) {
      const keys = generateDeviceKeys();
      publicKey = keys.publicKey;
      privateKeyPem = keys.privateKeyPem;
    } else if (derivePublicKey(privateKeyPem) !== publicKey) {
      throw new ConnectorError('The saved connector key is damaged. Remove the connector state and pair again.', 'bad_state');
    }
    this.state.hubUrl = this.api.baseUrl;
    this.state.deviceName = this.deviceName.trim();
    this.state.folder = this.folder;
    this.state.publicKey = publicKey;
    this.state.privateKeyPem = privateKeyPem;

    const pairBody = {
      deviceName: this.state.deviceName,
      publicKey,
      folderLabel: this.folderLabel()
    };
    await this.logActivity('recordPairing', pairBody);
    const started = await this.api.pairStart(pairBody);
    this.state.pendingPairing = {
      userCode: started.userCode,
      verificationUrl: started.verificationUrl,
      expiresAt: started.expiresAt
    };
    await this.persistState();
    if (typeof onCode === 'function') {
      onCode({
        userCode: started.userCode,
        verificationUrl: started.verificationUrl,
        expiresAt: started.expiresAt,
        deviceName: this.state.deviceName
      });
    }

    const waitMs = Math.max(10, Math.min(Number(this.pairPollMs) || 1500, 5000));
    for (;;) {
      if (signal?.aborted) throw new ConnectorError('Pairing was cancelled.', 'pairing_cancelled');
      if (Date.now() > started.expiresAt + 5000) {
        throw new ConnectorError('The pairing code expired before it was approved. Start pairing again.', 'pairing_expired');
      }
      let answer;
      try {
        answer = await this.api.pairToken(started.deviceCode, { signal });
      } catch (error) {
        if (error?.code === 'pairing_expired' || error?.status === 410) {
          throw new ConnectorError('The pairing code expired before it was approved. Start pairing again.', 'pairing_expired');
        }
        if (error?.code === 'pairing_consumed' || error?.status === 409) {
          throw new ConnectorError('This pairing was already completed. Start pairing again to connect this computer.', 'pairing_consumed');
        }
        if (error?.aborted) throw new ConnectorError('Pairing was cancelled.', 'pairing_cancelled');
        throw error;
      }
      if (answer.status === 'approved' && answer.token && answer.deviceId) {
        this.state.deviceId = answer.deviceId;
        this.state.deviceToken = answer.token;
        this.state.deviceName = answer.deviceName || this.state.deviceName;
        delete this.state.pendingPairing;
        await this.persistState();
        this.api.setDeviceToken(answer.token);
        return { deviceId: answer.deviceId, deviceName: this.state.deviceName };
      }
      if (answer.status === 'expired') {
        throw new ConnectorError('The pairing code expired before it was approved. Start pairing again.', 'pairing_expired');
      }
      await sleepWithSignal(waitMs, signal);
    }
  }

  freshExpiry() {
    return Date.now() + this.resultTtlMs;
  }

  async submitSigned({ requestId, decision, snippets, aiKeys = null, models = null, localReply = null, signal = null }) {
    const expiresAt = this.freshExpiry();
    const payload = {
      requestId,
      decision,
      expiresAt,
      snippets: decision === 'allow_once' ? snippets : []
    };
    const safeLocalReply = decision === 'allow_once' ? sanitizeLocalReply(localReply) : null;
    // A local model answer is signed with the approval. When it is present, no AI key is sent.
    // Otherwise the user's AI key rides along only with an approved result, for that one answer.
    // It is not signed, persisted, logged or written to status events. Model choices ride the same way.
    if (decision === 'allow_once') {
      if (safeLocalReply) {
        payload.localReply = safeLocalReply;
      } else {
        const safeKeys = aiKeysForRequest(aiKeys);
        if (safeKeys) payload.aiKeys = safeKeys;
        const safeModels = modelsForRequest(models);
        if (safeModels) payload.models = safeModels;
      }
    }
    const signature = signApproval({
      privateKeyPem: this.state.privateKeyPem,
      deviceId: this.state.deviceId,
      requestId,
      decision,
      expiresAt,
      snippets: payload.snippets,
      localReply: payload.localReply || null
    });
    const sentBody = { ...payload, signature };
    // Log only to the local receipt file before sending. Secrets are replaced by the logger.
    await this.logActivity('recordResult', sentBody);
    try {
      await this.api.submitResult(sentBody, { signal });
    } catch (error) {
      if (error && error.status === 401) error.code = error.code || 'device_revoked';
      throw error;
    }
    return payload;
  }

  async handleRequest(request, { signal = null } = {}) {
    const requestId = typeof request?.requestId === 'string' ? request.requestId : '';
    const question = typeof request?.question === 'string' ? request.question : '';
    if (!requestId || !question) return { decision: 'ignored' };
    if (Number.isFinite(request.expiresAt) && request.expiresAt <= Date.now()) {
      this.onStatus({ type: 'expired', requestId });
      return { decision: 'expired' };
    }

    let snippets = [];
    try {
      let search;
      try {
        search = await searchFolder({ folder: this.folder, question, limits: this.limits });
      } catch {
        // The folder is missing or unreadable. Send no text; the Hub explains that nothing was shared.
        await this.submitSigned({ requestId, decision: 'no_matches', snippets: [], signal });
        this.onStatus({ type: 'result', requestId, decision: 'no_matches', snippetCount: 0, reason: 'folder_unreadable' });
        return { decision: 'no_matches' };
      }
      snippets = search.snippets;
      const stats = search.stats;
      if (snippets.length === 0) {
        await this.submitSigned({ requestId, decision: 'no_matches', snippets: [], signal });
        this.onStatus({ type: 'result', requestId, decision: 'no_matches', snippetCount: 0, stats });
        return { decision: 'no_matches' };
      }

      if (typeof this.approver !== 'function') {
        await this.submitSigned({ requestId, decision: 'deny', snippets: [], signal });
        this.onStatus({ type: 'result', requestId, decision: 'deny', snippetCount: 0, reason: 'no_approver' });
        return { decision: 'deny' };
      }

      let choice = 'deny';
      try {
        const shown = snippets.map((snippet) => ({ file: snippet.file, text: snippet.text }));
        const answer = await this.approver({
          requestId,
          question,
          deviceName: this.deviceName,
          folderLabel: this.folderLabel(),
          snippets: shown,
          expiresAt: request.expiresAt
        });
        if (answer === 'allow_once') choice = 'allow_once';
      } catch {
        choice = 'deny';
        this.onStatus({ type: 'approval_error' });
      }

      if (choice === 'allow_once') {
        let localReply = null;
        if (this.localModel.enabled && this.localModel.model) {
          try {
            localReply = await askOllama({
              model: this.localModel.model,
              question,
              snippets: snippets.map((snippet) => ({ file: snippet.file, text: snippet.text })),
              fetchImpl: this.localFetchImpl,
              timeoutMs: this.localTimeoutMs
            });
          } catch {
            // The local model is optional. Fall back to the keyed answer path below.
            this.onStatus({ type: 'local_fallback', requestId });
            localReply = null;
          }
        }
        if (localReply) {
          await this.submitSigned({ requestId, decision: 'allow_once', snippets, localReply, signal });
          this.onStatus({ type: 'result', requestId, decision: 'allow_once', snippetCount: snippets.length, stats, local: true, model: localReply.model });
          return { decision: 'allow_once', snippetCount: snippets.length, local: true };
        }
        await this.submitSigned({ requestId, decision: 'allow_once', snippets, aiKeys: this.state.aiKeys, models: this.state.models, signal });
        this.onStatus({ type: 'result', requestId, decision: 'allow_once', snippetCount: snippets.length, stats, local: false });
        return { decision: 'allow_once', snippetCount: snippets.length };
      }
      await this.submitSigned({ requestId, decision: 'deny', snippets: [], signal });
      this.onStatus({ type: 'result', requestId, decision: 'deny', snippetCount: 0, stats });
      return { decision: 'deny' };
    } catch (error) {
      if (error && error.status === 401) throw error;
      if (error?.aborted || signal?.aborted) return { decision: 'cancelled' };
      this.onStatus({ type: 'result_failed', requestId, message: error instanceof Error ? error.message : 'Could not send the result.' });
      throw error;
    } finally {
      snippets = null;
    }
  }

  async run({ signal = null } = {}) {
    if (!this.paired) throw new ConnectorError('This computer is not paired yet. Pair it with the Hub first.', 'not_paired');
    this.running = true;
    let failures = 0;
    let lastHeartbeat = 0;
    try {
      while (this.running && !signal?.aborted) {
        try {
          if (Date.now() - lastHeartbeat >= this.heartbeatMs) {
            const heartbeatBody = { folderLabel: this.folderLabel() };
            await this.logActivity('recordBackground', { endpoint: 'heartbeat', body: heartbeatBody });
            await this.api.heartbeat({ folderLabel: this.folderLabel() }, { signal });
            lastHeartbeat = Date.now();
          }
          await this.logActivity('recordBackground', { endpoint: 'poll', body: {} });
          const polled = await this.api.poll({ signal });
          failures = 0;
          if (polled?.request) {
            this.onStatus({ type: 'request', requestId: polled.request.requestId });
            await this.handleRequest(polled.request, { signal });
          }
        } catch (error) {
          if (signal?.aborted) break;
          if (error && error.status === 401) {
            this.onStatus({ type: 'unpaired', code: error.code || 'device_unauthenticated', message: 'This computer was disconnected from the Hub. Pair it again to continue.' });
            throw new ConnectorError('This computer was disconnected from the Hub. Pair it again to continue.', 'device_unauthenticated');
          }
          failures += 1;
          const retryInMs = Math.min(30000, 1000 * (2 ** Math.min(failures - 1, 5)));
          this.onStatus({
            type: 'error',
            message: error instanceof Error ? error.message : 'Could not reach the Hub.',
            retryInMs
          });
          await sleepWithSignal(retryInMs, signal);
        }
      }
    } finally {
      this.running = false;
    }
    return { stopped: true };
  }

  stop() {
    this.running = false;
  }
}
