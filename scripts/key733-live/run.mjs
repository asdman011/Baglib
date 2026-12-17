// KEY-733 live runner: Arabic (dark) + English (light) at 1400x900 and 1000x800.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key733-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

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
    const profile = fs.mkdtempSync(path.join(root, `k733-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_K733_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_K733_EVIDENCE: evidence,
      BAGLIB_K733_LANG: lang,
      BAGLIB_K733_THEME: theme,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key733-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* gone */ }
    }, 240_000);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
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
    assert.equal(r.sidebarChecks.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.equal(r.sidebarChecks.dark, theme === 'dark');
    assert.equal(r.sidebarChecks.hasMyDay, true);
    assert.equal(r.sidebarChecks.hasAll, true);
    assert.equal(r.sidebarChecks.hasImportant, false, `${lang}: Important removed from sidebar`);
    assert.equal(r.sidebarChecks.hasSettingsGear, false, `${lang}: settings gear removed from sidebar`);
    assert.equal(r.sidebarChecks.hasSeparator, true);
    assert.equal(r.sidebarChecks.footerAtBottom, true, `${lang}: bottom bar fixed at bottom of sidebar`);
    assert.equal(r.inlineListInfo.focused, true, `${lang}: inline list input focused`);
    assert.equal(r.inlineListInfo.selectedAll, true, `${lang}: inline list text selected`);
    assert.equal(r.inlineListInfo.hasDialog, false, `${lang}: no popup dialog on New list`);
    assert.equal(r.hasUntitledList, true);
    assert.equal(r.hasCustomList, true);
    assert.equal(r.hasUntitledGroup, true);
    assert.equal(r.suggestionsBefore.repCount, 1, `${lang}: missed repeating task shown once`);
    assert.equal(r.suggestionsBefore.repDue, r.fiveDaysAgo);
    assert.equal(r.suggestionsBefore.laterCount >= 1, true);
    assert.equal(r.suggestionsBefore.recentCount >= 1, true);
    assert.equal(r.taskPanelChecks.hasSubject, true);
    assert.equal(r.taskPanelChecks.hasPriority, true);
    assert.equal(r.taskPanelChecks.hasLinkInput, true);
    assert.equal(r.taskPanelChecks.hasOldLinkPicker, false);
    assert.equal(r.taskPanelChecks.dateInputCount, 1, `${lang}: Start date removed`);
    assert.equal(r.taskPanelChecks.selectCount, 1, `${lang}: Status select removed`);
    assert.equal(r.plannerFollowed, true, `${lang}: Planner picked up Settings window change without restart`);
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[key733-live] ${lang}/${theme}: PASS (screenshots saved in ${evidence})`);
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
  fs.closeSync(log);
  process.exit(exitCode);
}
