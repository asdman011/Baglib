// Bundles check.ts and runs it in Electron (real safeStorage); prints the result and exits.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import electron from 'electron';

const dir = fs.mkdtempSync(path.resolve('.baglib-data/key634-'));
const bundle = path.join(dir, 'check.cjs');
await build({ entryPoints: ['scripts/key634-key-protection-live/check.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: bundle, external: ['electron', 'better-sqlite3'], logLevel: 'error' });
const out = path.join(dir, 'result.json');
const env = { ...process.env, KEY634_OUT: out, NODE_PATH: path.resolve('node_modules') };
delete env.ELECTRON_RUN_AS_NODE;
spawnSync(electron, [bundle], { env, stdio: 'inherit', timeout: 60_000, windowsHide: true });
const result = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { error: 'no result' };
console.log('[key634]', JSON.stringify(result));
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
const ok = !result.error && ['available', 'readOld', 'oldKeyGoneFromRow', 'newKeyGoneFromRow', 'bothReadBack'].every(key => result[key] === true);
process.exit(ok ? 0 : 1);
