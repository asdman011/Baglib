// KEY-646 live check: calm Today focus area in Arabic (RTL) and English (LTR) at 1440px and 360px.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'today-live-evidence');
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
    const profile = fs.mkdtempSync(path.join(root, `today-live-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_DASHQ_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile, // no dev sample books: match a real install
      BAGLIB_DASHQ_EVIDENCE: evidence,
      BAGLIB_DASHQ_LANG: lang,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/today-live/main.cjs', `--user-data-dir=${profile}`], {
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
    assert.equal(result.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.equal(result.empty.emptyLibrary, true, `${lang}: empty library prompt on day one`);
    assert.equal(result.empty.cardsPanel, false, `${lang}: no cards panel before the first card`);
    assert.equal(result.empty.quranBeforeFocus, true, `${lang}: Quran card sits above the Today focus`);
    assert.equal(result.empty.headerButtons, 1, `${lang}: one visible header action (Add book) plus More`);
    assert.equal(result.filled.books.length, 2, `${lang}: both real books in the stack`);
    assert.equal(result.filled.reordered, true, `${lang}: reorder moves the second book to the top and survives a reload`);
    assert.equal(result.filled.quranRight, true, `${lang}: Quran card sits on the right`);
    assert.equal(result.filled.secondaryHidden, true, `${lang}: nothing below the Today cards`);
    assert.equal(result.filled.quranTall, true, `${lang}: Quran card spans two rows beside the others at 1440px`);
    assert.equal(result.filled.cardsPanel, true, `${lang}: cards panel appears once a card exists`);
    assert.equal(result.filled.overflow1440, false, `${lang}: no horizontal overflow at 1440px`);
    assert.equal(result.filled.overflow360, false, `${lang}: no horizontal overflow at 360px`);
    assert.equal(result.filled.readerOpened, true, `${lang}: Resume opens the reader`);
    assert.deepEqual(result.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(result.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[today-live] ${lang}: PASS hadith=${result.filled.hadith} prayer=${result.filled.prayer} ${JSON.stringify(result.filled.books)}`);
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
