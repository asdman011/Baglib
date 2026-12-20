// KEY-695 live check: the Courses card on Today in Arabic (RTL) and English (LTR), 1280px and 480px.
// Uses copies of the real Arabic and English videos in tests/real-files; the originals are never touched.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'courses-card-live-evidence');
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

const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const files = manifest.files ?? manifest;
const pick = (prefix) => files.find((entry) => entry.path.startsWith(prefix) && entry.path.endsWith('.mp4'))?.path;
const sources = [pick('video/ar/'), pick('video/en/')].map((p) => {
  assert.ok(p, 'Arabic and English videos exist in tests/real-files/manifest.json');
  return path.resolve('tests/real-files', p);
});
function copyVideos(profile) {
  const dir = path.join(profile, 'videos');
  fs.mkdirSync(dir, { recursive: true });
  return sources.map((source) => {
    const target = path.join(dir, path.basename(source));
    fs.copyFileSync(source, target);
    return target;
  });
}

const runOne = (lang) =>
  new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(root, `courses-card-live-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_CC_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile, // no dev sample books: match a real install
      BAGLIB_CC_EVIDENCE: evidence,
      BAGLIB_CC_LANG: lang,
      BAGLIB_CC_VIDEOS: JSON.stringify(copyVideos(profile)),
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/courses-card-live/main.cjs', `--user-data-dir=${profile}`], {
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
  for (const lang of (process.env.BAGLIB_CC_LANGS || 'ar,en').split(',')) {
    const code = await runOne(lang);
    const errorFile = path.join(evidence, `error-${lang}.txt`);
    assert.equal(code, 0, fs.existsSync(errorFile) ? fs.readFileSync(errorFile, 'utf8') : `exit ${code}`);
    const r = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}.json`), 'utf8'));
    const rtl = lang === 'ar' ? 'rtl' : 'ltr';
    assert.equal(r.dir, rtl, `${lang}: page direction`);
    assert.equal(r.dayOne.empty && r.dayOne.addButton && r.dayOne.rows.length === 0, true, `${lang}: day one shows the empty state with one button`);
    assert.equal(r.filled.dir, rtl, `${lang}: card direction`);
    assert.equal(r.filled.rows.length, 2, `${lang}: two courses in progress`);
    const series = r.filled.rows.find((row) => row.kind === 'lecture-series');
    const pathway = r.filled.rows.find((row) => row.kind === 'pathway');
    assert.ok(series && pathway, `${lang}: one lecture series row and one pathway row`);
    assert.equal(series.bar, '50', `${lang}: series 1 of 2 lectures done`);
    assert.ok(/1:15|١:١٥/u.test(series.next), `${lang}: series shows the resume time 1:15 (${series.next})`);
    assert.equal(pathway.bar, '33', `${lang}: pathway 1 of 3 steps done`);
    assert.ok(pathway.next.includes(lang === 'ar' ? 'الإعراب والبناء' : 'Declension'), `${lang}: pathway shows its next step (${pathway.next})`);
    assert.ok(r.filled.rows.every((row) => row.fillStartsAtStart === true), `${lang}: progress bars fill from the start side`);
    assert.equal(r.filled.overflow, false, `${lang}: no horizontal overflow at 1280px`);
    assert.equal(r.narrow.overflow, false, `${lang}: no horizontal overflow at 480px`);
    assert.equal(r.light.dark, false, `${lang}: light theme applied`);
    assert.equal(r.light.rows, 2, `${lang}: both rows in light theme`);
    assert.ok(r.light.minContrast >= 4.5, `${lang}: light theme text contrast >= 4.5 (got ${r.light.minContrast.toFixed(2)}: ${r.light.faintest})`);
    assert.equal(r.pathwayOpen.selected, true, `${lang}: pathway row opens that pathway`);
    assert.equal(r.pathwayOpen.stepFocused && r.pathwayOpen.stepVisible, true, `${lang}: the next step is in view and highlighted`);
    assert.ok(r.lectureOpen.src.includes(r.lectureOpen.expectedFile), `${lang}: the next lecture opens (${r.lectureOpen.src})`);
    assert.ok(Math.abs(r.lectureOpen.time - 75) < 3, `${lang}: the lecture resumes at 1:15 (got ${r.lectureOpen.time})`);
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[courses-card-live] ${lang}: PASS rows=${r.filled.rows.map((row) => `${row.kind}:${row.amount}`).join(', ')} lecture=${r.lectureOpen.time.toFixed(1)}s lightContrast=${r.light.minContrast.toFixed(2)}`);
  }
  exitCode = 0;
} catch (error) {
  console.error('[courses-card-live] FAIL', error.message);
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
