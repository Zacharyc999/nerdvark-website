import path from 'node:path';
import { HUB_PORT } from './constants.js';
import { buildHubArgs, buildHubEnv } from './env.js';
import { normalizeHubAddress } from './settings.js';
import { ProcessSupervisor } from './supervisor.js';

// Owns the Hub child process. Every start builds the Hub environment from the
// current settings, so a saved address change gives the new Hub the new
// HUB_ORIGIN and RP_ID. stop() waits until the child is gone, which keeps port
// 8787 free before the next Hub starts.
export class HubRuntime {
  constructor({
    nodeExe,
    hubDir,
    paths,
    port = HUB_PORT,
    spawnImpl,
    buildArgs = buildHubArgs,
    onLog = () => {},
    onState = () => {},
    supervisorOptions = {}
  }) {
    this.nodeExe = nodeExe;
    this.hubDir = hubDir;
    this.paths = paths;
    this.port = port;
    this.spawnImpl = spawnImpl;
    this.buildArgs = buildArgs;
    this.onLog = onLog;
    this.onState = onState;
    this.supervisorOptions = supervisorOptions;
    this.supervisor = null;
    this.generation = 0;
    this.lastError = '';
  }

  start({ hubAddress, ownerSetupCode = '', siteGithubToken = '' }) {
    if (!hubAddress) {
      this.lastError = 'Enter the Hub address first, for example https://hub.nerdvark.com.';
      return { ok: false, error: this.lastError };
    }
    const parsed = normalizeHubAddress(hubAddress);
    if (!parsed.ok) {
      this.lastError = parsed.error;
      return { ok: false, error: parsed.error };
    }
    if (this.supervisor && this.supervisor.isRunning()) {
      this.lastError = 'The Hub is already running. Stop it first.';
      return { ok: false, error: this.lastError };
    }
    const env = buildHubEnv({
      origin: parsed.origin,
      hostname: parsed.hostname,
      dbPath: this.paths.dbPath,
      publicDir: path.join(this.hubDir, 'public'),
      backupDir: this.paths.backupDir,
      ownerSetupCode,
      siteGithubToken,
      port: this.port
    });
    const supervisor = new ProcessSupervisor({
      name: 'Hub',
      command: this.nodeExe,
      args: this.buildArgs(this.hubDir),
      cwd: this.hubDir,
      env,
      spawnImpl: this.spawnImpl,
      onLog: (line) => this.onLog(line),
      onState: (event) => this.onState(event),
      ...this.supervisorOptions
    });
    this.supervisor = supervisor;
    this.generation += 1;
    this.lastError = '';
    supervisor.start();
    return { ok: true, env };
  }

  isRunning() {
    return Boolean(this.supervisor && this.supervisor.isRunning());
  }

  pid() {
    return this.supervisor && this.supervisor.child ? (this.supervisor.child.pid ?? null) : null;
  }

  env() {
    return this.supervisor ? this.supervisor.env : null;
  }

  async stop() {
    const supervisor = this.supervisor;
    this.supervisor = null;
    if (!supervisor) return { stopped: true, error: '' };
    const stopped = await supervisor.stop();
    if (!stopped) {
      this.lastError = 'The old Hub process did not stop.';
      return { stopped: false, error: this.lastError };
    }
    return { stopped: true, error: '' };
  }
}
