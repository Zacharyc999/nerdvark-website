import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { gitBlobSha, parseSiteUpload, decodeUploadBase64, validateSitePath, SITE_LIMITS } from '../src/site-files.js';
import {
  VirtualAuthenticator,
  createTestHub,
  registerUser,
  createDirectSession
} from './helpers.js';

const OWNER_CODE = 'OWNER-CODE-SITE-1234';
const FAKE_GITHUB_TOKEN = `github_pat_${'S'.repeat(30)}`;
const TEST_PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

const sha = (seed) => crypto.createHash('sha1').update(String(seed)).digest('hex');
const response = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' }
});

// Build a minimal zip file for tests. Supports store (0) and deflate (8), wrappers,
// encryption flags, symlinks and deliberately corrupt fields.
function makeZip(entries, { comment = '' } = {}) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? '', 'utf8');
    const method = entry.method === 0 ? 0 : 8;
    const compressed = method === 0 ? data : zlib.deflateRawSync(data);
    const crc = entry.badCrc ? (zlib.crc32(data) ^ 0xFFFFFFFF) >>> 0 : zlib.crc32(data);
    const flags = (entry.flags ?? 0) | (entry.encrypted ? 1 : 0);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.declaredSize ?? data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, compressed);
    const centralRecord = Buffer.alloc(46);
    centralRecord.writeUInt32LE(0x02014B50, 0);
    centralRecord.writeUInt16LE(20, 4);
    centralRecord.writeUInt16LE(20, 6);
    centralRecord.writeUInt16LE(flags, 8);
    centralRecord.writeUInt16LE(method, 10);
    centralRecord.writeUInt32LE(crc, 16);
    centralRecord.writeUInt32LE(compressed.length, 20);
    centralRecord.writeUInt32LE(entry.declaredSize ?? data.length, 24);
    centralRecord.writeUInt16LE(name.length, 28);
    centralRecord.writeUInt16LE(0, 30);
    centralRecord.writeUInt16LE(0, 32);
    centralRecord.writeUInt16LE(0, 34);
    centralRecord.writeUInt32LE(entry.symlink ? (0o120777 << 16) >>> 0 : 0, 38);
    centralRecord.writeUInt32LE(offset, 42);
    central.push(centralRecord, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralBuffer = Buffer.concat(central);
  const commentBuffer = Buffer.from(comment, 'utf8');
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(commentBuffer.length, 20);
  return Buffer.concat([...chunks, centralBuffer, eocd, commentBuffer]);
}

const uploadBody = (filename, buffer) => ({
  filename,
  contentBase64: buffer.toString('base64')
});

class MockGitHub {
  constructor({ head = '1'.repeat(40), files = {} } = {}) {
    this.token = FAKE_GITHUB_TOKEN;
    this.repo = 'Zacharyc999/nerdvark-website';
    this.branch = 'main';
    this.calls = [];
    this.blobs = new Map();
    this.commits = new Map();
    this.trees = new Map();
    this.runs = [];
    this.failNext = null;
    this.head = head;
    const treeEntries = {};
    for (const [filePath, content] of Object.entries(files)) {
      const buffer = Buffer.from(content);
      const blobSha = gitBlobSha(buffer);
      this.blobs.set(blobSha, buffer);
      treeEntries[filePath] = { path: filePath, type: 'blob', sha: blobSha, size: buffer.length };
    }
    this.trees.set('2'.repeat(40), treeEntries);
    this.commits.set(this.head, { tree: '2'.repeat(40), parents: [], message: 'Initial' });
    this.counter = 100;
    this.fetch = this.handle.bind(this);
  }

  nextSha(prefix = 'c') {
    this.counter += 1;
    return sha(`${prefix}-${this.counter}`);
  }

