// KEY-635 live run: the integrated browser with BagLib's modesty filter, in Arabic and English. Off-screen,
// throwaway profiles under .baglib-data; uses the running dev server (http://localhost:3000) for the pages.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';
const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'modesty-browser-evidence');
fs.mkdirSync(evidence, { recursive: true });
let failed = 0;
for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
  const directory = fs.mkdtempSync(path.join(data, 'modesty-browser-live-'));
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LIVE_DIR: directory, BAGLIB_LIVE_EVIDENCE: evidence, BAGLIB_LIVE_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const stage of ['seed', 'launch']) {
    const code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/modesty-browser-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env: { ...env, BAGLIB_STAGE: stage }, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 420_000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    failed ||= code;
    if (code) break;
  }
  fs.rmSync(directory, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
