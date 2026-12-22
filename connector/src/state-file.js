import fs from 'node:fs/promises';
import path from 'node:path';

export const defaultStateFile = () => path.join(process.env.NERDVARK_CONNECTOR_STATE || path.join(process.env.APPDATA || path.join(process.env.HOME || process.cwd(), '.config'), 'nerdvark-connector', 'state.json'));

export const loadStateFile = async (file) => {
  try {
    const text = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    // AI keys are never part of this plain state file, even if an edited file has them.
    delete parsed.aiKeys;
    return parsed;
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw new Error(`Could not read the connector state file (${file}). ${error instanceof Error ? error.message : ''}`.trim());
  }
};

export const saveStateFile = async (file, state) => {
  const directory = path.dirname(file);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const { aiKeys: _aiKeys, ...plainState } = state || {};
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(plainState, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporary, file);
  try {
    await fs.chmod(file, 0o600);
  } catch {
    // Best effort on platforms that ignore POSIX permissions.
  }
};