  addTreeFiles(treeSha, changes) {
    const next = { ...this.trees.get(treeSha) };
    for (const [filePath, buffer] of Object.entries(changes)) {
      const blobSha = gitBlobSha(buffer);
      this.blobs.set(blobSha, buffer);
      next[filePath] = { path: filePath, type: 'blob', sha: blobSha, size: buffer.length };
    }
    const nextSha = this.nextSha('tree');
    this.trees.set(nextSha, next);
    return nextSha;
  }

  async handle(url, options = {}) {
    const parsed = new URL(String(url));
    const method = options.method || 'GET';
    const pathname = parsed.pathname;
    const body = options.body ? JSON.parse(String(options.body)) : null;
    const call = { method, path: pathname, query: parsed.search, headers: options.headers, body };
    this.calls.push(call);
    if (this.failNext) {
      const failure = this.failNext;
      this.failNext = null;
      if (failure.throw) throw new Error('network down');
      return response(failure.body || { message: 'failure' }, failure.status || 500);
    }
    if (!options.headers || options.headers.Authorization !== `Bearer ${this.token}`) {
      return response({ message: 'Bad credentials' }, 401);
    }
    if (method === 'GET' && pathname === `/repos/${this.repo}/git/ref/heads/${this.branch}`) {
      return response({ ref: `refs/heads/${this.branch}`, object: { sha: this.head, type: 'commit' } });
    }
    const commitMatch = pathname.match(new RegExp(`^/repos/${this.repo}/git/commits/([0-9a-f]{40})$`));
    if (method === 'GET' && commitMatch) {
      const commit = this.commits.get(commitMatch[1]);
      if (!commit) return response({ message: 'Not Found' }, 404);
      return response({
        sha: commitMatch[1],
        tree: { sha: commit.tree },
        parents: commit.parents.map((parent) => ({ sha: parent })),
        message: commit.message
      });
    }
    const treeMatch = pathname.match(new RegExp(`^/repos/${this.repo}/git/trees/([0-9a-f]{40})$`));
    if (method === 'GET' && treeMatch) {
      const tree = this.trees.get(treeMatch[1]);
      if (!tree) return response({ message: 'Not Found' }, 404);
      return response({ sha: treeMatch[1], tree: Object.values(tree), truncated: false });
    }
    if (method === 'POST' && pathname === `/repos/${this.repo}/git/blobs`) {
      const buffer = Buffer.from(body.content, body.encoding === 'base64' ? 'base64' : 'utf8');
      const blobSha = gitBlobSha(buffer);
      this.blobs.set(blobSha, buffer);
      return response({ sha: blobSha }, 201);
    }
    if (method === 'POST' && pathname === `/repos/${this.repo}/git/trees`) {
      const base = this.trees.get(body.base_tree);
      if (!base) return response({ message: 'Not Found' }, 404);
      const next = { ...base };
      for (const entry of body.tree) {
        const blob = this.blobs.get(entry.sha);
        if (!blob) return response({ message: 'Missing blob' }, 422);
        next[entry.path] = { path: entry.path, type: entry.type, sha: entry.sha, size: blob.length };
      }
      const nextSha = this.nextSha('tree');
      this.trees.set(nextSha, next);
      return response({ sha: nextSha }, 201);
    }
    if (method === 'POST' && pathname === `/repos/${this.repo}/git/commits`) {
      const commitSha = this.nextSha('commit');
      this.commits.set(commitSha, { tree: body.tree, parents: body.parents || [], message: body.message });
      return response({ sha: commitSha }, 201);
    }
    const refMatch = pathname.match(new RegExp(`^/repos/${this.repo}/git/refs/heads/${this.branch}$`));
    if (method === 'PATCH' && refMatch) {
      if (body.force !== false) return response({ message: 'force must be false in tests' }, 422);
      if (this.head !== body.expectedFrom && false) return response({ message: 'conflict' }, 422);
      if (!this.commits.has(body.sha)) return response({ message: 'Not a fast forward' }, 422);
      const commit = this.commits.get(body.sha);
      this.head = body.sha;
      this.runs.push({
        id: 900 + this.runs.length,
        head_sha: body.sha,
        status: 'in_progress',
        conclusion: null,
        created_at: new Date(Date.now() + this.runs.length).toISOString(),
        html_url: `https://github.com/${this.repo}/actions/runs/${900 + this.runs.length}`
      });
      return response({ ref: `refs/heads/${this.branch}`, object: { sha: body.sha, type: 'commit' } });
    }
    const workflowMatch = pathname.match(new RegExp(`^/repos/${this.repo}/actions/workflows/([^/]+)/runs$`));
    if (method === 'GET' && workflowMatch) {
      const wanted = parsed.searchParams.get('head_sha');
      return response({ total_count: this.runs.length, workflow_runs: this.runs.filter((run) => !wanted || run.head_sha === wanted) });
    }
    return response({ message: `Unhandled mock route ${method} ${pathname}` }, 404);
  }

