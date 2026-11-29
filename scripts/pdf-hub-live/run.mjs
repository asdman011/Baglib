import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import electron from 'electron';

const root = fs.realpathSync('.baglib-data');
const evidenceDir = path.join(root, 'key204-evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
const logPath = path.join(evidenceDir, 'hub-live.log');
const logFd = fs.openSync(logPath, 'w');
const profileDir = fs.mkdtempSync(path.join(root, 'hub-live-'));

const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const beforeHashes = new Map();
for (const entry of manifest.files) {
  const full = path.resolve('tests/real-files', entry.path);
  if (fs.existsSync(full)) beforeHashes.set(full, sha256(full));
}

let child = null;
const TIMEOUT_MS = 25 * 60 * 1000;
const timer = setTimeout(() => {
  try {
    if (child && child.pid) {
      if (process.platform === 'win32') {
        execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        child.kill('SIGKILL');
      }
    }
  } catch {}
  try { fs.closeSync(logFd); } catch {}
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  console.error(JSON.stringify({ passed: false, error: 'hard-timeout', logPath }));
  process.exit(1);
}, TIMEOUT_MS);

let exitCode = 1;
try {
  const env = {
    ...process.env,
    BAGLIB_DATA_DIR: profileDir,
    BAGLIB_HUB_PROFILE_DIR: profileDir,
    BAGLIB_HUB_EVIDENCE_DIR: evidenceDir,
    BAGLIB_REGISTER_PROTOCOL: '0',
  };
  delete env.ELECTRON_RUN_AS_NODE;

  exitCode = await new Promise((resolve, reject) => {
    child = spawn(
      electron,
      ['scripts/pdf-hub-live/main.cjs', `--user-data-dir=${profileDir}`, '--disable-features=CalculateNativeWinOcclusion'],
      { env, stdio: ['ignore', logFd, logFd], windowsHide: true },
    );
    child.once('error', reject);
    child.once('exit', code => resolve(code ?? 1));
  });

  // Verify staged directory cleaned up and real file SHA-256 hashes unchanged
  for (const [full, expected] of beforeHashes.entries()) {
    assert.equal(sha256(full), expected, `Real file modified: ${full}`);
  }
  assert.equal(exitCode, 0, `Electron exited with ${exitCode}; see ${logPath}`);
  const summary = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'results.json'), 'utf8'));
  console.log(JSON.stringify({ passed: true, checks: summary.records.length, logPath }));
} finally {
  try { fs.closeSync(logFd); } catch {}
  const resolved = fs.realpathSync(profileDir);
  if (path.dirname(resolved) === root) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
  clearTimeout(timer);
}
process.exit(exitCode);
