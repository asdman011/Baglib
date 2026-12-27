// Live run (2026-12-03, changed 2026-12-27): resting the pointer on a name in an Arabic isnad says that information about
// the narrators is coming soon (not the dictionary), and a link to an ayah does not name the script. Off-screen, throwaway
// profile, the built interface (npm run build:renderer first). Both languages at the same time.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const evidence = path.join(data, 'narrator-hover-evidence');
fs.mkdirSync(evidence, { recursive: true });
let failed = 0;
await Promise.all((process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',').map(async lang => {
  const directory = fs.mkdtempSync(path.join(data, 'narrator-hover-live-'));
  try {
    // The hadiths as they ship, without the narrators (scripts/sunnah-lean/build.py): a hard link, so nothing is copied.
    const name = 'sunnah_merged_quranlab_v1.sqlite', lean = path.resolve('tools/hadith-alignment/data/ship', name);
    if (fs.existsSync(lean)) { fs.mkdirSync(path.join(directory, 'sunnah')); fs.linkSync(lean, path.join(directory, 'sunnah', name)); }
    const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LIVE_DIR: directory, BAGLIB_LIVE_EVIDENCE: evidence, BAGLIB_LIVE_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_RENDERER: 'export' };
    delete env.ELECTRON_RUN_AS_NODE;
    const code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/narrator-hover-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 120_000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    if (code) failed = code;
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), data);
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}));
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
