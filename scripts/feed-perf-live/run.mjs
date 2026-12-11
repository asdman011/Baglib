// Live perf run (2026-12-11): how long the app is blocked at each Feed and Coursera step with the user's real
// extensions (uBlock, Bypass Paywalls Clean, HaramBlur). Off-screen, throwaway profile; extensions are used read-only
// from where they are installed. Writes a main-process CPU profile per run; summarize with profile-top.mjs.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'feed-perf-evidence');
fs.mkdirSync(evidence, { recursive: true });
const base = path.join(process.env.APPDATA || '', 'baglib', 'extensions');
const named = name => fs.readdirSync(base).map(id => path.join(base, id)).find(dir => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).name === name; } catch { return false; }
});
const dirs = [named('uBlock Origin'), named('Bypass Paywalls Clean'), (() => { const hb = fs.readdirSync('extensions').filter(d => /^HaramBlur-[\d.]+-chrome$/.test(d)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0]; return hb ? path.resolve('extensions', hb) : null; })()].filter(Boolean);
assert.ok(dirs.length >= 2, 'the extensions are installed');
let failed = 0;
for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'en').split(',')) {
  const directory = fs.mkdtempSync(path.join(data, 'feed-perf-live-'));
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LIVE_DIR: directory, BAGLIB_LIVE_EVIDENCE: evidence, BAGLIB_LIVE_LANG: lang, BAGLIB_EXT_DIRS: dirs.join(';'), BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const stage of ['seed', 'launch']) {
    const code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/feed-perf-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env: { ...env, BAGLIB_STAGE: stage, ...(stage === 'seed' && process.env.BAGLIB_SEED_WITHOUT_COMPAT === '1' ? { BAGLIB_EXT_COMPAT: 'off' } : {}) }, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 400_000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    failed ||= code;
    if (code) break;
    if (stage === 'seed' && process.env.BAGLIB_COPY_UBO_STORAGE === '1') {
      // Reproduce the user's profile: their uBlock extension storage (read-only source, copied into the throwaway run).
      const from = path.join(process.env.APPDATA || '', 'baglib', 'Partitions', 'baglib-feed', 'Local Extension Settings', 'amnnnjcoodjbofpgdkednbjdlbaclppg');
      const to = path.join(directory, 'Partitions', 'baglib-feed', 'Local Extension Settings', 'amnnnjcoodjbofpgdkednbjdlbaclppg');
      fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(from, to, { recursive: true, filter: f => !f.endsWith('LOCK') });
      console.log('COPIED uBlock storage', fs.readdirSync(to).length, 'files');
    }
  }
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
}
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
