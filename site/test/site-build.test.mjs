import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite, SITE_ROOT_FILES } from '../scripts/build-site.mjs';
import { buildAnswerLibrary, loadLibraryContent } from '../scripts/generate-answers.mjs';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(SITE_ROOT, '..');
const tempDir = async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-site-build-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
};

test('build-site copies only the allowlisted site files, assets and worker as _worker.js', async (t) => {
  const outDir = path.join(await tempDir(t), 'dist');
  const result = await buildSite({ root: SITE_ROOT, outDir });
  assert.equal(result.outDir, path.resolve(outDir));

  const library = buildAnswerLibrary(await loadLibraryContent(SITE_ROOT));
  const expected = [
    ...SITE_ROOT_FILES,
    '_worker.js',
    'sitemap.xml',
    'answers/index.html',
    ...library.pages.map((page) => `answers/${page.slug}/index.html`),
    ...(await fs.stat(path.join(SITE_ROOT, 'safety.html')).then(() => ['safety/index.html']).catch(() => [])),
    'assets/fonts/bricolage-grotesque-latin.woff2',
    'assets/fonts/instrument-serif-italic-latin.woff2',
    'assets/fonts/jetbrains-mono-latin.woff2',
    'assets/share/nerdvark-share.png'
  ].sort();
  assert.deepEqual(result.files, expected);

  const onDisk = [];
  const walk = async (directory, prefix = '') => {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full, relative);
      else onDisk.push(relative);
    }
  };
  await walk(outDir);
  assert.deepEqual(onDisk.sort(), expected);

  for (const name of expected) {
    assert.equal(name.startsWith('.'), false, `hidden file in site/dist: ${name}`);
    assert.equal(name.includes('/.') || name.includes('\\.'), false, `hidden path in site/dist: ${name}`);
    await fs.access(path.join(outDir, name));
  }
  for (const blocked of ['worker.js', 'freebuff-site.json', 'wrangler.jsonc', 'package.json', 'server.js', '.assetsignore', 'hub', 'connector', '.github']) {
    assert.equal(onDisk.includes(blocked), false, `blocked path in site/dist: ${blocked}`);
  }

  const originalWorker = await fs.readFile(path.join(SITE_ROOT, 'worker.js'));
  const builtWorker = await fs.readFile(path.join(outDir, '_worker.js'));
  assert.deepEqual(builtWorker, originalWorker, 'worker.js must be copied unchanged to site/dist/_worker.js');
  assert.deepEqual(
    await fs.readFile(path.join(outDir, 'index.html')),
    await fs.readFile(path.join(SITE_ROOT, 'index.html')),
    'index.html must be copied unchanged'
  );
  assert.deepEqual(
    await fs.readFile(path.join(outDir, 'assets/share/nerdvark-share.png')),
    await fs.readFile(path.join(SITE_ROOT, 'assets/share/nerdvark-share.png')),
    'share image must be copied unchanged'
  );
});

test('build-site removes stale files from the output folder', async (t) => {
  const outDir = path.join(await tempDir(t), 'dist');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'stale.txt'), 'old');
  await buildSite({ root: SITE_ROOT, outDir });
  await assert.rejects(() => fs.stat(path.join(outDir, 'stale.txt')), /ENOENT/);
});

test('wrangler config and Pages workflow target the Pages project with worker tests before deploy', async () => {
  const config = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'wrangler.jsonc'), 'utf8'));
  assert.equal(config.name, 'nerdvark-site');
  assert.equal(config.pages_build_output_dir, './site/dist');
  assert.equal(Object.hasOwn(config, 'main'), false);
  assert.equal(Object.hasOwn(config, 'assets'), false);

  const workflow = await fs.readFile(path.join(REPO_ROOT, '.github/workflows/site-pages.yml'), 'utf8');
  assert.match(workflow, /branches:\s*\n\s*-\s*main/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /npm run test:worker/);
  assert.match(workflow, /npm run build/);
  assert.match(workflow, /pages deploy site\/dist --project-name=nerdvark-site --branch=main/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID/);
  const workerTestIndex = workflow.indexOf('npm run test:worker');
  const deployIndex = workflow.indexOf('pages deploy site/dist');
  assert.ok(workerTestIndex >= 0 && deployIndex > workerTestIndex, 'worker tests must run before deploy');
  assert.equal(/wrangler deploy/.test(workflow), false, 'Pages workflow must use pages deploy, not wrangler deploy');

  const freebuffManifest = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'freebuff-site.json'), 'utf8'));
  assert.equal(freebuffManifest.entrypoint, 'worker.js');
  assert.equal(freebuffManifest.modules[0].path, 'site/worker.js');
  assert.equal(freebuffManifest.assetsDirectory, 'site/dist');
  const assetsIgnore = await fs.readFile(path.join(REPO_ROOT, '.assetsignore'), 'utf8');
  assert.match(assetsIgnore, /\/site\/dist/);
  assert.match(assetsIgnore, /\/site\/worker\.js/);
});
