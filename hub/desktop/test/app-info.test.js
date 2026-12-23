import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { trayTitle, versionLabel } from '../src/app-info.js';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('versionLabel shows the package version in plain words', () => {
  assert.equal(versionLabel('0.1.2'), 'Version 0.1.2');
  assert.equal(versionLabel(' 1.4.0 '), 'Version 1.4.0');
  assert.equal(versionLabel(''), '');
  assert.equal(versionLabel(null), '');
});

test('trayTitle puts the version in the tray tooltip and status line', () => {
  assert.equal(
    trayTitle({ appName: 'Nerdvark Hub', version: '0.1.2', status: 'Online' }),
    'Nerdvark Hub 0.1.2: Online'
  );
  assert.equal(
    trayTitle({ appName: 'Nerdvark Hub', version: '', status: 'Setup needed' }),
    'Nerdvark Hub: Setup needed'
  );
});

test('package.json has a plain three-part version and the installer publishes that version', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  const builder = fs.readFileSync(path.join(desktopDir, 'electron-builder.yml'), 'utf8');
  assert.match(builder, /artifactName:\s*Nerdvark-Hub-Setup-\$\{version\}\.\$\{ext\}/);
});
