import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const writeAtomic = async (file, text) => {
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(temporary, text, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporary, file);
  try {
    await fs.chmod(file, 0o600);
  } catch {
    // Best effort on Windows, where file permissions use ACLs.
  }
};

// Settings stay in settings.json. The tunnel token, GitHub site-update token and
// pending owner setup code stay encrypted in secrets.json through Electron
// safeStorage (DPAPI on Windows).
export class HubSecureStore {
  constructor({ directory, backend }) {
    if (!directory || !backend) throw new Error('HubSecureStore needs a directory and an encryption backend.');
    this.directory = directory;
    this.backend = backend;
    this.settingsFile = path.join(directory, 'settings.json');
    this.secretsFile = path.join(directory, 'secrets.json');
  }

  async isAvailable() {
    try {
      return Boolean(await this.backend.isAvailable());
    } catch {
      return false;
    }
  }

  async load() {
    let settings = {};
    try {
      const parsed = JSON.parse(await fs.readFile(this.settingsFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) settings = parsed;
    } catch {
      settings = {};
    }
    let secrets = {};
    try {
      const stored = JSON.parse(await fs.readFile(this.secretsFile, 'utf8'));
      if (stored && typeof stored.ciphertext === 'string') {
        const plain = await this.backend.decryptString(stored.ciphertext);
        const parsed = JSON.parse(plain);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) secrets = parsed;
      }
    } catch {
      // Missing, corrupt or undecryptable secrets (for example after a Windows profile reset).
      secrets = {};
    }
    return {
      hubAddress: typeof settings.hubAddress === 'string' ? settings.hubAddress : '',
      autoStart: settings.autoStart !== false,
      tunnelToken: typeof secrets.tunnelToken === 'string' ? secrets.tunnelToken : '',
      siteGithubToken: typeof secrets.siteGithubToken === 'string' ? secrets.siteGithubToken : '',
      ownerSetupCode: typeof secrets.ownerSetupCode === 'string' ? secrets.ownerSetupCode : ''
    };
  }

  async save(state) {
    if (!(await this.isAvailable())) {
      throw new Error('Operating system encryption is not available, so the app will not save the tunnel token, GitHub token or owner setup code. Repair Windows protected storage and try again.');
    }
    const {
      hubAddress = '',
      autoStart = true,
      tunnelToken = '',
      siteGithubToken = '',
      ownerSetupCode = ''
    } = state || {};
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    await writeAtomic(this.settingsFile, `${JSON.stringify({
      version: 1,
      hubAddress: String(hubAddress || ''),
      autoStart: autoStart !== false
    }, null, 2)}\n`);
    const ciphertext = await this.backend.encryptString(JSON.stringify({
      tunnelToken: String(tunnelToken || ''),
      siteGithubToken: String(siteGithubToken || ''),
      ownerSetupCode: String(ownerSetupCode || '')
    }));
    await writeAtomic(this.secretsFile, `${JSON.stringify({ version: 1, ciphertext }, null, 2)}\n`);
  }
}
