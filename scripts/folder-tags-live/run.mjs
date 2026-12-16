// KEY-694 live check runner: builds a nested folder under .baglib-data/ from copies of real files
// in tests/real-files/, imports it through the real Import Wizard in Arabic (RTL) and English (LTR),
// verifies exact folder tags, duplicate-import idempotence, manual tag removal persistence, and
// captures screenshots of the import screen with the folder-tags preview line.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execSync } from 'node:child_process';
import electron from 'electron';
import { rendererAnswers } from '../lib/renderer.mjs';

const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const arPdfEntry = manifest.files.find(
  (f) => f.kind === 'pdf' && f.lang === 'ar' && f.textLayer === 'yes' && f.bytes < 1_000_000
);
const enEpubEntry = manifest.files.find(
  (f) => f.kind === 'epub' && f.lang === 'en' && f.bytes < 1_000_000
);
const arVideoEntry = manifest.files.find((f) => f.kind === 'video' && f.lang === 'ar');

assert.ok(arPdfEntry, 'small Arabic text-layer PDF exists in tests/real-files/manifest.json');
assert.ok(enEpubEntry, 'small English EPUB exists in tests/real-files/manifest.json');
assert.ok(arVideoEntry, 'Arabic video lecture exists in tests/real-files/manifest.json');

const realArPdf = path.resolve('tests/real-files', arPdfEntry.path);
const realEnEpub = path.resolve('tests/real-files', enEpubEntry.path);
const realArVideo = path.resolve('tests/real-files', arVideoEntry.path);
for (const p of [realArPdf, realEnEpub, realArVideo]) {
  assert.ok(fs.existsSync(p), `real file missing on disk: ${p}`);
}

const dataDir = path.resolve('.baglib-data');
fs.mkdirSync(dataDir, { recursive: true });
const runRoot = fs.mkdtempSync(path.join(dataDir, 'key694-live-'));
const evidenceDir = path.join(dataDir, 'key694-evidence');
fs.mkdirSync(evidenceDir, { recursive: true });

// Build nested folder tree from COPIES of real files (originals untouched)
const importRoot = path.join(runRoot, 'tree', 'كتب');
const arPdfCopy = path.join(importRoot, 'علوم البلاغة', 'للمبتدئين', 'الدفاع عن اراضي المسلمين.pdf');
const enEpubCopy = path.join(
  importRoot,
  'New folder (3)',
  '.hidden',
  'English Studies',
  'Why Would Feminists Trust the Police.epub'
);
const arVideoCopy = path.join(importRoot, 'محاضرات', 'التربية', 'طريقة تربية الطفل.mp4');
const jsFile = path.join(importRoot, 'علوم البلاغة', 'helper.js');
const pyFile = path.join(importRoot, 'English Studies', 'analyze.py');

for (const target of [arPdfCopy, enEpubCopy, arVideoCopy, jsFile, pyFile]) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
}
fs.copyFileSync(realArPdf, arPdfCopy);
fs.copyFileSync(realEnEpub, enEpubCopy);
fs.copyFileSync(realArVideo, arVideoCopy);
fs.writeFileSync(jsFile, 'export const ignored = true;\n', 'utf8');
fs.writeFileSync(pyFile, 'print("ignored code file")\n', 'utf8');

const rendererAlreadyRunning = await rendererAnswers();
const nextProcess = rendererAlreadyRunning
  ? null
  : spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', '127.0.0.1'], {
      stdio: 'ignore',
      windowsHide: true,
    });

let ready = false;
for (let i = 0; i < 90 && !ready; i++) {
  try {
    ready = (await fetch('http://127.0.0.1:3000')).status < 500;
  } catch {
    await new Promise((r) => setTimeout(r, 1000));
  }
}
assert.ok(ready, 'Next.js dev server did not start on localhost:3000');

let failed = 0;
try {
  for (const lang of (process.env.BAGLIB_FOLDER_TAGS_LANGS || 'ar,en').split(',')) {
    const profileDir = path.join(runRoot, `profile-${lang}`);
    fs.mkdirSync(profileDir, { recursive: true });
    const env = {
      ...process.env,
      BAGLIB_DATA_DIR: profileDir,
      BAGLIB_FT_PROFILE: profileDir,
      BAGLIB_FT_EVIDENCE: evidenceDir,
      BAGLIB_FT_LANG: lang,
      BAGLIB_FT_ROOT: importRoot,
      BAGLIB_FT_AR_PDF: arPdfCopy,
      BAGLIB_FT_EN_EPUB: enEpubCopy,
      BAGLIB_FT_AR_VIDEO: arVideoCopy,
      BAGLIB_REGISTER_PROTOCOL: '0',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    console.log(`[folder-tags-live] Running ${lang}...`);
    const code = await new Promise((resolve) => {
      const child = spawn(
        electron,
        ['scripts/folder-tags-live/main.cjs', `--user-data-dir=${profileDir}`, '--disable-features=CalculateNativeWinOcclusion'],
        { env, stdio: 'inherit', windowsHide: true }
      );
      const timer = setTimeout(() => {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      }, Number(process.env.BAGLIB_FT_LIMIT || 240_000));
      child.once('exit', (exitCode) => {
        clearTimeout(timer);
        resolve(exitCode ?? 1);
      });
    });
    failed ||= code;
  }
} finally {
  try {
    nextProcess?.kill('SIGTERM');
  } catch {}
  try {
    if (nextProcess) execSync('node scripts/ensure-port-free.js', { stdio: 'ignore' });
  } catch {}
  assert.equal(path.dirname(path.resolve(runRoot)), dataDir);
  try {
    fs.rmSync(runRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (err) {
    console.error('[folder-tags-live] Cleanup warning:', String(err));
  }
}

console.log(JSON.stringify({ passed: failed === 0, code: failed, evidenceDir }));
process.exit(failed);
