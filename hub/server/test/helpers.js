import crypto from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { sha256Hex } from '../src/crypto.js';
import { generateDeviceKeys, signApproval } from '../../../connector/src/signer.js';

export { generateDeviceKeys };

export const TEST_ORIGIN = 'http://localhost:8787';
export const TEST_RP_ID = 'localhost';
export const TEST_GEMINI_KEY = 'AIzaSyTestGeminiKey1234567890abcdefgh';
export const TEST_GROQ_KEY = 'gsk_testgroqkey1234567890abcdefghijkl';
export const TEST_OPENROUTER_KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`;
export const TEST_ANTHROPIC_KEY = 'sk-ant-api03-TestAnthropicKey1234567890abcdefghij';
export const TEST_TAVILY_KEY = 'tvly-testtavilykey1234567890abcdef';
export const TEST_OPENAI_KEY = `${'sk'}-${'proj'}-TestOpenAIKey1234567890abcdefgh`;
export const TEST_SERPER_KEY = 'ab'.repeat(20);
export const TEST_EXA_KEY = 'exa-test-key-1234567890abcdef';
export const TEST_FREEBUFF_KEY = 'fb-test-key-1234567890abcdef';
export const TEST_AI_KEYS = { gemini: TEST_GEMINI_KEY };

const b64u = (value) => Buffer.from(value).toString('base64url');

export const HIGH_LIMITS = {
  register: { max: 10000, windowMs: 60_000 },
  login: { max: 10000, windowMs: 60_000 },
  recovery: { max: 10000, windowMs: 60_000 },
  pairing_start: { max: 10000, windowMs: 60_000 },
  pairing_token: { max: 10000, windowMs: 60_000 },
  pairing_approve: { max: 10000, windowMs: 60_000 },
  ask: { max: 10000, windowMs: 60_000 },
  test_key: { max: 10000, windowMs: 60_000 },
  admin: { max: 10000, windowMs: 60_000 },
  admin_reauth: { max: 10000, windowMs: 60_000 },
  admin_action: { max: 10000, windowMs: 60_000 }
};

export class VirtualAuthenticator {
  constructor({ origin = TEST_ORIGIN, rpId = TEST_RP_ID } = {}) {
    this.origin = origin;
    this.rpId = rpId;
    this.credentials = new Map();
  }

  create(options, overrides = {}) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const coseKey = isoCBOR.encode(new Map([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(jwk.x, 'base64url'))],
      [-3, new Uint8Array(Buffer.from(jwk.y, 'base64url'))]
    ]));
    const idBuffer = overrides.credentialId
      ? Buffer.from(overrides.credentialId, 'base64url')
      : crypto.randomBytes(16);
    const id = b64u(idBuffer);
    const rpId = overrides.rpId || options.rp.id;
    const flags = overrides.flags ?? 0x45;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(0, 0);
    const aaguid = Buffer.alloc(16);
    const credLength = Buffer.alloc(2);
    credLength.writeUInt16BE(idBuffer.length, 0);
    const authData = Buffer.concat([
      crypto.createHash('sha256').update(rpId).digest(),
      Buffer.from([flags]),
      counter,
      aaguid,
      credLength,
      idBuffer,
      Buffer.from(coseKey)
    ]);
    const attestationObject = isoCBOR.encode(new Map([
      ['fmt', 'none'],
      ['attStmt', new Map()],
      ['authData', new Uint8Array(authData)]
    ]));
    const clientData = {
      type: overrides.type || 'webauthn.create',
      challenge: overrides.challenge ?? options.challenge,
      origin: overrides.origin ?? this.origin,
      crossOrigin: false
    };
    const clientDataJSON = b64u(Buffer.from(JSON.stringify(clientData)));
    this.credentials.set(id, { id, privateKey, publicKey, userId: options.user.id, rpId, counter: 0 });
    return {
      id,
      rawId: id,
      type: 'public-key',
      response: {
        clientDataJSON,
        attestationObject: b64u(attestationObject),
        transports: ['internal']
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform'
    };
  }

  assert(options, overrides = {}) {
    const allowed = options.allowCredentials || [];
    const id = overrides.credentialId
      || allowed.find((item) => this.credentials.has(item.id))?.id
      || allowed[0]?.id
      || [...this.credentials.keys()][0];
    const credential = this.credentials.get(id);
    if (!credential) throw new Error('Unknown test credential');
    credential.counter += 1;
    const signCount = overrides.counter ?? credential.counter;
    const rpId = overrides.rpId || credential.rpId;
    const flags = overrides.flags ?? 0x05;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(signCount, 0);
    const authData = Buffer.concat([
      crypto.createHash('sha256').update(rpId).digest(),
      Buffer.from([flags]),
      counter
    ]);
    const clientData = {
      type: overrides.type || 'webauthn.get',
      challenge: overrides.challenge ?? options.challenge,
      origin: overrides.origin ?? this.origin,
      crossOrigin: false
    };
    const clientDataBuffer = Buffer.from(JSON.stringify(clientData));
    const clientDataHash = crypto.createHash('sha256').update(clientDataBuffer).digest();
    const signature = crypto.sign('sha256', Buffer.concat([authData, clientDataHash]), credential.privateKey);
    return {
      id: credential.id,
      rawId: credential.id,
      type: 'public-key',
      response: {
        clientDataJSON: b64u(clientDataBuffer),
        authenticatorData: b64u(authData),
        signature: b64u(signature),
        userHandle: credential.userId
      },
      clientExtensionResults: {}
    };
  }
}

export const cookieFrom = (response) => {
  const raw = response.headers['set-cookie'];
  const first = Array.isArray(raw) ? raw[0] : raw;
  return first ? first.split(';')[0] : '';
};

export const makeFakeAi = ({ fail = false, reply = null } = {}) => {
  const calls = [];
  return {
    calls,
    async answer({ question, snippets, aiKeys, models }) {
      calls.push({
        question,
        snippets: snippets.map((snippet) => ({ file: snippet.file, text: snippet.text })),
        aiKeys: aiKeys ? { ...aiKeys } : null,
        models: models ? { ...models } : null
      });
      if (fail) throw new Error('fake AI failure');
      if (!aiKeys || !['gemini', 'groq', 'openrouter', 'anthropic', 'openai', 'freebuff'].some((name) => aiKeys[name])) throw new Error('No AI key was provided for local research.');
      return {
        reply: reply || `Fake answer from ${snippets.length} local snippet${snippets.length === 1 ? '' : 's'}.`,
        provider: 'fake'
      };
    }
  };
};

export async function createTestHub({ env = {}, ai = undefined, rateLimits = null, configOverrides = {}, logger = false, fetchImpl = undefined, siteFetchImpl = undefined } = {}) {
  const config = loadConfig({
    HUB_ORIGIN: TEST_ORIGIN,
    DB_PATH: ':memory:',
    ...env
  });
  Object.assign(config, configOverrides);
  const app = buildApp({
    config,
    ai: ai || makeFakeAi(),
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(siteFetchImpl ? { siteFetchImpl } : {}),
    rateLimits: rateLimits ? { ...HIGH_LIMITS, ...rateLimits } : HIGH_LIMITS,
    logger
  });
  await app.ready();
  return { app, config, db: app.hub.db };
}

export async function registerUser(app, authenticator, username = 'alice', { expectStatus = 200, ownerSetupCode = '', deviceLabel, deviceKey, headers = {}, credentialId } = {}) {
  const device = {
    ...(deviceLabel ? { deviceLabel } : {}),
    ...(deviceKey ? { deviceKey } : {})
  };
  const start = await app.inject({
    method: 'POST',
    url: '/api/auth/register/options',
    headers,
    payload: { username, ...(ownerSetupCode ? { ownerSetupCode } : {}), ...device }
  });
  if (start.statusCode !== 200) throw new Error(`register options failed: ${start.statusCode} ${start.body}`);
  const startBody = start.json();
  const attestation = authenticator.create(startBody.options, credentialId ? { credentialId } : {});
  const verify = await app.inject({
    method: 'POST',
    url: '/api/auth/register/verify',
    headers,
    payload: { flowId: startBody.flowId, response: attestation, ...device }
  });
  if (verify.statusCode !== expectStatus) {
    throw new Error(`register verify returned ${verify.statusCode} (expected ${expectStatus}): ${verify.body}`);
  }
  return {
    response: verify,
    body: verify.json(),
    cookie: cookieFrom(verify),
    credentialId: attestation.id,
    userId: verify.json().user?.id
  };
}

export async function loginWithPasskey(app, authenticator, username, overrides = {}, { expectStatus = 200, deviceLabel, deviceKey, headers = {} } = {}) {
  const start = await app.inject({
    method: 'POST',
    url: '/api/auth/login/options',
    headers,
    payload: { username }
  });
  if (start.statusCode !== 200) throw new Error(`login options failed: ${start.statusCode} ${start.body}`);
  const startBody = start.json();
  const assertion = authenticator.assert(startBody.options, overrides);
  const verify = await app.inject({
    method: 'POST',
    url: '/api/auth/login/verify',
    headers,
    payload: {
      flowId: startBody.flowId,
      response: assertion,
      ...(deviceLabel ? { deviceLabel } : {}),
      ...(deviceKey ? { deviceKey } : {})
    }
  });
  if (verify.statusCode !== expectStatus) {
    throw new Error(`login verify returned ${verify.statusCode} (expected ${expectStatus}): ${verify.body}`);
  }
  return { response: verify, body: verify.json(), cookie: cookieFrom(verify) };
}

export function createDirectSession(app, username = 'directuser', { role = 'user', userId: givenUserId = null } = {}) {
  const db = app.hub.db;
  const now = Date.now();
  const userId = givenUserId || crypto.randomBytes(16).toString('base64url');
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO users (id, username, role, created_at) VALUES (?, ?, ?, ?)').run(userId, username, role, now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256Hex(token), userId, now, now + 3_600_000);
  return { userId, cookie: `nv_hub_session=${encodeURIComponent(token)}`, token };
}

export async function pairDevice(app, { cookie, keys = generateDeviceKeys(), deviceName = 'Test PC', folderLabel = 'Notes', publicKey = null, approve = true, collectToken = true } = {}) {
  const start = await app.inject({
    method: 'POST',
    url: '/api/devices/pair/start',
    payload: { deviceName, publicKey: publicKey || keys.publicKey, folderLabel }
  });
  if (start.statusCode !== 200) throw new Error(`pair start failed: ${start.statusCode} ${start.body}`);
  const started = start.json();
  let approveResponse = null;
  if (approve) {
    approveResponse = await app.inject({
      method: 'POST',
      url: '/api/devices/pair/approve',
      headers: { cookie },
      payload: { code: started.userCode }
    });
    if (approveResponse.statusCode !== 200) throw new Error(`pair approve failed: ${approveResponse.statusCode} ${approveResponse.body}`);
  }
  let tokenResponse = null;
  let tokenBody = null;
  if (collectToken) {
    tokenResponse = await app.inject({
      method: 'POST',
      url: '/api/devices/pair/token',
      payload: { deviceCode: started.deviceCode }
    });
    if (tokenResponse.statusCode !== 200) throw new Error(`pair token failed: ${tokenResponse.statusCode} ${tokenResponse.body}`);
    tokenBody = tokenResponse.json();
  }
  return {
    ...keys,
    start: started,
    approveResponse,
    tokenResponse,
    deviceId: tokenBody?.deviceId || null,
    deviceToken: tokenBody?.token || null
  };
}

export const deviceHeaders = (deviceToken) => ({ authorization: `Bearer ${deviceToken}` });

export function signedResult(keys, deviceId, { requestId, decision, snippets = [], localReply = null, expiresAt = Date.now() + 60_000 }) {
  const signature = signApproval({
    privateKeyPem: keys.privateKeyPem,
    deviceId,
    requestId,
    decision,
    expiresAt,
    snippets,
    ...(localReply ? { localReply } : {})
  });
  return { requestId, decision, expiresAt, snippets, ...(localReply ? { localReply } : {}), signature };
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