  lastCall(method, pathIncludes) {
    return [...this.calls].reverse().find((call) => call.method === method && call.path.includes(pathIncludes));
  }
}

async function makeOwnerHub({ mockFetch = null, env = {}, configOverrides = {} } = {}) {
  const hub = await createTestHub({
    env: { PUBLIC_DIR: TEST_PUBLIC_DIR, NERDVARK_OWNER_SETUP_CODE: OWNER_CODE, ...env },
    siteFetchImpl: mockFetch || undefined,
    configOverrides
  });
  const auth = new VirtualAuthenticator();
  const owner = await registerUser(hub.app, auth, 'owner', { ownerSetupCode: OWNER_CODE });
  return { ...hub, auth, owner, cookie: owner.cookie };
}

async function confirmOwner(app, auth, cookie) {
  const optionsRes = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/options',
    headers: { cookie },
    payload: { deviceLabel: 'Owner PC', deviceKey: 'owner-site-device-1' }
  });
  assert.equal(optionsRes.statusCode, 200, optionsRes.body);
  const optionsBody = optionsRes.json();
  const assertion = auth.assert(optionsBody.options);
  const verifyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/recheck/verify',
    headers: { cookie },
    payload: { flowId: optionsBody.flowId, response: assertion, deviceLabel: 'Owner PC', deviceKey: 'owner-site-device-1' }
  });
  assert.equal(verifyRes.statusCode, 200, verifyRes.body);
  return verifyRes.json();
}

test('site allowlist accepts root site files and safe assets, and blocks unsafe paths', () => {
  for (const allowed of ['index.html', 'worker.js', 'assets/share/nerdvark-share.png', 'assets/new/folder/app.js', 'robots.txt']) {
    assert.equal(validateSitePath(allowed), allowed);
  }
  const blocked = [
    ['../index.html', /\.\./],
    ['/index.html', /Absolute/i],
    ['assets\\evil.js', /backslash/i],
    ['C:/site/index.html', /drive/i],
    ['.git/config', /Hidden|blocked/i],
    ['assets/.hidden', /Hidden|blocked/i],
    ['.github/workflows/site-pages.yml', /Hidden|blocked/i],
    ['hub/src/app.js', /blocked|Only assets/i],
    ['hub-desktop/electron/main.js', /blocked|Only assets/i],
    ['connector/package.json', /blocked|Only assets/i],
    ['package.json', /blocked|allowlist/i],
    ['package-lock.json', /blocked|allowlist/i],
    ['wrangler.jsonc', /blocked|allowlist/i],
    ['freebuff-site.json', /blocked/i],
    ['server.js', /allowlist/i],
    ['assets/../app.js', /\.\./],
    ['assets//x.png', /empty/i],
    ['assets/folder/', /empty/i]
  ];
  for (const [candidate, pattern] of blocked) {
    assert.throws(() => validateSitePath(candidate), pattern, `expected rejection for ${candidate}`);
  }
});

