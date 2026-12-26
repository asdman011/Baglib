import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import electron from 'electron';
import { setupThrowawayCorpus } from '../lib/corpus-copy.mjs';
import { rendererAnswers } from '../lib/renderer.mjs';

if (process.argv.includes('--import')) {
  await import('./import-run.mjs');
  process.exit(process.exitCode || 0);
}

if (process.argv.includes('--detail')) {
  await import('./detail-run.mjs');
  process.exit(process.exitCode || 0);
}

// 1. Ensure port 3000 is clean
// KEY-317: reuse a renderer that already answers on :3000 (another agent's or the user's); never free the port by force.
const rendererAlreadyRunning = await rendererAnswers();

const profile = path.resolve('.baglib-data/key299-profile');
// Up to 3 GB: deleted when the check ends (AGENTS.md, "Clean up after every check").
process.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (error) { console.error(String(error)); } });
const evidence = path.resolve('.baglib-data/KEY-299-evidence');

fs.mkdirSync(profile, { recursive: true });
fs.mkdirSync(evidence, { recursive: true });

// 2. Setup throwaway corpus copies
console.log('[live] Setting up throwaway corpus copies...');
const corpus = setupThrowawayCorpus({
  targetDir: profile,
  includeMushafLayout: true,
});

console.log('[live] Corpus setup complete:', {
  quran: corpus.quran.available,
  sunnah: corpus.sunnah.available,
  poetry: corpus.poetry.available,
});

// 3. Start Next.js dev server on port 3000
console.log('[live] Starting Next.js dev server on port 3000...');
const nextProcess = rendererAlreadyRunning ? null : spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', '127.0.0.1'],
  {
    stdio: 'ignore',
    windowsHide: true,
  }
);

let devServerReady = false;
for (let i = 0; i < 40; i++) {
  try {
    const res = await fetch('http://127.0.0.1:3000');
    if (res.status === 200 || res.status === 304 || res.status === 404) {
      devServerReady = true;
      console.log('[live] Next.js dev server is ready.');
      break;
    }
  } catch {}
  await new Promise((r) => setTimeout(r, 500));
}
assert.ok(devServerReady, 'Next.js dev server failed to start within 20s');

const env = {
  ...process.env,
  BAGLIB_DATA_DIR: profile,
  BAGLIB_LIBRARY_PROFILE: profile,
  BAGLIB_LIBRARY_EVIDENCE: evidence,
  BAGLIB_REGISTER_PROTOCOL: '0',
};

try {
  console.log('[live] Launching Electron library UI live runner...');
  const child = spawn(electron, ['scripts/library-ui-live/library-check.cjs'], {
    env,
    stdio: 'inherit',
  });

  const exitCode = await new Promise((resolve) => {
    child.on('exit', (code) => resolve(code));
  });

  assert.equal(exitCode, 0, `Electron library harness exited with code ${exitCode}`);
  console.log('[live] Library UI live check completed successfully with exit code 0.');
} finally {
  console.log('[live] Shutting down Next.js dev server...');
  try {
    if (process.platform === 'win32' && nextProcess?.pid) {
      execSync(`taskkill /pid ${nextProcess?.pid} /T /F`, { stdio: 'ignore' });
    } else {
      nextProcess?.kill('SIGTERM');
    }
  } catch {}
}
