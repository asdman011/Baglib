import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { startFreezeProfiler, stallFrames, type CpuProfile } from '../../src/main/freeze-profiler';

test('KEY-621: stallFrames counts only the samples inside the stall and skips engine entries', () => {
  const profile: CpuProfile = {
    startTime: 0,
    nodes: [
      { id: 1, callFrame: { functionName: '(root)', url: '', lineNumber: 0 }, children: [2, 4] },
      { id: 2, callFrame: { functionName: 'loadThing', url: 'file:///x/dist/main/index.js', lineNumber: 9 }, children: [3] },
      { id: 3, callFrame: { functionName: 'readFileSync', url: 'node:fs', lineNumber: 0 } },
      { id: 4, callFrame: { functionName: '(idle)', url: '', lineNumber: 0 } },
    ],
    samples: [4, 3, 3, 3, 4],
    timeDeltas: [100_000, 100_000, 100_000, 100_000, 100_000], // 100 ms each
  };
  assert.deepEqual(stallFrames(profile, 150, 450).sort((a, b) => a.frame.localeCompare(b.frame)), [{ frame: 'loadThing index.js:10', ms: 300 }, { frame: 'readFileSync node:fs:1', ms: 300 }]);
});

test('KEY-621: the recorder names the function that held the thread', async () => {
  const lines: string[] = [];
  const profiler = startFreezeProfiler(line => lines.push(line));
  assert.ok(profiler);
  await new Promise(r => setTimeout(r, 200));
  const holdTheThread = () => { const end = Date.now() + 500; let n = 0; while (Date.now() < end) n += fs.statSync(os.tmpdir()).size % 2; return n; };
  const from = Date.now();
  holdTheThread();
  profiler.report(from, Date.now());
  for (let i = 0; i < 50 && !lines.some(l => l.includes('statSync')); i++) await new Promise(r => setTimeout(r, 50));
  // The test runner compiles this file, so names may be lost; the file and the blocking call it made are named.
  assert.ok(lines.some(l => l.includes('freeze-profiler.test')), lines.join('\n'));
  assert.ok(lines.some(l => l.includes('statSync')), lines.join('\n'));
});

test('KEY-621: longMainThreadTasks lists only long tasks on CrBrowserMain, with where they were posted', async () => {
  const { longMainThreadTasks } = await import('../../src/main/freeze-profiler');
  const events = [
    { ph: 'M', name: 'thread_name', pid: 1, tid: 7, args: { name: 'CrBrowserMain' } },
    { ph: 'X', name: 'ThreadControllerImpl::RunTask', pid: 1, tid: 7, dur: 4_600_000, args: { src_file: 'chrome/browser/x.cc', src_func: 'Load' } },
    { ph: 'X', name: 'Short', pid: 1, tid: 7, dur: 20_000 },
    { ph: 'X', name: 'OtherThread', pid: 1, tid: 9, dur: 9_000_000 },
  ];
  assert.deepEqual(longMainThreadTasks(events), [{ name: 'ThreadControllerImpl::RunTask', ms: 4600, where: 'chrome/browser/x.cc Load' }]);
  assert.deepEqual(longMainThreadTasks([]), []);
});
