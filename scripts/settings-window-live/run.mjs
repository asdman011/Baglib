// KEY-679 live check runner: runs off-screen Electron in EN (LTR) and AR (RTL).
// Screenshots are saved locally under docs/agent-ops/reports/KEY-679/ (not committed).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.resolve('docs/agent-ops/reports/KEY-679');
fs.mkdirSync(evidence, { recursive: true });
const logPath = path.join(evidence, 'run.log');
fs.writeFileSync(logPath, '');
const log = fs.openSync(logPath, 'a');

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

const runOne = (lang) =>
  new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(root, `settings-live-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_SETTINGS_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_SETTINGS_EVIDENCE: evidence,
      BAGLIB_SETTINGS_LANG: lang,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/settings-window-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* gone */
      }
    }, 180_000);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      fs.rmSync(profile, { recursive: true, force: true });
      resolve(code ?? 1);
    });
  });

let exitCode = 1;
try {
  for (const lang of ['en', 'ar']) {
    const code = await runOne(lang);
    const errorFile = path.join(evidence, `error-${lang}.txt`);
    assert.equal(code, 0, fs.existsSync(errorFile) ? fs.readFileSync(errorFile, 'utf8') : `exit ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}.json`), 'utf8'));
    assert.equal(result.launcherCheck.dir, lang === 'ar' ? 'rtl' : 'ltr', `${lang}: settings window dir`);
    assert.equal(result.launcherCheck.hasOptionsGroup, true, `${lang}: Options sidebar group`);
    assert.equal(result.launcherCheck.hasAppsGroup, true, `${lang}: Apps sidebar group`);
    if (lang === 'ar') {
      assert.equal(result.launcherCheck.sidebarOnRight, true, 'ar: sidebar sits on the right');
    } else {
      assert.equal(result.launcherCheck.sidebarOnLeft, true, 'en: sidebar sits on the left');
    }
    assert.equal(result.windowCountAfterSecondOpen, 1, `${lang}: opening settings twice keeps one window`);
    assert.equal(result.finalSettingsWindowCount, 1, `${lang}: still one settings window at end`);
    assert.equal(result.themeSync.synced, true, `${lang}: theme change in settings applies to main window`);
    assert.equal(result.sections.today, 'today', `${lang}: Today ⋯ opens today section`);
    assert.equal(result.sections.library, 'library', `${lang}: Library ⋯ opens library section`);
    assert.equal(result.sections.reader, 'reader', `${lang}: Reader ⋯ opens reader section`);
    assert.equal(result.hadithSharhOff.hasSharh, false, `${lang}: turning sharh off hides sharh box`);
    if (lang === 'en' && result.hadithBefore.hasCard) {
      assert.equal(result.hadithSharhOff.hasEnTranslation, true, 'en: English translation stays visible when sharh is off');
    }
    assert.deepEqual(result.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(result.pageErrors, [], `${lang}: 0 page errors`);
    console.log(
      `[settings-window-live] ${lang}: PASS sections=${JSON.stringify(result.sections)} themeSync=${result.themeSync.synced} groupedSharh=${result.hadithGroupedOn.hasSharh} sharedFrom=${result.hadithGroupedOn.sharhShared}`
    );
  }
  exitCode = 0;
} finally {
  await Promise.race([
    (async () => {
      try {
        server?.closeAllConnections?.();
        server?.close();
      } catch {
        /* closed */
      }
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  fs.closeSync(log);
  process.exit(exitCode);
}
