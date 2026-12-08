// Live verification for KEY-582: per-book searchable text status + "N books not searched" notice.
// Off-screen windows, throwaway profiles under .baglib-data/, real AR & EN PDFs from tests/real-files/ (read-only; NO OCR run).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'key582-evidence');
fs.mkdirSync(evidence, { recursive: true });

const wanted = [
  {
    id: 'ts582-en-good',
    lang: 'en',
    expectedStatus: 'searchable',
    rel: 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
    title: 'Why lyrics last: evolution, cognition, and Shakespeare',
    author: 'Brian Boyd',
  },
  {
    id: 'ts582-ar-good',
    lang: 'ar',
    expectedStatus: 'searchable',
    rel: 'pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf',
    title: 'الدفاع عن أراضي المسلمين',
    author: 'عبدالله عزام',
  },
  {
    id: 'ts582-ar-scan',
    lang: 'ar',
    expectedStatus: 'needs_ocr',
    rel: 'pdf/ar/scanned-image-only/تفسير الموعذتين لابن تيمية.pdf',
    title: 'تفسير المعوذتين لابن تيمية',
    author: 'ابن تيمية',
  },
  {
    id: 'ts582-ar-corrupt',
    lang: 'ar',
    expectedStatus: 'corrupt_text',
    rel: 'pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
    title: 'مآلات الخطاب المدني',
    author: 'إبراهيم السكران',
  },
];

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = wanted.map(entry => {
  const filename = path.resolve('tests/real-files', entry.rel);
  assert.ok(fs.existsSync(filename), `Missing real test file: ${filename}`);
  return { ...entry, filename, before: hash(filename) };
});

function checkPort3000() {
  return new Promise(resolve => {
    const req = http.get('http://localhost:3000', res => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

let devServer = null;
async function ensureRendererServer() {
  if (await checkPort3000()) {
    console.log('[text-status-live] Reusing existing renderer on :3000');
    return;
  }
  console.log('[text-status-live] Starting renderer dev server on :3000...');
  devServer = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev:renderer'] : ['run', 'dev:renderer'],
    { stdio: 'ignore', windowsHide: true }
  );
  for (let i = 0; i < 120; i++) {
    if (await checkPort3000()) {
      console.log('[text-status-live] Renderer ready on :3000');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Timed out waiting for renderer on :3000');
}

function stopRendererServer() {
  if (!devServer || !devServer.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(devServer.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try {
      devServer.kill('SIGTERM');
    } catch {}
  }
  devServer = null;
}

let failed = 0;
try {
  await ensureRendererServer();

  for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
    const directory = fs.mkdtempSync(path.join(data, 'ts582-live-'));
    fs.writeFileSync(path.join(directory, 'inputs.json'), JSON.stringify(files));
    const env = {
      ...process.env,
      BAGLIB_DATA_DIR: directory,
      BAGLIB_LIVE_DIR: directory,
      BAGLIB_LIVE_EVIDENCE: evidence,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_REGISTER_PROTOCOL: '0',
    };
    delete env.ELECTRON_RUN_AS_NODE;

    const code = await new Promise(resolve => {
      const child = spawn(
        electron,
        ['scripts/text-status-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'],
        { env, stdio: 'inherit', windowsHide: true }
      );
      const timeout = setTimeout(() => {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      }, 240_000);
      child.once('exit', value => {
        clearTimeout(timeout);
        resolve(value ?? 1);
      });
    });

    failed ||= code;
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), data);
    try {
      fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch (error) {
      console.error('Cleanup warning:', String(error));
    }
  }

  for (const file of files) {
    if (hash(file.filename) !== file.before) {
      console.error('Real file changed: ' + file.filename);
      failed ||= 3;
    }
  }
} finally {
  stopRendererServer();
}

console.log(JSON.stringify({ code: failed, evidence }));
process.exit(failed);
