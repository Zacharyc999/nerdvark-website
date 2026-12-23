import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SITE_UPDATED, writeAnswerLibrary } from './generate-answers.mjs';

// Only these root files are shipped. Content sources (quick-answers.js, faq.js,
// key-guides.js, guided-flows.js) and scripts are build inputs, not output.
export const SITE_ROOT_FILES = [
  '404.html',
  'app.js',
  'favicon.svg',
  'index.html',
  'model-prices.json',
  'robots.txt',
  'styles.css'
];

export const SITE_SRC_FILES = [
  'src/chat-core.js',
  'src/instant.js',
  'src/lookup.js',
  'src/pricing.js',
  'src/providers.js',
  'src/storage.js'
];

export const SITE_ASSET_DIRECTORY = 'assets';
const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const isHiddenName = (name) => name.startsWith('.');
const assertRegularFile = async (filePath, label) => {
  const stat = await fs.lstat(filePath);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(`${label} must be a regular file, not a folder or symbolic link.`);
  }
};

const copyDirectory = async (sourceDir, targetDir, { skipHidden = true } = {}) => {
  await fs.mkdir(targetDir, { recursive: true });
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (skipHidden && isHiddenName(entry.name)) continue;
    const sourcePath = path.join(sourceDir, entry.name);
    const targetPath = path.join(targetDir, entry.name);
    const stat = await fs.lstat(sourcePath);
    if (stat.isSymbolicLink()) {
      throw new Error(`Assets cannot contain symbolic links: ${path.relative(process.cwd(), sourcePath)}`);
    }
    if (stat.isDirectory()) {
      await copyDirectory(sourcePath, targetPath, { skipHidden });
    } else if (stat.isFile()) {
      await fs.copyFile(sourcePath, targetPath);
    }
  }
};

export async function buildSite({ root = SITE_ROOT, outDir = path.join(root, 'dist') } = {}) {
  const building = path.resolve(outDir);
  if (building === path.resolve(root) || building === path.parse(building).root) {
    throw new Error('Refusing to build the site into the site root or a filesystem root.');
  }
  await fs.rm(building, { recursive: true, force: true });
  await fs.mkdir(building, { recursive: true });

  const files = [];
  for (const name of SITE_ROOT_FILES) {
    const source = path.join(root, name);
    await assertRegularFile(source, name);
    await fs.copyFile(source, path.join(building, name));
    files.push(name);
  }

  await fs.mkdir(path.join(building, 'src'), { recursive: true });
  for (const relative of SITE_SRC_FILES) {
    const source = path.join(root, relative);
    await assertRegularFile(source, relative);
    await fs.copyFile(source, path.join(building, relative));
    files.push(relative);
  }

  const assetsSource = path.join(root, SITE_ASSET_DIRECTORY);
  const assetsStat = await fs.lstat(assetsSource);
  if (assetsStat.isSymbolicLink() || !assetsStat.isDirectory()) {
    throw new Error('assets must be a regular folder.');
  }
  await copyDirectory(assetsSource, path.join(building, SITE_ASSET_DIRECTORY));

  const extraPages = [];
  const safetySource = path.join(root, 'safety.html');
  try {
    const safetyStat = await fs.lstat(safetySource);
    if (safetyStat.isSymbolicLink() || !safetyStat.isFile()) throw new Error('safety.html must be a regular file.');
    await fs.mkdir(path.join(building, 'safety'), { recursive: true });
    await fs.copyFile(safetySource, path.join(building, 'safety', 'index.html'));
    extraPages.push({ path: '/safety/', lastmod: SITE_UPDATED });
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error;
  }

  await writeAnswerLibrary({ root, outDir: building, extraPages });

  const collected = [];
  const collect = async (directory, prefix = '') => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(directory, entry.name);
      const stat = await fs.lstat(full);
      if (stat.isSymbolicLink()) throw new Error(`Build output contains a symbolic link: ${relative}`);
      if (stat.isDirectory()) await collect(full, relative);
      else if (stat.isFile()) collected.push(relative);
    }
  };
  await collect(building);
  collected.sort();
  return { outDir: building, files: collected };
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  const outIndex = process.argv.indexOf('--out');
  const outArg = outIndex >= 0 ? process.argv[outIndex + 1] : '';
  const outDir = outArg || process.env.SITE_DIST_DIR || path.join(SITE_ROOT, 'dist');
  const result = await buildSite({ root: SITE_ROOT, outDir });
  console.log(`Built site into ${path.relative(process.cwd(), result.outDir) || '.'}: ${result.files.length} files`);
  for (const file of result.files) console.log(`  ${file}`);
}
