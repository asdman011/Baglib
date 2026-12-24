// KEY-669 live check runner: launches BagLib off-screen with fresh profiles in en and ar,
// restarts each profile to confirm onboarding does not return, and tests Settings -> Replay the tour.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const data = fs.realpathSync('.baglib-data');
const evidence = path.resolve('docs/agent-ops/reports/KEY-669');
fs.mkdirSync(evidence, { recursive: true });

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(3000, '127.0.0.1', resolve);
  });
}

async function runElectronPhase(directory, lang, phase) {
  const env = {
    ...process.env,
    BAGLIB_DATA_DIR: directory,
    BAGLIB_LIVE_DIR: directory,
    BAGLIB_LIVE_EVIDENCE: evidence,
    BAGLIB_LIVE_LANG: lang,
    BAGLIB_LIVE_PHASE: phase,
    BAGLIB_REGISTER_PROTOCOL: '0',
    BAGLIB_DEV_URL: 'http://localhost:3000',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;

  return new Promise((resolve) => {
    const child = spawn(
      electron,
      ['scripts/onboarding-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'],
      { env, stdio: 'inherit', windowsHide: true },
    );
    const timeout = setTimeout(
      () => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }),
      180_000,
    );
    child.once('exit', (value) => {
      clearTimeout(timeout);
      resolve(value ?? 1);
    });
  });
}

let failed = 0;
try {
  for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'en,ar').split(',')) {
    const directory = fs.mkdtempSync(path.join(data, `onboarding-live-${lang}-`));
    try {
      const firstCode = await runElectronPhase(directory, lang, 'first-run');
      failed ||= firstCode;
      if (firstCode === 0) {
        const restartCode = await runElectronPhase(directory, lang, 'restart');
        failed ||= restartCode;
      }
    } finally {
      const resolved = path.resolve(directory);
      assert.equal(path.dirname(resolved), data);
      try {
        fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      } catch (error) {
        console.error(String(error));
      }
    }
  }
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (renderer) await renderer.close().catch(() => {});
}

console.log('evidence:', evidence);
process.exit(failed ? 1 : 0);
