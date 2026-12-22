// Local-only receipt log for Nerdvark Connector.
// Lives in activity-log.json on the visitor's computer. It is never sent to the Hub.
// Rows use an allowlist of fields; AI keys, device tokens, private keys and signatures
// are never written. Body size is recorded as UTF-8 bytes of the JSON sent.

import fs from 'node:fs/promises';
import path from 'node:path';
import { redactSecrets } from './search.js';

export const ACTIVITY_KEY_NOTE = 'AI key sent — hidden';
export const ACTIVITY_MAX_ROWS = 200;
export const ACTIVITY_MAX_BYTES = 256 * 1024;
const MAX_LOCAL_REPLY_CHARS = 12000;

const KINDS = new Set(['pairing', 'result', 'background']);
const DECISIONS = new Set(['pair_start', 'allow_once', 'deny', 'no_matches', 'background']);
const MAX_LOG_STRING = 15000;

const bytesOf = (body) => {
  try {
    return Buffer.byteLength(JSON.stringify(body === undefined ? {} : body), 'utf8');
  } catch {
    return 0;
  }
};

const safeText = (value, max = 200) => redactSecrets(typeof value === 'string' ? value : '').slice(0, max);

const sanitizeValue = (value, depth = 0) => {
  if (typeof value === 'string') return redactSecrets(value).slice(0, MAX_LOG_STRING);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (depth >= 3) return '';
  if (Array.isArray(value)) return value.slice(0, 12).map((item) => sanitizeValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value).slice(0, 20)) {
      out[String(key).slice(0, 40)] = sanitizeValue(item, depth + 1);
    }
    return out;
  }
  return '';
};

const normalizeStoredRow = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!KINDS.has(raw.kind)) return null;
  const decision = typeof raw.decision === 'string' && DECISIONS.has(raw.decision) ? raw.decision : '';
  if (!decision) return null;
  const row = {
    at: Number.isFinite(Number(raw.at)) ? Math.round(Number(raw.at)) : 0,
    kind: raw.kind,
    decision,
    bodyBytes: Math.max(0, Math.round(Number(raw.bodyBytes) || 0)),
    files: Array.isArray(raw.files) ? raw.files.filter((item) => typeof item === 'string').map((item) => safeText(item, 200)).slice(0, 20) : [],
    snippets: Array.isArray(raw.snippets)
      ? raw.snippets.filter((item) => item && typeof item === 'object').map((item) => ({ file: safeText(item.file, 200), text: safeText(item.text, 2000) })).slice(0, 20)
      : [],
    fields: raw.fields && typeof raw.fields === 'object' && !Array.isArray(raw.fields) ? sanitizeValue(raw.fields) : {}
  };
  if (typeof raw.keyNote === 'string' && raw.keyNote) row.keyNote = safeText(raw.keyNote, 120);
  if (raw.kind === 'background') {
    row.count = Math.max(1, Math.round(Number(raw.count) || 1));
  }
  return row;
};

export class ActivityLog {
  constructor({ filePath = '', maxRows = ACTIVITY_MAX_ROWS, maxBytes = ACTIVITY_MAX_BYTES, now = Date.now } = {}) {
    this.filePath = typeof filePath === 'string' ? filePath : '';
    this.maxRows = Math.max(1, Math.round(Number(maxRows) || ACTIVITY_MAX_ROWS));
    this.maxBytes = Math.max(1024, Math.round(Number(maxBytes) || ACTIVITY_MAX_BYTES));
    this.now = typeof now === 'function' ? now : Date.now;
    this.rows = [];
    this.loaded = false;
    this.queue = Promise.resolve();
  }

  get count() {
    return this.rows.length;
  }

  list() {
    return this.rows.map((row) => ({
      ...row,
      files: row.files.slice(),
      snippets: row.snippets.map((snippet) => ({ ...snippet })),
      fields: sanitizeValue(row.fields)
    }));
  }

