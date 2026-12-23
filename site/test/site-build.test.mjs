import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite, SITE_ROOT_FILES, SITE_SRC_FILES } from '../scripts/build-site.mjs';
import { buildAnswerLibrary, buildLibraryJson, loadLibraryContent } from '../scripts/generate-answers.mjs';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(SITE_ROOT, '..');
const tempDir = async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-site-build-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
};

const exists = async (target) => fs.access(target).then(() => true).catch(() => false);

const walkFiles = async (directory, prefix = '') => {
  const collected = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) collected.push(...await walkFiles(full, relative));
    else collected.push(relative);
  }
  return collected;
};

test('build-site emits the plain static site: pages, src modules, library.json, sitemap and assets', async (t) => {
  const outDir = path.join(await tempDir(t), 'dist');
  const result = await buildSite({ root: SITE_ROOT, outDir });
  assert.equal(result.outDir, path.resolve(outDir));

  const content = await loadLibraryContent(SITE_ROOT);
  const library = buildAnswerLibrary(content);
  const expected = [
    ...SITE_ROOT_FILES,
    ...SITE_SRC_FILES,
    'library.json',
    'sitemap.xml',
    'answers/index.html',
    ...library.pages.map((page) => `answers/${page.slug}/index.html`),
    'safety/index.html',
    'assets/fonts/bricolage-grotesque-latin.woff2',
    'assets/fonts/instrument-serif-italic-latin.woff2',
    'assets/fonts/jetbrains-mono-latin.woff2',
    'assets/share/nerdvark-share.png'
  ].sort();

  assert.deepEqual(result.files, expected);
  assert.deepEqual((await walkFiles(outDir)).sort(), expected);

  for (const name of expected) {
    assert.equal(name.startsWith('.'), false, `hidden file in site/dist: ${name}`);
    assert.equal(name.includes('/.'), false, `hidden path in site/dist: ${name}`);
    await fs.access(path.join(outDir, name));
  }

  // No server code, no worker, no build inputs, no repo clutter.
  for (const blocked of [
    '_worker.js', 'worker.js', 'server.js', '.assetsignore', 'freebuff-site.json', 'wrangler.jsonc', 'package.json',
    'quick-answers.js', 'faq.js', 'key-guides.js', 'guided-flows.js', 'scripts', 'test', 'hub', 'connector', 'archive',
    '.github', 'site-id.txt', 'migrations'
  ]) {
    assert.equal(result.files.includes(blocked), false, `blocked path in site/dist: ${blocked}`);
    assert.equal(result.files.some((file) => file.startsWith(`${blocked}/`)), false, `blocked folder in site/dist: ${blocked}`);
  }

  // Root files and modules are copied unchanged.
  for (const name of [...SITE_ROOT_FILES, ...SITE_SRC_FILES, 'assets/share/nerdvark-share.png']) {
    assert.deepEqual(await fs.readFile(path.join(outDir, name)), await fs.readFile(path.join(SITE_ROOT, name)), `${name} must be copied unchanged`);
  }
  assert.deepEqual(await fs.readFile(path.join(outDir, 'safety/index.html')), await fs.readFile(path.join(SITE_ROOT, 'safety.html')));

  // library.json is the static free-answer data for the chat.
  const libraryJson = JSON.parse(await fs.readFile(path.join(outDir, 'library.json'), 'utf8'));
  assert.equal(libraryJson.version, 1);
  assert.equal(libraryJson.updated, '2026-12-23');
  assert.equal(libraryJson.entries.length, library.pages.length);
  assert.deepEqual(libraryJson.entries, JSON.parse(JSON.stringify(buildLibraryJson(content).entries)));
  assert.equal(libraryJson.entries.length, 75);
  assert.ok(libraryJson.entries.some((entry) => entry.id === 'ounces-in-a-cup'), 'new static answers are in library.json');
  assert.ok(SITE_SRC_FILES.includes('src/instant.js'), 'instant answer module is shipped');
  for (const entry of libraryJson.entries) {
    assert.ok(entry.id && entry.question && entry.answer, `${entry.id} has id, question and answer`);
    assert.ok(Array.isArray(entry.keywords));
    assert.ok(Array.isArray(entry.related));
    assert.equal(entry.answer.length > 60, true, `${entry.id} has usable answer copy`);
  }
  const gemini = libraryJson.entries.find((entry) => entry.id === 'where-gemini-key');
  assert.ok(gemini.keywords.includes('gemini key'));
  const groq = libraryJson.entries.find((entry) => entry.id === 'provider-groq');
  assert.match(groq.answer, /GroqCloud/);
  assert.ok(groq.keywords.some((keyword) => keyword.toLowerCase() === 'groq key'));
});

