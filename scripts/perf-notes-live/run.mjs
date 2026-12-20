// Perf wave 2 live runner: Notes screen (load notes only, in-place save update, row windowing).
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
const evidence = path.join(root, 'perf-notes-evidence');
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, `run-${phase}.log`), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  try { fs.writeSync(log, '[perf-notes-live] HARD TIMEOUT\n'); } catch { /* ignore */ }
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
    const profile = fs.mkdtempSync(path.join(root, `p2-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_PERF2_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_PERF2_EVIDENCE: evidence,
      BAGLIB_PERF2_LANG: lang,
      BAGLIB_PERF2_THEME: theme,
      BAGLIB_PERF2_PHASE: phase,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/perf-notes-live/main.cjs', `--user-data-dir=${profile}`], {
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
    assert.equal(r.totalBadgeText, '200', `${lang}: all 200 notes counted`);
    if (phase === 'after') {
      assert.equal(r.knowledgeGetAllMaxRows, 200, `${lang}: knowledge:get-all returns only 200 notes, not 800 items (got ${r.knowledgeGetAllMaxRows})`);
      assert.ok(r.domRowsInitial > 0 && r.domRowsInitial <= 40, `${lang}: windowed initial DOM rows (got ${r.domRowsInitial} of 200)`);
      assert.ok(r.domRowsAfterScroll > 0 && r.domRowsAfterScroll <= 40, `${lang}: windowed scrolled DOM rows (got ${r.domRowsAfterScroll} of 200)`);
      assert.notEqual(r.firstVisibleAfterScroll, r.firstNoteId, `${lang}: scrolling updated visible window`);
      assert.equal(r.getAllCallsAfterSaveStart, 0, `${lang}: 0 knowledge:get-all reloads on note save (got ${r.getAllCallsAfterSaveStart})`);
      assert.equal(r.listCallsAfterSaveStart, 0, `${lang}: 0 study-notes:list reloads on note save (got ${r.listCallsAfterSaveStart})`);
      assert.ok(r.activeAfterArrowDown && r.activeAfterArrowDown !== r.firstNoteId, `${lang}: ArrowDown moved selection (${r.activeAfterArrowDown})`);
    }
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(
      `[perf-notes-live:${phase}] ${lang}/${theme}: PASS — knowledgeRows=${r.knowledgeGetAllMaxRows}, domRows=${r.domRowsInitial}/200, reloadsOnSave=(getAll:${r.getAllCallsAfterSaveStart}, list:${r.listCallsAfterSaveStart}), renderMs=${r.notesRenderMs}`
    );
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
