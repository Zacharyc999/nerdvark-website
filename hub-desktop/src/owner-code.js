import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { generateOwnerSetupCode, isOwnerSetupCodeFormat } from './owner-format.js';

// Kept separate from owner-format.js: the Electron main process must not load
// node:sqlite (it may be unavailable there). Tests and Node scripts use this file.
export { generateOwnerSetupCode, isOwnerSetupCodeFormat };

// Reads the Hub database read-only. Returns true once an owner account exists
// or the one-time setup code has already been consumed.
export function checkOwnerExists(dbPath) {
  if (!dbPath || !fs.existsSync(dbPath)) return false;
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 2000;');
    const owner = db.prepare("SELECT 1 AS found FROM users WHERE role = 'owner' LIMIT 1").get();
    if (owner) return true;
    const consumed = db.prepare('SELECT 1 AS found FROM owner_setup_consumed LIMIT 1').get();
    return Boolean(consumed);
  } catch {
    return false;
  } finally {
    try {
      if (db) db.close();
    } catch {
      // Ignore close errors.
    }
  }
}
