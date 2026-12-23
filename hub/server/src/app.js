import fs from 'node:fs/promises';
import path from 'node:path';
import Fastify from 'fastify';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from '@simplewebauthn/server';
import { loadConfig } from './config.js';
import { openDb, transaction } from './db.js';
import { createAnswerer } from './ai.js';
import {
  SITE_UPLOAD_BODY_LIMIT,
  decodeUploadBase64,
  parseSiteUpload
} from './site-files.js';
import { createSiteUpdatesService } from './site-updates.js';
import {
  AI_KEY_RULES,
  MODEL_KEY_NAMES,
  MODEL_NAME_PATTERN,
  hasLlmKey,
  normalizeUsage,
  sanitizeModels,
  testProviderKey
} from './ai-keys.js';
import {
  fromBase64Url,
  generateRecoveryCode,
  generateUserCode,
  hashOwnerSetupCode,
  hashRecoveryCode,
  isValidEd25519PublicKey,
  normalizeUserCode,
  randomId,
  randomToken,
  sha256Hex,
  toBase64Url,
  verifyApprovalSignature
} from './crypto.js';

const SESSION_COOKIE = 'nv_hub_session';
const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const MAX_SNIPPETS = 4;
const MAX_SNIPPET_CHARS = 600;
const MAX_TOTAL_SNIPPET_CHARS = 1500;
const RECOVERY_CODE_COUNT = 10;
const MAX_PASSKEYS = 10;
const MAX_QUESTION_CHARS = 1000;
const MAX_LOCAL_REPLY_CHARS = 12000;
const SAFE_ORIGIN_PATTERN = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i;

// A 403 here usually means the saved Hub address does not match the address
// the page was opened at. Name both origins so the fix is clear.
function crossOriginMessage(configOrigin, origin) {
  const pageOrigin = typeof origin === 'string' && origin.length <= 200 && SAFE_ORIGIN_PATTERN.test(origin) ? origin : '';
  if (pageOrigin && pageOrigin !== configOrigin) {
    return `Cross-origin requests are not allowed. This Hub is set to ${configOrigin}, but the request came from ${pageOrigin}. Open ${configOrigin} in your browser, or change the Hub address in the Nerdvark Hub app to ${pageOrigin} and reload the page.`;
  }
  return `Cross-origin requests are not allowed. This Hub only accepts changes from ${configOrigin}. Open ${configOrigin} and try again.`;
}

const sanitizeLocalReply = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.reply !== 'string' || typeof raw.model !== 'string') return null;
  if (CONTROL_CHARS.test(raw.reply) || raw.reply.includes('\u0000')) return null;
  const reply = raw.reply.trim();
  const model = raw.model.trim();
  if (!reply || reply.length > MAX_LOCAL_REPLY_CHARS) return null;
  if (!MODEL_NAME_PATTERN.test(model)) return null;
  const usage = raw.usage && typeof raw.usage === 'object' && !Array.isArray(raw.usage)
    ? normalizeUsage(raw.usage.inputTokens, raw.usage.outputTokens)
    : null;
  return { reply, model, usage };
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const OWNER_ONLY_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow, noarchive"><title>Owner access only · Nerdvark Hub</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/hub.css"></head><body><main class="page"><section class="card narrow"><p class="eyebrow">Nerdvark Hub</p><h1>Owner access only</h1><p class="muted">This page is only for the Hub owner.</p><a class="button primary" href="/">Go to your account</a></section></main></body></html>';
const DEVICE_KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/connect', ['connect.html', 'text/html; charset=utf-8']],
  ['/computer', ['computer.html', 'text/html; charset=utf-8']],
  ['/admin.js', ['admin.js', 'text/javascript; charset=utf-8']],
  ['/hub.css', ['hub.css', 'text/css; charset=utf-8']],
  ['/common.js', ['common.js', 'text/javascript; charset=utf-8']],
  ['/index.js', ['index.js', 'text/javascript; charset=utf-8']],
  ['/connect.js', ['connect.js', 'text/javascript; charset=utf-8']],
  ['/computer.js', ['computer.js', 'text/javascript; charset=utf-8']],
  ['/local-folder.js', ['local-folder.js', 'text/javascript; charset=utf-8']],
  ['/vendor/simplewebauthn.js', ['vendor/simplewebauthn.umd.min.js', 'text/javascript; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']]
]);

const DEFAULT_RATE_LIMITS = {
  register: { max: 20, windowMs: 10 * 60 * 1000 },
  login: { max: 40, windowMs: 5 * 60 * 1000 },
  recovery: { max: 10, windowMs: 10 * 60 * 1000 },
  pairing_start: { max: 20, windowMs: 10 * 60 * 1000 },
  pairing_token: { max: 400, windowMs: 10 * 60 * 1000 },
  pairing_approve: { max: 30, windowMs: 5 * 60 * 1000 },
  ask: { max: 40, windowMs: 5 * 60 * 1000 },
  test_key: { max: 30, windowMs: 5 * 60 * 1000 },
  admin: { max: 120, windowMs: 5 * 60 * 1000 },
  admin_reauth: { max: 10, windowMs: 5 * 60 * 1000 },
  admin_action: { max: 30, windowMs: 5 * 60 * 1000 }
};

const fail = (statusCode, code, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.errorCode = code;
  error.userMessage = message;
  throw error;
};

const asObject = (body) => (body && typeof body === 'object' && !Array.isArray(body) ? body : {});

const parseCookies = (header) => {
  const cookies = {};
  if (typeof header !== 'string') return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
};

const isValidUsername = (username) => typeof username === 'string' && USERNAME_PATTERN.test(username);

const isValidFolderLabel = (label) => typeof label === 'string'
  && label.length <= 200
  && !CONTROL_CHARS.test(label);

// Keys come from the user's device with one request. They are checked here and returned as plain
// strings for that one in-memory call only; callers must never store or log them.
const parseAiKeys = (raw) => {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    fail(400, 'invalid_ai_key', 'The AI key was not in the expected format.');
  }
  const keys = {};
  for (const [name, rule] of Object.entries(AI_KEY_RULES)) {
    const value = raw[name];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || value.length > 300) {
      fail(400, 'invalid_ai_key', `That ${rule.label} key does not look valid.`);
    }
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (!rule.pattern.test(trimmed)) fail(400, 'invalid_ai_key', `That ${rule.label} key does not look valid.`);
    keys[name] = trimmed;
  }
  return Object.keys(keys).length ? keys : null;
};

const isValidFileLabel = (file) => {
  if (typeof file !== 'string' || file.length < 1 || file.length > 160) return false;
  if (CONTROL_CHARS.test(file) || /[\\:]/.test(file)) return false;
  if (file.startsWith('/')) return false;
  const segments = file.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
};

const allowedTransports = (response) => {
  const raw = response?.response?.transports;
  const known = new Set(['usb', 'nfc', 'ble', 'internal', 'hybrid']);
  return Array.isArray(raw) ? [...new Set(raw.filter((item) => known.has(item)))] : [];
};

const userAgentLabel = (ua) => {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
      : /Firefox\//.test(ua) ? 'Firefox'
        : /Chrome\//.test(ua) ? 'Chrome'
          : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows'
    : /Android/.test(ua) ? 'Android'
      : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
          : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
};

const cleanDeviceLabel = (value, fallback) => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 60 || CONTROL_CHARS.test(trimmed)) return fallback;
  return trimmed;
};

// Device label and IP for logs. The browser sends a readable label and a random local device key;
// API clients without them fall back to the User-Agent header.
const requestContext = (request, body = {}) => {
  const source = {
    ...(request.query && typeof request.query === 'object' ? request.query : {}),
    ...(body && typeof body === 'object' && !Array.isArray(body) ? body : {})
  };
  const ua = typeof request.headers?.['user-agent'] === 'string' ? request.headers['user-agent'] : '';
  const deviceLabel = cleanDeviceLabel(source.deviceLabel, userAgentLabel(ua));
  const deviceKey = typeof source.deviceKey === 'string' && DEVICE_KEY_PATTERN.test(source.deviceKey)
    ? source.deviceKey
    : sha256Hex(`nv-device-v1:${deviceLabel}|${ua}`);
  return { deviceLabel, deviceKey, ip: request.ip || 'unknown' };
};

const parseMeta = (raw) => {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
};

const toPublicUser = (row) => ({ id: row.id, username: row.username, createdAt: row.created_at, role: row.role === 'owner' ? 'owner' : 'user' });

const toPublicDevice = (row, now = Date.now()) => ({
  id: row.id,
  name: row.name,
  folderLabel: row.folder_label || '',
  createdAt: row.created_at,
  lastSeenAt: row.last_seen_at || null,
  online: Boolean(row.last_seen_at && now - row.last_seen_at < 60_000)
});