test('built site contains no server code, site-owned keys, Hub/Connector links or preview domains', async (t) => {
  const outDir = path.join(await tempDir(t), 'dist');
  const result = await buildSite({ root: SITE_ROOT, outDir });
  const textExtensions = /\.(html|css|js|json|txt|xml)$/;
  const forbidden = [
    'hub.nerdvark.com', '/api/chat', '/api/test-key', '/api/misses', '/api/admin', 'MISSES_DB', 'MISSES_ADMIN_TOKEN',
    'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'EXA_API_KEY', 'FREEBUFF_API_KEY', 'freebuff.site',
    'freebuff-site.json', '_worker.js', 'worker.js', '/src/worker', 'connector/', 'always on', 'Always on'
  ];
  for (const relative of result.files.filter((file) => textExtensions.test(file))) {
    const text = await fs.readFile(path.join(outDir, relative), 'utf8');
    for (const needle of forbidden) {
      assert.equal(text.includes(needle), false, `${relative} must not contain ${needle}`);
    }
  }

  // The built HTML only loads the static module client and local assets.
  const sourceHtml = await fs.readFile(path.join(outDir, 'index.html'), 'utf8');
  assert.match(sourceHtml, /<script type="module" src="\/app\.js"><\/script>/);
  assert.equal(/<script[^>]+src="(?!\/app\.js)/.test(sourceHtml.replace(/<script>\s*\(function \(\) \{[\s\S]*?\}\)\(\);\s*<\/script>/, '')), false, 'no external or legacy script tags');
  const answerHtml = await fs.readFile(path.join(outDir, 'answers/what-is-nerdvark/index.html'), 'utf8');
  assert.match(answerHtml, /<script type="module" src="\/app\.js"><\/script>/);
  assert.equal(/quick-answers\.js|key-guides\.js|guided-flows\.js/.test(answerHtml), false);

  // app.js only fetches its own static data files; AI providers are called from src/providers.js.
  const app = await fs.readFile(path.join(outDir, 'app.js'), 'utf8');
  assert.match(app, /fetch\('\/library\.json'/);
  assert.match(app, /fetch\('\/model-prices\.json'/);
  assert.equal(/\/api\//.test(app), false);
  assert.equal(/XMLHttpRequest|WebSocket|sendBeacon/.test(app), false);
});

test('build-site removes stale files from the output folder', async (t) => {
  const outDir = path.join(await tempDir(t), 'dist');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'stale.txt'), 'old');
  await fs.writeFile(path.join(outDir, '_worker.js'), 'old worker');
  await buildSite({ root: SITE_ROOT, outDir });
  await assert.rejects(() => fs.stat(path.join(outDir, 'stale.txt')), /ENOENT/);
  await assert.rejects(() => fs.stat(path.join(outDir, '_worker.js')), /ENOENT/);
});

test('Pages config, workflow and repo tree are clean static-only after archiving Hub and Connector', async () => {
  const config = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'wrangler.jsonc'), 'utf8'));
  assert.equal(config.name, 'nerdvark-site');
  assert.equal(config.pages_build_output_dir, './site/dist');
  for (const field of ['main', 'assets', 'd1_databases', 'kv_namespaces', 'vars']) {
    assert.equal(Object.hasOwn(config, field), false, `wrangler.jsonc must not define ${field}`);
  }

  const workflow = await fs.readFile(path.join(REPO_ROOT, '.github/workflows/site-pages.yml'), 'utf8');
  assert.match(workflow, /branches:\s*\n\s*-\s*main/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /npm run test:core/);
  assert.match(workflow, /npm run test:site/);
  assert.match(workflow, /npm run build/);
  assert.match(workflow, /pages deploy site\/dist --project-name=nerdvark-site --branch=main/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID/);
  assert.equal(/test:worker|test:ui|test:local|test:work/.test(workflow), false, 'old test jobs are gone');
  assert.equal(/(?<!git)hub\/|connector\//i.test(workflow), false, 'no Hub or Connector jobs in the site workflow');
  assert.equal(/wrangler deploy/.test(workflow), false, 'Pages workflow must use pages deploy, not wrangler deploy');
  const coreIndex = workflow.indexOf('npm run test:core');
  const deployIndex = workflow.indexOf('pages deploy site/dist');
  assert.ok(coreIndex >= 0 && deployIndex > coreIndex, 'tests run before deploy');

  const siteWorkflowDir = path.join(REPO_ROOT, '.github/workflows');
  const workflows = await fs.readdir(siteWorkflowDir);
  assert.deepEqual(workflows, ['site-pages.yml'], 'only the static site workflow remains active');

  for (const removed of [
    'hub', 'connector', 'site/worker.js', 'site/server.js', 'site/migrations', 'site/test/armor.test.mjs', 'site/test/byok-ui.mjs',
    'site/test/local-ui.mjs', 'site/test/misses.test.mjs', 'site/test/pricing.test.mjs', 'site/test/token-savings.test.mjs',
    'site/test/work-ui.mjs', 'freebuff-site.json', '.assetsignore', 'site-id.txt', 'site/sitemap.xml'
  ]) {
    assert.equal(await exists(path.join(REPO_ROOT, removed)), false, `${removed} must be removed from the main tree`);
  }
  for (const archived of ['archive/hub', 'archive/connector', 'archive/workflows', 'archive/README.md']) {
    assert.equal(await exists(path.join(REPO_ROOT, archived)), true, `${archived} must exist`);
  }
  const archiveWorkflows = await fs.readdir(path.join(REPO_ROOT, 'archive/workflows'));
  assert.ok(archiveWorkflows.length >= 4, 'Hub and Connector workflows are archived, not active');
  const archivedHub = await fs.readdir(path.join(REPO_ROOT, 'archive/hub'));
  const archivedConnector = await fs.readdir(path.join(REPO_ROOT, 'archive/connector'));
  assert.ok(archivedHub.length > 0 && archivedConnector.length > 0, 'archived folders keep their history');

  const scripts = await fs.readdir(path.join(REPO_ROOT, 'site/scripts'));
  assert.deepEqual(scripts.sort(), ['build-site.mjs', 'check-providers.mjs', 'generate-answers.mjs', 'preview.mjs']);

  // No secrets or environment files in the repo root.
  const rootEntries = await fs.readdir(REPO_ROOT);
  assert.equal(rootEntries.some((name) => name.startsWith('.env') || name.endsWith('.pem') || name.endsWith('.key')), false);
});

test('README and DEPLOYMENT describe only the new static site', async () => {
  const readme = await fs.readFile(path.join(REPO_ROOT, 'README.md'), 'utf8');
  const deployment = await fs.readFile(path.join(REPO_ROOT, 'DEPLOYMENT.md'), 'utf8');
  for (const text of [readme, deployment]) {
    assert.match(text, /Digs deeper\. Shows its work\./);
    assert.match(text, /site\/dist/);
    assert.match(text, /Cloudflare Pages/);
    assert.equal(/hub\.nerdvark\.com|MISSES_DB|MISSES_ADMIN_TOKEN|test:worker/i.test(text), false, 'old Hub/Worker docs must be gone');
    assert.equal(/(Connector|Connector app)/.test(text), false, 'Connector must not be described as part of the site');
  }
  assert.match(readme, /npm run build/);
  assert.match(readme, /npm test/);
  assert.match(readme, /npm start/);
  assert.match(readme, /localStorage/);
  assert.match(readme, /library\.json/);
  assert.match(readme, /fallback order/);
});
