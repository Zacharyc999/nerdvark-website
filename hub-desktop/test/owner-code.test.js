import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { checkOwnerExists, generateOwnerSetupCode, isOwnerSetupCodeFormat } from '../src/owner-code.js';

const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nerdvark-hub-owner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const createSchemaDb = (file) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'user',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE owner_setup_consumed (
      code_hash TEXT PRIMARY KEY,
      consumed_at INTEGER NOT NULL,
      user_id TEXT NOT NULL
    );
  `);
  return db;
};

test('generateOwnerSetupCode returns a 48-character hex code with full entropy', () => {
  const codes = new Set();
  for (let index = 0; index < 50; index += 1) {
    const code = generateOwnerSetupCode();
    assert.match(code, /^[0-9a-f]{48}$/);
    assert.equal(isOwnerSetupCodeFormat(code), true);
    codes.add(code);
  }
  assert.equal(codes.size, 50);
  assert.equal(isOwnerSetupCodeFormat('A'.repeat(48)), false);
  assert.equal(isOwnerSetupCodeFormat('a'.repeat(47)), false);
  assert.equal(isOwnerSetupCodeFormat('a'.repeat(49)), false);
  assert.equal(isOwnerSetupCodeFormat(''), false);
  assert.equal(isOwnerSetupCodeFormat(null), false);
});

test('checkOwnerExists is false for a missing database or a database without an owner', (t) => {
  const dir = tempDir(t);
  assert.equal(checkOwnerExists(path.join(dir, 'missing.sqlite')), false);
  assert.equal(checkOwnerExists(''), false);

  const dbPath = path.join(dir, 'data', 'hub.sqlite');
  const db = createSchemaDb(dbPath);
  assert.equal(checkOwnerExists(dbPath), false);

  db.prepare('INSERT INTO users (id, username, role, created_at) VALUES (?, ?, ?, ?)').run('u1', 'alice', 'user', Date.now());
  db.close();
  assert.equal(checkOwnerExists(dbPath), false);
});

test('checkOwnerExists is true when an owner user exists', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'hub.sqlite');
  const db = createSchemaDb(dbPath);
  db.prepare('INSERT INTO users (id, username, role, created_at) VALUES (?, ?, ?, ?)').run('u1', 'owner', 'owner', Date.now());
  db.close();
  assert.equal(checkOwnerExists(dbPath), true);
});

test('checkOwnerExists is true after the owner setup code was consumed', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'hub.sqlite');
  const db = createSchemaDb(dbPath);
  db.prepare('INSERT INTO owner_setup_consumed (code_hash, consumed_at, user_id) VALUES (?, ?, ?)').run('hash', Date.now(), 'u1');
  db.close();
  assert.equal(checkOwnerExists(dbPath), true);
});

test('checkOwnerExists tolerates a corrupt or non-database file', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'hub.sqlite');
  fs.writeFileSync(dbPath, 'this is not a sqlite database');
  assert.equal(checkOwnerExists(dbPath), false);
});
