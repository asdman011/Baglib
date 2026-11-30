import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import electron from 'electron';
import { rendererAnswers } from '../lib/renderer.mjs';

const existingApps = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='electron.exe' or name='Baglib.exe'\" | Where-Object { $_.CommandLine -like '*.baglib-data*' } | Select-Object -ExpandProperty ProcessId; exit 0"], { encoding: 'utf8', windowsHide: true }).trim();
const waitForSlot = async () => {
  while (existingApps()) {
    console.log('KEY-503 waiting for existing Electron/Baglib throwaway processes');
    await new Promise(resolve => setTimeout(resolve, 15000));
  }
};
await waitForSlot();

const data = path.resolve('.baglib-data');
fs.mkdirSync(data, { recursive: true });
const profile = fs.mkdtempSync(path.join(data, 'k503-live-'));
const evidence = path.join(data, 'KEY-503-evidence');
fs.mkdirSync(evidence, { recursive: true });
const logPath = path.join(evidence, 'live.log');
fs.writeFileSync(logPath, '');

const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const arVideoEntry = manifest.files.find(file => file.kind === 'video' && file.lang === 'ar');
assert.ok(arVideoEntry, 'real Arabic lecture video found');

const mediaDir = path.join(profile, 'media');
fs.mkdirSync(mediaDir, { recursive: true });
const lectureCopy = path.join(mediaDir, '6.طريقة تربية الطفل  ايمن عبدالرحيم.mp4');
fs.copyFileSync(path.resolve('tests/real-files', arVideoEntry.path), lectureCopy);
fs.writeFileSync(path.join(profile, 'inputs.json'), JSON.stringify({ lectureCopy }, null, 2));

let renderer = null;
let exitCode = 1;
const hardTimer = setTimeout(() => {
  console.error('KEY-503 hard timeout exceeded');
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(124);
}, 300_000);

try {
  if (!await rendererAnswers()) {
    const logFd = fs.openSync(logPath, 'a');
    renderer = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', 'localhost'], { stdio: ['ignore', logFd, logFd], windowsHide: true });
    fs.closeSync(logFd);
    for (let attempt = 0; attempt < 60 && !await rendererAnswers(); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    assert.ok(await rendererAnswers(), 'Next.js renderer ready on port 3000');
  }

  await waitForSlot();
  const logFd = fs.openSync(logPath, 'a');
  const env = {
    ...process.env,
    BAGLIB_DATA_DIR: profile,
    BAGLIB_K503_PROFILE: profile,
    BAGLIB_K503_EVIDENCE: evidence,
    BAGLIB_REGISTER_PROTOCOL: '0',
  };
  delete env.ELECTRON_RUN_AS_NODE;

  const code = await new Promise(resolve => {
    const child = spawn(
      electron,
      [
        'scripts/count-texts-live/main.cjs',
        '--user-data-dir=' + profile,
        '--disable-features=CalculateNativeWinOcclusion',
      ],
      { env, stdio: ['ignore', logFd, logFd], windowsHide: true }
    );
    const timer = setTimeout(() => {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    }, 180_000);
    child.once('exit', value => {
      clearTimeout(timer);
      fs.closeSync(logFd);
      resolve(value ?? 1);
    });
  });

  assert.equal(code, 0, `KEY-503 live check failed with exit code ${code}; see ${logPath}`);
  exitCode = 0;
} finally {
  if (renderer?.pid) {
    try { execFileSync('taskkill', ['/pid', String(renderer.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
  }
  assert.equal(path.dirname(path.resolve(profile)), data);
  assert.ok(path.basename(profile).startsWith('k503-live-'));
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  clearTimeout(hardTimer);
  console.log(JSON.stringify({ exitCode, profileDeleted: !fs.existsSync(profile), evidence }));
}
process.exit(exitCode);
