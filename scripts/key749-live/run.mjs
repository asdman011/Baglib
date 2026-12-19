// KEY-749 live runner: the reader's new bar, Menu, tool dock, reading mode and Full view, Arabic (dark) + English (light), off-screen.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key749-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  try { fs.writeSync(log, '[key749-live] HARD TIMEOUT\n'); } catch { /* ignore */ }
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
    const profile = fs.mkdtempSync(path.join(root, `k749-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_K749_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_K749_EVIDENCE: evidence,
      BAGLIB_K749_LANG: lang,
      BAGLIB_K749_THEME: theme,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key749-live/main.cjs', `--user-data-dir=${profile}`], {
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
    const errFile = path.join(evidence, `error-${lang}-${theme}.txt`);
    assert.equal(code, 0, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : `exit ${code}`);
    const r = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}-${theme}.json`), 'utf8'));
    assert.equal(r.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.equal(r.titleInBar, false, 'no book title in the bar');
    assert.deepEqual(r.barSections, ['menu', 'annotate', 'organize', 'convert']);
    assert.deepEqual(r.barLabels, lang === 'ar' ? ['القائمة', 'تحرير', 'تنظيم', 'تحويل'] : ['Menu', 'Edit', 'Organize', 'Convert']);
    assert.equal(r.barMirrored, true, 'Menu sits at the start edge, after Back');
    assert.equal(r.menuHasFileSection, true); assert.equal(r.menuHasAllTools, true);
    assert.equal(r.menuPanelOnStartSide, true, 'the Menu panel opens beside the Menu button'); assert.equal(r.dockClearOfPanel, true, 'the panel does not cover the dock');
    assert.equal(r.editShowsOnlyItsGroup, true);
    assert.equal(r.dockShown, true); assert.equal(r.dockOnStartSide, true);
    assert.equal(r.dockMovedAndSaved, true); assert.equal(r.dockResetPosition, true);
    assert.equal(r.dockHidden, true); assert.equal(r.dockShownAgain, true);
    assert.equal(r.customizeRemoved, true); assert.equal(r.customizeAdded, true);
    assert.equal(r.readingPill, true); assert.equal(r.readingPillLeftWithEscape, true);
    assert.equal(r.fullViewOn, true, 'Full view uses the whole screen'); assert.equal(r.fullViewOff, true);
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[key749-live] ${lang}/${theme}: PASS (${r.screenshots.length} screenshots in ${evidence})`);
  }
  exitCode = 0;
} finally {
  await Promise.race([
    (async () => {
      try {
        server?.closeAllConnections?.();
        server?.close();
      } catch { /* closed */ }
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  clearTimeout(hardTimer);
  fs.closeSync(log);
  process.exit(exitCode);
}