test('single-file uploads enforce allowlist and 10 MB per-file limit', () => {
  assert.deepEqual(parseSiteUpload({ filename: 'index.html', buffer: Buffer.from('<h1>Hi</h1>') }).files.map((f) => f.path), ['index.html']);
  assert.throws(() => parseSiteUpload({ filename: 'server.js', buffer: Buffer.from('x') }), /allowlist/i);
  const big = Buffer.alloc(SITE_LIMITS.maxFileBytes + 1, 0x61);
  assert.throws(() => parseSiteUpload({ filename: 'app.js', buffer: big }), /10 MB|too_large/i);
  assert.throws(() => decodeUploadBase64('not base64!'), /could not be read/i);
  const overUpload = Buffer.alloc(SITE_LIMITS.maxUploadBytes + 1, 0x61);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: overUpload }), /25 MB/i);
});

test('zip reader handles stored/deflated zips, safe wrapper folders, CRC errors, encryption, symlinks and limits', () => {
  const stored = makeZip([{ name: 'index.html', data: '<h1>New</h1>', method: 0 }]);
  assert.equal(parseSiteUpload({ filename: 'site.zip', buffer: stored }).files[0].content.toString(), '<h1>New</h1>');

  const wrapped = makeZip([
    { name: 'my-site/index.html', data: 'home' },
    { name: 'my-site/assets/logo.svg', data: '<svg/>', method: 0 }
  ]);
  const parsedWrapped = parseSiteUpload({ filename: 'site.zip', buffer: wrapped });
  assert.deepEqual(parsedWrapped.files.map((file) => file.path), ['assets/logo.svg', 'index.html']);
  assert.equal(parsedWrapped.kind, 'zip');

  const onlyAssets = makeZip([{ name: 'assets/a.txt', data: 'a' }]);
  assert.deepEqual(parseSiteUpload({ filename: 'site.zip', buffer: onlyAssets }).files.map((file) => file.path), ['assets/a.txt']);

  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: Buffer.from('not a zip') }), /not valid|damaged/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([]) }), /empty/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: 'index.html', data: 'x', encrypted: true }]) }), /Encrypted/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: 'assets/link', data: '/etc/passwd', symlink: true }]) }), /symbolic links/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: 'index.html', data: 'x', badCrc: true }]) }), /checksum/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: '.github/workflows/x.yml', data: 'x' }]) }), /Hidden|blocked|allowlist/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: 'hub/src/app.js', data: 'x' }]) }), /blocked|allowlist/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: 'index.html', data: 'a' }, { name: 'index.html', data: 'b' }]) }), /same file twice/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: 'index.html', data: 'x', declaredSize: 999999 }]) }), /damaged/i);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip([{ name: 'index.html', data: 'x'.repeat(SITE_LIMITS.maxFileBytes + 1) }]) }), /10 MB/i);
  const manyFiles = Array.from({ length: SITE_LIMITS.maxFiles + 1 }, (_, index) => ({ name: `assets/f${index}.txt`, data: 'x', method: 0 }));
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: makeZip(manyFiles) }), /200 files/i);

  const half = Buffer.alloc(Math.floor(SITE_LIMITS.maxUnpackedBytes / 2) + 1024, 0x61);
  const tooBigTotal = makeZip([
    { name: 'assets/a.bin', data: half, method: 0 },
    { name: 'assets/b.bin', data: half, method: 0 },
    { name: 'assets/c.bin', data: Buffer.from('x'), method: 0 }
  ]);
  assert.throws(() => parseSiteUpload({ filename: 'site.zip', buffer: tooBigTotal }), /25 MB/i);
});

