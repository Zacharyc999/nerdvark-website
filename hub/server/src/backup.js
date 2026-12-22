import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const stampFor = (ms) => {
  const date = new Date(Number.isFinite(Number(ms)) ? Number(ms) : Date.now());
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
};

const sortKey = (name) => {
  const match = /^hub-(\d{8}T\d{6}Z)(?:-(\d+))?\.sqlite$/.exec(name);
  return match ? `${match[1]}:${String(match[2] || 0).padStart(4, '0')}` : name;
};

// Makes a consistent copy of the SQLite database with VACUUM INTO, then keeps only the newest N copies.
export function backupDatabase({ dbPath, backupDir, keep = 7, now = Date.now() } = {}) {
  if (!dbPath || dbPath === ':memory:') throw new Error('A file database path is needed for backups.');
  const source = path.resolve(dbPath);
  if (!fs.existsSync(source)) throw new Error(`No Hub database found at ${source}.`);
  const dir = path.resolve(backupDir || path.join(path.dirname(source), 'backups'));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const base = `hub-${stampFor(now)}`;
  let target = path.join(dir, `${base}.sqlite`);
  let suffix = 0;
  while (fs.existsSync(target)) {
    suffix += 1;
    target = path.join(dir, `${base}-${suffix}.sqlite`);
  }

  const db = new DatabaseSync(source);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // Best effort on platforms without POSIX permissions.
  }

  const maxKeep = Math.max(1, Math.trunc(Number(keep)) || 7);
  const backups = fs.readdirSync(dir)
    .filter((name) => /^hub-.*\.sqlite$/.test(name))
    .map((name) => ({ name, full: path.join(dir, name) }))
    .sort((a, b) => sortKey(b.name).localeCompare(sortKey(a.name)));
  const removed = [];
  for (const old of backups.slice(maxKeep)) {
    try {
      fs.rmSync(old.full, { force: true });
      removed.push(old.name);
    } catch {
      // Keep going: the newest backup is already safe.
    }
  }
  return { file: target, backupDir: dir, removed, size: fs.statSync(target).size };
}
