// KEY-461 live runner: Coursera inside a BagLib tab, Arabic then English, off-screen, against a local stand-in.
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
const evidence = path.join(root, 'coursera-embed-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of ['failure-ar.txt', 'failure-en.txt', 'result-ar.json', 'result-en.json', 'run.log']) fs.rmSync(path.join(evidence, name), { force: true });
const logFd = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const overall = setTimeout(() => {
  fs.writeSync(logFd, '\nCoursera embed runner hard timeout\n');
  try { activeChild?.kill(); } catch {}
  process.exit(1);
}, 360_000);

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(3000, '127.0.0.1', resolve); });
}

async function runPhase(mode) {
  const profile = fs.mkdtempSync(path.join(root, `cembed-${mode}-`));
  const env = { ...process.env, BAGLIB_CEMBED_MODE: mode, BAGLIB_CEMBED_PROFILE: profile, BAGLIB_CEMBED_EVIDENCE: evidence, BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DEV_URL: 'http://localhost:3000' };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;
  try {
    const code = await new Promise((resolve, reject) => {
      activeChild = spawn(electron, ['scripts/coursera-embed-live/main.cjs', `--user-data-dir=${profile}`], { env, stdio: ['ignore', logFd, logFd], windowsHide: true });
      const timer = setTimeout(() => { try { activeChild?.kill(); } catch {} }, 170_000);
      activeChild.once('error', reject);
      activeChild.once('exit', c => { clearTimeout(timer); activeChild = null; resolve(c ?? 1); });
    });
    assert.equal(code, 0, `Phase ${mode} exited with ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${mode}.json`), 'utf8'));
    assert.equal(result.ok, true);
    assert.equal(result.synced, 2);
    assert.deepEqual(result.errors, []);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

let exitCode = 1;
try {
  await runPhase('ar');
  await runPhase('en');
  fs.writeSync(logFd, '\nKEY-461 Coursera embed live PASS (ar + en)\n');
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
