// KEY-626..KEY-633 live runner: node scripts/book-scanner-live/run.mjs
// Builds stand-in cover photos from the real files (cover scans inside the Arabic scanned PDFs, cover images inside the
// English EPUBs) into .baglib-data/scan-evidence/photos, then drives the scanner in Arabic and in English.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'scan-evidence');
const photos = path.join(evidence, 'photos');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(photos, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

/** The first JPEG image stream of a scanned PDF: its cover scan. */
function firstPdfJpeg(file) {
  const bytes = fs.readFileSync(file);
  for (let at = 0; ;) {
    const start = bytes.indexOf('stream', at);
    if (start < 0) return null;
    let data = start + 6;
    if (bytes[data] === 13) data++;
    if (bytes[data] === 10) data++;
    if (bytes[data] === 0xff && bytes[data + 1] === 0xd8) return bytes.subarray(data, bytes.indexOf('endstream', data));
    at = data;
  }
}

/** The cover image inside an EPUB (a zip), read with the zip central directory. */
function epubCover(file) {
  const bytes = fs.readFileSync(file);
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = bytes.readUInt32LE(end + 16);
  const entries = [];
  for (let i = bytes.readUInt16LE(end + 10); i > 0; i--) {
    const nameLength = bytes.readUInt16LE(at + 28);
    entries.push({ name: bytes.subarray(at + 46, at + 46 + nameLength).toString(), method: bytes.readUInt16LE(at + 10), size: bytes.readUInt32LE(at + 20), offset: bytes.readUInt32LE(at + 42) });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  const images = entries.filter(entry => /\.(jpe?g|png)$/iu.test(entry.name));
  const cover = images.find(entry => /cover/iu.test(entry.name)) || images[0];
  const local = cover.offset + 30 + bytes.readUInt16LE(cover.offset + 26) + bytes.readUInt16LE(cover.offset + 28);
  const raw = bytes.subarray(local, local + cover.size);
  return { ext: path.extname(cover.name), data: cover.method === 8 ? zlib.inflateRawSync(raw) : raw };
}

// BAGLIB_SCAN_REAL_PHOTOS=1: the user's phone photos in tests/real-files/cover-photos (KEY-629) instead of stand-ins.
const realPhotos = process.env.BAGLIB_SCAN_REAL_PHOTOS === '1';
if (realPhotos) {
  for (const lang of ['ar', 'en']) {
    const folder = path.join('tests/real-files/cover-photos', lang);
    for (const name of fs.readdirSync(folder)) fs.copyFileSync(path.join(folder, name), path.join(photos, name));
  }
}
const arabic = 'tests/real-files/pdf/ar/scanned-image-only';
if (!realPhotos) for (const [index, name] of ['تهافت الفلاسفة.pdf', 'شرح لغة المحدث - طارق عوض الله.pdf'].entries()) {
  const jpeg = firstPdfJpeg(path.join(arabic, name));
  if (jpeg) fs.writeFileSync(path.join(photos, `ar-cover-${index + 1}.jpg`), jpeg);
}
const english = 'tests/real-files/epub/en';
if (!realPhotos) for (const [index, name] of fs.readdirSync(english).filter(entry => entry.endsWith('.epub')).entries()) {
  const cover = epubCover(path.join(english, name));
  fs.writeFileSync(path.join(photos, `en-cover-${index + 1}${cover.ext}`), cover.data);
}
fs.writeSync(log, `photos: ${fs.readdirSync(photos).join(', ')}\n`);

let renderer, server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(3000, '127.0.0.1', resolve); });
}

const runOne = lang => new Promise((resolve, reject) => {
  const profile = fs.mkdtempSync(path.join(root, `scan-${lang}-`));
  const env = { ...process.env, BAGLIB_SCAN_PROFILE: profile, BAGLIB_SCAN_EVIDENCE: evidence, BAGLIB_SCAN_LANG: lang, BAGLIB_SCAN_PHOTOS: photos, BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DEV_URL: 'http://localhost:3000' };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;
  const child = spawn(electron, ['scripts/book-scanner-live/main.cjs', `--user-data-dir=${profile}`], { env, stdio: ['ignore', log, log], windowsHide: true });
  const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, 600_000);
  child.once('error', reject);
  child.once('exit', code => { clearTimeout(timer); fs.rmSync(profile, { recursive: true, force: true }); resolve(code ?? 1); });
});

let exitCode = 1;
try {
  for (const lang of ['ar', 'en']) {
    const code = await runOne(lang);
    const errorFile = path.join(evidence, `error-${lang}.txt`);
    assert.equal(code, 0, fs.existsSync(errorFile) ? fs.readFileSync(errorFile, 'utf8') : `exit ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}.json`), 'utf8'));
    assert.equal(result.layout.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.equal(result.scans.length, fs.readdirSync(photos).length);
    assert.ok(result.filedBooks.length > 0, 'at least one book was filed');
    for (const book of result.filedBooks) {
      assert.equal(book.bookType === 'physical' || book.bookType === 'hybrid', true, `${book.title} is ${book.bookType}`);
      assert.ok(book.room && book.shelf === '2', `${book.title} has the shelf stamp`);
      assert.ok(book.coverExists, `${book.title} has a cover file`);
    }
    assert.equal(result.visionBlocked, true, 'the Gemini switch stays off until AI is set up');
    if (process.env.BAGLIB_SCAN_GEMINI_KEY) assert.ok(result.scans.some(scan => scan.readBy === 'gemini'), 'Gemini read at least one cover');
    assert.deepEqual(result.consoleErrors, []);
    console.log(`[book-scanner-live] ${lang}: ${result.scans.map(scan => `${scan.name} → ${scan.status}${scan.readBy ? ` [${scan.readBy}${scan.visionError ? ' ' + scan.visionError : ''}]` : ''} «${scan.fields.title ?? ''}»`).join(' | ')}`);
  }
  exitCode = 0;
} finally {
  await Promise.race([
    (async () => { try { server?.closeAllConnections?.(); server?.close(); } catch { /* closed */ } if (renderer) await renderer.close().catch(() => {}); })(),
    new Promise(resolve => setTimeout(resolve, 10_000)),
  ]);
  fs.closeSync(log);
  process.exit(exitCode);
}
