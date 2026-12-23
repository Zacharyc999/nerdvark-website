import path from 'node:path';
import { BACKUP_KEEP, HUB_HOST, HUB_PORT } from './constants.js';

const PRIVATE_ENV_KEYS = [
  'NERDVARK_OWNER_SETUP_CODE',
  'NERDVARK_OWNER_SETUP_CODES',
  'NERDVARK_OWNER_IDS',
  'NERDVARK_OWNER_ACCOUNT_IDS',
  'NERDVARK_OWNER_PASSKEYS',
  'NERDVARK_OWNER_CREDENTIALS',
  'SITE_GITHUB_TOKEN'
];

const stripPrivateEnv = (env) => {
  for (const key of PRIVATE_ENV_KEYS) delete env[key];
  return env;
};

export function buildDataPaths(appDataDir) {
  const dataDir = path.join(appDataDir, 'data');
  return {
    dataDir,
    dbPath: path.join(dataDir, 'hub.sqlite'),
    backupDir: path.join(appDataDir, 'backups'),
    logDir: path.join(appDataDir, 'logs')
  };
}

export function buildHubEnv({
  origin,
  hostname,
  dbPath,
  publicDir,
  backupDir,
  ownerSetupCode = '',
  siteGithubToken = '',
  port = HUB_PORT,
  baseEnv = process.env
}) {
  const rpId = hostname || new URL(origin).hostname;
  const env = {
    ...baseEnv,
    NODE_ENV: 'production',
    HUB_ORIGIN: origin,
    RP_ID: rpId,
    RP_NAME: 'Nerdvark Hub',
    HOST: HUB_HOST,
    PORT: String(port),
    DB_PATH: dbPath,
    PUBLIC_DIR: publicDir,
    BACKUP_DIR: backupDir,
    BACKUP_KEEP: String(BACKUP_KEEP),
    TRUST_PROXY: '1'
  };
  // The Hub must not receive Cloudflare or unrelated owner/config variables from this app's process.
  stripPrivateEnv(env);
  delete env.TUNNEL_TOKEN;
  delete env.HUB_DOMAIN;
  delete env.HUB_VERSION;
  if (ownerSetupCode) env.NERDVARK_OWNER_SETUP_CODE = ownerSetupCode;
  if (siteGithubToken) env.SITE_GITHUB_TOKEN = siteGithubToken;
  return env;
}

export function buildCloudflaredEnv({ tunnelToken, baseEnv = process.env }) {
  const env = {
    ...baseEnv,
    TUNNEL_TOKEN: tunnelToken
  };
  // cloudflared needs only its own token; never pass Hub owner setup values to it.
  return stripPrivateEnv(env);
}

export function buildTunnelArgs() {
  return ['tunnel', 'run'];
}

export function buildHubArgs(hubDir) {
  return [path.join(hubDir, 'src', 'server.js')];
}
