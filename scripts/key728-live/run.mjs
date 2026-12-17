// KEY-728 live runner: Arabic (dark) + English (light) at 1400x900 and 1000x800.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key728-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

const videoDir = path.resolve('tests/real-files/video/ar');
const videoFile = fs.readdirSync(videoDir).find((f) => f.endsWith('.mp4'));
assert.ok(videoFile, 'Arabic real video file exists in tests/real-files/video/ar');
const videoPath = path.join(videoDir, videoFile);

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
    const profile = fs.mkdtempSync(path.join(root, `k728-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_K728_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_K728_EVIDENCE: evidence,
      BAGLIB_K728_LANG: lang,
      BAGLIB_K728_THEME: theme,
      BAGLIB_K728_VIDEO: videoPath,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key728-live/main.cjs', `--user-data-dir=${profile}`], {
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
    assert.equal(r.checks1400.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.equal(r.checks1400.dark, theme === 'dark');
    assert.equal(r.checks1400.hasH1, false, `${lang}: header removed`);
    assert.equal(r.checks1400.hasOldButtons, false, `${lang}: old Add/Import folder buttons removed`);
    assert.equal(r.checks1400.overflow, false, `${lang}: no overflow at 1400x900`);
    assert.equal(r.checks1400.hasBufferedWhiteBar, 0, `${lang}: no buffered white bar`);
    assert.equal(r.checks1400.timelineOpacity, '0', `${lang}: native range slider stays hidden`);
    assert.equal(r.menuCheck.inViewport, true, `${lang}: screen ⋯ menu inside viewport`);
    assert.equal(r.menuCheck.items[0].id, 'import-lectures', `${lang}: Import item first in ⋯ menu`);
    assert.equal(r.menuCheck.items[1].id, 'courses', `${lang}: Settings for this screen second`);
    assert.equal(r.seriesMenuCheck.hasRename && r.seriesMenuCheck.hasAutoplay && r.seriesMenuCheck.hasPicture && r.seriesMenuCheck.hasDelete, true, `${lang}: series ⋯ popover has all actions`);
    assert.equal(r.seriesMenuCheck.inViewport, true, `${lang}: series ⋯ popover inside viewport`);
    assert.equal(r.timelineAfterInteract.inputOpacity, '0', `${lang}: native range slider stays hidden after click/drag/ArrowRight`);
    assert.equal(r.fastSeekResult.seeks, 30, `${lang}: 30 fast seeks completed`);
    assert.equal(r.indexSizeErrors, 0, `${lang}: zero IndexSizeError during fast seeks`);
    assert.equal(r.checks1000.overflow, false, `${lang}: no overflow at 1000x800`);
    assert.equal(r.checks1000.folderVisible && r.checks1000.listVisible, true, `${lang}: folder & list columns visible at 1000x800`);
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[key728-live] ${lang}/${theme}: PASS (30 seeks, 0 IndexSizeError, screenshots saved in ${evidence})`);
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
