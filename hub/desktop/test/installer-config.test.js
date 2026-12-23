import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const builder = fs.readFileSync(path.join(desktopDir, 'electron-builder.yml'), 'utf8');
const include = fs.readFileSync(path.join(desktopDir, 'build', 'installer.nsh'), 'utf8');

test('installer includes the update hooks and keeps app data', () => {
  assert.match(builder, /^\s*include:\s*build\/installer\.nsh\s*$/m);
  assert.match(builder, /^\s*deleteAppDataOnUninstall:\s*false\s*$/m);
  assert.match(builder, /^\s*oneClick:\s*false\s*$/m);
});

test('installer hooks stop the app cleanly, then force-stop, before files are removed', () => {
  for (const hook of ['customInit', 'customUnInit', 'customCheckAppRunning']) {
    assert.match(include, new RegExp(`!macro\\s+${hook}\\b`), `Missing NSIS hook: ${hook}`);
  }
  assert.match(include, /--quit-existing/);
  assert.match(include, /AddSeconds\(8\)/);
  assert.match(include, /Stop-Process -Id \$\$p\.ProcessId -Force/);
  assert.match(include, /Get-CimInstance -ClassName Win32_Process/);
  assert.match(include, /StartsWith\(\$\$dir \+ '\\', \[System\.StringComparison\]::OrdinalIgnoreCase\)/);
  // The hooks must never delete the user data folder.
  assert.doesNotMatch(include, /(?:RMDir|Delete)\s+[^\r\n]*\$APPDATA/i);
});

test('installer stop script is written as valid-looking PowerShell with no raw NSIS leftovers', () => {
  const lines = [...include.matchAll(/FileWrite \$0 "(.*)\$\\r\$\\n"/g)].map((match) => match[1]);
  assert.ok(lines.length > 40, 'Expected the PowerShell helper to be written line by line.');
  const script = lines.join('\n')
    .replace(/\$\$true/g, '$true')
    .replace(/\$\$false/g, '$false')
    .replace(/\$\$_/g, '$_')
    .replace(/\$\$dir/g, '$dir')
    .replace(/\$\$exe/g, '$exe')
    .replace(/\$\$running/g, '$running')
    .replace(/\$\$left/g, '$left')
    .replace(/\$\$p\./g, '$p.')
    // Remaining "$$name" tokens without a matching replace above become "$name".
    .replace(/\$\$/g, '$');
  // No NSIS variable syntax is left behind (the PowerShell helper has no NSIS variables).
  assert.doesNotMatch(script, /\$\{(?:PRODUCT_NAME|APP_EXECUTABLE_FILENAME)\}/);
  assert.match(script, /^param\(\[Parameter\(Mandatory=\$true\)\]\[string\]\$InstallDir\)$/m);
  assert.match(script, /Get-NvProcess/);
  assert.match(script, /\$installedVersion = \[version\]\(\(Get-Item -LiteralPath \$exe\)\.VersionInfo\.FileVersion\)/);
  assert.match(script, /if \(\$installedVersion -ge \[version\]'0\.1\.2'\) \{ \$askToQuit = \$true \}/);
  assert.match(script, /Start-Process -FilePath \$exe -ArgumentList '--quit-existing' -ErrorAction SilentlyContinue/);
  assert.match(script, /Where-Object \{ \$_.Name -ieq 'Nerdvark Hub\.exe' \}/);
  assert.match(script, /Stop-Process -Id \$p\.ProcessId -Force -ErrorAction SilentlyContinue/);
  assert.match(script, /\$left = @\(Get-NvProcess \| ForEach-Object \{ \$_.Name \}\) -join ', '/);
  assert.match(script, /^exit 1$/m);
  // Braces must balance in the generated PowerShell helper.
  const opens = (script.match(/\{/g) || []).length;
  const closes = (script.match(/\}/g) || []).length;
  assert.equal(opens, closes, 'PowerShell helper braces are unbalanced.');
  const parens = (script.match(/\(/g) || []).length;
  const parensClose = (script.match(/\)/g) || []).length;
  assert.equal(parens, parensClose, 'PowerShell helper parentheses are unbalanced.');
});
