import { fileURLToPath } from 'node:url';
import { getServerKeys } from './ai-keys.js';

const toPositiveInt = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
};

const toList = (value) => [...new Set(String(value || '').split(',').map((item) => item.trim()).filter(Boolean))];

export function loadConfig(env = process.env) {
  const port = toPositiveInt(env.PORT, 8787);
  const rawOrigin = env.HUB_ORIGIN || `http://localhost:${port}`;
  let url;
  try {
    url = new URL(rawOrigin);
  } catch {
    throw new Error('HUB_ORIGIN must be a full URL, for example https://hub.example.com');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('HUB_ORIGIN must use http or https.');
  }
  const origin = url.origin;
  return {
    port,
    host: env.HOST || '0.0.0.0',
    origin,
    rpId: env.RP_ID || url.hostname,
    rpName: env.RP_NAME || 'Nerdvark Hub',
    dbPath: env.DB_PATH || './data/hub.sqlite',
    secureCookies: origin.startsWith('https://'),
    trustProxy: env.TRUST_PROXY === '1',
    publicDir: env.PUBLIC_DIR || fileURLToPath(new URL('../public/', import.meta.url)),
    geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqModel: env.GROQ_MODEL || 'openai/gpt-oss-20b',
    openrouterModel: env.OPENROUTER_MODEL || 'openrouter/auto',
    anthropicModel: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    openaiModel: env.OPENAI_MODEL || 'gpt-6.1-terra',
    freebuffModel: env.FREEBUFF_MODEL || env.FREE_BUFF_MODEL || 'deepseek/deepseek-v4-flash-fast',
    serverKeys: getServerKeys(env),
    aiTimeoutMs: toPositiveInt(env.AI_TIMEOUT_MS, 30000),
    keyTestTimeoutMs: toPositiveInt(env.KEY_TEST_TIMEOUT_MS, 12000),
    requestTtlMs: toPositiveInt(env.REQUEST_TTL_MS, 120000),
    connectorPollMaxMs: toPositiveInt(env.CONNECTOR_POLL_MAX_MS, 25000),
    pairingTtlMs: toPositiveInt(env.PAIRING_TTL_MS, 10 * 60 * 1000),
    sessionTtlMs: toPositiveInt(env.SESSION_TTL_MS, 30 * 24 * 60 * 60 * 1000),
    passkeyChallengeTtlMs: toPositiveInt(env.PASSKEY_CHALLENGE_TTL_MS, 5 * 60 * 1000),
    adminRecheckTtlMs: toPositiveInt(env.ADMIN_RECHECK_TTL_MS, 5 * 60 * 1000),
    ownerSetupCodes: toList(env.NERDVARK_OWNER_SETUP_CODE || env.NERDVARK_OWNER_SETUP_CODES).filter((code) => code.length >= 8),
    ownerIds: toList(env.NERDVARK_OWNER_IDS || env.NERDVARK_OWNER_ACCOUNT_IDS),
    ownerPasskeys: toList(env.NERDVARK_OWNER_PASSKEYS || env.NERDVARK_OWNER_CREDENTIALS),
    siteRepo: env.SITE_GITHUB_REPO || 'Zacharyc999/nerdvark-website',
    siteBranch: env.SITE_GITHUB_BRANCH || 'main',
    siteWorkflow: env.SITE_GITHUB_WORKFLOW || 'site-pages.yml',
    sitePagesProject: env.SITE_PAGES_PROJECT || 'nerdvark-site',
    siteGithubApiUrl: env.SITE_GITHUB_API_URL || 'https://api.github.com',
    siteGithubToken: typeof env.SITE_GITHUB_TOKEN === 'string' ? env.SITE_GITHUB_TOKEN.trim() : '',
    siteUpdatesPreviewTtlMs: toPositiveInt(env.SITE_UPDATES_PREVIEW_TTL_MS, 10 * 60 * 1000),
    siteMissesUrl: (() => {
      const raw = typeof env.SITE_MISSES_URL === 'string' && env.SITE_MISSES_URL.trim() ? env.SITE_MISSES_URL.trim() : 'https://nerdvark.com';
      try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('protocol');
        return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
      } catch {
        throw new Error('SITE_MISSES_URL must be a full URL, for example https://nerdvark.com');
      }
    })(),
    missesAdminToken: typeof env.MISSES_ADMIN_TOKEN === 'string' ? env.MISSES_ADMIN_TOKEN.trim() : ''
  };
}
