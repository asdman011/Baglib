// KEY-746 live runner: measures 96-book grid scroll performance (before/after), thumbnail caching, and AR/EN UI.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const phase = process.env.BAGLIB_K746_PHASE || 'after';
const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key746-evidence');
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, `run-${phase}.log`), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  try { fs.writeSync(log, `[key746-live:${phase}] HARD TIMEOUT\n`); } catch { /* ignore */ }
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

const runOne = (lang, theme, existingProfile = null) =>
  new Promise((resolve, reject) => {
    const profile = existingProfile || fs.mkdtempSync(path.join(root, `k746-${phase}-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_K746_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_K746_EVIDENCE: evidence,
      BAGLIB_K746_LANG: lang,
      BAGLIB_K746_THEME: theme,
      BAGLIB_K746_PHASE: phase,
      BAGLIB_K746_WARM: existingProfile ? '1' : '0',
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key746-live/main.cjs', `--user-data-dir=${profile}`], {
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
const profilesToClean = [];
try {
  const runs = phase === 'before' ? [['en', 'light']] : [['ar', 'dark'], ['en', 'light']];
  for (const [lang, theme] of runs) {
    // Cold run (fresh profile)
    const cold = await runOne(lang, theme, null);
    profilesToClean.push(cold.profile);
    const errFile = path.join(evidence, `error-${phase}-cold-${lang}-${theme}.txt`);
    assert.equal(cold.code, 0, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : `exit ${cold.code}`);
    const rCold = JSON.parse(fs.readFileSync(path.join(evidence, `result-${phase}-cold-${lang}-${theme}.json`), 'utf8'));
    assert.deepEqual(rCold.consoleErrors, [], `${lang} cold: 0 console errors`);
    assert.deepEqual(rCold.pageErrors, [], `${lang} cold: 0 page errors`);

    // Warm run (same profile, thumbnails already cached on disk in 'after')
    const warm = await runOne(lang, theme, cold.profile);
    const errWarm = path.join(evidence, `error-${phase}-warm-${lang}-${theme}.txt`);
    assert.equal(warm.code, 0, fs.existsSync(errWarm) ? fs.readFileSync(errWarm, 'utf8') : `exit ${warm.code}`);
    const rWarm = JSON.parse(fs.readFileSync(path.join(evidence, `result-${phase}-warm-${lang}-${theme}.json`), 'utf8'));
    assert.deepEqual(rWarm.consoleErrors, [], `${lang} warm: 0 console errors`);
    assert.deepEqual(rWarm.pageErrors, [], `${lang} warm: 0 page errors`);

    if (phase === 'after') {
      assert.ok(rCold.thumbFileCount >= 50, `expected cached thumbs on disk, got ${rCold.thumbFileCount}`);
      assert.ok(rCold.maxLoadedImgWidth <= 400, `grid covers must be downscaled (~360px), got maxLoadedImgWidth=${rCold.maxLoadedImgWidth}`);
      assert.equal(rCold.detailCoverUsesThumb, false, 'BookDetailOverview must keep full-resolution cover');
      assert.ok(rCold.detailCoverNaturalWidth > 400, `BookDetailOverview cover should stay full-res, got ${rCold.detailCoverNaturalWidth}`);
    }

    console.log(
      `[key746-live:${phase}] ${lang}/${theme}: PASS | cold(maxImgW=${rCold.maxLoadedImgWidth} avgFrame=${rCold.scroll.avgFrameMs}ms p95=${rCold.scroll.p95FrameMs}ms maxFrame=${rCold.scroll.maxFrameMs}ms >33ms=${rCold.scroll.framesOver33ms} longTasks=${rCold.scroll.longTaskCount}/${rCold.scroll.longTaskTotalMs}ms thumbs=${rCold.thumbFileCount}) | warm(avgFrame=${rWarm.scroll.avgFrameMs}ms p95=${rWarm.scroll.p95FrameMs}ms maxFrame=${rWarm.scroll.maxFrameMs}ms >33ms=${rWarm.scroll.framesOver33ms} longTasks=${rWarm.scroll.longTaskCount}/${rWarm.scroll.longTaskTotalMs}ms)`
    );
  }
  exitCode = 0;
} finally {
  for (const p of profilesToClean) {
    fs.rmSync(p, { recursive: true, force: true });
  }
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
