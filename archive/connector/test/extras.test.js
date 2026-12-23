import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { testAiKey } from '../src/key-test.js';
import { checkForUpdates, isAllowedReleaseUrl, isNewerVersion, pickAsset, RELEASES_PAGE, UPDATE_REPO } from '../src/updates.js';
import { createSampleFolder, SAMPLE_FILES } from '../src/sample-folder.js';

const OPENAI_KEY = `${'sk'}-${'proj'}-ExtrasTestOpenAIKey1234567890abcdef`;
const SERPER_KEY = 'ab'.repeat(20);
const EXA_KEY = 'exa-extras-test-key-1234567890';

const jsonResponse = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

test('key test calls each provider safely and never returns the key', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url, options });
    if (url.includes('api.openai.com')) return jsonResponse({ id: 'gpt-6.1-terra' });
    if (url.includes('api.groq.com')) return jsonResponse({ error: 'bad key' }, 401);
    if (url.includes('google.serper.dev')) return jsonResponse({ organic: [] });
    if (url.includes('api.exa.ai')) throw new TypeError('fetch failed');
    if (url.includes('api.anthropic.com')) return jsonResponse({}, 404);
    return jsonResponse({});
  };

  const ok = await testAiKey('openai', OPENAI_KEY, 'gpt-6.2-sol', { fetchImpl });
  assert.equal(ok.ok, true);
  assert.match(ok.message, /OpenAI key works and can use gpt-6.2-sol/);
  assert.equal(seen[0].url, 'https://api.openai.com/v1/models/gpt-6.2-sol');
  assert.equal(seen[0].options.headers.Authorization, `Bearer ${OPENAI_KEY}`);
  assert.equal(JSON.stringify(ok).includes(OPENAI_KEY), false);

  const defaultOpenAi = await testAiKey('openai', OPENAI_KEY, '', { fetchImpl });
  assert.equal(defaultOpenAi.ok, true);
  assert.equal(seen[1].url, 'https://api.openai.com/v1/models/gpt-6.1-terra');

  const groq = await testAiKey('groq', 'gsk_testgroqkey1234567890abcdefghijkl', '', { fetchImpl });
  assert.equal(groq.ok, false);
  assert.match(groq.message, /rejected this key/);
  assert.equal(groq.message.includes('gsk_testgroq'), false);

  const serper = await testAiKey('serper', SERPER_KEY, '', { fetchImpl });
  assert.equal(serper.ok, true);
  assert.match(serper.message, /One test search was used/);
  assert.equal(seen.at(-1).options.headers['X-API-KEY'], SERPER_KEY);
  assert.equal(JSON.stringify(serper).includes(SERPER_KEY), false);

  const unreachable = await testAiKey('exa', EXA_KEY, '', { fetchImpl });
  assert.equal(unreachable.ok, false);
  assert.match(unreachable.message, /Could not reach Exa/);

  const missingModel = await testAiKey('anthropic', 'sk-ant-api03-TestAnthropicKey1234567890abcdefghij', '', { fetchImpl });
  assert.equal(missingModel.ok, false);
  assert.match(missingModel.message, /did not find that model/);

  const badKey = await testAiKey('openai', 'bad', '', { fetchImpl });
  assert.equal(badKey.ok, false);
  assert.match(badKey.message, /does not look valid/);
  const badProvider = await testAiKey('freebuff', 'some-key', '', { fetchImpl });
  assert.equal(badProvider.ok, false);
});

