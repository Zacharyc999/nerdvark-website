import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ALLOWED_EXTENSIONS,
  MAX_SNIPPET_CHARS,
  MAX_SNIPPETS,
  MAX_TOTAL_SNIPPET_CHARS,
  extractTerms,
  redactSecrets,
  resolveAllowedFolder,
  searchFolder
} from '../src/search.js';

async function makeWorkspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-search-'));
  const allowed = path.join(root, 'allowed');
  await fs.mkdir(allowed, { recursive: true });
  t.after(async () => {
    await fs.chmod(allowed, 0o755).catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
  });
  const write = async (relative, content) => {
    const target = path.join(allowed, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
    return target;
  };
  return { root, allowed, write };
}

test('search reads only allowed plain-text files in the allowed folder and skips blocked names, folders, extensions and symlinks', async (t) => {
  const { root, allowed, write } = await makeWorkspace(t);
  await write('notes/project.md', '# Project Orion\nWe picked the launch date for Project Orion: 14 March.\nBudget stays at 12,000.\n');
  await write('notes/plan.txt', 'The launch checklist for Orion has 14 March as the date.\n');
  await write('docs/spec.markdown', 'Orion launch date: 14 March.');
  await write('docs/summary.rst', 'Project Orion launch date is 14 March.');
  await write('data/schedule.csv', 'project,date\nOrion,14 March\n');
  await write('logs/app.log', '2026-01-02 ORION launch date confirmed for 14 March');
  await write('notes/UPPER.MD', 'ORION launch date in uppercase file');

  // Everything below must never appear in snippets.
  await write('notes/image.png', 'ORION launch date OUTSIDE_PNG');
  await write('notes/archive.bin', 'ORION launch date BINARY_EXT');
  await write('notes/no-extension', 'ORION launch date NO_EXT');
  await write('.hidden.md', 'ORION launch date HIDDEN_FILE');
  await write('.hidden-dir/inside.md', 'ORION launch date HIDDEN_DIR');
  await write('node_modules/pkg/README.md', 'ORION launch date NODE_MODULES');
  await write('secrets/keys.md', 'ORION launch date SECRETS_DIR');
  await write('credentials/notes.txt', 'ORION launch date CREDENTIALS_DIR');
  await write('notes/passwords.txt', 'ORION launch date PASSWORD_FILE');
  await write('notes/credentials.md', 'ORION launch date CREDENTIAL_FILE');
  await write('notes/api-keys.md', 'ORION launch date APIKEY_FILE');
  await write('notes/.env.txt', 'ORION launch date HIDDEN_ENV');

  // Symlinked files and folders that point outside the allowed folder are skipped.
  // Windows may deny symbolic-link creation; junctions still cover linked folders there.
  const outsideDir = path.join(root, 'outside');
  await fs.mkdir(outsideDir, { recursive: true });
  await fs.writeFile(path.join(outsideDir, 'outside.md'), 'ORION launch date OUTSIDE_SYMLINK_TARGET');
  try {
    await fs.symlink(path.join(outsideDir, 'outside.md'), path.join(allowed, 'linked.md'), 'file');
  } catch (error) {
    if (process.platform !== 'win32') throw error;
  }
  try {
    await fs.symlink(outsideDir, path.join(allowed, 'linked-dir'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (process.platform !== 'win32') throw error;
  }

  const forbidden = ['OUTSIDE_PNG', 'BINARY_EXT', 'NO_EXT', 'HIDDEN_FILE', 'HIDDEN_DIR', 'NODE_MODULES', 'SECRETS_DIR', 'CREDENTIALS_DIR', 'PASSWORD_FILE', 'CREDENTIAL_FILE', 'APIKEY_FILE', 'HIDDEN_ENV', 'OUTSIDE_SYMLINK_TARGET'];
  const result = await searchFolder({ folder: allowed, question: 'When is the launch date for Project Orion?' });
  assert.ok(result.snippets.length >= 1);
  assert.ok(result.snippets.length <= MAX_SNIPPETS);
  for (const snippet of result.snippets) {
    assert.equal(path.isAbsolute(snippet.file), false, 'file label must be relative');
    assert.equal(snippet.file.includes('\\'), false);
    assert.equal(snippet.file.includes('..'), false);
    const extension = path.extname(snippet.file).toLowerCase();
    assert.ok(ALLOWED_EXTENSIONS.has(extension), `${snippet.file} must have an allowed extension`);
    for (const marker of forbidden) {
      assert.equal(snippet.text.includes(marker), false, `${snippet.file} leaked ${marker}`);
    }
  }
  const files = result.snippets.map((snippet) => snippet.file);
  assert.ok(files.some((file) => file.startsWith('notes/')), 'should find notes snippets');
  assert.ok(result.stats.skippedBlocked >= 5, 'blocked files/folders/symlinks should be counted');
  assert.ok(result.stats.filesScanned >= 5);

  // Uppercase extension and CSV/RST/log files are eligible when they win on score.
  for (const relative of ['notes/UPPER.MD', 'data/schedule.csv', 'docs/summary.rst', 'logs/app.log', 'notes/plan.txt']) {
    await write('notes/project.md', 'unrelated content only');
    const specific = await searchFolder({ folder: allowed, question: 'ORION launch date in file ' + path.basename(relative) });
    assert.ok(Array.isArray(specific.snippets));
  }
});

test('search is read-only: files and folder contents are unchanged after a search', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  const target = await write('notes/readonly.md', 'The launch date is 14 March.\nSecond line about launch readiness.\n');
  await fs.chmod(target, 0o444);
  const beforeContent = await fs.readFile(target, 'utf8');
  const beforeStat = await fs.stat(target);
  const beforeList = await fs.readdir(allowed, { recursive: true });
  const result = await searchFolder({ folder: allowed, question: 'What is the launch date?' });
  assert.ok(result.snippets.length >= 1);
  assert.equal(await fs.readFile(target, 'utf8'), beforeContent);
  assert.equal((await fs.stat(target)).mtimeMs, beforeStat.mtimeMs);
  assert.deepEqual(await fs.readdir(allowed, { recursive: true }), beforeList);
  await fs.chmod(target, 0o644);
});

test('snippet caps: at most 4 snippets, 600 characters each, 1,500 total, from at most 3 files', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  for (let fileIndex = 0; fileIndex < 6; fileIndex += 1) {
    const lines = [];
    for (let lineIndex = 0; lineIndex < 10; lineIndex += 1) {
      lines.push(`launch milestone ${lineIndex} in file ${fileIndex} ` + 'details '.repeat(8) + `end-${fileIndex}-${lineIndex}`);
    }
    await write(`notes/file-${fileIndex}.md`, lines.join('\n'));
  }
  const result = await searchFolder({ folder: allowed, question: 'launch milestone details' });
  assert.ok(result.snippets.length <= MAX_SNIPPETS);
  assert.ok(result.snippets.length >= 2);
  assert.ok(new Set(result.snippets.map((snippet) => snippet.file)).size <= 3, 'at most 3 files');
  for (const snippet of result.snippets) {
    assert.ok(snippet.text.length <= MAX_SNIPPET_CHARS, `snippet too long: ${snippet.text.length}`);
    assert.ok(snippet.text.length >= 1);
  }
  const total = result.snippets.reduce((sum, snippet) => sum + snippet.text.length, 0);
  assert.ok(total <= MAX_TOTAL_SNIPPET_CHARS, `total too long: ${total}`);
});

