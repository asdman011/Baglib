// KEY-747 live runner: imports a real DOCX and saves a real Feed article (with lead image + without image)
// and verifies covers render in both AR (dark) and EN (light) UIs.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key747-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const hardTimer = setTimeout(() => {
  try { activeChild?.kill(); } catch { /* gone */ }
  try { fs.writeSync(log, '[key747-live] HARD TIMEOUT\n'); } catch { /* ignore */ }
  process.exit(1);
}, 300_000);

// Local HTTP fixture server serving a realistic Feed article (with og:image from tests/real-files/cover-photos)
// and a second plain-text Feed article (without images).
const realCoverPath = path.resolve('tests/real-files/cover-photos/ar/ar-alrisala-shafii.jpg');
const realCoverBytes = fs.readFileSync(realCoverPath);

const feedServer = http.createServer((req, res) => {
  if (req.url === '/hero.jpg') {
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': realCoverBytes.length });
    res.end(realCoverBytes);
    return;
  }
  if (req.url === '/article-with-cover') {
    const html = `<!doctype html><html lang="ar" dir="rtl"><head>
      <meta charset="utf-8">
      <title>مقال بحثي حول أصول الفقه</title>
      <meta property="og:image" content="http://127.0.0.1:${feedServer.address().port}/hero.jpg">
      <meta name="author" content="د. باحث تجريبي">
    </head><body><article>
      <h1>مقال بحثي حول أصول الفقه</h1>
      <p>${'هذا نص مقالي طويل يختبر استخراج الغلاف وحفظ المقال من الخلاصة إلى المكتبة بنجاح. '.repeat(25)}</p>
    </article></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  if (req.url === '/article-no-cover') {
    const html = `<!doctype html><html lang="en" dir="ltr"><head>
      <meta charset="utf-8">
      <title>Plain Text Feed Essay</title>
      <meta name="author" content="Sample Essayist">
    </head><body><article>
      <h1>Plain Text Feed Essay</h1>
      <p>${'This plain text article has no lead image or inline images and should render cleanly with the standard placeholder. '.repeat(20)}</p>
    </article></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

await new Promise((resolve, reject) => {
  feedServer.once('error', reject);
  feedServer.listen(0, '127.0.0.1', resolve);
});
const feedBaseUrl = `http://127.0.0.1:${feedServer.address().port}`;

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
    const profile = fs.mkdtempSync(path.join(root, `k747-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_K747_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_K747_EVIDENCE: evidence,
      BAGLIB_K747_LANG: lang,
      BAGLIB_K747_THEME: theme,
      BAGLIB_K747_FEED_URL: feedBaseUrl,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key747-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    activeChild = child;
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* gone */ }
    }, 180_000);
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
    assert.equal(r.docxImportSuccess, true, `${lang}: real DOCX import succeeded`);
    assert.equal(r.docxCoverExists, true, `${lang}: real DOCX got first-page cover on disk`);
    assert.equal(r.docxCoverLoadedInUi, true, `${lang}: real DOCX cover rendered in Library UI`);
    assert.equal(r.feedWithCoverSuccess, true, `${lang}: Feed article with og:image promoted`);
    assert.equal(r.feedCoverIsLocalPath, true, `${lang}: Feed cover is local path (not file://)`);
    assert.equal(r.feedCoverLoadedInUi, true, `${lang}: Feed article cover rendered in Library UI`);
    assert.equal(r.feedNoCoverSuccess, true, `${lang}: Feed article without image promoted`);
    assert.equal(r.feedNoCoverShowsPlaceholder, true, `${lang}: Feed article without image shows clean placeholder`);
    assert.deepEqual(r.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(r.pageErrors, [], `${lang}: 0 page errors`);
    console.log(`[key747-live] ${lang}/${theme}: PASS (docxCoverW=${r.docxImgWidth} feedCoverW=${r.feedImgWidth}, screenshots in ${evidence})`);
  }
  exitCode = 0;
} finally {
  await Promise.race([
    (async () => {
      try {
        feedServer.closeAllConnections?.();
        feedServer.close();
      } catch { /* closed */ }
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