test('update checks read the latest GitHub release and pick the right asset', async () => {
  assert.equal(isAllowedReleaseUrl(`https://github.com/${UPDATE_REPO}/releases/tag/v0.2.0`), true);
  assert.equal(isAllowedReleaseUrl(`https://github.com/${UPDATE_REPO}/releases/download/v0.2.0/Setup.exe`), true);
  assert.equal(isAllowedReleaseUrl(`https://github.com/someone/else/releases/download/v1/x.exe`), false);
  assert.equal(isAllowedReleaseUrl('http://github.com/Zacharyc999/nerdvark-website/releases'), false);
  assert.equal(isAllowedReleaseUrl('https://github.com.evil.example/Zacharyc999/nerdvark-website/releases'), false);
  assert.equal(isAllowedReleaseUrl(''), false);

  assert.equal(isNewerVersion('0.2.0', '0.1.0'), true);
  assert.equal(isNewerVersion('v0.1.1', '0.1.0'), true);
  assert.equal(isNewerVersion('0.1.0', '0.1.0'), false);
  assert.equal(isNewerVersion('0.1.0', '0.2.0'), false);
  assert.equal(isNewerVersion('1.0.0', '0.9.9'), true);

  const assets = [
    { name: 'Nerdvark-Connector-Setup-0.2.0.exe', browser_download_url: `https://github.com/${UPDATE_REPO}/releases/download/v0.2.0/Nerdvark-Connector-Setup-0.2.0.exe` },
    { name: 'Nerdvark-Connector-0.2.0-arm64.dmg', browser_download_url: `https://github.com/${UPDATE_REPO}/releases/download/v0.2.0/Nerdvark-Connector-0.2.0-arm64.dmg` },
    { name: 'Nerdvark-Connector-0.2.0.AppImage', browser_download_url: `https://github.com/${UPDATE_REPO}/releases/download/v0.2.0/Nerdvark-Connector-0.2.0.AppImage` },
    { name: 'Evil.exe', browser_download_url: 'https://evil.example/Evil.exe' }
  ];
  assert.match(pickAsset(assets, 'win32', 'x64').url, /Setup-0\.2\.0\.exe$/);
  assert.match(pickAsset(assets, 'darwin', 'arm64').url, /arm64\.dmg$/);
  assert.match(pickAsset(assets, 'linux', 'x64').url, /\.AppImage$/);
  assert.equal(pickAsset([{ name: 'Evil.exe', browser_download_url: 'https://evil.example/Evil.exe' }], 'win32', 'x64'), null);

  const release = {
    tag_name: 'v0.2.0',
    html_url: `https://github.com/${UPDATE_REPO}/releases/tag/v0.2.0`,
    assets
  };
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url, options });
    return jsonResponse(release);
  };
  const available = await checkForUpdates({ currentVersion: '0.1.0', platform: 'win32', arch: 'x64', fetchImpl });
  assert.equal(available.ok, true);
  assert.equal(available.available, true);
  assert.equal(available.latestVersion, '0.2.0');
  assert.match(available.message, /Version 0\.2\.0 is ready/);
  assert.match(available.downloadUrl, /Setup-0\.2\.0\.exe$/);
  assert.equal(seen[0].url, `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`);

  const current = await checkForUpdates({ currentVersion: '0.2.0', fetchImpl: async () => jsonResponse(release) });
  assert.equal(current.ok, true);
  assert.equal(current.available, false);
  assert.match(current.message, /latest version/);

  const noReleases = await checkForUpdates({ currentVersion: '0.1.0', fetchImpl: async () => jsonResponse({}, 404) });
  assert.equal(noReleases.ok, true);
  assert.equal(noReleases.available, false);
  assert.equal(noReleases.releaseUrl, RELEASES_PAGE);

  const serverError = await checkForUpdates({ currentVersion: '0.1.0', fetchImpl: async () => jsonResponse({}, 500) });
  assert.equal(serverError.ok, false);
  assert.match(serverError.error, /HTTP 500/);

  const offline = await checkForUpdates({ currentVersion: '0.1.0', fetchImpl: async () => { throw new TypeError('network down'); } });
  assert.equal(offline.ok, false);
  assert.match(offline.error, /Could not check for updates/);

  const badData = await checkForUpdates({ currentVersion: '0.1.0', fetchImpl: async () => jsonResponse({ tag_name: 'not-a-version' }) });
  assert.equal(badData.ok, false);
});

test('sample folder writes three readable plain-text notes', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-sample-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const folder = await createSampleFolder(dir);
  assert.equal(path.basename(folder), 'Nerdvark-Sample-Notes');
  const files = (await fs.readdir(folder)).sort();
  assert.deepEqual(files, Object.keys(SAMPLE_FILES).sort());
  assert.deepEqual(files, ['README.md', 'launch-plan.md', 'travel-notes.txt']);
  const plan = await fs.readFile(path.join(folder, 'launch-plan.md'), 'utf8');
  assert.match(plan, /launch date is 14 March 2027/);
  assert.match(plan, /Priya/);
  assert.match(plan, /12,000/);
  const readme = await fs.readFile(path.join(folder, 'README.md'), 'utf8');
  assert.match(readme, /What is the launch date\?/);
});