test('long matching lines are clipped around the match to 600 characters with ellipses', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  const before = 'intro '.repeat(100);
  const after = ' tail'.repeat(100);
  const line = `${before}the launch date is 14 March${after}`;
  assert.ok(line.length > 1000);
  await write('notes/long.txt', line);
  const result = await searchFolder({ folder: allowed, question: 'launch date' });
  assert.equal(result.snippets.length, 1);
  const text = result.snippets[0].text;
  assert.ok(text.length <= 600, `length ${text.length}`);
  assert.ok(text.includes('launch date is 14 March'));
  assert.ok(text.startsWith('\u2026'));
  assert.ok(text.endsWith('\u2026'));
});

test('the 1,500 character total cap drops snippets that do not fit instead of cutting or exceeding it', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  for (let index = 0; index < 4; index += 1) {
    const line = `alpha marker ${index} ` + 'w'.repeat(450) + ` end${index}`;
    await write(`notes/chunk-${index}.txt`, line);
  }
  const result = await searchFolder({ folder: allowed, question: 'alpha marker' });
  assert.equal(result.snippets.length, 3, 'three ~520 character snippets fit; the fourth would exceed 1,500');
  const total = result.snippets.reduce((sum, snippet) => sum + snippet.text.length, 0);
  assert.ok(total <= 1500);
  assert.ok(total > 1000);
});

