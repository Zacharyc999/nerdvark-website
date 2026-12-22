import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { parseBackupOutput, runBackup } from '../src/backup.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const hubDir = path.resolve(testDir, '..', '..', 'server');

const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nerdvark-hub-desktop-backup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('parseBackupOutput reads the Hub backup CLI message', () => {
  assert.deepEqual(
    parseBackupOutput('noise\nBackup saved: C:\\Users\\Zach\\AppData\\Roaming\\Nerdvark Hub\\backups\\hub-20261222T130000Z.sqlite (8192 bytes)\nRemoved 1 old backup(s).\n'),
    { file: 'C:\\Users\\Zach\\AppData\\Roaming\\Nerdvark Hub\\backups\\hub-20261222T130000Z.sqlite', size: 8192 }
  );
  assert.equal(parseBackupOutput('nothing here'), null);
  assert.equal(parseBackupOutput(''), null);
});

test('runBackup uses the existing Hub backup CLI and keeps the newest 7 copies', async (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'data', 'hub.sqlite');
  const backupDir = path.join(dir, 'backups');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL);');
  db.prepare('INSERT INTO notes (body) VALUES (?)').run('backup check');
  db.close();

  const run = async () => {
    const result = await runBackup({
      nodeExe: process.execPath,
      hubDir,
      dbPath,
      backupDir,
      keep: 7
    });
    assert.equal(fs.existsSync(result.file), true);
    assert.ok(result.size > 0);
    assert.equal(path.dirname(result.file), backupDir);
    assert.match(path.basename(result.file), /^hub-\d{8}T\d{6}Z(?:-\d+)?\.sqlite$/);
    return result.file;
  };

  // Seven older backups from 2020 must be pruned as newer backups arrive.
  fs.mkdirSync(backupDir, { recursive: true });
  const old = [];
  for (let index = 1; index <= 7; index += 1) {
    const file = path.join(backupDir, `hub-2020010${index}T000000Z.sqlite`);
    fs.writeFileSync(file, 'old backup placeholder');
    old.push(file);
  }

  const created = [await run(), await run(), await run(), await run()];
  const files = fs.readdirSync(backupDir).filter((name) => name.endsWith('.sqlite'));
  assert.equal(files.length, 7);
  // 7 old + 4 new = 11; the newest 7 are the 4 new files plus the 3 newest old files.
  for (const file of old.slice(0, 4)) assert.equal(fs.existsSync(file), false, `old backup should be pruned: ${path.basename(file)}`);
  for (const file of old.slice(4)) assert.equal(fs.existsSync(file), true, `newer old backup should be kept: ${path.basename(file)}`);
  for (const file of created) assert.equal(fs.existsSync(file), true, `new backup should be kept: ${path.basename(file)}`);

  const copied = new DatabaseSync(created.at(-1));
  assert.equal(copied.prepare('SELECT body FROM notes').get().body, 'backup check');
  copied.close();
});

test('runBackup reports a clear error for a missing database', async (t) => {
  const dir = tempDir(t);
  await assert.rejects(
    () => runBackup({
      nodeExe: process.execPath,
      hubDir,
      dbPath: path.join(dir, 'missing.sqlite'),
      backupDir: path.join(dir, 'backups'),
      keep: 7
    }),
    /No Hub database found/
  );
});
