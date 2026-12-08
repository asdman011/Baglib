// Live run (2026-12-08, KEY-587): verifies the Add-ons settings page, turning Feed off
// across nav/command palette/settings directory, restoring a turned-off add-on tab into the
// "Needs X" card and turning it back on, state persistence across an actual Electron restart,
// core library/reader/notes immunity with real AR & EN books from tests/real-files/, and
// wide + 360px layouts in both Arabic (RTL) and English (LTR).
// Off-screen windows, throwaway profiles under .baglib-data/, never touches the real profile.

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'key587-evidence');
fs.mkdirSync(evidence, { recursive: true });

const wanted = [
  ['pdf', 'ar', 'pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf', 'الدفاع عن أراضي المسلمين', 'عبدالله عزام'],
  ['pdf', 'en', 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf', 'Why lyrics last: evolution, cognition, and Shakespeare', 'Brian Boyd'],
];

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = wanted.map(([kind, fileLang, rel, title, author], index) => {
  const filename = path.resolve('tests/real-files', rel);
  assert.ok(fs.existsSync(filename), `Missing real test file: ${filename}`);
  return { kind, lang: fileLang, filename, id: `addon587-${index}`, title, author, before: hash(filename) };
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
    console.log('[addons-live] Reusing existing renderer on :3000');
    return;
  }
  console.log('[addons-live] Starting renderer dev server on :3000...');
  devServer = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev:renderer'] : ['run', 'dev:renderer'],
    { stdio: 'ignore', windowsHide: true }
  );
  for (let i = 0; i < 120; i++) {
    if (await checkPort3000()) {
      console.log('[addons-live] Renderer ready on :3000');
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
    try { devServer.kill('SIGTERM'); } catch {}
  }
  devServer = null;
}

let failed = 0;
try {
  await ensureRendererServer();

  for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
    const directory = fs.mkdtempSync(path.join(data, 'addons-live-'));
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

    // Two launches against the same throwaway profile:
    // - stage1: verify core real books, Add-ons page grouped by kind, turn off Feed, verify nav/palette/settings, save a Feed tab.
    // - stage2: real app restart -> verify Feed stays off, restored Feed tab shows "Needs X" card, and "Turn on" restores Feed.
    for (const stage of ['stage1', 'stage2']) {
      const code = await new Promise(resolve => {
        const child = spawn(
          electron,
          ['scripts/addons-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'],
          { env: { ...env, BAGLIB_STAGE: stage }, stdio: 'inherit', windowsHide: true }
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
      if (code) break;
    }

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
