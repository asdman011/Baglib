// KEY-466 live runner: calendar task in place and Hijri special days, Arabic then English.
// Logs go to a file and the runner always exits (see docs/agent-ops/reports/_common.txt, "LIVE RUNNERS MUST EXIT").
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import http from 'node:http';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'calendar-task-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of fs.readdirSync(evidence)) fs.rmSync(path.join(evidence, name), { force: true });
const phases = ['ar', 'en'];
const logFd = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const overall = setTimeout(() => {
  fs.writeSync(logFd, "\ncalendar task runner hard timeout\n");
  try { activeChild?.kill(); } catch {}
  process.exit(1);
}, 500_000);

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(3000, '127.0.0.1', resolve); });
}

async function runPhase(mode) {
  const profile = fs.mkdtempSync(path.join(root, `caltask-${mode}-`));
  const env = { ...process.env, BAGLIB_CALTASK_MODE: mode, BAGLIB_CALTASK_PROFILE: profile, BAGLIB_CALTASK_EVIDENCE: evidence, BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DEV_URL: 'http://localhost:3000' };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;
  try {
    const code = await new Promise((resolve, reject) => {
      activeChild = spawn(electron, ['scripts/calendar-task-live/main.cjs', `--user-data-dir=${profile}`], { env, stdio: ['ignore', logFd, logFd], windowsHide: true });
      const timer = setTimeout(() => { try { activeChild?.kill(); } catch {} }, 170_000);
      activeChild.once('error', reject);
      activeChild.once('exit', c => { clearTimeout(timer); activeChild = null; resolve(c ?? 1); });
    });
    assert.equal(code, 0, `Phase ${mode} exited with ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${mode}.json`), 'utf8'));
    assert.equal(result.ok, true);

  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

let exitCode = 1;
try {
  for (const phase of phases) await runPhase(phase);
  fs.writeSync(logFd, `\nKEY-466 calendar task live PASS (${phases.join(', ')})\n`);
  exitCode = 0;
} catch (error) {
  fs.writeSync(logFd, `\nFAIL: ${error?.stack || error}\n`);
} finally {
  await Promise.race([
    (async () => {
      try { server?.closeAllConnections?.(); } catch {}
      try { server?.close(); } catch {}
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise(resolve => setTimeout(resolve, 10_000)),
  ]);
  clearTimeout(overall);
  try { fs.closeSync(logFd); } catch {}
  process.exit(exitCode);
}
