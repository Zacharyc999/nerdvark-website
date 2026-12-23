import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { ProcessSupervisor } from '../src/supervisor.js';

class FakeChild extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
    this.killed = false;
    this.exitOnKill = true;
    this.exitOnSecondKill = false;
    this.kills = [];
  }
  kill(signal) {
    this.killed = true;
    this.kills.push(signal || 'SIGTERM');
    if (this.exitOnKill || (this.exitOnSecondKill && this.kills.length >= 2)) {
      this.emit('exit', null, signal || 'SIGTERM');
    }
  }
}

const flushMicrotasks = () => new Promise((resolve) => setImmediate(resolve));

function makeHarness({ autoExitOnKill = true } = {}) {
  const spawnCalls = [];
  const children = [];
  const stateEvents = [];
  const logs = [];
  const timers = new Map();
  const timerCalls = [];
  let nextTimer = 0;
  let nextPid = 100;
  const spawnImpl = (command, args, options) => {
    const child = new FakeChild(nextPid++);
    child.exitOnKill = autoExitOnKill;
    spawnCalls.push({ command, args, options, child });
    children.push(child);
    return child;
  };
  const setTimeoutImpl = (fn, ms) => {
    const id = ++nextTimer;
    timers.set(id, fn);
    timerCalls.push({ id, ms });
    return id;
  };
  const clearTimeoutImpl = (id) => { timers.delete(id); };
  const supervisor = new ProcessSupervisor({
    name: 'Hub',
    command: '/bin/fake-node',
    args: ['server.js'],
    cwd: '/tmp/hub',
    env: { HOST: '127.0.0.1' },
    spawnImpl,
    onLog: (line) => logs.push(line),
    onState: (event) => stateEvents.push(event),
    minRestartMs: 1000,
    maxRestartMs: 8000,
    stableMs: 30000,
    setTimeoutImpl,
    clearTimeoutImpl
  });
  const fireTimer = (id) => {
    const fn = timers.get(id);
    assert.ok(fn, `timer ${id} should exist`);
    timers.delete(id);
    fn();
  };
  return { supervisor, spawnCalls, children, stateEvents, logs, timers, timerCalls, fireTimer };
}

