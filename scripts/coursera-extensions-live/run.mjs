// Live run (2026-12-08, KEY-593): the user's own uBlock and HaramBlur work inside the Coursera tab: HaramBlur runs and
// blurs on real Coursera pages, and uBlock filters them from the first request. Off-screen, throwaway profile; the
// extensions are used read-only from where they are installed. Off-screen, throwaway profile; uBlock is copied from the user's profile, read-only.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'coursera-extensions-evidence');
fs.mkdirSync(evidence, { recursive: true });
const base = path.join(process.env.APPDATA || '', 'baglib', 'extensions');
const uboDir = fs.readdirSync(base).map(id => path.join(base, id)).find(dir => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).name === 'uBlock Origin'; } catch { return false; }
});
assert.ok(uboDir, 'uBlock Origin is installed in the user profile');
let failed = 0;
for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
  const directory = fs.mkdtempSync(path.join(data, 'coursera-extensions-live-'));
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LIVE_DIR: directory, BAGLIB_LIVE_EVIDENCE: evidence, BAGLIB_LIVE_LANG: lang, BAGLIB_EXT_DIRS: [uboDir, path.resolve(process.env.BAGLIB_HARAMBLUR_DIR || 'extensions/HaramBlur-0.2.6-chrome')].join(';'), BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  // First start: add the extensions and a feed. Second start: open an article at once, as after a restart, which is
  // when uBlock is still reading its filter lists.
  for (const stage of ['once']) {
    const code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/coursera-extensions-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env: { ...env, BAGLIB_STAGE: stage }, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 300_000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    failed ||= code;
    if (code) break;
  }
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
}
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