export function buildApp(options = {}) {
  const config = options.config || loadConfig(options.env || process.env);
  const db = options.db || openDb(config.dbPath);
  const answerer = options.ai || createAnswerer(config, options.fetchImpl ? { fetchImpl: options.fetchImpl } : {});
  const logger = options.logger ?? false;
  const rateLimits = { ...DEFAULT_RATE_LIMITS, ...(options.rateLimits || {}) };

  const app = Fastify({
    logger,
    trustProxy: config.trustProxy,
    bodyLimit: 64 * 1024,
    forceCloseConnections: true
  });

  // In-memory only. Research requests and approved snippets live here, never in SQLite or logs.
  const pendingRequests = new Map();
  const deviceWaiters = new Map();
  const rateBuckets = new Map();

  const makeLimiter = () => {
    const take = (name, key) => {
      const limit = rateLimits[name];
      if (!limit || limit.max <= 0) return;
      const now = Date.now();
      const bucketKey = `${name}:${key}`;
      let bucket = rateBuckets.get(bucketKey);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + limit.windowMs };
        rateBuckets.set(bucketKey, bucket);
      }
      bucket.count += 1;
      if (bucket.count > limit.max) {
        fail(429, 'rate_limited', 'Too many requests. Please wait a few minutes and try again.');
      }
      if (rateBuckets.size > 5000) {
        for (const [keyName, value] of rateBuckets) {
          if (value.resetAt <= now) rateBuckets.delete(keyName);
        }
      }
    };
    return { take };
  };
  const limiter = makeLimiter();
  const ownerSetupCodeHashes = new Set((config.ownerSetupCodes || []).map(hashOwnerSetupCode));
  const envOwnerIds = new Set(config.ownerIds || []);
  const envOwnerPasskeys = new Set(config.ownerPasskeys || []);
  const HUB_SETTING_DEFAULTS = { registrationOpen: true, pairingOpen: true, maxDevicesPerUser: 10 };

  const getHubSettings = () => {
    const settings = { ...HUB_SETTING_DEFAULTS };
    const rows = db.prepare('SELECT key, value FROM hub_settings').all();
    for (const row of rows) {
      if (row.key === 'registrationOpen' || row.key === 'pairingOpen') {
        settings[row.key] = row.value !== '0' && row.value !== 'false';
      } else if (row.key === 'maxDevicesPerUser') {
        const value = Number(row.value);
        if (Number.isInteger(value) && value >= 1 && value <= 20) settings.maxDevicesPerUser = value;
      }
    }
    return settings;
  };

  const writeHubSettings = (settings, changed, updatedBy, now) => {
    const upsert = db.prepare(`
      INSERT INTO hub_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by
    `);
    for (const key of changed) {
      const value = key === 'maxDevicesPerUser' ? String(settings[key]) : (settings[key] ? '1' : '0');
      upsert.run(key, value, now, updatedBy);
    }
  };

  const audit = (userId, deviceId, type, meta = {}) => {
    db.prepare('INSERT INTO audit_events (user_id, device_id, event_type, meta_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId || null, deviceId || null, type, JSON.stringify(meta), Date.now());
  };

  // A sign-in from a browser/device key that this account has not used before is marked new.
  const recordLogin = (user, method, context, now = Date.now()) => {
    const prior = db.prepare('SELECT id FROM login_events WHERE user_id = ? AND device_key = ? LIMIT 1')
      .get(user.id, context.deviceKey);
    const isNewDevice = prior ? 0 : 1;
    db.prepare('INSERT INTO login_events (user_id, username, device_label, device_key, ip, method, is_new_device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(user.id, user.username, context.deviceLabel, context.deviceKey, context.ip, method, isNewDevice, now);
    return Boolean(isNewDevice);
  };

  const logAdminAction = (user, request, action, { targetType = null, targetId = null, meta = {} } = {}) => {
    const context = requestContext(request, asObject(request.body));
    db.prepare(`
      INSERT INTO admin_actions (admin_user_id, admin_username, action, target_type, target_id, meta_json, device_label, ip, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(user.id, user.username, action, targetType, targetId, JSON.stringify(meta), context.deviceLabel, context.ip, Date.now());
  };

  const siteUpdates = createSiteUpdatesService({
    db,
    config,
    fetchImpl: options.siteFetchImpl || options.fetchImpl || globalThis.fetch,
    logAdminAction
  });

  const setSessionCookie = (reply, token) => {
    const maxAge = Math.floor(config.sessionTtlMs / 1000);
    const secure = config.secureCookies ? '; Secure' : '';
    reply.header('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
  };

  const clearSessionCookie = (reply) => {
    const secure = config.secureCookies ? '; Secure' : '';
    reply.header('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
  };

  const createSession = (userId, reply) => {
    const token = randomToken(32);
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(sha256Hex(token), userId, now, now + config.sessionTtlMs);
    setSessionCookie(reply, token);
  };

  const findSessionUser = (request) => {
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (!token || token.length > 200) return null;
    const row = db.prepare(`
      SELECT s.token_hash AS session_hash, s.expires_at, u.id, u.username, u.created_at, u.role
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(sha256Hex(token));
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.session_hash);
      return null;
    }
    const role = promoteOwnerIfEnvMatches(row);
    return { id: row.id, username: row.username, createdAt: row.created_at, sessionHash: row.session_hash, role };
  };

  const requireUser = (request) => {
    const user = findSessionUser(request);
    if (!user) fail(401, 'unauthenticated', 'Please sign in first.');
    return user;
  };

  const requireOwner = (request) => {
    const user = requireUser(request);
    if (user.role !== 'owner') fail(403, 'owner_only', 'Owner access only.');
    return user;
  };

  const requireRecheck = (user) => {
    const row = db.prepare('SELECT expires_at FROM admin_rechecks WHERE session_hash = ? AND user_id = ?').get(user.sessionHash, user.id);
    if (!row || row.expires_at <= Date.now()) {
      if (row) db.prepare('DELETE FROM admin_rechecks WHERE session_hash = ?').run(user.sessionHash);
      fail(403, 'recheck_required', 'Confirm with your passkey again before this owner action.');
    }
    return row.expires_at;
  };

  const requireDevice = (request) => {
    const header = request.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(header) : null;
    if (!match) fail(401, 'device_unauthenticated', 'This computer is not connected. Pair it again from the Hub.');
    const row = db.prepare('SELECT * FROM devices WHERE token_hash = ?').get(sha256Hex(match[1]));
    if (!row || row.revoked_at) fail(401, 'device_unauthenticated', 'This computer is not connected. Pair it again from the Hub.');
    const now = Date.now();
    db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(now, row.id);
    row.last_seen_at = now;
    return row;
  };

  const saveChallenge = (kind, { userId = null, username = null, challenge, ownerCodeHash = null }) => {
    const id = randomId();
    const now = Date.now();
    db.prepare('DELETE FROM webauthn_challenges WHERE expires_at <= ?').run(now);
    db.prepare(`
      INSERT INTO webauthn_challenges (id, kind, user_id, username, challenge, expires_at, created_at, owner_code_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, kind, userId, username, challenge, now + config.passkeyChallengeTtlMs, now, ownerCodeHash);
    return id;
  };

  const consumeChallenge = (id, kind) => {
    if (typeof id !== 'string' || id.length < 8 || id.length > 80) return null;
    const row = db.prepare('SELECT * FROM webauthn_challenges WHERE id = ?').get(id);
    if (!row) return null;
    db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').run(id);
    if (row.kind !== kind || row.expires_at <= Date.now()) return null;
    return row;
  };

  const passkeyRowsForUser = (userId) => db.prepare('SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at ASC').all(userId);

  // Env-listed account IDs or passkey credential IDs grant the owner role lazily, once.
  const promoteOwnerIfEnvMatches = (row) => {
    if (row.role === 'owner') return 'owner';
    let via = null;
    if (envOwnerIds.has(row.id)) via = 'owner_id';
    else if (passkeyRowsForUser(row.id).some((passkey) => envOwnerPasskeys.has(passkey.credential_id))) via = 'owner_passkey';
    if (via) {
      db.prepare("UPDATE users SET role = 'owner' WHERE id = ?").run(row.id);
      audit(row.id, null, 'account.owner_granted', { via });
      return 'owner';
    }
    return row.role === 'owner' ? 'owner' : 'user';
  };

  const credentialDescriptors = (userId) => passkeyRowsForUser(userId).map((row) => {
    let transports = [];
    try {
      transports = JSON.parse(row.transports);
    } catch {
      transports = [];
    }
    return Array.isArray(transports) && transports.length > 0
      ? { id: row.credential_id, transports }
      : { id: row.credential_id };
  });

  const insertPasskey = (userId, registrationInfo, response, now) => {
    const transports = allowedTransports(response);
    const stored = transports.length > 0 ? transports : (registrationInfo.credential.transports || []);
    db.prepare(`
      INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, device_type, backed_up, created_at, last_used_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      randomId(),
      userId,
      registrationInfo.credential.id,
      toBase64Url(registrationInfo.credential.publicKey),
      registrationInfo.credential.counter || 0,
      JSON.stringify(stored),
      registrationInfo.credentialDeviceType || null,
      registrationInfo.credentialBackedUp ? 1 : 0,
      now
    );
  };

  const generateRecoveryCodes = (userId, now) => {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => generateRecoveryCode());
    db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(userId);
    const insert = db.prepare('INSERT INTO recovery_codes (user_id, code_hash, used_at, created_at) VALUES (?, ?, NULL, ?)');
    for (const code of codes) insert.run(userId, hashRecoveryCode(code), now);
    return codes;
  };

  // ---------- In-memory request broker ----------

  const cancelPending = (predicate, reason) => {
    for (const entry of [...pendingRequests.values()]) {
      if (predicate(entry)) settlePending(entry, { kind: 'cancelled', reason });
    }
  };

  const wakeAllWaiters = (deviceId, value) => {
    const waiters = deviceWaiters.get(deviceId);
    if (!waiters) return;
    for (const waiter of [...waiters]) waiter(value);
  };

  const deliverableFor = (deviceId) => {
    const now = Date.now();
    for (const entry of pendingRequests.values()) {
      if (entry.deviceId === deviceId && !entry.delivered && !entry.settled && entry.expiresAt > now) return entry;
    }
    return null;
  };

  const takeWaiter = (deviceId) => {
    const waiters = deviceWaiters.get(deviceId);
    if (!waiters || waiters.size === 0) return null;
    const [waiter] = waiters;
    waiters.delete(waiter);
    if (waiters.size === 0) deviceWaiters.delete(deviceId);
    return waiter;
  };

  const wakeOneForDevice = (deviceId) => {
    const entry = deliverableFor(deviceId);
    if (!entry) return;
    const waiter = takeWaiter(deviceId);
    if (!waiter) return;
    entry.delivered = true;
    waiter({ request: { requestId: entry.requestId, question: entry.question, expiresAt: entry.expiresAt } });
  };

  const waitForWork = (deviceId, waitMs) => new Promise((resolve) => {
    let finished = false;
    let timer = null;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      const waiters = deviceWaiters.get(deviceId);
      if (waiters) {
        waiters.delete(finish);
        if (waiters.size === 0) deviceWaiters.delete(deviceId);
      }
      resolve(value);
    };
    let waiters = deviceWaiters.get(deviceId);
    if (!waiters) {
      waiters = new Set();
      deviceWaiters.set(deviceId, waiters);
    }
    waiters.add(finish);
    timer = setTimeout(() => finish({ request: null }), waitMs);
  });

  function settlePending(entry, outcome) {
    if (!entry || entry.settled) return;
    entry.settled = true;
    if (entry.timer) clearTimeout(entry.timer);
    pendingRequests.delete(entry.requestId);
    if (outcome.kind === 'allow') {
      audit(entry.userId, entry.deviceId, 'question.approved', { snippetCount: outcome.snippets.length });
    } else if (outcome.kind === 'deny') {
      audit(entry.userId, entry.deviceId, 'question.denied');
    } else if (outcome.kind === 'no_matches') {
      audit(entry.userId, entry.deviceId, 'question.no_matches');
    } else if (outcome.kind === 'timeout') {
      audit(entry.userId, entry.deviceId, 'question.expired');
    } else if (outcome.kind === 'cancelled') {
      audit(entry.userId, entry.deviceId, 'question.cancelled', { reason: outcome.reason });
    }
    entry.aiKeys = null;
    entry.models = null;
    entry.resolve(outcome);
  }

  const revokeDeviceRow = (deviceRow) => {
    db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(Date.now(), deviceRow.id);
    wakeAllWaiters(deviceRow.id, { request: null, revoked: true });
    cancelPending((entry) => entry.deviceId === deviceRow.id, 'device_revoked');
  };

  // ---------- Hooks ----------

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Content-Security-Policy', CSP);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.origin;
      const fetchSite = request.headers['sec-fetch-site'];
      const crossOrigin = (origin && origin !== config.origin)
        || (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none');
      if (crossOrigin) {
        reply.code(403).send({ error: crossOriginMessage(config.origin, origin), code: 'bad_origin' });
        return reply;
      }
    }
    if (['POST', 'PUT', 'PATCH'].includes(request.method) && request.url.startsWith('/api/')) {
      const contentType = request.headers['content-type'];
      const hasBody = (request.headers['content-length'] && request.headers['content-length'] !== '0') || request.headers['transfer-encoding'];
      if ((contentType && !/^application\/json\b/i.test(contentType)) || (!contentType && hasBody)) {
        reply.code(415).send({ error: 'Send JSON with Content-Type: application/json.', code: 'unsupported_media_type' });
        return reply;
      }
    }
  });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({ error: 'Not found.', code: 'not_found' });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error.userMessage) {
      reply.code(error.statusCode || 400).send({ error: error.userMessage, code: error.errorCode });
      return;
    }
    if (error.validation) {
      reply.code(400).send({ error: 'The request could not be understood.', code: 'bad_request' });
      return;
    }
    const status = typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    if (status === 413) {
      reply.code(413).send({ error: 'Request body is too large.', code: 'body_too_large' });
      return;
    }
    if (status === 415) {
      reply.code(415).send({ error: 'Send JSON with Content-Type: application/json.', code: 'unsupported_media_type' });
      return;
    }
    if (status >= 400 && status < 500) {
      reply.code(400).send({ error: 'The request could not be understood.', code: 'bad_request' });
      return;
    }
    reply.code(500).send({ error: 'Something went wrong on the Hub. Please try again.', code: 'server_error' });
  });

  app.addHook('onClose', async () => {
    for (const entry of [...pendingRequests.values()]) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.settled = true;
      entry.aiKeys = null;
      entry.resolve({ kind: 'cancelled', reason: 'server_closed' });
    }
    pendingRequests.clear();
    for (const deviceId of [...deviceWaiters.keys()]) wakeAllWaiters(deviceId, { request: null, revoked: false });
    deviceWaiters.clear();
    db.close();
  });

  // ---------- Static pages ----------

  app.get('/healthz', async () => ({ ok: true, time: Date.now(), serverKeys: Object.keys(config.serverKeys || {}) }));

  // Owner-only admin page. Unauthenticated visitors go to sign in; normal accounts get 403.
  app.get('/admin', async (request, reply) => {
    reply.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
    reply.header('Cache-Control', 'no-store');
    const user = findSessionUser(request);
    if (!user) {
      reply.header('Location', '/?next=%2Fadmin');
      reply.code(302).send();
      return;
    }
    if (user.role !== 'owner') {
      reply.code(403).type('text/html; charset=utf-8').send(OWNER_ONLY_HTML);
      return;
    }
    let content;
    try {
      content = await fs.readFile(path.join(config.publicDir, 'admin.html'));
    } catch {
      reply.code(404).send({ error: 'Not found.', code: 'not_found' });
      return;
    }
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.send(content);
  });

  for (const [route, [fileName, contentType]] of STATIC_FILES) {
    app.get(route, async (request, reply) => {
      const filePath = path.join(config.publicDir, fileName);
      let content;
      try {
        content = await fs.readFile(filePath);
      } catch {
        reply.code(404).send({ error: 'Not found.', code: 'not_found' });
        return;
      }
      reply.header('Content-Type', contentType);
      reply.header('Cache-Control', 'no-store');
      reply.send(content);
    });
  }

  // ---------- Passkey accounts ----------

  app.post('/api/auth/register/options', async (request, reply) => {
    limiter.take('register', request.ip);
    if (!getHubSettings().registrationOpen) fail(403, 'registration_closed', 'New account signups are closed.');
    const body = asObject(request.body);
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    if (!isValidUsername(username)) {
      fail(400, 'invalid_username', 'Use 3 to 32 letters, numbers, dots, dashes or underscores. Start with a letter or number.');
    }
    if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
      fail(409, 'username_taken', 'That username is already taken. Sign in, or pick another username.');
    }
    const optionsJson = await generateRegistrationOptions({
      rpName: config.rpName,
      rpID: config.rpId,
      userName: username,
      userDisplayName: username,
      timeout: 60000,
      attestationType: 'none',
      excludeCredentials: [],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' }
    });
    const ownerCode = typeof body.ownerSetupCode === 'string' ? body.ownerSetupCode.trim() : '';
    const ownerCodeHash = ownerCode && ownerCode.length <= 300 ? hashOwnerSetupCode(ownerCode) : null;
    const flowId = saveChallenge('register_new', { username, challenge: optionsJson.challenge, ownerCodeHash });
    reply.send({ flowId, options: optionsJson });
  });

  app.post('/api/auth/register/verify', async (request, reply) => {
    limiter.take('register', request.ip);
    if (!getHubSettings().registrationOpen) fail(403, 'registration_closed', 'New account signups are closed.');
    const body = asObject(request.body);
    const flow = consumeChallenge(body.flowId, 'register_new');
    const response = body.response;
    if (!flow || !response || typeof response !== 'object' || typeof response.id !== 'string') {
      fail(400, 'passkey_failed', 'Passkey setup could not be verified. Please try again.');
    }
    if (!isValidUsername(flow.username)) fail(400, 'passkey_failed', 'Passkey setup could not be verified. Please try again.');
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: flow.challenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpId,
        requireUserVerification: true
      });
    } catch {
      fail(400, 'passkey_failed', 'Passkey setup could not be verified. Please try again.');
    }
    if (!verification.verified || !verification.registrationInfo) {
      fail(400, 'passkey_failed', 'Passkey setup could not be verified. Please try again.');
    }
    if (db.prepare('SELECT id FROM users WHERE username = ?').get(flow.username)) {
      fail(409, 'username_taken', 'That username is already taken. Sign in, or pick another username.');
    }
    const now = Date.now();
    const userId = randomId();
    const context = requestContext(request, body);
    const credentialId = verification.registrationInfo.credential.id;
    let recoveryCodes;
    let role = 'user';
    let ownerVia = null;
    try {
      recoveryCodes = transaction(db, () => {
        if (envOwnerPasskeys.has(credentialId)) ownerVia = 'owner_passkey';
        else if (envOwnerIds.has(userId)) ownerVia = 'owner_id';
        else if (flow.owner_code_hash && ownerSetupCodeHashes.has(flow.owner_code_hash)) {
          const used = db.prepare('INSERT OR IGNORE INTO owner_setup_consumed (code_hash, consumed_at, user_id) VALUES (?, ?, ?)')
            .run(flow.owner_code_hash, now, userId);
          if (used.changes === 1) ownerVia = 'setup_code';
        }
        role = ownerVia ? 'owner' : 'user';
        db.prepare('INSERT INTO users (id, username, role, created_at) VALUES (?, ?, ?, ?)').run(userId, flow.username, role, now);
        insertPasskey(userId, verification.registrationInfo, response, now);
        const codes = generateRecoveryCodes(userId, now);
        audit(userId, null, 'account.created', { role });
        if (ownerVia) audit(userId, null, 'account.owner_granted', { via: ownerVia });
        recordLogin({ id: userId, username: flow.username, role }, 'passkey', context, now);
        return codes;
      });
    } catch {
      fail(409, 'username_taken', 'That username is already taken. Sign in, or pick another username.');
    }
    createSession(userId, reply);
    audit(userId, null, 'session.login', { method: 'passkey' });
    reply.send({ user: { id: userId, username: flow.username, createdAt: now, role }, recoveryCodes });
  });

  app.post('/api/auth/login/options', async (request, reply) => {
    limiter.take('login', request.ip);
    const body = asObject(request.body);
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    if (!username || username.length > 64) fail(400, 'invalid_username', 'Enter your username.');
    limiter.take('login', `user:${username.toLowerCase()}`);
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    const optionsJson = await generateAuthenticationOptions({
      rpID: config.rpId,
      timeout: 60000,
      userVerification: 'required',
      allowCredentials: user ? credentialDescriptors(user.id) : []
    });
    const flowId = saveChallenge('login', {
      userId: user ? user.id : null,
      username: user ? user.username : null,
      challenge: optionsJson.challenge
    });
    reply.send({ flowId, options: optionsJson });
  });

  app.post('/api/auth/login/verify', async (request, reply) => {
    limiter.take('login', request.ip);
    const body = asObject(request.body);
    const flow = consumeChallenge(body.flowId, 'login');
    const response = body.response;
    const generic = () => fail(401, 'login_failed', 'That passkey could not sign you in. Try again, or use a recovery code.');
    if (!flow || !flow.user_id || !response || typeof response !== 'object' || typeof response.id !== 'string') generic();
    const passkey = db.prepare('SELECT * FROM passkeys WHERE user_id = ? AND credential_id = ?').get(flow.user_id, response.id);
    if (!passkey) generic();
    let storedTransports = [];
    try {
      storedTransports = JSON.parse(passkey.transports);
    } catch {
      storedTransports = [];
    }
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: flow.challenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpId,
        credential: {
          id: passkey.credential_id,
          publicKey: new Uint8Array(fromBase64Url(passkey.public_key)),
          counter: passkey.counter,
          ...(Array.isArray(storedTransports) && storedTransports.length > 0 ? { transports: storedTransports } : {})
        },
        requireUserVerification: true
      });
    } catch {
      generic();
    }
    if (!verification.verified) generic();
    const now = Date.now();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(flow.user_id);
    if (!user) generic();
    transaction(db, () => {
      db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?')
        .run(verification.authenticationInfo.newCounter, now, passkey.id);
      audit(user.id, null, 'session.login', { method: 'passkey' });
      recordLogin(user, 'passkey', requestContext(request, body), now);
    });
    createSession(user.id, reply);
    reply.send({ user: toPublicUser(user) });
  });

  app.post('/api/auth/recovery', async (request, reply) => {
    limiter.take('recovery', request.ip);
    const body = asObject(request.body);
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const code = typeof body.code === 'string' ? body.code : '';
    if (!username || username.length > 64 || !code || code.length > 64) {
      fail(400, 'invalid_recovery', 'Enter your username and one recovery code.');
    }
    limiter.take('recovery', `user:${username.toLowerCase()}`);
    const generic = () => fail(401, 'invalid_recovery', 'That username and recovery code did not match. Check the code and try again.');
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) generic();
    const codeRow = db.prepare('SELECT * FROM recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL')
      .get(user.id, hashRecoveryCode(code));
    if (!codeRow) generic();
    const now = Date.now();
    const remaining = transaction(db, () => {
      const result = db.prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL').run(now, codeRow.id);
      if (result.changes !== 1) fail(401, 'invalid_recovery', 'That recovery code has already been used.');
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      audit(user.id, null, 'session.recovery_used', { remaining: db.prepare('SELECT COUNT(*) AS count FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').get(user.id).count });
      recordLogin(user, 'recovery', requestContext(request, body), now);
      return db.prepare('SELECT COUNT(*) AS count FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').get(user.id).count;
    });
    createSession(user.id, reply);
    reply.send({ user: toPublicUser(user), recoveryCodesRemaining: remaining });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (token) {
      const row = db.prepare('SELECT s.user_id, s.token_hash FROM sessions s WHERE s.token_hash = ?').get(sha256Hex(token));
      if (row) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash);
        audit(row.user_id, null, 'session.logout');
      }
    }
    clearSessionCookie(reply);
    reply.send({ ok: true });
  });

  app.get('/api/me', async (request) => {
    const user = requireUser(request);
    const passkeys = passkeyRowsForUser(user.id).map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at || null,
      deviceType: row.device_type || 'passkey',
      backedUp: Boolean(row.backed_up)
    }));
    const remaining = db.prepare('SELECT COUNT(*) AS count FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').get(user.id).count;
    return {
      user: { id: user.id, username: user.username, createdAt: user.createdAt, role: user.role },
      passkeys,
      recoveryCodesRemaining: remaining
    };
  });

  app.post('/api/auth/passkey/options', async (request, reply) => {
    const user = requireUser(request);
    if (passkeyRowsForUser(user.id).length >= MAX_PASSKEYS) {
      fail(409, 'too_many_passkeys', `An account can have up to ${MAX_PASSKEYS} passkeys. Remove one first.`);
    }
    const optionsJson = await generateRegistrationOptions({
      rpName: config.rpName,
      rpID: config.rpId,
      userName: user.username,
      userDisplayName: user.username,
      timeout: 60000,
      attestationType: 'none',
      excludeCredentials: credentialDescriptors(user.id),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' }
    });
    const flowId = saveChallenge('add_passkey', { userId: user.id, username: user.username, challenge: optionsJson.challenge });
    reply.send({ flowId, options: optionsJson });
  });

  app.post('/api/auth/passkey/verify', async (request, reply) => {
    const user = requireUser(request);
    const body = asObject(request.body);
    const flow = consumeChallenge(body.flowId, 'add_passkey');
    const response = body.response;
    if (!flow || flow.user_id !== user.id || !response || typeof response !== 'object' || typeof response.id !== 'string') {
      fail(400, 'passkey_failed', 'The new passkey could not be verified. Please try again.');
    }
    if (passkeyRowsForUser(user.id).length >= MAX_PASSKEYS) {
      fail(409, 'too_many_passkeys', `An account can have up to ${MAX_PASSKEYS} passkeys.`);
    }
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: flow.challenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpId,
        requireUserVerification: true
      });
    } catch {
      fail(400, 'passkey_failed', 'The new passkey could not be verified. Please try again.');
    }
    if (!verification.verified || !verification.registrationInfo) {
      fail(400, 'passkey_failed', 'The new passkey could not be verified. Please try again.');
    }
    if (db.prepare('SELECT id FROM passkeys WHERE credential_id = ?').get(verification.registrationInfo.credential.id)) {
      fail(409, 'passkey_exists', 'That passkey is already on this account.');
    }
    const now = Date.now();
    transaction(db, () => {
      insertPasskey(user.id, verification.registrationInfo, response, now);
      audit(user.id, null, 'passkey.added');
    });
    reply.send({ ok: true });
  });

  app.delete('/api/account/passkeys/:id', async (request, reply) => {
    const user = requireUser(request);
    const id = typeof request.params?.id === 'string' ? request.params.id : '';
    const rows = passkeyRowsForUser(user.id);
    const target = rows.find((row) => row.id === id);
    if (!target) fail(404, 'passkey_not_found', 'That passkey was not found on this account.');
    if (rows.length <= 1) fail(409, 'last_passkey', 'You need at least one passkey on your account.');
    transaction(db, () => {
      db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(id, user.id);
      audit(user.id, null, 'passkey.removed');
    });
    reply.send({ ok: true });
  });

  app.post('/api/account/recovery-codes', async (request, reply) => {
    const user = requireUser(request);
    const now = Date.now();
    let recoveryCodes;
    transaction(db, () => {
      recoveryCodes = generateRecoveryCodes(user.id, now);
      audit(user.id, null, 'recovery_codes.regenerated');
    });
    reply.send({ recoveryCodes });
  });

  app.post('/api/account/delete', async (request, reply) => {
    const user = requireUser(request);
    limiter.take('pairing_approve', `delete:${user.id}`);
    const body = asObject(request.body);
    const confirm = typeof body.confirm === 'string' ? body.confirm.trim() : '';
    if (confirm.toLowerCase() !== user.username.toLowerCase()) {
      fail(400, 'confirm_mismatch', 'Type your username exactly to confirm deletion.');
    }
    const devices = db.prepare('SELECT id FROM devices WHERE user_id = ?').all(user.id);
    for (const device of devices) wakeAllWaiters(device.id, { request: null, revoked: true });
    cancelPending((entry) => entry.userId === user.id, 'account_deleted');
    transaction(db, () => {
      db.prepare('DELETE FROM audit_events WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM login_events WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM admin_rechecks WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM device_pairings WHERE approved_user_id = ?').run(user.id);
      db.prepare('DELETE FROM webauthn_challenges WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    });
    clearSessionCookie(reply);
    reply.send({ ok: true });
  });

  app.get('/api/audit', async (request) => {
    const user = requireUser(request);
    const rawLimit = Number(request.query?.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 50;
    const rows = db.prepare('SELECT id, device_id, event_type, meta_json, created_at FROM audit_events WHERE user_id = ? ORDER BY id DESC LIMIT ?')
      .all(user.id, limit);
    return {
      events: rows.map((row) => {
        let meta = {};
        try {
          meta = JSON.parse(row.meta_json);
        } catch {
          meta = {};
        }
        return { id: row.id, type: row.event_type, deviceId: row.device_id || null, meta, createdAt: row.created_at };
      })
    };
  });

  // ---------- Owner admin ----------

  const adminUser = (request) => {
    limiter.take('admin', `ip:${request.ip || 'unknown'}`);
    const user = requireOwner(request);
    limiter.take('admin', `user:${user.id}`);
    return user;
  };

  const assertPasskeyForUser = async (user, flow, response) => {
    if (!response || typeof response !== 'object' || Array.isArray(response) || typeof response.id !== 'string') {
      fail(400, 'passkey_failed', 'The passkey could not be verified. Please try again.');
    }
    const passkey = db.prepare('SELECT * FROM passkeys WHERE credential_id = ? AND user_id = ?').get(response.id, user.id);
    if (!passkey) fail(400, 'passkey_failed', 'The passkey could not be verified. Please try again.');
    let storedTransports = [];
    try {
      storedTransports = JSON.parse(passkey.transports);
    } catch {
      storedTransports = [];
    }
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: flow.challenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpId,
        credential: {
          id: passkey.credential_id,
          publicKey: new Uint8Array(fromBase64Url(passkey.public_key)),
          counter: passkey.counter,
          ...(Array.isArray(storedTransports) && storedTransports.length > 0 ? { transports: storedTransports } : {})
        },
        requireUserVerification: true
      });
    } catch {
      fail(400, 'passkey_failed', 'The passkey could not be verified. Please try again.');
    }
    if (!verification.verified) fail(400, 'passkey_failed', 'The passkey could not be verified. Please try again.');
    return { passkey, verification };
  };

  app.get('/api/admin/overview', async (request, reply) => {
    const user = adminUser(request);
    const now = Date.now();
    const users = db.prepare('SELECT id, username, role, created_at FROM users ORDER BY created_at ASC').all().map((row) => ({
      id: row.id,
      username: row.username,
      role: row.role === 'owner' ? 'owner' : 'user',
      createdAt: row.created_at,
      passkeys: db.prepare('SELECT COUNT(*) AS count FROM passkeys WHERE user_id = ?').get(row.id).count,
      activeDevices: db.prepare('SELECT COUNT(*) AS count FROM devices WHERE user_id = ? AND revoked_at IS NULL').get(row.id).count
    }));
    const devices = db.prepare(`
      SELECT d.id, d.user_id, d.name, d.folder_label, d.created_at, d.last_seen_at, d.revoked_at, u.username
      FROM devices d LEFT JOIN users u ON u.id = d.user_id
      ORDER BY d.created_at DESC
    `).all().map((row) => ({
      id: row.id,
      userId: row.user_id,
      username: row.username || 'Removed account',
      name: row.name,
      folderLabel: row.folder_label || '',
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at || null,
      revokedAt: row.revoked_at || null,
      online: Boolean(row.last_seen_at && now - row.last_seen_at < 60_000)
    }));
    const loginRows = db.prepare('SELECT * FROM login_events ORDER BY id DESC LIMIT 50').all();
    logAdminAction(user, request, 'admin.viewed');
    const actionRows = db.prepare('SELECT * FROM admin_actions ORDER BY id DESC LIMIT 100').all();
    reply.header('Cache-Control', 'no-store');
    return {
      owner: { id: user.id, username: user.username },
      users,
      devices,
      settings: getHubSettings(),
      logins: loginRows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        username: row.username,
        deviceLabel: row.device_label,
        ip: row.ip,
        method: row.method,
        newDevice: Boolean(row.is_new_device),
        createdAt: row.created_at
      })),
      adminActions: actionRows.map((row) => ({
        id: row.id,
        adminUsername: row.admin_username,
        action: row.action,
        targetType: row.target_type || null,
        targetId: row.target_id || null,
        meta: parseMeta(row.meta_json),
        deviceLabel: row.device_label,
        ip: row.ip,
        createdAt: row.created_at
      })),
      recheckTtlMs: config.adminRecheckTtlMs
    };
  });

  app.post('/api/admin/recheck/options', async (request, reply) => {
    const user = adminUser(request);
    if (passkeyRowsForUser(user.id).length === 0) fail(409, 'no_passkey', 'Add a passkey to this account first.');
    limiter.take('admin_reauth', `user:${user.id}`);
    const optionsJson = await generateAuthenticationOptions({
      rpID: config.rpId,
      timeout: 60000,
      userVerification: 'required',
      allowCredentials: credentialDescriptors(user.id)
    });
    const flowId = saveChallenge('admin_reauth', { userId: user.id, username: user.username, challenge: optionsJson.challenge });
    reply.header('Cache-Control', 'no-store');
    reply.send({ flowId, options: optionsJson });
  });

  app.post('/api/admin/recheck/verify', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_reauth', `user:${user.id}`);
    const body = asObject(request.body);
    const flow = consumeChallenge(body.flowId, 'admin_reauth');
    if (!flow || flow.user_id !== user.id) fail(403, 'admin_recheck_failed', 'Passkey check failed. Try again.');
    const { passkey, verification } = await assertPasskeyForUser(user, flow, body.response);
    const now = Date.now();
    const expiresAt = now + config.adminRecheckTtlMs;
    transaction(db, () => {
      db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?')
        .run(verification.authenticationInfo.newCounter, now, passkey.id);
      db.prepare(`
        INSERT INTO admin_rechecks (session_hash, user_id, verified_at, expires_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(session_hash) DO UPDATE SET user_id = excluded.user_id, verified_at = excluded.verified_at, expires_at = excluded.expires_at
      `).run(user.sessionHash, user.id, now, expiresAt);
      logAdminAction(user, request, 'admin.recheck', { meta: { expiresAt } });
      audit(user.id, null, 'admin.recheck');
    });
    reply.header('Cache-Control', 'no-store');
    reply.send({ ok: true, expiresAt, ttlMs: config.adminRecheckTtlMs });
  });

  app.patch('/api/admin/settings', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    const body = asObject(request.body);
    const before = getHubSettings();
    const next = { ...before };
    if (body.registrationOpen !== undefined) {
      if (typeof body.registrationOpen !== 'boolean') fail(400, 'invalid_settings', 'registrationOpen must be true or false.');
      next.registrationOpen = body.registrationOpen;
    }
    if (body.pairingOpen !== undefined) {
      if (typeof body.pairingOpen !== 'boolean') fail(400, 'invalid_settings', 'pairingOpen must be true or false.');
      next.pairingOpen = body.pairingOpen;
    }
    if (body.maxDevicesPerUser !== undefined) {
      const value = Number(body.maxDevicesPerUser);
      if (!Number.isInteger(value) || value < 1 || value > 20) fail(400, 'invalid_settings', 'maxDevicesPerUser must be a whole number from 1 to 20.');
      next.maxDevicesPerUser = value;
    }
    const changed = Object.keys(HUB_SETTING_DEFAULTS).filter((key) => next[key] !== before[key]);
    const now = Date.now();
    transaction(db, () => {
      writeHubSettings(next, changed, user.id, now);
      audit(user.id, null, 'admin.settings_changed', { before, after: next });
    });
    logAdminAction(user, request, 'admin.settings_changed', { targetType: 'settings', meta: { before, after: next, changed } });
    reply.header('Cache-Control', 'no-store');
    reply.send({ ok: true, settings: next });
  });

  app.delete('/api/admin/users/:id', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    const id = typeof request.params?.id === 'string' ? request.params.id : '';
    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id);
    if (!target) fail(404, 'user_not_found', 'That account was not found.');
    if (target.id === user.id) fail(400, 'cannot_remove_self', 'You cannot remove your own owner account.');
    if (target.role === 'owner') fail(409, 'cannot_remove_owner', 'Owner accounts cannot be removed from the admin page.');
    transaction(db, () => {
      db.prepare('DELETE FROM audit_events WHERE user_id = ?').run(target.id);
      db.prepare('DELETE FROM login_events WHERE user_id = ?').run(target.id);
      db.prepare('DELETE FROM device_pairings WHERE approved_user_id = ?').run(target.id);
      db.prepare('DELETE FROM webauthn_challenges WHERE user_id = ?').run(target.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
      audit(user.id, null, 'admin.user_removed', { userId: target.id, username: target.username });
    });
    logAdminAction(user, request, 'admin.user_removed', { targetType: 'user', targetId: target.id, meta: { username: target.username } });
    reply.header('Cache-Control', 'no-store');
    reply.send({ ok: true });
  });

  app.delete('/api/admin/devices/:id', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    const id = typeof request.params?.id === 'string' ? request.params.id : '';
    const row = db.prepare('SELECT d.*, u.username FROM devices d LEFT JOIN users u ON u.id = d.user_id WHERE d.id = ?').get(id);
    if (!row) fail(404, 'device_not_found', 'That computer was not found.');
    transaction(db, () => {
      if (!row.revoked_at) revokeDeviceRow(row);
      audit(row.user_id, row.id, 'admin.device_removed', { deviceName: row.name, by: user.username });
    });
    logAdminAction(user, request, 'admin.device_removed', {
      targetType: 'device',
      targetId: row.id,
      meta: { deviceName: row.name, userId: row.user_id, username: row.username || null }
    });
    reply.header('Cache-Control', 'no-store');
    reply.send({ ok: true });
  });

  app.post('/api/admin/data/delete', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    const body = asObject(request.body);
    const scope = typeof body.scope === 'string' ? body.scope : '';
    let deleted = 0;
    if (scope !== 'login_events' && scope !== 'revoked_devices') {
      fail(400, 'invalid_delete_scope', 'Choose login_events or revoked_devices.');
    }
    transaction(db, () => {
      if (scope === 'login_events') {
        deleted = db.prepare('DELETE FROM login_events').run().changes;
      } else {
        deleted = db.prepare('DELETE FROM devices WHERE revoked_at IS NOT NULL').run().changes;
      }
      audit(user.id, null, 'admin.data_deleted', { scope, deleted });
    });
    logAdminAction(user, request, 'admin.data_deleted', { targetType: 'data', meta: { scope, deleted } });
    reply.header('Cache-Control', 'no-store');
    reply.send({ ok: true, scope, deleted });
  });

  // ---------- Owner missed questions (from the site Worker) ----------

  const fetchSiteMisses = async (pathname = '', { method = 'GET' } = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const missesFetch = options.siteFetchImpl || options.fetchImpl || globalThis.fetch;
    try {
      const response = await missesFetch(`${config.siteMissesUrl}/api/admin/misses${pathname}`, {
        method,
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${config.missesAdminToken}`
        },
        signal: controller.signal
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) {
        const detail = data && typeof data.error === 'string' ? data.error : `The site answered with status ${response.status}.`;
        if (response.status === 503) fail(503, 'misses_not_configured', 'Missed-question storage is not configured on nerdvark.com. Check MISSES_ADMIN_TOKEN and the MISSES_DB binding.');
        if (response.status === 401) fail(502, 'misses_auth_failed', 'nerdvark.com rejected MISSES_ADMIN_TOKEN. Check that the same token is set on the site and on the Hub.');
        fail(502, 'site_misses_failed', detail);
      }
      return data && typeof data === 'object' ? data : {};
    } catch (error) {
      if (error && error.statusCode) throw error;
      if (error && error.name === 'AbortError') fail(504, 'site_misses_timeout', 'nerdvark.com did not answer in time. Try again in a moment.');
      fail(502, 'site_misses_unreachable', 'Could not reach nerdvark.com for missed questions. Check SITE_MISSES_URL and the Hub connection.');
    } finally {
      clearTimeout(timer);
    }
  };

  app.get('/api/admin/misses', async (request, reply) => {
    adminUser(request);
    reply.header('Cache-Control', 'no-store');
    if (!config.missesAdminToken || config.missesAdminToken.length < 8) {
      return {
        connected: false,
        days: 7,
        fromDay: null,
        toDay: null,
        misses: [],
        message: 'Missed-question storage is not connected. Set SITE_MISSES_URL and MISSES_ADMIN_TOKEN on the Hub, and MISSES_ADMIN_TOKEN plus the MISSES_DB binding on the site.'
      };
    }
    const data = await fetchSiteMisses();
    return {
      connected: true,
      days: Number(data.days) || 7,
      fromDay: typeof data.fromDay === 'string' ? data.fromDay : null,
      toDay: typeof data.toDay === 'string' ? data.toDay : null,
      misses: Array.isArray(data.misses) ? data.misses.map((item) => ({
        question: typeof item.question === 'string' ? item.question : '',
        count: Number(item.count) || 0,
        lastAskedAt: Number(item.lastAskedAt) || 0
      })) : []
    };
  });

  app.delete('/api/admin/misses', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    if (!config.missesAdminToken || config.missesAdminToken.length < 8) {
      fail(503, 'misses_not_connected', 'Missed-question storage is not connected. Set MISSES_ADMIN_TOKEN on the site and on the Hub first.');
    }
    const data = await fetchSiteMisses('', { method: 'DELETE' });
    const deleted = Number(data.deleted) || 0;
    logAdminAction(user, request, 'admin.misses_cleared', { targetType: 'misses', meta: { deleted } });
    reply.header('Cache-Control', 'no-store');
    return { ok: true, deleted };
  });

  // ---------- Owner site updates ----------

  app.get('/api/admin/site-updates', async (request, reply) => {
    adminUser(request);
    const state = await siteUpdates.getState();
    reply.header('Cache-Control', 'no-store');
    return state;
  });

  app.post('/api/admin/site-updates/preview', { bodyLimit: SITE_UPLOAD_BODY_LIMIT }, async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    const body = asObject(request.body);
    const filename = typeof body.filename === 'string' ? body.filename : '';
    const buffer = decodeUploadBase64(body.contentBase64);
    const upload = parseSiteUpload({ filename, buffer });
    const preview = await siteUpdates.createPreview(user, upload);
    reply.header('Cache-Control', 'no-store');
    return preview;
  });

  app.post('/api/admin/site-updates/commit', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    const body = asObject(request.body);
    try {
      const result = await siteUpdates.commitPreview(user, body.previewId, body.commitMessage, { request });
      reply.header('Cache-Control', 'no-store');
      return result;
    } catch (error) {
      logAdminAction(user, request, 'site.update_commit_failed', {
        targetType: 'site_update',
        meta: { code: (error && error.errorCode) || 'error' }
      });
      throw error;
    }
  });

  app.post('/api/admin/site-updates/rollback', async (request, reply) => {
    const user = adminUser(request);
    limiter.take('admin_action', `user:${user.id}`);
    requireRecheck(user);
    const body = asObject(request.body);
    try {
      const result = await siteUpdates.rollbackLastUpdate(user, {
        confirm: body.confirm === true,
        updateId: typeof body.updateId === 'string' ? body.updateId : '',
        request
      });
      reply.header('Cache-Control', 'no-store');
      return result;
    } catch (error) {
      logAdminAction(user, request, 'site.update_rollback_failed', {
        targetType: 'site_update',
        meta: { code: (error && error.errorCode) || 'error' }
      });
      throw error;
    }
  });

  app.get('/api/admin/site-updates/build', async (request, reply) => {
    adminUser(request);
    const sha = typeof request.query?.sha === 'string' ? request.query.sha.toLowerCase() : '';
    const build = await siteUpdates.getBuildStatus(sha);
    reply.header('Cache-Control', 'no-store');
    return build;
  });

  // ---------- Device pairing and management ----------

  app.post('/api/devices/pair/start', async (request, reply) => {
    limiter.take('pairing_start', request.ip);
    if (!getHubSettings().pairingOpen) fail(403, 'pairing_closed', 'New computer connections are closed.');
    const body = asObject(request.body);
    const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim() : '';
    const folderLabel = body.folderLabel === undefined ? '' : body.folderLabel;
    if (deviceName.length < 1 || deviceName.length > 60 || CONTROL_CHARS.test(deviceName)) {
      fail(400, 'invalid_device_name', 'Give this computer a name between 1 and 60 characters.');
    }
    if (!isValidEd25519PublicKey(body.publicKey)) {
      fail(400, 'invalid_public_key', 'The computer pairing key was not valid.');
    }
    if (!isValidFolderLabel(folderLabel)) fail(400, 'invalid_folder_label', 'The folder label was not valid.');
    const deviceCode = randomToken(32);
    const userCode = generateUserCode();
    const now = Date.now();
    const expiresAt = now + config.pairingTtlMs;
    db.prepare('DELETE FROM device_pairings WHERE expires_at <= ? AND consumed_at IS NULL').run(now);
    db.prepare(`
      INSERT INTO device_pairings (id, device_code_hash, user_code_hash, device_name, public_key, folder_label, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(randomId(), sha256Hex(deviceCode), sha256Hex(normalizeUserCode(userCode)), deviceName, body.publicKey, folderLabel, expiresAt, now);
    reply.send({
      deviceCode,
      userCode,
      verificationUrl: `${config.origin}/connect?code=${encodeURIComponent(userCode)}`,
      expiresAt,
      intervalMs: 1500
    });
  });

  app.post('/api/devices/pair/lookup', async (request, reply) => {
    const user = requireUser(request);
    limiter.take('pairing_approve', `lookup:${user.id}`);
    const body = asObject(request.body);
    const code = normalizeUserCode(body.code);
    if (code.length !== 8) fail(404, 'pairing_not_found', 'This pairing code is not valid or has expired.');
    const now = Date.now();
    const pairing = db.prepare('SELECT * FROM device_pairings WHERE user_code_hash = ? ORDER BY created_at DESC LIMIT 1')
      .get(sha256Hex(code));
    if (!pairing || pairing.consumed_at || pairing.expires_at <= now || (pairing.approved_user_id && pairing.approved_user_id !== user.id)) {
      fail(404, 'pairing_not_found', 'This pairing code is not valid or has expired.');
    }
    reply.send({
      deviceName: pairing.device_name,
      folderLabel: pairing.folder_label || '',
      expiresAt: pairing.expires_at,
      status: pairing.approved_user_id ? 'approved' : 'pending'
    });
  });

  app.post('/api/devices/pair/approve', async (request, reply) => {
    const user = requireUser(request);
    limiter.take('pairing_approve', `approve:${user.id}`);
    const settings = getHubSettings();
    if (!settings.pairingOpen) fail(403, 'pairing_closed', 'New computer connections are closed.');
    const body = asObject(request.body);
    const code = normalizeUserCode(body.code);
    if (code.length !== 8) fail(404, 'pairing_not_found', 'This pairing code is not valid or has expired.');
    const now = Date.now();
    let pairing;
    try {
      pairing = transaction(db, () => {
        const row = db.prepare('SELECT * FROM device_pairings WHERE user_code_hash = ? ORDER BY created_at DESC LIMIT 1').get(sha256Hex(code));
        if (!row || row.consumed_at || row.expires_at <= now) {
          fail(404, 'pairing_not_found', 'This pairing code is not valid or has expired.');
        }
        if (row.approved_user_id && row.approved_user_id !== user.id) {
          fail(409, 'pairing_already_handled', 'This pairing request was already handled.');
        }
        if (!row.approved_user_id) {
          const activeDevices = db.prepare('SELECT COUNT(*) AS count FROM devices WHERE user_id = ? AND revoked_at IS NULL').get(user.id).count;
          if (activeDevices >= settings.maxDevicesPerUser) {
            fail(409, 'device_limit', `This account can connect up to ${settings.maxDevicesPerUser} computers.`);
          }
          db.prepare('UPDATE device_pairings SET approved_user_id = ?, approved_at = ? WHERE id = ? AND approved_user_id IS NULL')
            .run(user.id, now, row.id);
        }
        return db.prepare('SELECT * FROM device_pairings WHERE id = ?').get(row.id);
      });
    } catch (error) {
      throw error;
    }
    audit(user.id, null, 'device.pairing_approved', { deviceName: pairing.device_name });
    reply.send({ ok: true, status: 'approved', deviceName: pairing.device_name });
  });

  app.post('/api/devices/pair/token', async (request, reply) => {
    limiter.take('pairing_token', request.ip);
    const body = asObject(request.body);
    const deviceCode = typeof body.deviceCode === 'string' ? body.deviceCode : '';
    if (deviceCode.length < 20 || deviceCode.length > 200) fail(404, 'pairing_not_found', 'Unknown pairing.');
    const now = Date.now();
    let outcome;
    try {
      outcome = transaction(db, () => {
        const pairing = db.prepare('SELECT * FROM device_pairings WHERE device_code_hash = ?').get(sha256Hex(deviceCode));
        if (!pairing) fail(404, 'pairing_not_found', 'Unknown pairing.');
        if (pairing.consumed_at) fail(409, 'pairing_consumed', 'This pairing was already completed.');
        if (pairing.expires_at <= now) fail(410, 'pairing_expired', 'This pairing code has expired. Start again from the connector.');
        if (!pairing.approved_user_id) return { status: 'pending' };
        if (!db.prepare('SELECT id FROM users WHERE id = ?').get(pairing.approved_user_id)) {
          fail(410, 'pairing_expired', 'This pairing code has expired. Start again from the connector.');
        }
        const settings = getHubSettings();
        if (!settings.pairingOpen) fail(403, 'pairing_closed', 'New computer connections are closed.');
        const activeDevices = db.prepare('SELECT COUNT(*) AS count FROM devices WHERE user_id = ? AND revoked_at IS NULL').get(pairing.approved_user_id).count;
        if (activeDevices >= settings.maxDevicesPerUser) {
          fail(409, 'device_limit', `This account can connect up to ${settings.maxDevicesPerUser} computers.`);
        }
        const deviceId = randomId();
        const token = randomToken(32);
        db.prepare(`
          INSERT INTO devices (id, user_id, name, public_key, token_hash, folder_label, created_at, last_seen_at, revoked_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)
        `).run(deviceId, pairing.approved_user_id, pairing.device_name, pairing.public_key, sha256Hex(token), pairing.folder_label || '', now);
        db.prepare('UPDATE device_pairings SET consumed_at = ? WHERE id = ?').run(now, pairing.id);
        audit(pairing.approved_user_id, deviceId, 'device.paired', { deviceName: pairing.device_name });
        return { status: 'approved', token, deviceId, deviceName: pairing.device_name };
      });
    } catch (error) {
      if (error.userMessage) throw error;
      // Two polls raced: the loser sees a consumed pairing or a constraint error.
      fail(409, 'pairing_consumed', 'This pairing was already completed.');
    }
    reply.send(outcome);
  });

  app.get('/api/devices', async (request) => {
    const user = requireUser(request);
    const now = Date.now();
    const rows = db.prepare('SELECT * FROM devices WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC').all(user.id);
    return { devices: rows.map((row) => toPublicDevice(row, now)) };
  });

  app.delete('/api/devices/:id', async (request, reply) => {
    const user = requireUser(request);
    const id = typeof request.params?.id === 'string' ? request.params.id : '';
    const row = db.prepare('SELECT * FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL').get(id, user.id);
    if (!row) fail(404, 'device_not_found', 'That computer was not found on this account.');
    transaction(db, () => {
      revokeDeviceRow(row);
      audit(user.id, row.id, 'device.revoked', { deviceName: row.name });
    });
    reply.send({ ok: true });
  });

  app.post('/api/devices/heartbeat', async (request, reply) => {
    const device = requireDevice(request);
    const body = asObject(request.body);
    if (body.folderLabel !== undefined) {
      if (!isValidFolderLabel(body.folderLabel)) fail(400, 'invalid_folder_label', 'The folder label was not valid.');
      db.prepare('UPDATE devices SET folder_label = ? WHERE id = ?').run(body.folderLabel, device.id);
    }
    reply.send({ ok: true, serverTime: Date.now() });
  });

  app.post('/api/devices/poll', async (request, reply) => {
    const device = requireDevice(request);
    const ready = deliverableFor(device.id);
    if (ready) {
      ready.delivered = true;
      reply.send({ request: { requestId: ready.requestId, question: ready.question, expiresAt: ready.expiresAt } });
      return;
    }
    const waitMs = Math.min(config.connectorPollMaxMs, 25_000);
    const work = await waitForWork(device.id, waitMs);
    if (work.request) {
      db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(Date.now(), device.id);
      reply.send({ request: work.request });
      return;
    }
    if (work.revoked) {
      reply.code(401).send({ error: 'This computer was disconnected from the Hub.', code: 'device_revoked' });
      return;
    }
    reply.send({ request: null });
  });

  // ---------- Connector results ----------

  app.post('/api/connector/results', async (request, reply) => {
    const device = requireDevice(request);
    const body = asObject(request.body);
    const requestId = typeof body.requestId === 'string' ? body.requestId : '';
    const decision = body.decision;
    const expiresAt = body.expiresAt;
    const signature = body.signature;
    const rawSnippets = body.snippets;

    if (!requestId || requestId.length > 80) fail(400, 'invalid_result', 'The result was missing a request ID.');
    if (!['allow_once', 'deny', 'no_matches'].includes(decision)) fail(400, 'invalid_result', 'The decision must be allow_once, deny or no_matches.');
    if (!Number.isInteger(expiresAt)) fail(400, 'invalid_result', 'The result expiry was not valid.');
    if (typeof signature !== 'string' || signature.length < 40 || signature.length > 200) {
      fail(400, 'invalid_result', 'The result signature was missing or malformed.');
    }
    if (!Array.isArray(rawSnippets)) fail(400, 'invalid_result', 'Snippets must be a list.');

    const entry = pendingRequests.get(requestId);
    if (!entry || entry.deviceId !== device.id || entry.userId !== device.user_id) {
      fail(404, 'request_not_found', 'That request is not waiting for a result from this computer.');
    }
    if (entry.settled) fail(409, 'request_not_pending', 'That request is no longer waiting for a result.');
    const now = Date.now();
    if (entry.expiresAt <= now) {
      settlePending(entry, { kind: 'timeout' });
      fail(410, 'request_expired', 'That request has expired.');
    }
    if (expiresAt <= now) fail(400, 'result_expired', 'That result has already expired.');
    if (expiresAt > now + 15 * 60 * 1000) fail(400, 'invalid_result', 'The result expiry was too far in the future.');

    const snippets = [];
    let totalChars = 0;
    for (const raw of rawSnippets) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(400, 'invalid_snippet', 'A snippet was not in the expected format.');
      const { file, text } = raw;
      if (!isValidFileLabel(file)) fail(400, 'invalid_snippet', 'A snippet had an invalid file label.');
      if (typeof text !== 'string' || text.length < 1 || text.length > MAX_SNIPPET_CHARS) {
        fail(400, 'invalid_snippet', `Each snippet must be between 1 and ${MAX_SNIPPET_CHARS} characters.`);
      }
      if (CONTROL_CHARS.test(text)) fail(400, 'invalid_snippet', 'A snippet contained unsupported control characters.');
      totalChars += text.length;
      if (totalChars > MAX_TOTAL_SNIPPET_CHARS) {
        fail(400, 'invalid_snippet', `The snippets were longer than ${MAX_TOTAL_SNIPPET_CHARS} characters in total.`);
      }
      if (snippets.length >= MAX_SNIPPETS) {
        fail(400, 'invalid_snippet', `Too many snippets were sent. The limit is ${MAX_SNIPPETS}.`);
      }
      snippets.push({ file, text });
    }
    if (decision === 'allow_once' && snippets.length === 0) {
      fail(400, 'invalid_snippet', 'An approval must include at least one snippet.');
    }
    if (decision !== 'allow_once' && snippets.length > 0) {
      fail(400, 'invalid_snippet', 'Only an approval can include snippets.');
    }
    let localReply = null;
    if (body.localReply !== undefined && body.localReply !== null) {
      if (decision !== 'allow_once') fail(400, 'invalid_local_reply', 'Only an approval can include a local model answer.');
      localReply = sanitizeLocalReply(body.localReply);
      if (!localReply) fail(400, 'invalid_local_reply', 'The local model answer was not in the expected format.');
    }

    const payload = { requestId, deviceId: device.id, decision, expiresAt, snippets };
    if (localReply) payload.localReply = localReply;
    if (!verifyApprovalSignature({ publicKey: device.public_key, payload, signature })) {
      audit(device.user_id, device.id, 'question.result_rejected', { reason: 'bad_signature' });
      fail(403, 'bad_signature', 'The result signature was not valid for this computer and request.');
    }

    if (decision === 'allow_once') {
      if (localReply) {
        // The local model answer is covered by the device signature, so the Hub can use it
        // without calling any keyed AI provider. No AI key is needed or accepted on this path.
        settlePending(entry, { kind: 'allow', snippets, aiKeys: null, models: {}, localReply });
      } else {
        // The connector can send the user's AI key with its approved result. It is not signed, not
        // stored and only kept in the in-memory outcome until the answer call finishes.
        const connectorKeys = parseAiKeys(body.aiKeys);
        const aiKeys = connectorKeys ? { ...(entry.aiKeys || {}), ...connectorKeys } : (entry.aiKeys || null);
        // Model choices also ride along unsigned with an approved result, like keys.
        let connectorModels = {};
        if (body.models !== undefined && body.models !== null) {
          const check = sanitizeModels(body.models);
          if (check.error) fail(400, 'invalid_model', check.error);
          connectorModels = check.models;
        }
        const answerModels = { ...(entry.models || {}), ...connectorModels };
        settlePending(entry, { kind: 'allow', snippets, aiKeys, models: answerModels });
      }
    } else {
      settlePending(entry, { kind: decision });
    }
    reply.send({ ok: true });
  });

  // ---------- Computer chat ----------

  app.post('/api/test-key', async (request, reply) => {
    const user = requireUser(request);
    limiter.take('test_key', user.id);
    const body = asObject(request.body);
    const provider = typeof body.provider === 'string' ? body.provider : '';
    if (!Object.prototype.hasOwnProperty.call(AI_KEY_RULES, provider)) {
      fail(400, 'invalid_provider', 'Choose a key type first.');
    }
    const key = typeof body.key === 'string' ? body.key.trim() : '';
    if (!key || key.length > 300 || !AI_KEY_RULES[provider].pattern.test(key)) {
      reply.send({ ok: false, message: `That ${AI_KEY_RULES[provider].label} key does not look valid. Check it and try again.` });
      return;
    }
    let model = '';
    if (MODEL_KEY_NAMES.includes(provider) && body.model !== undefined && body.model !== null && body.model !== '') {
      const check = sanitizeModels({ [provider]: body.model });
      if (check.error) fail(400, 'invalid_model', check.error);
      model = check.models[provider] || '';
    }
    const result = await testProviderKey(provider, key, model, config, options.fetchImpl ? { fetchImpl: options.fetchImpl } : {});
    reply.send(result);
  });

  // Browser folder mode: the page reads one folder locally, shows an Allow once preview, then
  // sends only the approved snippets here for one answer. Nothing is stored or logged.
  app.post('/api/computer/ask-local', async (request, reply) => {
    const user = requireUser(request);
    limiter.take('ask', user.id);
    const body = asObject(request.body);
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (question.length < 1 || question.length > MAX_QUESTION_CHARS) {
      fail(400, 'invalid_question', `Type a question between 1 and ${MAX_QUESTION_CHARS} characters.`);
    }
    if (CONTROL_CHARS.test(question) || question.includes('\u0000')) {
      fail(400, 'invalid_question', 'The question contained unsupported characters.');
    }
    const rawSnippets = body.snippets;
    if (!Array.isArray(rawSnippets)) fail(400, 'invalid_snippet', 'Snippets must be a list.');
    if (rawSnippets.length === 0) fail(400, 'invalid_snippet', 'An approval must include at least one snippet.');
    const snippets = [];
    let totalChars = 0;
    for (const raw of rawSnippets) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(400, 'invalid_snippet', 'A snippet was not in the expected format.');
      const { file, text } = raw;
      if (!isValidFileLabel(file)) fail(400, 'invalid_snippet', 'A snippet had an invalid file label.');
      if (typeof text !== 'string' || text.length < 1 || text.length > MAX_SNIPPET_CHARS) {
        fail(400, 'invalid_snippet', `Each snippet must be between 1 and ${MAX_SNIPPET_CHARS} characters.`);
      }
      if (CONTROL_CHARS.test(text)) fail(400, 'invalid_snippet', 'A snippet contained unsupported control characters.');
      totalChars += text.length;
      if (totalChars > MAX_TOTAL_SNIPPET_CHARS) {
        fail(400, 'invalid_snippet', `The snippets were longer than ${MAX_TOTAL_SNIPPET_CHARS} characters in total.`);
      }
      if (snippets.length >= MAX_SNIPPETS) {
        fail(400, 'invalid_snippet', `Too many snippets were sent. The limit is ${MAX_SNIPPETS}.`);
      }
      snippets.push({ file, text });
    }
    const folderLabel = typeof body.folderLabel === 'string' ? body.folderLabel.trim() : '';
    if (folderLabel && !isValidFolderLabel(folderLabel)) fail(400, 'invalid_folder_label', 'The folder label was not valid.');
    const suppliedKeys = parseAiKeys(body.aiKeys);
    const effectiveKeys = { ...(config.serverKeys || {}), ...(suppliedKeys || {}) };
    if (!hasLlmKey(effectiveKeys)) {
      fail(400, 'missing_ai_key', 'Add your own AI key first (Gemini, Groq, OpenRouter, Anthropic or OpenAI). It stays in your browser only.');
    }
    const modelCheck = sanitizeModels(body.models);
    if (modelCheck.error) fail(400, 'invalid_model', modelCheck.error);
    audit(user.id, null, 'question.local_approved', { snippetCount: snippets.length, mode: 'browser' });
    let answer;
    try {
      answer = await answerer.answer({ question, snippets, aiKeys: effectiveKeys, models: modelCheck.models });
    } catch {
      audit(user.id, null, 'question.local_ai_failed', { mode: 'browser' });
      fail(502, 'ai_failed', 'The answer service could not be reached. The approved snippets were cleared.');
    }
    audit(user.id, null, 'question.answered', { provider: answer.provider || 'unknown', snippetCount: snippets.length, mode: 'browser' });
    reply.send({
      status: 'answered',
      reply: answer.reply,
      snippetCount: snippets.length,
      mode: 'browser',
      folderLabel,
      provider: answer.provider || null,
      model: answer.model || null,
      usage: answer.usage || null,
      costUsd: typeof answer.costUsd === 'number' ? answer.costUsd : null
    });
  });

  app.post('/api/computer/ask', async (request, reply) => {
    const user = requireUser(request);
    limiter.take('ask', user.id);
    const body = asObject(request.body);
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (question.length < 1 || question.length > MAX_QUESTION_CHARS) {
      fail(400, 'invalid_question', `Type a question between 1 and ${MAX_QUESTION_CHARS} characters.`);
    }
    if (CONTROL_CHARS.test(question) || question.includes('\u0000')) {
      fail(400, 'invalid_question', 'The question contained unsupported characters.');
    }
    const device = db.prepare('SELECT * FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL').get(deviceId, user.id);
    if (!device) fail(404, 'device_not_found', 'That computer is not connected to your account. Pair it again or pick another computer.');
    const askerKeys = parseAiKeys(body.aiKeys);
    if (body.aiKeys !== undefined && body.aiKeys !== null && !hasLlmKey({ ...(config.serverKeys || {}), ...(askerKeys || {}) })) {
      fail(400, 'missing_ai_key', 'Add your own AI key first (Gemini, Groq, OpenRouter, Anthropic or OpenAI). It stays in your browser only.');
    }
    const modelCheck = sanitizeModels(body.models);
    if (modelCheck.error) fail(400, 'invalid_model', modelCheck.error);
    const models = modelCheck.models;

    const requestId = randomId();
    const now = Date.now();
    const expiresAt = now + config.requestTtlMs;
    const outcome = await new Promise((resolve) => {
      const entry = {
        requestId,
        userId: user.id,
        deviceId: device.id,
        question,
        aiKeys: askerKeys,
        models,
        createdAt: now,
        expiresAt,
        delivered: false,
        settled: false,
        timer: null,
        resolve
      };
      entry.timer = setTimeout(() => settlePending(entry, { kind: 'timeout' }), config.requestTtlMs);
      pendingRequests.set(requestId, entry);
      audit(user.id, device.id, 'question.asked');
      reply.raw.once('close', () => {
        if (!reply.raw.writableEnded) settlePending(entry, { kind: 'cancelled', reason: 'client_closed' });
      });
      wakeOneForDevice(device.id);
    });

    if (outcome.kind === 'allow') {
      let snippets = outcome.snippets;
      let aiKeys = outcome.aiKeys;
      try {
        if (outcome.localReply) {
          const local = outcome.localReply;
          audit(user.id, device.id, 'question.answered', { provider: 'ollama', snippetCount: snippets.length, mode: 'local' });
          if (!reply.raw.writableEnded) {
            reply.send({
              status: 'answered',
              reply: local.reply,
              snippetCount: snippets.length,
              device: { id: device.id, name: device.name },
              provider: 'ollama',
              model: local.model,
              usage: local.usage || null,
              costUsd: 0,
              local: true
            });
          }
          return;
        }
        const effectiveKeys = { ...(config.serverKeys || {}), ...(aiKeys || {}) };
        if (!hasLlmKey(effectiveKeys)) {
          audit(user.id, device.id, 'question.ai_failed');
          if (!reply.raw.writableEnded) {
            reply.code(400).send({
              error: 'No AI key was available for this answer. Add your Gemini, Groq, OpenRouter, Anthropic or OpenAI key on this device and try again. The approved snippets were cleared.',
              code: 'missing_ai_key'
            });
          }
          return;
        }
        const answer = await answerer.answer({ question, snippets, aiKeys: effectiveKeys, models: outcome.models || models });
        audit(user.id, device.id, 'question.answered', { provider: answer.provider || 'unknown', snippetCount: snippets.length });
        if (!reply.raw.writableEnded) {
          reply.send({
            status: 'answered',
            reply: answer.reply,
            snippetCount: snippets.length,
            device: { id: device.id, name: device.name },
            provider: answer.provider || null,
            model: answer.model || null,
            usage: answer.usage || null,
            costUsd: typeof answer.costUsd === 'number' ? answer.costUsd : null
          });
        }
      } catch {
        audit(user.id, device.id, 'question.ai_failed');
        if (!reply.raw.writableEnded) {
          reply.code(502).send({
            error: 'The answer service could not be reached. The approved snippets were cleared.',
            code: 'ai_failed'
          });
        }
      } finally {
        snippets = null;
        aiKeys = null;
        outcome.snippets = null;
        outcome.aiKeys = null;
        outcome.localReply = null;
      }
      return;
    }
    if (outcome.kind === 'deny') {
      reply.send({ status: 'denied', message: 'You denied this request on your computer. Nothing was shared.' });
      return;
    }
    if (outcome.kind === 'no_matches') {
      reply.send({ status: 'no_matches', message: 'No matching text was found in your allowed folder. Nothing was shared.' });
      return;
    }
    if (outcome.kind === 'timeout') {
      reply.send({ status: 'expired', message: 'No decision came back in time. Nothing was shared. Check that the connector is running.' });
      return;
    }
    reply.send({ status: 'cancelled', message: 'The request was cancelled before an answer was made. Nothing was shared.' });
  });

  app.decorate('hub', {
    config,
    db,
    pendingRequests,
    answerer
  });

  return app;
}