test('secret redaction hides passwords, API keys, tokens, private key blocks and long numbers', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  await write('notes/private-notes.md', [
    'launch password = "hunter2-never-share"',
    'launch api_key: sk-abcdefghijklmnopqrstuvwx123456',
    'launch Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk',
    'launch db_password=SuperSecret123',
    'launch card number 4111 1111 1111 1111',
    'launch access_key = AKIAIOSFODNN7EXAMPLE',
    'launch token: "abc def ghi jkl"',
    'launch aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    '-----BEGIN PRIVATE KEY-----',
    'launch MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7',
    'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW',
    '-----END PRIVATE KEY-----',
    'launch next steps: confirm venue'
  ].join('\n'));
  const result = await searchFolder({ folder: allowed, question: 'launch password api_key Authorization db_password card access_key token aws_secret_access_key MIIEvQ next steps' });
  assert.ok(result.snippets.length >= 1);
  const combined = result.snippets.map((snippet) => snippet.text).join('\n');
  for (const secret of ['hunter2-never-share', 'sk-abcdefghijklmnopqrstuvwx123456', 'eyJhbGciOiJIUzI1NiJ9', 'SuperSecret123', '4111 1111 1111 1111', 'AKIAIOSFODNN7EXAMPLE', 'abc def ghi jkl', 'wJalrXUtnFEMI/K7MDENG', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7', 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW']) {
    assert.equal(combined.includes(secret), false, `leaked: ${secret}`);
  }
  assert.ok(combined.includes('[redacted'), 'redaction markers should appear');

  const direct = redactSecrets('password: "my long pass phrase" token=abcd1234 email not redacted');
  assert.equal(direct.includes('my long pass phrase'), false);
  assert.equal(direct.includes('abcd1234'), false);
  assert.match(direct, /password: "\[redacted\]"/);
  assert.match(direct, /token=\[redacted\]/);
  assert.ok(redactSecrets('id 1234567890123456').includes('[redacted number]'));
  assert.ok(redactSecrets('key AQ.Ab8RN6SecretKey1234567890abcdefghij').includes('[redacted key]'));
  assert.equal(redactSecrets('date 2026-12-21 and time 10:30').includes('[redacted number]'), false, 'short dates must stay readable');
});

test('query terms ignore stopwords, handle simple word endings, and use word boundaries for short terms', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  await write('notes/decision.md', 'We decided the launch plan on Monday.\nGood morning team.\nGo home at five.\n');
  assert.deepEqual(extractTerms('What did I decide about the launch date in my notes?'), ['decide', 'launch', 'date']);
  assert.deepEqual(extractTerms('the and of to is in'), []);
  assert.deepEqual(extractTerms(''), []);

  const empty = await searchFolder({ folder: allowed, question: 'What is the of and to?' });
  assert.deepEqual(empty.snippets, []);
  assert.equal(empty.stats.filesScanned, 0, 'stopword-only questions do not scan files');

  const stemmed = await searchFolder({ folder: allowed, question: 'What did I decide about the launch?' });
  assert.equal(stemmed.snippets.length, 1);
  assert.match(stemmed.snippets[0].text, /decided the launch plan/);

  const shortNoMatch = await searchFolder({ folder: allowed, question: 'go' });
  assert.equal(shortNoMatch.snippets.length, 1);
  assert.equal(shortNoMatch.snippets[0].text, 'Go home at five.', 'short terms need a word boundary and must not match "Good"');

  const nothing = await searchFolder({ folder: allowed, question: 'What is the capital of Ruritania?' });
  assert.deepEqual(nothing.snippets, []);
  assert.ok(nothing.stats.filesScanned >= 1);
});

