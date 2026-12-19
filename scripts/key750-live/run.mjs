// KEY-750 live runner: the reader Menu's Open… (and Ctrl+O) opens picked files at once, Arabic (dark) + English (light), off-screen.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key750-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  try { fs.writeSync(log, '[key750-live] HARD TIMEOUT\n'); } catch { /* ignore */ }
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
    const profile = fs.mkdtempSync(path.join(root, `k750-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_K750_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_K750_EVIDENCE: evidence,
      BAGLIB_K750_LANG: lang,
      BAGLIB_K750_THEME: theme,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key750-live/main.cjs', `--user-data-dir=${profile}`], {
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
    assert.equal(r.openItem, lang === 'ar' ? 'فتح…' : 'Open…');
    assert.equal(r.booksAdded, 2, 'the two picked files joined the Library');
    assert.equal(r.tabs, 3, 'each picked file has its own tab, beside the book already open');
    assert.equal(r.activeTitle, r.firstPickedTitle, 'the first picked file is shown');
    assert.ok(r.openMs < 5000, `opened in ${r.openMs} ms`);
    assert.equal(r.coverLater, true, 'the PDF cover was filled in the background');
    assert.equal(r.tabTitleUpdated, true, `the tab shows the real title (${r.tabTitleNow})`);
    assert.equal(r.ctrlONoDuplicates, true, 'Ctrl+O on files already open adds no tabs or books');
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[key750-live] ${lang}/${theme}: PASS in ${r.openMs} ms (${r.screenshots.length} screenshots in ${evidence})`);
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
