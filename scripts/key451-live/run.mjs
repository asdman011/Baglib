import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import http from 'node:http';
import { rendererAnswers } from '../lib/renderer.mjs';

const overall = setTimeout(() => {
  console.error('KEY-451 runner hard timeout');
  process.exit(1);
}, 300000);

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
const evidence = path.join(root, 'key451-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of ['failure-prep.txt', 'failure-ar.txt', 'failure-en.txt', 'result-ar.json', 'result-en.json']) {
  fs.rmSync(path.join(evidence, name), { force: true });
}

async function runPhase(mode, extraFlags = []) {
  const profile = fs.mkdtempSync(path.join(root, `k451-${mode}-`));
  const env = {
    ...process.env,
    BAGLIB_KEY451_MODE: mode,
    BAGLIB_KEY451_PROFILE: profile,
    BAGLIB_KEY451_EVIDENCE: evidence,
    BAGLIB_REGISTER_PROTOCOL: '0',
    BAGLIB_DEV_URL: 'http://localhost:3000',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;

  try {
    const code = await new Promise((resolve, reject) => {
      const child = spawn(
        electron,
        ['scripts/key451-live/main.cjs', `--user-data-dir=${profile}`, ...extraFlags],
        { env, stdio: 'inherit', windowsHide: true }
      );
      const timer = setTimeout(() => child.kill(), 190000);
      child.once('error', reject);
      child.once('exit', c => {
        clearTimeout(timer);
        resolve(c);
      });
    });
    assert.equal(code, 0, `KEY-451 phase ${mode} failed with code ${code}`);
  } finally {
    const target = fs.realpathSync(profile);
    assert.equal(path.dirname(target), root);
    assert.ok(path.basename(target).startsWith(`k451-${mode}-`));
    fs.rmSync(target, { recursive: true, force: true });
    console.log(`KEY-451 throwaway profile deleted (${mode})`);
  }
}

let exitCode = 0;
try {
  const arWav = path.join(evidence, 'ar-sample.wav');
  const enWav = path.join(evidence, 'en-sample.wav');
  if (!fs.existsSync(arWav) || !fs.existsSync(enWav)) {
    await runPhase('prep');
  }
  assert.ok(fs.existsSync(arWav), 'ar-sample.wav must exist');
  assert.ok(fs.existsSync(enWav), 'en-sample.wav must exist');

  await runPhase('ar', [
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${arWav}`,
  ]);
  await runPhase('en', [
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${enWav}`,
  ]);
} catch (error) {
  console.error(error);
  exitCode = 1;
} finally {
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  await renderer?.close();
  clearTimeout(overall);
}

process.exit(exitCode);
