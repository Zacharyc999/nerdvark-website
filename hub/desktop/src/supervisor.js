// Starts one child process and restarts it with backoff if it exits unexpectedly.
export class ProcessSupervisor {
  constructor({
    name,
    command,
    args = [],
    env,
    cwd,
    spawnImpl,
    onLog = () => {},
    onState = () => {},
    minRestartMs = 1000,
    maxRestartMs = 15000,
    stableMs = 30000,
    setTimeoutImpl = setTimeout,
    clearTimeoutImpl = clearTimeout,
    autoRestart = true
  }) {
    if (!name || !command || typeof spawnImpl !== 'function') {
      throw new Error('ProcessSupervisor needs a name, command and spawn function.');
    }
    this.name = name;
    this.command = command;
    this.args = args;
    this.env = env;
    this.cwd = cwd;
    this.spawnImpl = spawnImpl;
    this.onLog = onLog;
    this.onState = onState;
    this.minRestartMs = minRestartMs;
    this.maxRestartMs = maxRestartMs;
    this.stableMs = stableMs;
    this.setTimeoutImpl = setTimeoutImpl;
    this.clearTimeoutImpl = clearTimeoutImpl;
    this.autoRestart = autoRestart;
    this.child = null;
    this.restartTimer = null;
    this.stopRequested = false;
    this.nextDelay = minRestartMs;
    this.restartCount = 0;
    this.lastError = '';
    this.startedAt = 0;
    this.state = 'stopped';
  }

  _emitState(state) {
    this.state = state;
    try {
      this.onState({
        name: this.name,
        state,
        pid: this.child && this.child.pid ? this.child.pid : null,
        restartCount: this.restartCount,
        error: this.lastError
      });
    } catch {
      // Ignore state listener errors.
    }
  }

  _logLine(line) {
    const text = String(line ?? '').trim();
    if (!text) return;
    try {
      this.onLog(text);
    } catch {
      // Ignore log listener errors.
    }
  }

  _attachLines(stream, streamName) {
    if (!stream || typeof stream.on !== 'function') return;
    let buffered = '';
    stream.on('data', (chunk) => {
      buffered += String(chunk);
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() || '';
      for (const line of lines) {
        this._logLine(line);
      }
      if (buffered.length > 8192) {
        this._logLine(buffered);
        buffered = '';
      }
    });
    stream.on('end', () => {
      if (buffered) this._logLine(buffered);
    });
  }

  _spawn() {
    this.restartTimer = null;
    if (this.stopRequested) return;
    let child;
    try {
      child = this.spawnImpl(this.command, this.args, {
        env: this.env,
        cwd: this.cwd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this._scheduleRestart();
      return;
    }
    if (!child) {
      this.lastError = `${this.name} could not start.`;
      this._scheduleRestart();
      return;
    }
    this.child = child;
    this.startedAt = Date.now();
    this._emitState('running');
    this._attachLines(child.stdout, 'stdout');
    this._attachLines(child.stderr, 'stderr');
    child.once('error', (error) => {
      this._handleExit(child, `${this.name} failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    child.once('exit', (code, signal) => {
      const reason = signal
        ? `${this.name} stopped by signal ${signal}.`
        : `${this.name} exited with code ${code}.`;
      this._handleExit(child, reason);
    });
  }

  _handleExit(child, reason) {
    if (this.child !== child) return;
    this.child = null;
    if (this.stopRequested) {
      this._emitState('stopped');
      return;
    }
    this.lastError = reason;
    this._logLine(reason);
    this._scheduleRestart();
  }

  _scheduleRestart() {
    if (this.stopRequested || !this.autoRestart) {
      this._emitState('stopped');
      return;
    }
    const ranFor = this.startedAt ? Date.now() - this.startedAt : 0;
    const delay = ranFor >= this.stableMs ? this.minRestartMs : this.nextDelay;
    this.nextDelay = ranFor >= this.stableMs
      ? Math.min(this.maxRestartMs, this.minRestartMs * 2)
      : Math.min(this.maxRestartMs, this.nextDelay * 2);
    this.restartCount += 1;
    this._emitState('restarting');
    this.restartTimer = this.setTimeoutImpl(() => {
      this.restartTimer = null;
      if (!this.stopRequested) this._spawn();
    }, delay);
  }

  start() {
    if (this.child || this.restartTimer) return;
    this.stopRequested = false;
    this.lastError = '';
    this._spawn();
  }

  isRunning() {
    return Boolean(this.child);
  }

  // Stops the child and resolves true only after the child has exited. If the
  // first kill does not stop it in time, a forced kill is sent and awaited too,
  // so the caller can keep the next process from racing for the same port.
  async stop({ timeoutMs = 3000, forceKillMs = 2000 } = {}) {
    this.stopRequested = true;
    if (this.restartTimer) {
      this.clearTimeoutImpl(this.restartTimer);
      this.restartTimer = null;
    }
    const child = this.child;
    if (!child) {
      this._emitState('stopped');
      return true;
    }
    const waitForExit = (ms) => new Promise((resolve) => {
      let finished = false;
      let timer = null;
      const done = (exited) => {
        if (finished) return;
        finished = true;
        if (timer) {
          this.clearTimeoutImpl(timer);
          timer = null;
        }
        resolve(exited);
      };
      child.once('exit', () => done(true));
      child.once('error', () => done(true));
      timer = this.setTimeoutImpl(() => done(false), ms);
    });

    const firstWait = waitForExit(timeoutMs);
    try {
      child.kill();
    } catch {
      // The child may already be gone.
    }
    let exited = await firstWait;
    if (!exited) {
      const forcedWait = waitForExit(forceKillMs);
      try {
        child.kill('SIGKILL');
      } catch {
        // The child may already be gone.
      }
      exited = await forcedWait;
    }
    if (this.child === child) this.child = null;
    if (!exited) this.lastError = `${this.name} did not stop.`;
    this._emitState('stopped');
    return exited;
  }
}
