import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  buildCloudflaredEnv,
  buildDataPaths,
  buildHubArgs,
  buildHubEnv,
  buildTunnelArgs
} from '../src/env.js';

test('buildDataPaths puts data, backups and logs under the app data folder', () => {
  const base = path.join('C:', 'Users', 'Zach', 'AppData', 'Roaming', 'Nerdvark Hub');
  assert.deepEqual(buildDataPaths(base), {
    dataDir: path.join(base, 'data'),
    dbPath: path.join(base, 'data', 'hub.sqlite'),
    backupDir: path.join(base, 'backups'),
    logDir: path.join(base, 'logs')
  });
});

test('buildHubEnv uses the approved Hub settings and strips inherited secrets', () => {
  const publicDir = path.join('C:', 'Program Files', 'Nerdvark Hub', 'resources', 'hub', 'public');
  const env = buildHubEnv({
    origin: 'https://hub.nerdvark.com',
    hostname: 'hub.nerdvark.com',
    dbPath: 'C:\\Users\\Zach\\AppData\\Roaming\\Nerdvark Hub\\data\\hub.sqlite',
    publicDir,
    backupDir: 'C:\\Users\\Zach\\AppData\\Roaming\\Nerdvark Hub\\backups',
    ownerSetupCode: 'a'.repeat(48),
    siteGithubToken: `github_pat_${'T'.repeat(30)}`,
    baseEnv: {
      PATH: '/usr/bin',
      TUNNEL_TOKEN: 'should-not-leak',
      SITE_GITHUB_TOKEN: 'old-site-token',
      NERDVARK_OWNER_SETUP_CODE: 'old-code',
      NERDVARK_OWNER_IDS: 'old-owner',
      NERDVARK_OWNER_ACCOUNT_IDS: 'old-owner-id',
      NERDVARK_OWNER_PASSKEYS: 'old-passkey',
      NERDVARK_OWNER_CREDENTIALS: 'old-credential',
      NERDVARK_OWNER_SETUP_CODES: 'old-codes',
      HUB_DOMAIN: 'old.example.com',
      HUB_VERSION: 'old'
    }
  });
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.HOST, '127.0.0.1');
  assert.equal(env.PORT, '8787');
  assert.equal(env.HUB_ORIGIN, 'https://hub.nerdvark.com');
  assert.equal(env.RP_ID, 'hub.nerdvark.com');
  assert.equal(env.RP_NAME, 'Nerdvark Hub');
  assert.equal(env.DB_PATH, 'C:\\Users\\Zach\\AppData\\Roaming\\Nerdvark Hub\\data\\hub.sqlite');
  assert.equal(env.PUBLIC_DIR, publicDir);
  assert.equal(env.BACKUP_DIR, 'C:\\Users\\Zach\\AppData\\Roaming\\Nerdvark Hub\\backups');
  assert.equal(env.BACKUP_KEEP, '7');
  assert.equal(env.TRUST_PROXY, '1');
  assert.equal(env.NERDVARK_OWNER_SETUP_CODE, 'a'.repeat(48));
  assert.equal(env.SITE_GITHUB_TOKEN, `github_pat_${'T'.repeat(30)}`);
  assert.equal(env.PATH, '/usr/bin');
  for (const stripped of [
    'TUNNEL_TOKEN',
    'HUB_DOMAIN',
    'HUB_VERSION',
    'NERDVARK_OWNER_SETUP_CODES',
    'NERDVARK_OWNER_IDS',
    'NERDVARK_OWNER_ACCOUNT_IDS',
    'NERDVARK_OWNER_PASSKEYS',
    'NERDVARK_OWNER_CREDENTIALS'
  ]) {
    assert.equal(Object.hasOwn(env, stripped), false, `${stripped} should not be passed to the Hub`);
  }
});

test('buildHubEnv only supplies the owner setup code when one is pending', () => {
  const env = buildHubEnv({
    origin: 'https://hub.example.org',
    dbPath: '/tmp/hub.sqlite',
    publicDir: '/tmp/public',
    backupDir: '/tmp/backups',
    ownerSetupCode: '',
    baseEnv: { NERDVARK_OWNER_SETUP_CODE: 'must-be-removed' }
  });
  assert.equal(Object.hasOwn(env, 'NERDVARK_OWNER_SETUP_CODE'), false);
  assert.equal(Object.hasOwn(env, 'SITE_GITHUB_TOKEN'), false);
  assert.equal(env.RP_ID, 'hub.example.org');
  assert.equal(env.HUB_ORIGIN, 'https://hub.example.org');
  assert.equal(env.PORT, '8787');
});

test('buildHubEnv strips an inherited SITE_GITHUB_TOKEN when no token is saved', () => {
  const env = buildHubEnv({
    origin: 'https://hub.example.org',
    dbPath: '/tmp/hub.sqlite',
    publicDir: '/tmp/public',
    backupDir: '/tmp/backups',
    baseEnv: { PATH: '/usr/bin', SITE_GITHUB_TOKEN: 'must-not-pass' }
  });
  assert.equal(Object.hasOwn(env, 'SITE_GITHUB_TOKEN'), false);
});

test('buildCloudflaredEnv passes the tunnel token only through TUNNEL_TOKEN', () => {
  const env = buildCloudflaredEnv({
    tunnelToken: 'eyJhIjoidGVzdC10b2tlbi0xMjM0NTY3ODkwYWJjZGVmIn0=',
    baseEnv: {
      PATH: '/usr/bin',
      NERDVARK_OWNER_SETUP_CODE: 'owner-code-must-not-leak',
      NERDVARK_OWNER_SETUP_CODES: 'more-owner-codes',
      NERDVARK_OWNER_IDS: 'owner-id',
      NERDVARK_OWNER_ACCOUNT_IDS: 'owner-account-id',
      NERDVARK_OWNER_PASSKEYS: 'owner-passkey',
      NERDVARK_OWNER_CREDENTIALS: 'owner-credential',
      SITE_GITHUB_TOKEN: 'github-token-must-not-reach-cloudflared'
    }
  });
  assert.equal(env.TUNNEL_TOKEN, 'eyJhIjoidGVzdC10b2tlbi0xMjM0NTY3ODkwYWJjZGVmIn0=');
  assert.equal(Object.hasOwn(env, 'SITE_GITHUB_TOKEN'), false);
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(Object.hasOwn(env, 'NERDVARK_OWNER_SETUP_CODE'), false);
  assert.equal(Object.hasOwn(env, 'NERDVARK_OWNER_SETUP_CODES'), false);
  assert.equal(Object.hasOwn(env, 'NERDVARK_OWNER_IDS'), false);
  assert.equal(Object.hasOwn(env, 'NERDVARK_OWNER_ACCOUNT_IDS'), false);
  assert.equal(Object.hasOwn(env, 'NERDVARK_OWNER_PASSKEYS'), false);
  assert.equal(Object.hasOwn(env, 'NERDVARK_OWNER_CREDENTIALS'), false);
});

test('tunnel and Hub arguments use the named tunnel and the existing Hub entry point', () => {
  assert.deepEqual(buildTunnelArgs(), ['tunnel', 'run']);
  assert.deepEqual(buildHubArgs('/opt/hub'), [path.join('/opt/hub', 'src', 'server.js')]);
});
