// KEY-599 live runner: scripts/notification-center-live/main.cjs in Arabic (RTL) then English (LTR),
// each on a throwaway profile under .baglib-data/ with off-screen windows. Never touches %APPDATA%\baglib.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'key599-evidence');
fs.mkdirSync(evidence, { recursive: true });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const up = async () => { try { return (await fetch('http://localhost:3000')).status < 500; } catch { return false; } };

let server = null;
let code = 0;
try {
  if (!(await up())) {
    server = spawn(process.platform === 'win32' ? 'cmd.exe' : 'npm', process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev:renderer'] : ['run', 'dev:renderer'], { stdio: 'ignore', windowsHide: true });
    let ready = false;
    for (let i = 0; i < 240 && !ready; i++) { ready = await up(); if (!ready) await pause(500); }
    if (!ready) throw new Error('Renderer not ready on :3000');
  }
  for (const lang of ['ar', 'en']) {
    const profile = fs.mkdtempSync(path.join(data, 'key599-'));
    const env = { ...process.env, BAGLIB_DATA_DIR: profile, BAGLIB_K599_PROFILE: profile, BAGLIB_K599_EVIDENCE: evidence, BAGLIB_K599_LANG: lang, BAGLIB_DEV_URL: 'http://localhost:3000' };
    delete env.ELECTRON_RUN_AS_NODE;
    const log = fs.openSync(path.join(evidence, `${lang}.log`), 'w');
    const status = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/notification-center-live/main.cjs', `--user-data-dir=${profile}`], { env, stdio: ['ignore', log, log], windowsHide: true });
      const timer = setTimeout(() => { child.kill(); resolve(124); }, 6 * 60_000);
      child.once('exit', value => { clearTimeout(timer); resolve(value ?? 1); });
    });
    fs.closeSync(log);
    await pause(1500);
    const target = fs.realpathSync(profile);
    if (target.startsWith(data + path.sep) && path.basename(target).startsWith('key599-')) fs.rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    console.log(lang, status === 0 ? 'PASS' : `FAIL (${status})`);
    if (status !== 0) { code = status; break; }
  }
} catch (error) { console.error(error); code = 1; }
finally {
  if (server?.pid) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
}
console.log(JSON.stringify({ evidence, code }));
process.exit(code);
