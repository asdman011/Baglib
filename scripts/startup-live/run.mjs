// Live off-screen verification runner for KEY-594 + KEY-589 (AR RTL & EN LTR).
// Uses real AR & EN PDFs from tests/real-files/ read-only and throwaway profiles under .baglib-data/.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(__dirname, '../..');
const electron = path.join(repo, 'node_modules/electron/dist/electron.exe');
const dataRoot = fs.realpathSync(path.join(repo, '.baglib-data'));
const evidenceDir = path.join(dataRoot, 'key594-evidence');
fs.mkdirSync(evidenceDir, { recursive: true });

const wanted = [
  ['ar', 'pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf', 'الدفاع عن أراضي المسلمين', 'عبدالله عزام'],
  ['en', 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf', 'Why lyrics last: evolution, cognition, and Shakespeare', 'Brian Boyd'],
];

const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = wanted.map(([fileLang, rel, title, author]) => {
  const filename = path.resolve(repo, 'tests/real-files', rel);
  assert.ok(fs.existsSync(filename), `Missing real test file: ${filename}`);
  return { lang: fileLang, filename, title, author, beforeHash: sha256(filename) };
});

function isPortListening(port = 3000) {
  return new Promise(resolve => {
    const s = net.connect({ host: '127.0.0.1', port });
    const done = ok => { s.destroy(); resolve(ok); };
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
    s.setTimeout(1000, () => done(false));
  });
}

function warmHttp(timeoutMs = 60_000) {
  return new Promise(resolve => {
    const req = http.get('http://127.0.0.1:3000/', res => {
      res.resume();
      res.once('end', () => resolve(res.statusCode >= 200 && res.statusCode < 500));
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve(false); });
  });
}

let devServer = null;
async function ensureRendererServer() {
  if (await isPortListening(3000)) {
    await warmHttp(60_000);
    return;
  }
  devServer = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev:next'] : ['run', 'dev:next'],
    { cwd: repo, stdio: 'ignore', windowsHide: true },
  );
  for (let i = 0; i < 120; i++) {
    if (await isPortListening(3000)) {
      if (await warmHttp(60_000)) return;
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Timed out waiting for renderer dev server on :3000');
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

function removeProfile(dir) {
  const resolved = path.resolve(dir);
  assert.equal(path.dirname(resolved), dataRoot);
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
}

let allPassed = true;
const createdProfiles = [];

try {
  await ensureRendererServer();
  for (const lang of ['ar', 'en']) {
    const profileDir = path.join(dataRoot, `k594-live-${lang}-${Date.now()}`);
    createdProfiles.push(profileDir);
    const env = {
      ...process.env,
      BAGLIB_REPO: repo,
      BAGLIB_DATA_DIR: profileDir,
      BAGLIB_LIVE_EVIDENCE: evidenceDir,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_LIVE_FILES: JSON.stringify(files.map(({ lang: l, filename, title, author }) => ({ lang: l, filename, title, author }))),
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_LIVE_HARNESS: '1',
    };
    delete env.ELECTRON_RUN_AS_NODE;

    const { code, out } = await new Promise(resolve => {
      const c = spawn(electron, [path.join(__dirname, 'main.cjs')], { env, cwd: repo, windowsHide: true });
      let buf = '';
      c.stdout.on('data', d => { buf += d; });
      c.stderr.on('data', d => { buf += d; });
      const kill = setTimeout(() => {
        if (process.platform === 'win32' && c.pid) {
          spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } else {
          try { c.kill('SIGKILL'); } catch {}
        }
      }, 150_000);
      c.on('exit', exitCode => { clearTimeout(kill); resolve({ code: exitCode ?? 1, out: buf }); });
    });

    const line = out.split(/\r?\n/).find(l => l.startsWith('LIVE_JSON '));
    if (line) {
      const parsed = JSON.parse(line.slice(10));
      const passed = parsed.checks.filter(x => x.ok).length;
      console.log(`[startup-live:${lang}] ${passed}/${parsed.checks.length} PASS (exit ${code})`);
      for (const c of parsed.checks) {
        console.log(`  ${c.ok ? 'PASS' : 'FAIL'} ${c.name}${c.detail ? ' :: ' + c.detail : ''}`);
      }
      if (code !== 0 || passed !== parsed.checks.length) allPassed = false;
    } else {
      console.error(`[startup-live:${lang}] NO LIVE_JSON (exit ${code}):\n${out.slice(-2000)}`);
      allPassed = false;
    }
  }

  // Verify real files are byte-identical (untouched).
  for (const f of files) {
    const afterHash = sha256(f.filename);
    assert.equal(afterHash, f.beforeHash, `Real test file was modified: ${f.filename}`);
  }
  console.log('[startup-live] Real test PDF SHA-256 verified unchanged.');
} finally {
  stopRendererServer();
  for (const dir of createdProfiles) removeProfile(dir);
}

process.exit(allPassed ? 0 : 1);
