// See main.cjs. BAGLIB_LIVE_ONLY=ublock or haramblur to run one part.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'haramblur-ublock-evidence');
fs.mkdirSync(evidence, { recursive: true });
const directory = fs.mkdtempSync(path.join(data, 'haramblur-ublock-live-'));
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LIVE_DIR: directory, BAGLIB_LIVE_EVIDENCE: evidence };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/haramblur-ublock-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
  const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 300_000);
  child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
});
const resolved = path.resolve(directory);
assert.equal(path.dirname(resolved), data);
try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
console.log(JSON.stringify({ code }));
process.exit(code);
