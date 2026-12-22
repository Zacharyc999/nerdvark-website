#!/usr/bin/env node
import path from 'node:path';
import { backupDatabase } from './backup.js';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const dbPath = flag('db', process.env.DB_PATH || path.join('data', 'hub.sqlite'));
const backupDir = flag('out', process.env.BACKUP_DIR || '');
const keep = Number(flag('keep', process.env.BACKUP_KEEP || '7'));

try {
  const result = backupDatabase({ dbPath, backupDir: backupDir || undefined, keep });
  console.log(`Backup saved: ${result.file} (${result.size} bytes)`);
  if (result.removed.length) console.log(`Removed ${result.removed.length} old backup(s) (keeping ${Math.max(1, Math.trunc(keep) || 7)}).`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
