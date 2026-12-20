// Perf wave 4 live runner: verifies per-language locale loading in main + helper windows (search, settings),
// dynamic locale loading on switch, and deferred disabled add-ons at launch (ar/dark & en/light, off-screen).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import Database from 'better-sqlite3';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'perf-startup-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  try { fs.writeSync(log, '[perf-startup-live] HARD TIMEOUT\n'); } catch { /* ignore */ }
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

const runOne = (lang, theme, existingProfile) =>
  new Promise((resolve, reject) => {
    const profile = existingProfile || fs.mkdtempSync(path.join(root, `p4-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_PERF4_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_PERF4_EVIDENCE: evidence,
      BAGLIB_PERF4_LANG: lang,
      BAGLIB_PERF4_THEME: theme,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/perf-startup-live/main.cjs', `--user-data-dir=${profile}`], {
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
      resolve({ code: code ?? 1, profile });
    });
  });

let exitCode = 1;
const createdProfiles = [];
try {
  for (const [lang, theme] of [['ar', 'dark'], ['en', 'light']]) {
    // Pass 1: boot normally (disables athan at the end)
    const first = await runOne(lang, theme);
    createdProfiles.push(first.profile);
    const errFile = path.join(evidence, `error-${lang}-${theme}.txt`);
    assert.equal(first.code, 0, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : `exit ${first.code}`);
    const r = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}-${theme}.json`), 'utf8'));

    assert.deepEqual(r.mainInitialLocales, [lang], `${lang}: main window must load ONLY [${lang}] at launch, got ${JSON.stringify(r.mainInitialLocales)}`);
    assert.deepEqual(r.helperResults.search.loadedLocales, [lang], `${lang}: Quick Search window must load ONLY [${lang}], got ${JSON.stringify(r.helperResults.search.loadedLocales)}`);
    assert.deepEqual(r.helperResults.settings.loadedLocales, [lang], `${lang}: Settings window must load ONLY [${lang}], got ${JSON.stringify(r.helperResults.settings.loadedLocales)}`);
    assert.deepEqual([...r.mainLocalesAfterSwitch].sort(), ['ar', 'en'], `${lang}: switching language loads the other locale`);
    assert.equal(r.athanProbe.ok, false, `${lang}: athan rejected when disabled`);
    assert.ok(r.athanDisabledErr.includes('addon-disabled'), `${lang}: athan error contains addon-disabled`);
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);

    // Pass 2: relaunch same profile (now with athan + poetry + opds + bookScanner disabled in DB!) to verify they are deferred at launch!
    const db = new Database(path.join(first.profile, 'data', 'baglib.db'));
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'addons.state.v1'").get();
    const state = row ? JSON.parse(row.value) : {};
    state.athan = { enabled: false };
    state.poetry = { enabled: false };
    state.opds = { enabled: false };
    state.bookScanner = { enabled: false };
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('addons.state.v1', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(state));
    db.close();

    const second = await runOne(lang, theme, first.profile);
    assert.equal(second.code, 0, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : `exit ${second.code}`);
    const r2 = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}-${theme}.json`), 'utf8'));
    for (const id of ['athan', 'poetry', 'opds', 'bookScanner']) {
      assert.ok(r2.deferredAtLaunch.includes(id), `${lang}: disabled addon "${id}" must be deferred at launch (got ${JSON.stringify(r2.deferredAtLaunch)})`);
    }
    assert.equal(r2.athanProbe.ok, false, `${lang}: deferred athan still rejects direct IPC`);
    assert.ok(r2.athanDisabledErr.includes('addon-disabled'), `${lang}: deferred athan rejects with addon-disabled (${r2.athanDisabledErr})`);
    assert.deepEqual(r2.consoleErrors, [], `${lang} pass2: 0 console errors`);
    assert.deepEqual(r2.pageErrors, [], `${lang} pass2: 0 page errors`);

    console.log(
      `[perf-startup-live] ${lang}/${theme}: PASS — main=${JSON.stringify(r.mainInitialLocales)}, search=${JSON.stringify(r.helperResults.search.loadedLocales)}, settings=${JSON.stringify(r.helperResults.settings.loadedLocales)}, afterSwitch=${JSON.stringify(r.mainLocalesAfterSwitch)}, deferredAtLaunch=${JSON.stringify(r2.deferredAtLaunch)}`
    );
  }
  exitCode = 0;
} finally {
  for (const p of createdProfiles) {
    fs.rmSync(p, { recursive: true, force: true });
  }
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
