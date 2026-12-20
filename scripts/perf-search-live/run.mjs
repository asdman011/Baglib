// Perf wave 5 live runner: verifies debounced (~150 ms) & cached Arabic/English search
// in Library and Notes off-screen in ar/dark and en/light.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'perf-search-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  process.exit(1);
}, 240_000);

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
    const profile = fs.mkdtempSync(path.join(root, `p5-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_PERF5_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_PERF5_EVIDENCE: evidence,
      BAGLIB_PERF5_LANG: lang,
      BAGLIB_PERF5_THEME: theme,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/perf-search-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    activeChild = child;
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* gone */ }
    }, 120_000);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (activeChild === child) activeChild = null;
      fs.rmSync(profile, { recursive: true, force: true });
      resolve({ code: code ?? 1 });
    });
  });

let exitCode = 1;
try {
  for (const [lang, theme] of [['ar', 'dark'], ['en', 'light']]) {
    const res = await runOne(lang, theme);
    const errFile = path.join(evidence, `error-${lang}-${theme}.txt`);
    assert.equal(res.code, 0, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : `exit ${res.code}`);
    const r = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}-${theme}.json`), 'utf8'));

    assert.equal(r.libProbe.inputValImmediate, 'الموافقات اصول الشريعه');
    assert.equal(r.libProbe.cardsDuringDebounce, r.libBeforeCount, `${lang}: Library search must wait for 150ms debounce`);
    assert.equal(r.libProbe.arCount, 1, `${lang}: Library Arabic diacritic search must match 1 book`);
    assert.equal(r.libProbe.arMatched, true);
    assert.equal(r.libEnProbe.countAfterImmediateClear, r.libBeforeCount, `${lang}: Library clear must settle immediately`);
    assert.equal(r.libEnProbe.enCount, 1);
    assert.equal(r.libEnProbe.enMatched, true);

    assert.equal(r.notesProbe.inputValImmediate, 'اصول الفقه');
    assert.equal(r.notesProbe.rowsDuringDebounce, r.notesBeforeCount, `${lang}: Notes search must wait for 150ms debounce`);
    assert.equal(r.notesProbe.arCount, 1, `${lang}: Notes Arabic diacritic search must match 1 note`);
    assert.equal(r.notesProbe.arMatched, true);
    assert.equal(r.notesEnProbe.countAfterImmediateClear, r.notesBeforeCount, `${lang}: Notes clear must settle immediately`);
    assert.equal(r.notesEnProbe.enCount, 1);
    assert.equal(r.notesEnProbe.enMatched, true);

    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);

    console.log(`[perf-search-live] ${lang}/${theme}: PASS — Library (before=${r.libBeforeCount}, debounce=${r.libProbe.cardsDuringDebounce}, ar=${r.libProbe.arCount}, en=${r.libEnProbe.enCount}), Notes (before=${r.notesBeforeCount}, debounce=${r.notesProbe.rowsDuringDebounce}, ar=${r.notesProbe.arCount}, en=${r.notesEnProbe.enCount})`);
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
