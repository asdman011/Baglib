// Perf wave 6 live runner: verifies state split in real off-screen Electron (ar/dark & en/light)
// with real PDF files from tests/real-files/.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const manifest = JSON.parse(fs.readFileSync(path.resolve('tests/real-files/manifest.json'), 'utf8'));
const arPdfRel = manifest.files.find((f) => f.kind === 'pdf' && f.lang === 'ar' && !f.path.includes('scanned'))?.path;
const enPdfRel = manifest.files.find((f) => f.kind === 'pdf' && f.lang === 'en')?.path;
assert.ok(arPdfRel && enPdfRel, 'Expected real Arabic and English PDFs in tests/real-files/manifest.json');
const arPdf = path.resolve('tests/real-files', arPdfRel);
const enPdf = path.resolve('tests/real-files', enPdfRel);

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'perf-state-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  process.exit(1);
}, 240_000);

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

const runOne = (lang, theme, pdfPath) =>
  new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(root, `p6-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_PERF6_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_PERF6_EVIDENCE: evidence,
      BAGLIB_PERF6_LANG: lang,
      BAGLIB_PERF6_THEME: theme,
      BAGLIB_PERF6_PDF: pdfPath,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/perf-state-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    activeChild = child;
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* gone */ }
    }, 120_000);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (activeChild === child) activeChild = null;
      fs.rmSync(profile, { recursive: true, force: true });
      resolve({ code: code ?? 1 });
    });
  });

let exitCode = 1;
try {
  for (const [lang, theme, pdfPath] of [['ar', 'dark', arPdf], ['en', 'light', enPdf]]) {
    const res = await runOne(lang, theme, pdfPath);
    const errFile = path.join(evidence, `error-${lang}-${theme}.txt`);
    assert.equal(res.code, 0, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : `exit ${res.code}`);
    const r = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}-${theme}.json`), 'utf8'));

    assert.equal(r.mutationCheck.paletteOpened, true, `${lang}: Command Palette must open via Ctrl+K`);
    assert.equal(r.mutationCheck.bgMutations, 0, `${lang}: Background tab must have 0 DOM mutations when Command Palette toggles`);
    assert.equal(r.toggleProbe.themeToggled, true, `${lang}: Theme toggle must still work`);
    assert.equal(r.toggleProbe.langToggled, true, `${lang}: Language toggle must still work`);
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);

    console.log(
      `[perf-state-live] ${lang}/${theme}: PASS — tabs=${r.mutationCheck.tabPanelCount}, hasBg=${r.mutationCheck.hasBgPanel}, paletteOpened=${r.mutationCheck.paletteOpened}, bgMutations=${r.mutationCheck.bgMutations}, themeToggled=${r.toggleProbe.themeToggled}, langToggled=${r.toggleProbe.langToggled}`,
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
