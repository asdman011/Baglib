import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import http from 'node:http';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'key457-evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of [
  'run.log',
  'step1-ar.json',
  'step1-en.json',
  'result-ar.json',
  'result-en.json',
  'ar-01-embedded-saved.png',
  'ar-02-reopen-pdfjs-textlayer.png',
  'en-01-embedded-saved.png',
  'en-02-reopen-pdfjs-textlayer.png',
  'error-ar-ocr-embed-save.txt',
  'error-ar-reopen-cleared-ocr.txt',
  'error-en-ocr-embed-save.txt',
  'error-en-reopen-cleared-ocr.txt',
]) {
  fs.rmSync(path.join(evidence, name), { force: true });
}
const logFd = fs.openSync(path.join(evidence, 'run.log'), 'a');

let activeChild = null;
const overall = setTimeout(() => {
  fs.writeSync(logFd, '\nKEY-457 live runner hard timeout\n');
  try { activeChild?.kill(); } catch {}
  process.exit(1);
}, 360_000);

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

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

function extractTextWithEngine(pdfPath, pageNum) {
  const venvPy = path.resolve('.baglib-data/pdf-engine/venv/Scripts/python.exe');
  const pythonBin = fs.existsSync(venvPy) ? venvPy : 'python';
  return execFileSync(
    pythonBin,
    ['-I', '-c', 'import pymupdf,sys; d=pymupdf.open(sys.argv[1]); print(d[int(sys.argv[2])-1].get_text("text"))', pdfPath, String(pageNum)],
    { encoding: 'utf8', timeout: 15_000 },
  );
}

async function runElectronStep(mode, step, profile, pdfPath, page) {
  const env = {
    ...process.env,
    BAGLIB_KEY457_MODE: mode,
    BAGLIB_KEY457_STEP: step,
    BAGLIB_KEY457_PROFILE: profile,
    BAGLIB_KEY457_EVIDENCE: evidence,
    BAGLIB_KEY457_PDF: pdfPath,
    BAGLIB_KEY457_PAGE: String(page),
    BAGLIB_REGISTER_PROTOCOL: '0',
    BAGLIB_DEV_URL: 'http://localhost:3000',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;

  const code = await new Promise((resolve, reject) => {
    activeChild = spawn(
      electron,
      ['scripts/key457-live/main.cjs', `--user-data-dir=${profile}`],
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
  assert.equal(code, 0, `key457-live ${mode}/${step} exited with ${code}`);
}

const realArabicPdf = path.resolve('tests/real-files/pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf');
const realArabicShaBefore = sha256(realArabicPdf);

const arProfile = fs.mkdtempSync(path.join(root, 'k457-ar-'));
const enProfile = fs.mkdtempSync(path.join(root, 'k457-en-'));
const arPdfCopy = path.join(arProfile, 'tahafut-copy.pdf');
const enPdf = path.join(enProfile, 'en-scan-fixture.pdf');
fs.copyFileSync(realArabicPdf, arPdfCopy);
createEnglishImageOnlyPdf(enPdf);

let exitCode = 1;
try {
  // Arabic RTL on COPY of real scanned PDF p50
  await runElectronStep('ar', 'ocr-embed-save', arProfile, arPdfCopy, 50);
  const arStep1 = JSON.parse(fs.readFileSync(path.join(evidence, 'step1-ar.json'), 'utf8'));
  await runElectronStep('ar', 'reopen-cleared-ocr', arProfile, arPdfCopy, 50);
  const arResult = JSON.parse(fs.readFileSync(path.join(evidence, 'result-ar.json'), 'utf8'));
  const arExtracted = extractTextWithEngine(arPdfCopy, 50);

  assert.equal(arResult.dir, 'rtl');
  assert.ok(arResult.textLayerCount > 10);
  assert.equal(arResult.ocrOverlayCount, 0);
  assert.equal(arResult.hasExpectedPageLabel, true);
  assert.equal(arResult.currentPageAfterClick, 50);
  assert.ok(arResult.selectedText.trim().split(/\s+/).length >= 2, `Expected space-separated Arabic selection, got: ${JSON.stringify(arResult.selectedText)}`);
  assert.ok(arResult.searchMatches >= 1, `Expected >= 1 Arabic in-book search match, got ${arResult.searchMatches}`);
  assert.ok(arExtracted.includes('وإذا كانت هذه'), `Expected space-separated Arabic text in PyMuPDF extraction, got: ${arExtracted.slice(0, 140)}`);
  assert.deepEqual(arStep1.consoleErrors, []);
  assert.deepEqual(arResult.consoleErrors, []);

  // English LTR on generated image-only PDF p1
  await runElectronStep('en', 'ocr-embed-save', enProfile, enPdf, 1);
  const enStep1 = JSON.parse(fs.readFileSync(path.join(evidence, 'step1-en.json'), 'utf8'));
  await runElectronStep('en', 'reopen-cleared-ocr', enProfile, enPdf, 1);
  const enResult = JSON.parse(fs.readFileSync(path.join(evidence, 'result-en.json'), 'utf8'));
  const enExtracted = extractTextWithEngine(enPdf, 1);

  assert.equal(enResult.dir, 'ltr');
  assert.ok(enResult.textLayerCount > 10);
  assert.equal(enResult.ocrOverlayCount, 0);
  assert.equal(enResult.hasExpectedPageLabel, true);
  assert.equal(enResult.currentPageAfterClick, 1);
  assert.ok(enResult.selectedText.trim().split(/\s+/).length >= 2, `Expected space-separated English selection, got: ${JSON.stringify(enResult.selectedText)}`);
  assert.ok(enResult.searchMatches >= 1, `Expected >= 1 English in-book search match, got ${enResult.searchMatches}`);
  assert.ok(enExtracted.includes('Knowledge'), `Expected English text in PyMuPDF extraction, got: ${enExtracted.slice(0, 120)}`);
  assert.deepEqual(enStep1.consoleErrors, []);
  assert.deepEqual(enResult.consoleErrors, []);

  // Real Arabic file on disk must be untouched
  assert.equal(sha256(realArabicPdf), realArabicShaBefore, 'Original real Arabic PDF must remain unchanged');

  fs.writeSync(logFd, `KEY-457 live PASS: ar=${JSON.stringify(arResult)}, en=${JSON.stringify(enResult)}\n`);
  console.log('KEY-457 live PASS:', JSON.stringify({ ar: { textLayerCount: arResult.textLayerCount, selected: arResult.selectedText, emergencyCount: arStep1.emergencyCount }, en: { textLayerCount: enResult.textLayerCount, selected: enResult.selectedText, emergencyCount: enStep1.emergencyCount } }));
  exitCode = 0;
} finally {
  fs.rmSync(arProfile, { recursive: true, force: true });
  fs.rmSync(enProfile, { recursive: true, force: true });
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
