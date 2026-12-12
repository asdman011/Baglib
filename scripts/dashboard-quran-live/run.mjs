// KEY-644 live check: fixed Dashboard Quran card in Arabic (RTL) and English (LTR) at 1440px and 360px.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'dashboard-quran-evidence');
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

const runOne = (lang) =>
  new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(root, `dash-quran-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_DASHQ_PROFILE: profile,
      BAGLIB_DASHQ_EVIDENCE: evidence,
      BAGLIB_DASHQ_LANG: lang,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/dashboard-quran-live/main.cjs', `--user-data-dir=${profile}`], {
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
  for (const lang of ['ar', 'en']) {
    const code = await runOne(lang);
    const errorFile = path.join(evidence, `error-${lang}.txt`);
    assert.equal(code, 0, fs.existsSync(errorFile) ? fs.readFileSync(errorFile, 'utf8') : `exit ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}.json`), 'utf8'));
    assert.equal(result.dir, lang === 'ar' ? 'rtl' : 'ltr', `${lang}: dir matches UI language`);
    assert.equal(result.defaultPage, 1, `${lang}: fresh profile opens Quran card on page 1`);
    assert.equal(result.cannotHideInCustomize, true, `${lang}: Quran card cannot be removed in Customize modal`);
    assert.equal(result.planCard.page, 21, `${lang}: after finishing 20 pages, card opens on page 21`);
    assert.equal(result.planCard.mushafDir, 'rtl', `${lang}: Mushaf text is RTL in both UI languages`);
    assert.ok(result.planCard.previewHeight > 120, `${lang}: Mushaf preview has rendered height`);
    assert.ok(result.planCard.nonBgPixels > 200, `${lang}: Mushaf preview visibly painted`);
    assert.equal(result.planCard.overflow1440, false, `${lang}: no horizontal overflow at 1440px`);
    assert.equal(result.narrow360.overflow360, false, `${lang}: no horizontal overflow at 360px`);
    assert.ok(result.narrow360.cardHeight > 120, `${lang}: card stays visible at 360px`);
    assert.equal(result.readerOpenedPage, 21, `${lang}: clicking card opens full Quran reader at page 21`);
    assert.equal(result.addonOffCardHidden, true, `${lang}: turning Quran add-on off hides card cleanly`);
    assert.deepEqual(result.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(result.pageErrors, [], `${lang}: 0 page errors`);
    console.log(
      `[dashboard-quran-live] ${lang}: PASS (default=1, planPage=${result.planCard.page}, px=${result.planCard.nonBgPixels}, readerPage=${result.readerOpenedPage}, addonOffHidden=${result.addonOffCardHidden}, errors=0)`,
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