test('site update routes are owner-only and require a fresh passkey re-check', async () => {
  const mock = new MockGitHub({ files: { 'index.html': 'old' } });
  const { app, cookie, auth } = await makeOwnerHub({ mockFetch: mock.fetch, env: { SITE_GITHUB_TOKEN: FAKE_GITHUB_TOKEN } });
  const normal = createDirectSession(app, 'normal-site-user', { role: 'user' });

  const normalPage = await app.inject({ method: 'GET', url: '/admin', headers: { cookie: normal.cookie } });
  assert.equal(normalPage.statusCode, 403);

  const routes = [
    { method: 'GET', url: '/api/admin/site-updates' },
    { method: 'POST', url: '/api/admin/site-updates/preview', payload: uploadBody('index.html', Buffer.from('new')) },
    { method: 'POST', url: '/api/admin/site-updates/commit', payload: { previewId: 'abc12345' } },
    { method: 'POST', url: '/api/admin/site-updates/rollback', payload: { confirm: true } },
    { method: 'GET', url: `/api/admin/site-updates/build?sha=${'a'.repeat(40)}` }
  ];
  for (const request of routes) {
    const anon = await app.inject(request);
    assert.equal(anon.statusCode, 401, `anonymous ${request.method} ${request.url}`);
    const blocked = await app.inject({ ...request, headers: { cookie: normal.cookie } });
    assert.equal(blocked.statusCode, 403, `normal ${request.method} ${request.url}`);
    assert.equal(blocked.json().code, 'owner_only');
  }

  const state = await app.inject({ method: 'GET', url: '/api/admin/site-updates', headers: { cookie } });
  assert.equal(state.statusCode, 200, state.body);
  assert.equal(state.json().tokenSaved, true);
  assert.equal(state.json().repo, 'Zacharyc999/nerdvark-website');
  const callsBeforeRecheck = mock.calls.length;

  const previewPayload = uploadBody('index.html', Buffer.from('<h1>New</h1>'));
  const noRecheckPreview = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: previewPayload
  });
  assert.equal(noRecheckPreview.statusCode, 403);
  assert.equal(noRecheckPreview.json().code, 'recheck_required');
  const noRecheckCommit = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/commit',
    headers: { cookie },
    payload: { previewId: 'abc12345' }
  });
  assert.equal(noRecheckCommit.statusCode, 403);
  assert.equal(noRecheckCommit.json().code, 'recheck_required');
  const noRecheckRollback = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/rollback',
    headers: { cookie },
    payload: { confirm: true }
  });
  assert.equal(noRecheckRollback.statusCode, 403);
  assert.equal(noRecheckRollback.json().code, 'recheck_required');
  assert.equal(mock.calls.length, callsBeforeRecheck, 'no GitHub call should happen before re-check for an upload, commit or rollback');

  await confirmOwner(app, auth, cookie);
  const adminPage = await app.inject({ method: 'GET', url: '/admin', headers: { cookie } });
  assert.equal(adminPage.statusCode, 200);
  assert.match(adminPage.body, /id="site-updates"/);
  assert.match(adminPage.body, /Site Updates|Site updates/);
  assert.match(adminPage.body, /site-file/);
  assert.match(adminPage.body, /Update site/);
  assert.match(adminPage.body, /Roll back last update/);
  assert.doesNotMatch(adminPage.body, /<script(?![^>]*\bsrc=)[^>]*>/i);
  await app.close();
});

