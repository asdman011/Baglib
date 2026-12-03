// Live run (2026-12-03): resting the pointer on a name in an Arabic isnad shows the narrator card (not the dictionary),
// and "View more" opens the full narrator window. Full local Sunnah data (resolved chains). Off-screen, throwaway profile.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const evidence = path.join(data, 'narrator-hover-evidence');
fs.mkdirSync(evidence, { recursive: true });
let failed = 0;
for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
  const directory = fs.mkdtempSync(path.join(data, 'narrator-hover-live-'));
  try {
    const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LIVE_DIR: directory, BAGLIB_LIVE_EVIDENCE: evidence, BAGLIB_LIVE_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
    delete env.ELECTRON_RUN_AS_NODE;
    const code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/narrator-hover-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 300_000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    if (code) failed = code;
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), data);
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
