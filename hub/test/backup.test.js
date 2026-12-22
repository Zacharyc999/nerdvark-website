import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { backupDatabase } from '../src/backup.js';

const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nerdvark-backup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('backupDatabase makes a readable SQLite copy and keeps only the newest copies', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'data', 'hub.sqlite');
  const db = openDb(dbPath);
  db.prepare('INSERT INTO users (id, username, created_at) VALUES (?, ?, ?)').run('u1', 'alice', 1700000000000);
  db.close();

  const t0 = Date.UTC(2026, 11, 22, 13, 0, 0);
  const first = backupDatabase({ dbPath, keep: 2, now: t0 });
  assert.equal(fs.existsSync(first.file), true);
  assert.match(path.basename(first.file), /^hub-20261222T130000Z\.sqlite$/);
  assert.ok(first.size > 0);
  if (process.platform !== 'win32') assert.equal(fs.statSync(first.file).mode & 0o777, 0o600);
  const copied = new DatabaseSync(first.file);
  assert.equal(copied.prepare('SELECT username FROM users WHERE id = ?').get('u1').username, 'alice');
  copied.close();

  // Live writes after the backup are not in the old copy; the next backup has them.
  const live = new DatabaseSync(dbPath);
  live.prepare('INSERT INTO users (id, username, created_at) VALUES (?, ?, ?)').run('u2', 'bob', 1700000001000);
  live.close();
  const second = backupDatabase({ dbPath, keep: 2, now: t0 + 1000 });
  assert.equal(fs.existsSync(second.file), true);
  const copy2 = new DatabaseSync(second.file);
  assert.equal(copy2.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
  copy2.close();

  // A third backup with keep=2 removes the oldest file.
  const third = backupDatabase({ dbPath, keep: 2, now: t0 + 2000 });
  assert.deepEqual(third.removed, [path.basename(first.file)]);
  const names = fs.readdirSync(path.join(dir, 'data', 'backups')).sort();
  assert.deepEqual(names, [path.basename(second.file), path.basename(third.file)].sort());

  // Two backups made in the same second get unique names instead of overwriting.
  const fourth = backupDatabase({ dbPath, keep: 5, now: t0 + 2000 });
  assert.notEqual(fourth.file, third.file);
  assert.match(path.basename(fourth.file), /^hub-20261222T130002Z-1\.sqlite$/);
  assert.equal(fourth.removed.length, 0);

  // Custom backup directory works.
  const customDir = path.join(dir, 'elsewhere');
  const fifth = backupDatabase({ dbPath, backupDir: customDir, keep: 1, now: t0 + 5000 });
  assert.equal(path.dirname(fifth.file), customDir);
  assert.equal(fs.existsSync(fifth.file), true);
});

test('backupDatabase rejects memory databases and missing files', (t) => {
  const dir = tempDir(t);
  assert.throws(() => backupDatabase({ dbPath: ':memory:' }), /file database path/);
  assert.throws(() => backupDatabase({ dbPath: path.join(dir, 'missing.sqlite') }), /No Hub database found/);
  const dbPath = path.join(dir, 'hub.sqlite');
  const db = openDb(dbPath);
  db.close();
  const result = backupDatabase({ dbPath, now: Date.UTC(2026, 0, 2, 3, 4, 5) });
  assert.match(path.basename(result.file), /^hub-20260102T030405Z\.sqlite$/);
  assert.deepEqual(result.removed, []);
});