test('GitHub mock: preview, commit, build status, log, branch-move refusal and missing token errors', async () => {
  const mock = new MockGitHub({
    files: {
      'index.html': 'old home',
      'assets/share/nerdvark-share.png': 'old image'
    }
  });
  const hub = await makeOwnerHub({ mockFetch: mock.fetch, env: { SITE_GITHUB_TOKEN: FAKE_GITHUB_TOKEN } });
  const { app, cookie } = hub;
  await confirmOwner(app, hub.auth, cookie);

  const zip = makeZip([
    { name: 'site/index.html', data: '<h1>New home</h1>' },
    { name: 'site/assets/share/nerdvark-share.png', data: 'old image', method: 0 },
    { name: 'site/assets/new.svg', data: '<svg/>', method: 0 }
  ]);
  const previewRes = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: uploadBody('site.zip', zip)
  });
  assert.equal(previewRes.statusCode, 200, previewRes.body);
  const preview = previewRes.json();
  assert.equal(preview.previewId.length > 8, true);
  assert.deepEqual(preview.files.map((file) => [file.path, file.change]), [
    ['assets/new.svg', 'added'],
    ['assets/share/nerdvark-share.png', 'unchanged'],
    ['index.html', 'changed']
  ]);
  assert.equal(preview.summary.added, 1);
  assert.equal(preview.summary.changed, 1);
  assert.equal(preview.summary.unchanged, 1);
  assert.equal(mock.lastCall('GET', '/git/trees').query.includes('recursive=1'), true);

  const branchBefore = mock.head;
  const commitRes = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/commit',
    headers: { cookie, 'user-agent': 'OwnerBrowser/1.0' },
    payload: { previewId: preview.previewId, commitMessage: 'New home page' }
  });
  assert.equal(commitRes.statusCode, 200, commitRes.body);
  const committed = commitRes.json();
  assert.equal(committed.ok, true);
  assert.equal(committed.update.kind, 'update');
  assert.equal(committed.update.message, 'New home page');
  assert.equal(committed.update.parentSha, branchBefore);
  assert.equal(committed.update.fileCount, 2);
  assert.notEqual(mock.head, branchBefore);
  assert.equal(committed.update.commitSha, mock.head);
  assert.equal(committed.build.status, 'in_progress');

  const refPatch = mock.lastCall('PATCH', '/git/refs/heads/main');
  assert.ok(refPatch, 'ref update must use PATCH');
  assert.equal(refPatch.body.force, false, 'ref update must never force-push');
  assert.deepEqual(refPatch.body.sha, mock.head);
  const treeCreate = mock.lastCall('POST', '/git/trees');
  assert.deepEqual(treeCreate.body.tree.map((entry) => entry.path), ['assets/new.svg', 'index.html'], 'unchanged files must not be rewritten');
  assert.equal(treeCreate.body.base_tree, '2'.repeat(40));

  const stateRes = await app.inject({ method: 'GET', url: '/api/admin/site-updates', headers: { cookie } });
  assert.equal(stateRes.statusCode, 200, stateRes.body);
  const state = stateRes.json();
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0].commitSha, mock.head);
  assert.equal(state.rollback.available, true);
  assert.equal(state.latestBuild.status, 'in_progress');

  const run = mock.runs[mock.runs.length - 1];
  run.status = 'completed';
  run.conclusion = 'success';
  const buildRes = await app.inject({
    method: 'GET',
    url: `/api/admin/site-updates/build?sha=${mock.head}`,
    headers: { cookie }
  });
  assert.equal(buildRes.statusCode, 200, buildRes.body);
  assert.equal(buildRes.json().status, 'completed');
  assert.equal(buildRes.json().conclusion, 'success');
  assert.match(buildRes.json().message, /deployed/i);
  assert.match(buildRes.json().runUrl, /actions\/runs/);

  run.conclusion = 'failure';
  const failedBuild = await app.inject({
    method: 'GET',
    url: `/api/admin/site-updates/build?sha=${mock.head}`,
    headers: { cookie }
  });
  assert.equal(failedBuild.statusCode, 200);
  assert.equal(failedBuild.json().conclusion, 'failure');
  assert.match(failedBuild.json().message, /Cloudflare|Pages/i);

  // A preview cannot commit if main moved.
  const stalePreviewRes = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: uploadBody('app.js', Buffer.from('new app code'))
  });
  assert.equal(stalePreviewRes.statusCode, 200, stalePreviewRes.body);
  mock.head = sha('moved-by-someone-else');
  const patchCountBefore = mock.calls.filter((call) => call.method === 'PATCH').length;
  const movedRes = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/commit',
    headers: { cookie },
    payload: { previewId: stalePreviewRes.json().previewId }
  });
  assert.equal(movedRes.statusCode, 409);
  assert.equal(movedRes.json().code, 'branch_moved');
  assert.match(movedRes.json().error, /changed since the preview/i);
  assert.equal(mock.calls.filter((call) => call.method === 'PATCH').length, patchCountBefore, 'branch-move refusal must not update the ref');

  // GitHub down gives a plain error and leaves the update log intact.
  mock.head = committed.update.commitSha;
  mock.failNext = { throw: true };
  const downPreview = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: uploadBody('styles.css', Buffer.from('body{}'))
  });
  assert.equal(downPreview.statusCode, 502);
  assert.equal(downPreview.json().code, 'github_unavailable');
  assert.match(downPreview.json().error, /GitHub could not be reached/i);
  assert.match(downPreview.json().error, /Nothing on the site changed/i);

  // Token is not stored or logged anywhere in the database.
  const dbText = JSON.stringify([
    hub.db.prepare('SELECT * FROM admin_actions').all(),
    hub.db.prepare('SELECT * FROM site_updates').all()
  ]);
  assert.equal(dbText.includes(FAKE_GITHUB_TOKEN), false, 'GitHub token must never be stored or logged');
  const actions = hub.db.prepare('SELECT action FROM admin_actions ORDER BY id ASC').all().map((row) => row.action);
  assert.ok(actions.includes('site.update_committed'));
  assert.ok(actions.includes('site.update_commit_failed'));
  await app.close();

  // Missing token blocks preview with a plain message and state still loads.
  const noTokenHub = await makeOwnerHub({ mockFetch: mock.fetch });
  await confirmOwner(noTokenHub.app, noTokenHub.auth, noTokenHub.cookie);
  const noTokenState = await noTokenHub.app.inject({ method: 'GET', url: '/api/admin/site-updates', headers: { cookie: noTokenHub.cookie } });
  assert.equal(noTokenState.statusCode, 200);
  assert.equal(noTokenState.json().tokenSaved, false);
  const noTokenPreview = await noTokenHub.app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie: noTokenHub.cookie },
    payload: uploadBody('index.html', Buffer.from('x'))
  });
  assert.equal(noTokenPreview.statusCode, 503);
  assert.equal(noTokenPreview.json().code, 'site_token_missing');
  assert.match(noTokenPreview.json().error, /GitHub token/i);
  await noTokenHub.app.close();
});

