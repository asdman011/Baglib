import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import http from 'node:http';
import { rendererAnswers } from '../lib/renderer.mjs';

const overall = setTimeout(() => {
  console.error('KEY-454 runner hard timeout');
  process.exit(1);
}, 300_000);

let renderer, server;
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
const evidence = path.join(root, 'key454-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of ['failure-ar.txt', 'failure-en.txt', 'result-ar.json', 'result-en.json']) {
  fs.rmSync(path.join(evidence, name), { force: true });
}

async function runPhase(mode) {
  const profile = fs.mkdtempSync(path.join(root, `k454-${mode}-`));
  const env = {
    ...process.env,
    BAGLIB_KEY454_MODE: mode,
    BAGLIB_KEY454_PROFILE: profile,
    BAGLIB_KEY454_EVIDENCE: evidence,
    BAGLIB_REGISTER_PROTOCOL: '0',
    BAGLIB_DEV_URL: 'http://localhost:3000',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;

  try {
    const code = await new Promise((resolve, reject) => {
      const child = spawn(
        electron,
        ['scripts/key454-live/main.cjs', `--user-data-dir=${profile}`],
        { env, stdio: 'inherit', windowsHide: true }
      );
      const timer = setTimeout(() => child.kill(), 190_000);
      child.once('error', reject);
      child.once('exit', c => {
        clearTimeout(timer);
        resolve(c);
      });
    });
    assert.equal(code, 0, `KEY-454 phase ${mode} failed with code ${code}`);
  } finally {
    const target = fs.realpathSync(profile);
    assert.equal(path.dirname(target), root);
    assert.ok(path.basename(target).startsWith(`k454-${mode}-`));
    fs.rmSync(target, { recursive: true, force: true });
    console.log(`KEY-454 throwaway profile deleted (${mode})`);
  }
}

let exitCode = 0;
try {
  await runPhase('ar');
  await runPhase('en');
  const arResult = JSON.parse(fs.readFileSync(path.join(evidence, 'result-ar.json'), 'utf8'));
  const enResult = JSON.parse(fs.readFileSync(path.join(evidence, 'result-en.json'), 'utf8'));
  console.log('KEY-454 live summary:', JSON.stringify({ ar: arResult, en: enResult }, null, 2));
} catch (error) {
  console.error(error);
  exitCode = 1;
} finally {
  clearTimeout(overall);
  if (server) await new Promise(resolve => server.close(resolve));
  if (renderer) await renderer.close?.();
  process.exit(exitCode);
}