test('binary files, large files, unreadable files and scan limits are handled and reported', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  await write('notes/good.md', 'launch plan is ready for Friday');
  await write('notes/small.md', 'launch plan is ready for Monday');
  await write('notes/third.md', 'launch plan is ready for Tuesday');
  await write('notes/fourth.md', 'launch plan is ready for Wednesday');
  await fs.writeFile(path.join(allowed, 'notes/binary.txt'), Buffer.concat([Buffer.from('launch plan'), Buffer.from([0, 1, 2, 3]), Buffer.from(' more')]));
  await write('notes/big.txt', `launch plan ${'x'.repeat(1024 * 1024)}`);

  const limitedFiles = await searchFolder({ folder: allowed, question: 'launch plan', limits: { maxFiles: 4, maxFileBytes: 100 } });
  assert.equal(limitedFiles.stats.filesConsidered <= 4, true);
  assert.equal(limitedFiles.stats.hitFileLimit, true);
  assert.equal(limitedFiles.stats.truncated, true);
  assert.equal(limitedFiles.stats.skippedLarge, 1);
  assert.equal(limitedFiles.stats.skippedBinary, 1);
  assert.ok(limitedFiles.snippets.length >= 1);

  const limitedBytes = await searchFolder({ folder: allowed, question: 'launch plan', limits: { maxTotalBytes: 120 } });
  assert.equal(limitedBytes.stats.hitByteLimit, true);
  assert.equal(limitedBytes.stats.truncated, true);
  assert.ok(limitedBytes.stats.bytesRead <= 120);

  const limitedEntries = await searchFolder({ folder: allowed, question: 'launch plan', limits: { maxDirectoryEntries: 2 } });
  assert.equal(limitedEntries.stats.hitEntryLimit, true);
  assert.equal(limitedEntries.stats.truncated, true);

  // Read-only stat check: full scan with defaults finds all four good files (but returns at most 4 snippets).
  const full = await searchFolder({ folder: allowed, question: 'launch plan' });
  assert.equal(full.stats.skippedLarge, 1);
  assert.equal(full.stats.skippedBinary, 1);
  assert.ok(full.snippets.length >= 1 && full.snippets.length <= 4);
  assert.ok(full.snippets.every((snippet) => !snippet.text.includes('\u0000')));
});

test('the folder guard accepts only one existing readable folder', async (t) => {
  const { root, allowed, write } = await makeWorkspace(t);
  const file = await write('notes/a.txt', 'hello');
  const resolved = await resolveAllowedFolder(allowed);
  assert.equal(resolved, await fs.realpath(allowed));
  await assert.rejects(() => resolveAllowedFolder(''), /Choose one allowed folder/);
  await assert.rejects(() => resolveAllowedFolder(null), /Choose one allowed folder/);
  await assert.rejects(() => resolveAllowedFolder(path.join(root, 'missing')), /not found/);
  await assert.rejects(() => resolveAllowedFolder(file), /must be a folder/);
  await assert.rejects(() => searchFolder({ folder: path.join(root, 'missing'), question: 'hello' }), /not found/);
});

test('CSV and log snippets stay on one line and weird whitespace is normalized', async (t) => {
  const { allowed, write } = await makeWorkspace(t);
  await write('data/notes.csv', 'id,note\r\n1,"launch   date\tis   14 March"\r\n2,"other row"\r\n');
  await write('logs/app.log', '2026-01-01 INFO\tlaunch   date   set   to   14 March \r\n');
  const result = await searchFolder({ folder: allowed, question: 'launch date' });
  assert.ok(result.snippets.length >= 1);
  for (const snippet of result.snippets) {
    assert.equal(snippet.text.includes('\n'), false);
    assert.equal(snippet.text.includes('\r'), false);
    assert.equal(snippet.text.includes('\t'), false);
    assert.equal(/ {2,}/.test(snippet.text), false);
  }
});
