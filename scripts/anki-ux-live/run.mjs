import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import electron from 'electron';
import { rendererAnswers } from '../lib/renderer.mjs';

const rendererAlreadyRunning = await rendererAnswers();
const directory = fs.mkdtempSync(path.resolve('.baglib-data/anki-ux-live-'));
const shotsDir = process.env.BAGLIB_ANKI_SHOTS_DIR
  ? path.resolve(process.env.BAGLIB_ANKI_SHOTS_DIR)
  : path.join(directory, 'shots');
fs.mkdirSync(shotsDir, { recursive: true });

const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const arPdf = manifest.files.find(f => f.kind === 'pdf' && f.lang === 'ar' && f.textLayer === 'yes');
const enPdf = manifest.files.find(f => f.kind === 'pdf' && f.lang === 'en' && f.textLayer === 'yes');
assert.ok(arPdf && enPdf, 'Real AR and EN PDF fixtures must exist in tests/real-files/manifest.json');

const realFiles = {
  ar: path.resolve('tests/real-files', arPdf.path),
  en: path.resolve('tests/real-files', enPdf.path),
  arTitle: arPdf.title || path.basename(arPdf.path, '.pdf'),
  enTitle: enPdf.title || path.basename(enPdf.path, '.pdf'),
};

console.log('[anki-ux-live] Starting or reusing Next.js dev server...');
const nextProcess = rendererAlreadyRunning
  ? null
  : spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000'],
      { stdio: 'ignore', windowsHide: true },
    );

let devReady = false;
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch('http://localhost:3000');
    if (res.status === 200 || res.status === 304 || res.status === 404) {
      devReady = true;
      break;
    }
  } catch {}
  await new Promise(r => setTimeout(r, 1000));
}
assert.ok(devReady, 'Next.js dev server failed to respond within 60s');

try {
  const childEnv = {
    ...process.env,
    BAGLIB_DATA_DIR: directory,
    BAGLIB_REGISTER_PROTOCOL: '0',
    BAGLIB_ANKI_LIVE_DIR: directory,
    BAGLIB_ANKI_SHOTS_DIR: shotsDir,
    BAGLIB_ANKI_REAL_FILES: JSON.stringify(realFiles),
    NODE_ENV: 'development',
  };
  delete childEnv.ELECTRON_RUN_AS_NODE;

  const child = spawn(
    String(electron),
    [
      'scripts/anki-ux-live/main.cjs',
      `--user-data-dir=${directory}`,
      '--disable-features=CalculateNativeWinOcclusion',
    ],
    {
      env: childEnv,
      stdio: 'inherit',
    },
  );
  const code = await new Promise(resolve => child.on('exit', resolve));
  assert.equal(code, 0, `anki-ux-live Electron script exited with ${code}`);
  console.log('[anki-ux-live] PASSED! Screenshots saved at:', shotsDir);
} finally {
  if (nextProcess && nextProcess.pid) {
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /pid ${nextProcess.pid} /T /F`, { stdio: 'ignore' });
      } else {
        nextProcess.kill('SIGTERM');
      }
    } catch {}
  }
  try {
    fs.rmSync(directory, { recursive: true, force: true });
  } catch {}
}
