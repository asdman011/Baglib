// Perf wave 1 live runner: verifies background first-page cover generation on 4 real PDFs (2 ar + 2 en)
// without triggering full library reloads after each book. Runs off-screen in ar/dark and en/light.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const phase = process.argv.includes('--before') ? 'before' : 'after';
const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'perf-covers-evidence');
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, `run-${phase}.log`), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  try { fs.writeSync(log, '[perf-covers-live] HARD TIMEOUT\n'); } catch { /* ignore */ }
  process.exit(1);
}, 300_000);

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

const runOne = (lang, theme) =>
  new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(root, `p1-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_PERF1_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_PERF1_EVIDENCE: evidence,
      BAGLIB_PERF1_LANG: lang,
      BAGLIB_PERF1_THEME: theme,
      BAGLIB_PERF1_PHASE: phase,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/perf-covers-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    activeChild = child;
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* gone */ }
    }, 150_000);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (activeChild === child) activeChild = null;
      fs.rmSync(profile, { recursive: true, force: true });
      resolve(code ?? 1);
    });
  });

let exitCode = 1;
try {
  for (const [lang, theme] of [['ar', 'dark'], ['en', 'light']]) {
    const code = await runOne(lang, theme);
    const errFile = path.join(evidence, `error-${phase}-${lang}-${theme}.txt`);
    assert.equal(code, 0, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : `exit ${code}`);
    const r = JSON.parse(fs.readFileSync(path.join(evidence, `result-${phase}-${lang}-${theme}.json`), 'utf8'));
    assert.equal(r.renderedCovers, 4, `${lang}: all 4 real PDF covers rendered`);
    assert.equal(r.persistedCovers, 4, `${lang}: all 4 covers persisted in SQLite`);
    assert.equal(r.extractPdfCoverCalls, 4, `${lang}: extracted 4 covers`);
    if (phase === 'after') {
      assert.equal(r.getAllBooksDuringBackfill, 0, `${lang}: 0 full library reloads during cover backfill (got ${r.getAllBooksDuringBackfill})`);
      assert.ok(r.totalGetAllBooksCalls <= 2, `${lang}: only initial mount getAllBooks calls (got ${r.totalGetAllBooksCalls})`);
    }
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[perf-covers-live:${phase}] ${lang}/${theme}: PASS — getAllBooks=${r.totalGetAllBooksCalls} (duringBackfill=${r.getAllBooksDuringBackfill}), covers=${r.renderedCovers}/4, time=${r.backfillMs}ms`);
  }
  exitCode = 0;
} finally {
  await Promise.race([
    (async () => {
      try { server?.closeAllConnections?.(); server?.close(); } catch { /* closed */ }
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  clearTimeout(hardTimer);
  fs.closeSync(log);
  process.exit(exitCode);
}
