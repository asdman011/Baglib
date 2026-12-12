// KEY-640 live runner: node scripts/phone-scanner-live/run.mjs
// Drives the phone scanner in the real app in Arabic and in English, with the user's real cover photos
// (tests/real-files/cover-photos). Optional: BAGLIB_QR_DECODER=<path to jsQR.js outside the repo> also decodes the QR code.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'phone-scan-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');
const covers = path.resolve('tests/real-files/cover-photos');
const PHOTOS = {
  ar: [path.join(covers, 'ar', 'ar-sharh-ibn-aqil-vol1.jpg'), path.join(covers, 'ar', 'ar-alrisala-shafii.jpg')],
  en: [path.join(covers, 'en', 'en-guns-germs-steel.jpg'), path.join(covers, 'en', 'en-1984-orwell.jpg')],
};

let renderer, server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(3000, '127.0.0.1', resolve); });
}

const runOne = lang => new Promise((resolve, reject) => {
  const profile = fs.mkdtempSync(path.join(root, `phone-${lang}-`));
  const env = {
    ...process.env, BAGLIB_SCAN_PROFILE: profile, BAGLIB_SCAN_EVIDENCE: evidence, BAGLIB_SCAN_LANG: lang, BAGLIB_PHONE_PHOTOS: JSON.stringify(PHOTOS[lang]),
    BAGLIB_PHONE_LINK_HOST: '127.0.0.1', BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DEV_URL: 'http://localhost:3000',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BAGLIB_LIVE_VISIBLE;
  const child = spawn(electron, ['scripts/phone-scanner-live/main.cjs', `--user-data-dir=${profile}`], { env, stdio: ['ignore', log, log], windowsHide: true });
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
    assert.match(result.url, /^http:\/\/127\.0\.0\.1:\d+\/p\/[A-Za-z0-9_-]{43}$/u);
    if (process.env.BAGLIB_QR_DECODER) assert.equal(result.qrDecoded, result.url, 'the QR code on screen holds the address');
    assert.equal(result.phoneLayout.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.ok(result.phoneLayout.width <= result.phoneLayout.viewport, 'no sideways scrolling on the phone');
    assert.equal(result.volumeAfter, '3', 'the volume number went up after each photo');
    assert.equal(result.scans.length, 2);
    result.scans.forEach((scan, index) => {
      assert.equal(scan.fields.volumeNumber, String(index + 1));
      assert.equal(scan.fields.totalVolumes, 4);
      assert.ok(scan.fields.seriesTitle, 'set title kept');
      assert.ok(scan.edited.includes('seriesTitle'), 'set details count as the reader\'s own');
      assert.ok(scan.hasOcrCopy, 'the desktop made the OCR copy');
      assert.ok(scan.photo && Math.max(scan.photo.width, scan.photo.height) <= 2000, 'the phone reduced the photo');
    });
    assert.ok(result.scans.some(scan => scan.hasImprint), 'the title page arrived');
    assert.ok(result.phoneStatuses.length === 2 && result.phoneStatuses.every(text => text.trim()), 'status came back to the phone');
    assert.equal(result.portClosed, true, 'stopping closed the port');
    assert.deepEqual(result.consoleErrors, []);
    console.log(`[phone-scanner-live] ${lang}: qr ${result.qrDecoded === result.url ? 'decoded' : 'not checked'} | ${result.scans.map(scan => `${scan.status} «${scan.fields.title ?? ''}» ${scan.fields.seriesTitle} v${scan.fields.volumeNumber}/${scan.fields.totalVolumes}${scan.hasImprint ? ' +title page' : ''}`).join(' | ')} | phone: ${result.phoneStatuses.join(', ')}`);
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
