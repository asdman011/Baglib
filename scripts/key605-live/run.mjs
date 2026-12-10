// Live runner (2026-12-10, KEY-605): runs scripts/key605-live/main.cjs in both Arabic (RTL) and
// English (LTR) on throwaway profiles under .baglib-data/ (windows off-screen). Uses a real Arabic PDF
// and a real English EPUB from tests/real-files/ read-only and verifies SHA-256 unchanged.
// Never touches %APPDATA%\baglib. Always calls process.exit when done.

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'key605-evidence');
fs.mkdirSync(evidence, { recursive: true });

const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const realSpecs = [
  {
    id: 'live-ar-pdf',
    lang: 'ar',
    format: 'pdf',
    rel: 'pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf',
    title: 'الدفاع عن أراضي المسلمين',
    author: 'عبدالله عزام',
  },
  {
    id: 'live-en-epub',
    lang: 'en',
    format: 'epub',
    rel: 'epub/en/Fundamentals of Cost Accounting - Lanen, William;Anderson, Shanno.epub',
    title: 'Fundamentals of Cost Accounting',
    author: 'William Lanen',
  },
];

const files = realSpecs.map(spec => {
  const filename = path.resolve('tests/real-files', spec.rel);
  assert.ok(fs.existsSync(filename), `Missing real test file: ${filename}`);
  return { ...spec, filename, beforeHash: sha256(filename) };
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
    console.log('[key605-live] Reusing existing renderer on :3000');
    return;
  }
  console.log('[key605-live] Starting renderer dev server on :3000...');
  devServer = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev:next'] : ['run', 'dev:next'],
    { stdio: 'ignore', windowsHide: true },
  );
  for (let i = 0; i < 120; i++) {
    if (await checkPort3000()) {
      console.log('[key605-live] Renderer ready on :3000');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Timed out waiting for renderer on :3000');
}

function stopRendererServer() {
  if (!devServer || !devServer.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(devServer.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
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
    const directory = fs.mkdtempSync(path.join(data, 'key605-live-'));
    const env = {
      ...process.env,
      BAGLIB_DATA_DIR: directory,
      BAGLIB_LIVE_DIR: directory,
      BAGLIB_LIVE_EVIDENCE: evidence,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_LIVE_FILES: JSON.stringify(files),
      BAGLIB_REGISTER_PROTOCOL: '0',
    };
    delete env.ELECTRON_RUN_AS_NODE;

    const code = await new Promise(resolve => {
      const child = spawn(
        electron,
        [
          'scripts/key605-live/main.cjs',
          '--user-data-dir=' + directory,
          '--disable-features=CalculateNativeWinOcclusion',
        ],
        { env, stdio: 'inherit', windowsHide: true },
      );
      const timeout = setTimeout(() => {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      }, 300_000);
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

  // Confirm real files in tests/real-files/ were never modified
  for (const file of files) {
    assert.equal(sha256(file.filename), file.beforeHash, `Real test file modified: ${file.filename}`);
  }
} finally {
  stopRendererServer();
}

console.log(JSON.stringify({ code: failed, evidence }));
process.exit(failed);