  withQueue(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async ensureLoaded() {
    if (this.loaded) return;
    this.rows = [];
    this.loaded = true;
    if (!this.filePath) return;
    let parsed = null;
    try {
      parsed = JSON.parse(await fs.readFile(this.filePath, 'utf8'));
    } catch {
      return;
    }
    const rawRows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.rows) ? parsed.rows : []);
    this.rows = rawRows.map(normalizeStoredRow).filter(Boolean);
    this.trimRows();
  }

  async load() {
    return this.withQueue(async () => {
      await this.ensureLoaded();
      return this.list();
    });
  }

  async reload() {
    this.loaded = false;
    return this.load();
  }

  trimRows() {
    while (this.rows.length > this.maxRows) this.rows.shift();
    while (this.rows.length > 0 && Buffer.byteLength(this.serialize(), 'utf8') > this.maxBytes) {
      this.rows.shift();
    }
  }

  serialize() {
    return `${JSON.stringify({ version: 1, rows: this.rows }, null, 2)}\n`;
  }

  async persist() {
    if (!this.filePath) return;
    const directory = path.dirname(this.filePath);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(temporary, this.serialize(), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temporary, this.filePath);
    try {
      await fs.chmod(this.filePath, 0o600);
    } catch {
      // Best effort on platforms that ignore POSIX permissions.
    }
  }

  async append(row) {
    return this.withQueue(async () => {
      await this.ensureLoaded();
      this.rows.push(row);
      this.trimRows();
      await this.persist();
      return { ...row };
    });
  }

  async recordPairing(body) {
    const sent = body && typeof body === 'object' ? body : {};
    const fields = {
      deviceName: safeText(sent.deviceName, 80),
      folderLabel: safeText(sent.folderLabel, 80)
    };
    if (typeof sent.publicKey === 'string') fields.publicKey = safeText(sent.publicKey, 200);
    const row = {
      at: this.now(),
      kind: 'pairing',
      decision: 'pair_start',
      bodyBytes: bytesOf(sent),
      files: [],
      snippets: [],
      fields
    };
    return this.append(row);
  }

  async recordResult(body) {
    const sent = body && typeof body === 'object' ? body : {};
    const decision = DECISIONS.has(sent.decision) && sent.decision !== 'pair_start' && sent.decision !== 'background'
      ? sent.decision
      : 'deny';
    const rawSnippets = decision === 'allow_once' && Array.isArray(sent.snippets) ? sent.snippets.slice(0, 20) : [];
    const snippets = rawSnippets
      .filter((snippet) => snippet && typeof snippet === 'object')
      .map((snippet) => ({ file: safeText(snippet.file, 200), text: safeText(snippet.text, 2000) }));
    const files = [];
    for (const snippet of rawSnippets) {
      const file = safeText(snippet && snippet.file, 200);
      if (file && !files.includes(file)) files.push(file);
    }
    const hasKeys = Boolean(sent.aiKeys && typeof sent.aiKeys === 'object' && !Array.isArray(sent.aiKeys) && Object.keys(sent.aiKeys).length > 0);
    const fields = {
      requestId: safeText(sent.requestId, 80),
      decision,
      expiresAt: Number.isFinite(Number(sent.expiresAt)) ? Math.round(Number(sent.expiresAt)) : null
    };
    if (decision === 'allow_once') {
      if (hasKeys) fields.aiKeys = ACTIVITY_KEY_NOTE;
      if (sent.models && typeof sent.models === 'object' && !Array.isArray(sent.models)) {
        const models = {};
        for (const [provider, value] of Object.entries(sent.models).slice(0, 8)) {
          if (typeof value === 'string' && value) models[safeText(provider, 30)] = safeText(value, 100);
        }
        if (Object.keys(models).length) fields.models = models;
      }
      if (sent.localReply && typeof sent.localReply === 'object' && !Array.isArray(sent.localReply)) {
        const reply = typeof sent.localReply.reply === 'string' ? redactSecrets(sent.localReply.reply).slice(0, MAX_LOCAL_REPLY_CHARS) : '';
        const model = safeText(sent.localReply.model, 100);
        const rawUsage = sent.localReply.usage;
        const usage = rawUsage && typeof rawUsage === 'object'
          ? { inputTokens: Math.max(0, Math.round(Number(rawUsage.inputTokens) || 0)), outputTokens: Math.max(0, Math.round(Number(rawUsage.outputTokens) || 0)) }
          : null;
        if (reply || model) fields.localReply = { reply, model, ...(usage ? { usage } : {}) };
      }
    }
    // The signature is a credential for the result. Its presence is noted, never its value.
    if (sent.signature !== undefined) fields.signature = '[hidden]';
    const row = {
      at: this.now(),
      kind: 'result',
      decision,
      bodyBytes: bytesOf(sent),
      files,
      snippets,
      fields
    };
    if (hasKeys) row.keyNote = ACTIVITY_KEY_NOTE;
    return this.append(row);
  }

  // Polls and heartbeats share one rolling row so they cannot push real receipts out.
  async recordBackground({ endpoint = 'poll', body = {} } = {}) {
    const label = endpoint === 'heartbeat' ? 'heartbeat' : 'poll';
    const bytes = bytesOf(body);
    return this.withQueue(async () => {
      await this.ensureLoaded();
      let row = this.rows.find((item) => item.kind === 'background');
      if (row) this.rows = this.rows.filter((item) => item !== row);
      if (!row) {
        row = { at: 0, kind: 'background', decision: 'background', count: 0, bodyBytes: 0, files: [], snippets: [], fields: {} };
      }
      row.at = this.now();
      row.count += 1;
      row.bodyBytes += bytes;
      row.fields = { lastEndpoint: label, events: row.count, sentBytes: row.bodyBytes };
      this.rows.push(row);
      this.trimRows();
      await this.persist();
      return { ...row };
    });
  }

  async clear() {
    return this.withQueue(async () => {
      await this.ensureLoaded();
      const cleared = this.rows.length;
      this.rows = [];
      await this.persist();
      return { cleared, rows: [] };
    });
  }
}