test('rollback creates a new revert commit only while the update is latest and never force-pushes', async () => {
  const mock = new MockGitHub({
    files: {
      'index.html': 'original home',
      'assets/keep.txt': 'keep'
    }
  });
  const hub = await makeOwnerHub({ mockFetch: mock.fetch, env: { SITE_GITHUB_TOKEN: FAKE_GITHUB_TOKEN } });
  const { app, cookie } = hub;
  await confirmOwner(app, hub.auth, cookie);

  const firstPreview = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: uploadBody('index.html', Buffer.from('first update'))
  });
  assert.equal(firstPreview.statusCode, 200, firstPreview.body);
  const firstCommit = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/commit',
    headers: { cookie },
    payload: { previewId: firstPreview.json().previewId, commitMessage: 'First update' }
  });
  assert.equal(firstCommit.statusCode, 200, firstCommit.body);
  const firstSha = firstCommit.json().update.commitSha;
  const originalTreeSha = '2'.repeat(40);

  const confirmMissing = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/rollback',
    headers: { cookie },
    payload: {}
  });
  assert.equal(confirmMissing.statusCode, 400);
  assert.equal(confirmMissing.json().code, 'confirm_required');

  const rollbackRes = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/rollback',
    headers: { cookie },
    payload: { confirm: true, updateId: firstCommit.json().update.id }
  });
  assert.equal(rollbackRes.statusCode, 200, rollbackRes.body);
  const rollback = rollbackRes.json();
  assert.equal(rollback.ok, true);
  assert.equal(rollback.update.kind, 'rollback');
  assert.equal(rollback.update.parentSha, firstSha);
  assert.notEqual(rollback.update.commitSha, firstSha);
  assert.equal(rollback.rolledBack.rolledBackAt > 0, true);
  assert.equal(rollback.rolledBack.rollbackCommitSha, rollback.update.commitSha);
  assert.equal(mock.head, rollback.update.commitSha);
  assert.equal(mock.commits.get(rollback.update.commitSha).tree, originalTreeSha, 'rollback commit must restore the parent tree');
  assert.deepEqual(mock.commits.get(rollback.update.commitSha).parents, [firstSha]);
  const refPatch = mock.lastCall('PATCH', '/git/refs/heads/main');
  assert.equal(refPatch.body.force, false, 'rollback must never force-push');

  const state = await app.inject({ method: 'GET', url: '/api/admin/site-updates', headers: { cookie } });
  assert.equal(state.statusCode, 200, state.body);
  assert.equal(state.json().rollback.available, false);
  assert.equal(state.json().updates[0].kind, 'rollback');
  assert.equal(state.json().updates[1].rolledBackAt > 0, true);
  const actions = hub.db.prepare('SELECT action FROM admin_actions WHERE action = ?').all('site.update_rolled_back');
  assert.equal(actions.length, 1);

  const secondRollback = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/rollback',
    headers: { cookie },
    payload: { confirm: true }
  });
  assert.equal(secondRollback.statusCode, 400);
  assert.equal(secondRollback.json().code, 'nothing_to_rollback');

  // A newer update that is no longer the latest commit cannot be rolled back.
  const secondPreview = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: uploadBody('app.js', Buffer.from('console.log("new")'))
  });
  assert.equal(secondPreview.statusCode, 200, secondPreview.body);
  const secondCommit = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/commit',
    headers: { cookie },
    payload: { previewId: secondPreview.json().previewId, commitMessage: 'Second update' }
  });
  assert.equal(secondCommit.statusCode, 200, secondCommit.body);
  const secondSha = secondCommit.json().update.commitSha;
  const otherCommit = sha('later-main-commit');
  mock.commits.set(otherCommit, { tree: mock.commits.get(secondSha).tree, parents: [secondSha], message: 'Later' });
  mock.head = otherCommit;
  const patchBefore = mock.calls.filter((call) => call.method === 'PATCH').length;
  const tooLate = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/rollback',
    headers: { cookie },
    payload: { confirm: true }
  });
  assert.equal(tooLate.statusCode, 409);
  assert.equal(tooLate.json().code, 'rollback_not_latest');
  assert.match(tooLate.json().error, /not the latest commit/i);
  assert.equal(mock.calls.filter((call) => call.method === 'PATCH').length, patchBefore);
  assert.equal(mock.head, otherCommit);
  await app.close();
});

