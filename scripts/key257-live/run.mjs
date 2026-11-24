import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import http from 'node:http';
import { rendererAnswers } from '../lib/renderer.mjs';

const overall = setTimeout(() => {
  console.error('KEY-257 runner hard timeout');
  process.exit(1);
}, 240_000);

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({
    dev: true,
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

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key257-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of ['failure-ar.txt', 'failure-en.txt', 'result-ar.json', 'result-en.json']) {
  fs.rmSync(path.join(evidence, name), { force: true });
}

async function runPhase(mode) {
  const profile = fs.mkdtempSync(path.join(root, `k257-${mode}-`));
  const env = {
    ...process.env,
    BAGLIB_KEY257_MODE: mode,
    BAGLIB_KEY257_PROFILE: profile,
    BAGLIB_KEY257_EVIDENCE: evidence,
    BAGLIB_REGISTER_PROTOCOL: '0',
    BAGLIB_DEV_URL: 'http://localhost:3000',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;

  try {
    const code = await new Promise((resolve, reject) => {
      const child = spawn(
        electron,
        ['scripts/key257-live/main.cjs', `--user-data-dir=${profile}`],
        { env, stdio: 'inherit', windowsHide: true },
      );
      const timer = setTimeout(() => child.kill(), 130_000);
      child.once('error', reject);
      child.once('exit', c => {
        clearTimeout(timer);
        resolve(c ?? 1);
      });
    });
    assert.equal(code, 0, `Phase ${mode} exited with ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${mode}.json`), 'utf8'));
    assert.equal(result.exportImported, 1);
    assert.equal(result.sessionSynced, 2);
    assert.equal(result.signedOut, true);
    assert.deepEqual(result.errors, []);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

try {
  await runPhase('ar');
  await runPhase('en');
  console.log('KEY-257 live harness PASS (ar + en)');
} finally {
  clearTimeout(overall);
  server?.close();
  await renderer?.close?.();
}
process.exit(0);
