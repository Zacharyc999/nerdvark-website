import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildHubEnv } from '../src/env.js';
import { checkHealth } from '../src/health.js';
import { checkOwnerExists } from '../src/owner-code.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const hubDir = path.resolve(testDir, '..', '..', 'server');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const canConnect = (host, port, timeoutMs = 800) => new Promise((resolve) => {
  const socket = net.connect({ host, port });
  let done = false;
  const finish = (value) => {
    if (done) return;
    done = true;
    socket.destroy();
    resolve(value);
  };
  socket.setTimeout(timeoutMs, () => finish(false));
  socket.once('connect', () => finish(true));
  socket.once('error', () => finish(false));
});

test('the real Hub starts on loopback with the desktop environment and is not reachable on LAN addresses', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nerdvark-hub-spawn-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const port = await freePort();
  const dbPath = path.join(dir, 'data', 'hub.sqlite');
  const env = buildHubEnv({
    origin: 'https://hub.nerdvark.com',
    hostname: 'hub.nerdvark.com',
    dbPath,
    publicDir: path.join(hubDir, 'public'),
    backupDir: path.join(dir, 'backups'),
    ownerSetupCode: 'b'.repeat(48),
    port
  });
  env.FREEBUFF_MODEL = undefined;
  delete env.FREEBUFF_MODEL;

  let stdout = '';
  let stderr = '';
  const child = spawn(process.execPath, [path.join(hubDir, 'src', 'server.js')], {
    cwd: hubDir,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (chunk) => { stdout += String(chunk); });
  child.stderr.on('data', (chunk) => { stderr += String(chunk); });
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await Promise.race([exited, sleep(3000)]);
  });

  let health = null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    health = await checkHealth({ url: `http://127.0.0.1:${port}/healthz`, timeoutMs: 1000 });
    if (health.ok) break;
    if (child.exitCode !== null) break;
    await sleep(100);
  }
  assert.equal(health && health.ok, true, `Hub did not become healthy. stdout: ${stdout} stderr: ${stderr}`);
  assert.equal(health.body.ok, true);
  assert.equal(Array.isArray(health.body.serverKeys), true);
  assert.match(stdout, /127\.0\.0\.1:/);
  assert.equal(fs.existsSync(dbPath), true);
  assert.equal(checkOwnerExists(dbPath), false);

  const lanAddresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry && entry.family === 'IPv4' && !entry.internal) lanAddresses.push(entry.address);
    }
  }
  for (const address of lanAddresses) {
    assert.equal(await canConnect(address, port), false, `Hub must not listen on LAN address ${address}:${port}`);
  }

  child.kill('SIGTERM');
  const exit = await Promise.race([exited, sleep(5000).then(() => null)]);
  if (!exit) {
    child.kill('SIGKILL');
    await exited;
  }
});
