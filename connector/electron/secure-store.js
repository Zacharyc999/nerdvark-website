import fs from 'node:fs/promises';
import path from 'node:path';
import { aiKeysForRequest, normalizeStoredModels } from '../src/ai-keys.js';

const writeAtomic = async (file, text) => {
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, text, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporary, file);
  try {
    await fs.chmod(file, 0o600);
  } catch {
    // Best effort.
  }
};

export class SecureStore {
  constructor({ directory, backend }) {
    if (!directory || !backend) throw new Error('SecureStore needs a directory and an encryption backend.');
    this.directory = directory;
    this.backend = backend;
    this.configFile = path.join(directory, 'config.json');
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
    let config = {};
    try {
      const parsed = JSON.parse(await fs.readFile(this.configFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) config = parsed;
    } catch (error) {
      if (error && error.code !== 'ENOENT') return null;
      config = {};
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
      // Missing, unreadable or undecryptable secrets (for example after a Windows profile reset). Pair again.
      secrets = {};
    }
    return { ...config, ...secrets };
  }

  async save(state) {
    if (!(await this.isAvailable())) {
      throw new Error('Operating system encryption is not available, so the connector will not save its private key, device token or AI keys. Pairing and key saving are blocked until protected storage works.');
    }
    const {
      privateKeyPem = null,
      deviceToken = null,
      pendingPairing = null,
      aiKeys = null,
      models = null,
      ...config
    } = state || {};
    const safeModels = normalizeStoredModels(models);
    const nextConfig = Object.keys(safeModels).length ? { ...config, models: safeModels } : config;
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    await writeAtomic(this.configFile, `${JSON.stringify(nextConfig, null, 2)}\n`);
    const ciphertext = await this.backend.encryptString(JSON.stringify({
      privateKeyPem,
      deviceToken,
      pendingPairing,
      aiKeys: aiKeysForRequest(aiKeys)
    }));
    await writeAtomic(this.secretsFile, `${JSON.stringify({ version: 1, ciphertext }, null, 2)}\n`);
  }
}
