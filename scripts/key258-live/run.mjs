import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import http from 'node:http';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key258-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of ['result-ar.json', 'tahafut-p50-ocr-boxes-ar.png', 'error.txt', 'run.log']) {
  fs.rmSync(path.join(evidence, name), { force: true });
}
const logFd = fs.openSync(path.join(evidence, 'run.log'), 'a');

let child = null;
const overall = setTimeout(() => {
  fs.writeSync(logFd, '\nKEY-258 live runner hard timeout\n');
  try { child?.kill(); } catch {}
  process.exit(1);
}, 300_000);

let renderer, server;
if (!(await rendererAnswers())) {
  renderer = next({
    dev: true,
    quiet: true,
    dir: path.resolve('src/renderer'),
    hostname: '127.0.0.1',
    port: 3000,
  });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(3000, '127.0.0.1', resolve);
  });
}

const profile = fs.mkdtempSync(path.join(root, 'k258-ar-'));
const env = {
  ...process.env,
  BAGLIB_KEY258_PROFILE: profile,
  BAGLIB_KEY258_EVIDENCE: evidence,
  BAGLIB_REGISTER_PROTOCOL: '0',
  BAGLIB_DEV_URL: 'http://localhost:3000',
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.BAGLIB_LIVE_VISIBLE;

let exitCode = 1;
try {
  const code = await new Promise((resolve, reject) => {
    child = spawn(
      electron,
      ['scripts/key258-live/main.cjs', `--user-data-dir=${profile}`],
      { env, stdio: ['ignore', logFd, logFd], windowsHide: true }
    );
    const timer = setTimeout(() => {
      try { child?.kill(); } catch {}
    }, 200_000);
    child.once('error', reject);
    child.once('exit', c => {
      clearTimeout(timer);
      resolve(c ?? 1);
    });
  });
  assert.equal(code, 0, `key258-live exited with code ${code}`);
  const result = JSON.parse(fs.readFileSync(path.join(evidence, 'result-ar.json'), 'utf8'));
  fs.writeSync(logFd, `KEY-258 live result: ${JSON.stringify(result)}\n`);
  assert.equal(result.dir, 'rtl');
  assert.equal(result.lang, 'ar');
  assert.ok(result.ocrWordsCount > 50, `Expected > 50 OCR words on tahafut p50, got ${result.ocrWordsCount}`);
  assert.ok(result.inBoundsRatio >= 0.98, `Expected >= 98% words inside PDF canvas, got ${result.inBoundsRatio}`);
  assert.deepEqual(result.consoleErrors, []);
  console.log('KEY-258 live PASS:', JSON.stringify(result));
  exitCode = 0;
} finally {
  fs.rmSync(profile, { recursive: true, force: true });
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