test('GitHub auth errors and missing workflow runs return plain messages', async () => {
  const mock = new MockGitHub({ files: { 'index.html': 'old' } });
  const hub = await makeOwnerHub({ mockFetch: mock.fetch, env: { SITE_GITHUB_TOKEN: FAKE_GITHUB_TOKEN } });
  const { app, cookie } = hub;
  await confirmOwner(app, hub.auth, cookie);

  mock.failNext = { status: 401, body: { message: 'Bad credentials' } };
  const unauthorized = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: uploadBody('index.html', Buffer.from('new'))
  });
  assert.equal(unauthorized.statusCode, 502);
  assert.equal(unauthorized.json().code, 'github_auth_failed');
  assert.match(unauthorized.json().error, /token/i);

  mock.failNext = { status: 403, body: { message: 'Resource not accessible by personal access token' } };
  const forbidden = await app.inject({
    method: 'POST',
    url: '/api/admin/site-updates/preview',
    headers: { cookie },
    payload: uploadBody('index.html', Buffer.from('new'))
  });
  assert.equal(forbidden.statusCode, 502);
  assert.equal(forbidden.json().code, 'github_forbidden');
  assert.match(forbidden.json().error, /Contents: Read and write/i);

  const waiting = await app.inject({
    method: 'GET',
    url: `/api/admin/site-updates/build?sha=${'a'.repeat(40)}`,
    headers: { cookie }
  });
  assert.equal(waiting.statusCode, 200);
  assert.equal(waiting.json().status, 'waiting');
  assert.match(waiting.json().message, /Waiting/i);
  await app.close();
});