test('ProcessSupervisor starts a hidden child and forwards logs', () => {
  const h = makeHarness();
  h.supervisor.start();
  assert.equal(h.spawnCalls.length, 1);
  const call = h.spawnCalls[0];
  assert.equal(call.command, '/bin/fake-node');
  assert.deepEqual(call.args, ['server.js']);
  assert.equal(call.options.cwd, '/tmp/hub');
  assert.deepEqual(call.options.env, { HOST: '127.0.0.1' });
  assert.equal(call.options.windowsHide, true);
  assert.deepEqual(call.options.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(h.supervisor.isRunning(), true);
  assert.equal(h.stateEvents.at(-1).state, 'running');

  call.child.stdout.write('Hub started\nsecond line\n');
  call.child.stderr.write('partial');
  call.child.stderr.write(' line\n');
  call.child.stdout.write('   \n');
  assert.deepEqual(h.logs, ['Hub started', 'second line', 'partial line']);
});

test('ProcessSupervisor restarts an exited child with growing backoff and resets after a stable run', () => {
  const h = makeHarness();
  h.supervisor.start();
  h.spawnCalls[0].child.emit('exit', 1, null);
  assert.equal(h.supervisor.isRunning(), false);
  assert.equal(h.stateEvents.at(-1).state, 'restarting');
  assert.equal(h.stateEvents.at(-1).error, 'Hub exited with code 1.');
  assert.equal(h.timers.size, 1);
  assert.equal(h.timerCalls.at(-1).ms, 1000);

  h.fireTimer(h.timerCalls.at(-1).id);
  assert.equal(h.spawnCalls.length, 2);
  assert.equal(h.stateEvents.at(-1).state, 'running');
  assert.equal(h.supervisor.restartCount, 1);

  h.spawnCalls[1].child.emit('exit', 2, null);
  assert.equal(h.timerCalls.at(-1).ms, 2000);
  h.fireTimer(h.timerCalls.at(-1).id);
  assert.equal(h.spawnCalls.length, 3);

  // A child that ran longer than stableMs goes back to the minimum delay.
  h.supervisor.startedAt = Date.now() - 40000;
  h.spawnCalls[2].child.emit('error', new Error('boom'));
  assert.equal(h.timerCalls.at(-1).ms, 1000);
  assert.match(h.stateEvents.at(-1).error, /Hub failed: boom/);
  h.fireTimer(h.timerCalls.at(-1).id);
  assert.equal(h.spawnCalls.length, 4);
});

test('ProcessSupervisor caps backoff at maxRestartMs', () => {
  const h = makeHarness();
  h.supervisor.start();
  const delays = [];
  for (let index = 0; index < 6; index += 1) {
    h.spawnCalls.at(-1).child.emit('exit', 1, null);
    const timer = h.timerCalls.at(-1);
    delays.push(timer.ms);
    h.fireTimer(timer.id);
  }
  assert.deepEqual(delays, [1000, 2000, 4000, 8000, 8000, 8000]);
});

test('ProcessSupervisor stops a running child, cancels timers and does not restart', async () => {
  const h = makeHarness();
  h.supervisor.start();
  const child = h.spawnCalls[0].child;
  await h.supervisor.stop();
  assert.equal(child.killed, true);
  assert.equal(h.supervisor.isRunning(), false);
  assert.equal(h.supervisor.state, 'stopped');
  assert.equal(h.timers.size, 0);

  h.supervisor.start();
  h.spawnCalls[1].child.emit('exit', 1, null);
  assert.equal(h.timers.size, 1);
  await h.supervisor.stop();
  assert.equal(h.timers.size, 0);
  assert.equal(h.spawnCalls.length, 2);
  assert.equal(h.stateEvents.at(-1).state, 'stopped');
});

test('ProcessSupervisor handles spawn errors and autoRestart false', () => {
  const events = [];
  const timers = [];
  const supervisor = new ProcessSupervisor({
    name: 'Tunnel',
    command: 'missing-binary',
    spawnImpl: () => { throw new Error('not found'); },
    onState: (event) => events.push(event),
    setTimeoutImpl: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeoutImpl: () => {},
    autoRestart: false
  });
  supervisor.start();
  assert.equal(events.at(-1).state, 'stopped');
  assert.equal(events.at(-1).error, 'not found');
  assert.equal(timers.length, 0);

  const h = makeHarness();
  const oneShot = new ProcessSupervisor({
    name: 'Hub',
    command: 'hub',
    spawnImpl: (command, args, options) => h.supervisor.spawnImpl(command, args, options),
    onState: (event) => events.push(event),
    setTimeoutImpl: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeoutImpl: () => {},
    autoRestart: false
  });
  oneShot.start();
  assert.equal(oneShot.isRunning(), true);
  h.children[0].emit('exit', 0, null);
  assert.equal(oneShot.state, 'stopped');
  assert.equal(timers.length, 0);
});

test('ProcessSupervisor escalates to a forced kill and waits until the child has exited', async () => {
  const h = makeHarness({ autoExitOnKill: false });
  h.supervisor.start();
  const child = h.spawnCalls[0].child;
  child.exitOnSecondKill = true;
  const stopPromise = h.supervisor.stop({ timeoutMs: 1000, forceKillMs: 500 });
  assert.deepEqual(child.kills, ['SIGTERM']);
  const firstTimer = h.timerCalls.at(-1);
  assert.equal(firstTimer.ms, 1000);
  h.fireTimer(firstTimer.id);
  await flushMicrotasks();
  assert.deepEqual(child.kills, ['SIGTERM', 'SIGKILL']);
  assert.equal(h.timerCalls.at(-1).ms, 500);
  child.emit('exit', null, 'SIGKILL');
  const stopped = await stopPromise;
  assert.equal(stopped, true);
  assert.equal(h.supervisor.isRunning(), false);
  assert.equal(h.supervisor.state, 'stopped');
});

test('ProcessSupervisor reports false when a child never stops', async () => {
  const h = makeHarness({ autoExitOnKill: false });
  h.supervisor.start();
  const child = h.spawnCalls[0].child;
  const stopPromise = h.supervisor.stop({ timeoutMs: 1000, forceKillMs: 500 });
  h.fireTimer(h.timerCalls.at(-1).id);
  await flushMicrotasks();
  assert.deepEqual(child.kills, ['SIGTERM', 'SIGKILL']);
  h.fireTimer(h.timerCalls.at(-1).id);
  const stopped = await stopPromise;
  assert.equal(stopped, false);
  assert.equal(h.supervisor.isRunning(), false);
  assert.equal(h.stateEvents.at(-1).state, 'stopped');
});

test('ProcessSupervisor requires a name, command and spawn function', () => {
  assert.throws(() => new ProcessSupervisor({ name: '', command: 'x', spawnImpl: () => {} }), /needs a name/);
  assert.throws(() => new ProcessSupervisor({ name: 'x', command: '', spawnImpl: () => {} }), /needs a name/);
  assert.throws(() => new ProcessSupervisor({ name: 'x', command: 'y' }), /needs a name/);
});
