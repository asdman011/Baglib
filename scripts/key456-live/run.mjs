import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import http from 'node:http';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key456-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of [
  'run.log',
  'step1-ar.json',
  'step1-en.json',
  'result-ar.json',
  'result-en.json',
  'ar-01-ocr-highlight.png',
  'ar-02-reopen-search.png',
  'en-01-ocr-highlight.png',
  'en-02-reopen-search.png',
  'error-ar-ocr-select-highlight.txt',
  'error-ar-reopen-verify.txt',
  'error-en-ocr-select-highlight.txt',
  'error-en-reopen-verify.txt',
]) {
  fs.rmSync(path.join(evidence, name), { force: true });
}
const logFd = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const overall = setTimeout(() => {
  fs.writeSync(logFd, '\nKEY-456 live runner hard timeout\n');
  try { activeChild?.kill(); } catch {}
  process.exit(1);
}, 360_000);

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({
    dev: true,
    quiet: true,
    dir: path.resolve('src/renderer'),
    hostname: '127.0.0.1',
    port: 3000,
  });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(3000, '127.0.0.1', resolve);
  });
}

function createEnglishImageOnlyPdf(outPath) {
  const py = `
from PIL import Image, ImageDraw, ImageFont
img = Image.new("RGB", (1240, 1754), "white")
draw = ImageDraw.Draw(img)
font = None
for name in ["arial.ttf", "DejaVuSans.ttf", "C:/Windows/Fonts/arial.ttf"]:
    try:
        font = ImageFont.truetype(name, 36)
        break
    except Exception:
        pass
if font is None:
    font = ImageFont.load_default()
lines = [
    "Knowledge begins with careful reading and reflection.",
    "Digital libraries preserve manuscripts for future scholars.",
    "Accurate text selection enables lasting study highlights.",
]
y = 220
for line in lines:
    draw.text((120, y), line, fill="black", font=font)
    y += 110
img.save(${JSON.stringify(outPath)}, "PDF", resolution=150.0)
`;
  const venvPy = path.resolve('.baglib-data/pdf-engine/venv/Scripts/python.exe');
  const pythonBin = fs.existsSync(venvPy) ? venvPy : 'python';
  execFileSync(pythonBin, ['-c', py], { stdio: 'ignore', timeout: 15_000 });
}

async function runElectronStep(mode, step, profile, pdfPath, page) {
  const env = {
    ...process.env,
    BAGLIB_KEY456_MODE: mode,
    BAGLIB_KEY456_STEP: step,
    BAGLIB_KEY456_PROFILE: profile,
    BAGLIB_KEY456_EVIDENCE: evidence,
    BAGLIB_KEY456_PDF: pdfPath,
    BAGLIB_KEY456_PAGE: String(page),
    BAGLIB_REGISTER_PROTOCOL: '0',
    BAGLIB_DEV_URL: 'http://localhost:3000',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;

  const code = await new Promise((resolve, reject) => {
    activeChild = spawn(
      electron,
      ['scripts/key456-live/main.cjs', `--user-data-dir=${profile}`],
      { env, stdio: ['ignore', logFd, logFd], windowsHide: true },
    );
    const timer = setTimeout(() => {
      try { activeChild?.kill(); } catch {}
    }, 150_000);
    activeChild.once('error', reject);
    activeChild.once('exit', c => {
      clearTimeout(timer);
      activeChild = null;
      resolve(c ?? 1);
    });
  });
  assert.equal(code, 0, `key456-live ${mode}/${step} exited with ${code}`);
}

let exitCode = 1;
try {
  // 1. Arabic real scanned PDF
  const arProfile = fs.mkdtempSync(path.join(root, 'k456-ar-'));
  try {
    const arPdf = path.resolve('tests/real-files/pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf');
    await runElectronStep('ar', 'ocr-select-highlight', arProfile, arPdf, 50);
    await runElectronStep('ar', 'reopen-verify', arProfile, arPdf, 50);
    const resAr = JSON.parse(fs.readFileSync(path.join(evidence, 'result-ar.json'), 'utf8'));
    assert.equal(resAr.dir, 'rtl');
    assert.equal(resAr.copiedOk, true);
    assert.equal(resAr.highlightPersisted, true);
    assert.ok(resAr.searchMatches >= 1, `Expected Arabic in-page search hit, got ${resAr.searchMatches}`);
    assert.deepEqual(resAr.consoleErrors, []);
  } finally {
    fs.rmSync(arProfile, { recursive: true, force: true });
  }

  // 2. English generated image-only PDF fixture
  const enProfile = fs.mkdtempSync(path.join(root, 'k456-en-'));
  try {
    const enPdf = path.join(enProfile, 'en-scan-fixture.pdf');
    createEnglishImageOnlyPdf(enPdf);
    await runElectronStep('en', 'ocr-select-highlight', enProfile, enPdf, 1);
    await runElectronStep('en', 'reopen-verify', enProfile, enPdf, 1);
    const resEn = JSON.parse(fs.readFileSync(path.join(evidence, 'result-en.json'), 'utf8'));
    assert.equal(resEn.dir, 'ltr');
    assert.equal(resEn.copiedOk, true);
    assert.equal(resEn.highlightPersisted, true);
    assert.ok(resEn.searchMatches >= 1, `Expected English in-page search hit, got ${resEn.searchMatches}`);
    assert.deepEqual(resEn.consoleErrors, []);
  } finally {
    fs.rmSync(enProfile, { recursive: true, force: true });
  }

  console.log('KEY-456 live harness PASS (ar + en)');
  exitCode = 0;
} finally {
  await Promise.race([
    (async () => {
      try { server?.closeAllConnections?.(); } catch {}
      try { server?.close(); } catch {}
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise(resolve => setTimeout(resolve, 10_000)),
  ]);
  clearTimeout(overall);
  try { fs.closeSync(logFd); } catch {}
  process.exit(exitCode);
}
