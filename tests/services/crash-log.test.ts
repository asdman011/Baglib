import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CrashLogWriter, formatCrashLogEntry } from '../../src/main/services/crash-log';
import { installRendererCrashLog, type RendererErrorPayload } from '../../src/renderer/utils/renderer-crash-log';

test('KEY-686: writes simulated error entries with time, version, process, message, and stack', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-crashlog-'));
  try {
    const writer = new CrashLogWriter({
      directory: dir,
      appVersion: '0.2.0',
      maxBytes: 64 * 1024,
      maxFiles: 2,
    });
    const simulated = new Error('Simulated main failure');
    writer.record({
      time: '2026-12-14T20:00:00.000Z',
      process: 'main',
      event: 'uncaughtException',
      message: simulated.message,
      stack: simulated.stack,
    });
    writer.record({
      time: '2026-12-14T20:00:01.000Z',
      level: 'warn',
      process: 'freeze',
      event: 'freeze',
      message: '[baglib:freeze] The main process was blocked for 512 ms.',
    });
    await writer.flush();

    const content = fs.readFileSync(path.join(dir, 'baglib.log'), 'utf8');
    assert.ok(content.includes('[2026-12-14T20:00:00.000Z] [v0.2.0] [ERROR] [main] [uncaughtException] Simulated main failure'));
    assert.ok(content.includes('Error: Simulated main failure'));
    assert.ok(content.includes('[2026-12-14T20:00:01.000Z] [v0.2.0] [WARN] [freeze] [freeze] [baglib:freeze] The main process was blocked for 512 ms.'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('KEY-686: rotates log files when maxBytes is exceeded and bounds rotated backups', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-crashrot-'));
  try {
    const writer = new CrashLogWriter({
      directory: dir,
      appVersion: '0.2.0',
      maxBytes: 1024,
      maxFiles: 2,
    });
    for (let i = 1; i <= 18; i++) {
      writer.record({
        time: `2026-12-14T20:00:${String(i).padStart(2, '0')}.000Z`,
        process: 'main',
        event: 'uncaughtException',
        message: `entry-${i} ` + 'x'.repeat(180),
      });
    }
    await writer.flush();

    const active = path.join(dir, 'baglib.log');
    const rot1 = path.join(dir, 'baglib.log.1');
    const rot2 = path.join(dir, 'baglib.log.2');
    const rot3 = path.join(dir, 'baglib.log.3');

    assert.equal(fs.existsSync(active), true, 'baglib.log must exist');
    assert.equal(fs.existsSync(rot1), true, 'baglib.log.1 must exist after rotation');
    assert.equal(fs.existsSync(rot2), true, 'baglib.log.2 must exist after second rotation');
    assert.equal(fs.existsSync(rot3), false, 'baglib.log.3 must not exist when maxFiles=2');

    assert.ok(fs.readFileSync(active, 'utf8').includes('entry-18'), 'newest entry must be in active baglib.log');
    assert.ok(fs.statSync(active).size <= 1024, 'active log must stay within maxBytes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('KEY-686: writing is non-blocking (strictly async, zero fs.*Sync calls)', async () => {
  const src = fs.readFileSync(path.resolve('src/main/services/crash-log.ts'), 'utf8');
  assert.equal(/\b(?:readFileSync|writeFileSync|appendFileSync|statSync|renameSync|mkdirSync|unlinkSync|existsSync)\b/u.test(src), false, 'crash-log.ts must use async fs/promises only');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-crashasync-'));
  const nestedDir = path.join(dir, 'nested-logs');
  try {
    const writer = new CrashLogWriter({
      directory: nestedDir,
      appVersion: '0.2.0',
    });
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) {
      writer.record({ process: 'renderer', event: 'window.onerror', message: `burst-${i}` });
    }
    const syncMs = performance.now() - t0;
    // Synchronous call must return immediately before async mkdir/appendFile completes
    assert.equal(fs.existsSync(path.join(nestedDir, 'baglib.log')), false, 'record() must not write synchronously');
    assert.ok(syncMs < 50, `record() burst should be non-blocking (was ${syncMs.toFixed(1)} ms)`);

    await writer.flush();
    const content = fs.readFileSync(path.join(nestedDir, 'baglib.log'), 'utf8');
    assert.ok(content.includes('burst-0'));
    assert.ok(content.includes('burst-49'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('KEY-686: installRendererCrashLog forwards window.onerror and unhandledrejection over IPC', () => {
  const listeners = new Map<string, Set<(ev: Event) => void>>();
  const fakeWindow = {
    addEventListener(type: string, fn: EventListenerOrEventListenerObject) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn as (ev: Event) => void);
    },
    removeEventListener(type: string, fn: EventListenerOrEventListenerObject) {
      listeners.get(type)?.delete(fn as (ev: Event) => void);
    },
  };

  const sent: RendererErrorPayload[] = [];
  const detach = installRendererCrashLog(fakeWindow, payload => { sent.push(payload); });

  const err = new TypeError('Cannot read foo');
  for (const fn of listeners.get('error') ?? []) {
    fn({ message: err.message, error: err, filename: 'app://-/chunk.js', lineno: 42, colno: 7 } as unknown as Event);
  }
  const rejErr = new Error('Promise boom');
  for (const fn of listeners.get('unhandledrejection') ?? []) {
    fn({ reason: rejErr } as unknown as Event);
  }

  assert.equal(sent.length, 2);
  assert.equal(sent[0].event, 'window.onerror');
  assert.equal(sent[0].message, 'Cannot read foo');
  assert.equal(sent[0].source, 'app://-/chunk.js');
  assert.equal(sent[0].line, 42);
  assert.equal(sent[0].column, 7);
  assert.ok(sent[0].stack?.includes('TypeError'));

  assert.equal(sent[1].event, 'unhandledrejection');
  assert.equal(sent[1].message, 'Promise boom');
  assert.ok(sent[1].stack?.includes('Promise boom'));

  const formatted = formatCrashLogEntry({ process: 'renderer', event: sent[1].event, message: sent[1].message, stack: sent[1].stack }, '0.2.0');
  assert.ok(formatted.includes('[renderer] [unhandledrejection] Promise boom'));

  detach();
  assert.equal(listeners.get('error')?.size ?? 0, 0);
  assert.equal(listeners.get('unhandledrejection')?.size ?? 0, 0);
});
