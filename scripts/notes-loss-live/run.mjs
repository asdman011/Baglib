// KEY-505: nothing written in a note is lost or changed by itself. Throwaway profile; with BAGLIB_KEY505_DB (a copy
// under .baglib-data) the round trip is also tried on real notes. Needs the dev server on port 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-505-live-'));
const evidence = path.join(data, 'KEY-505-evidence');
fs.mkdirSync(evidence, { recursive: true });
if (process.env.BAGLIB_KEY505_DB) {
  const source = path.resolve(process.env.BAGLIB_KEY505_DB);
  assert.ok(source.startsWith(data + path.sep), 'a copy under .baglib-data');
  fs.mkdirSync(path.join(directory, 'data'));
  fs.copyFileSync(source, path.join(directory, 'data', 'baglib.db'));
}
// Pictures of real pages (KEY-506): one Arabic and one English, made from tests/real-files and never committed.
fs.mkdirSync(path.join(directory, 'pictures'));
for (const [name, file] of [['ar', process.env.BAGLIB_KEY506_AR], ['en', process.env.BAGLIB_KEY506_EN]]) if (file) fs.copyFileSync(path.resolve(file), path.join(directory, 'pictures', name + '.png'));
let code = 0;
for (const phase of (process.env.BAGLIB_KEY505_PHASES || 'trip,picture,edit,after').split(',')) {
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY505_DIR: directory, BAGLIB_KEY505_EVIDENCE: evidence, BAGLIB_KEY505_PHASE: phase };
  delete env.ELECTRON_RUN_AS_NODE;
  code = await new Promise(resolve => {
    const child = spawn(electron, ['scripts/notes-loss-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 280_000);
    child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
  });
  console.log('PHASE', phase, code);
  // The editing phase ends by being killed while a note is being written.
  if (phase === 'edit' && fs.existsSync(path.join(directory, 'killed.json'))) code = 0;
  if (code) break;
}
const resolved = path.resolve(directory);
assert.equal(path.dirname(resolved), data);
assert.ok(path.basename(resolved).startsWith('KEY-505-live-'));
try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
console.log(JSON.stringify({ code, profileDeleted: !fs.existsSync(resolved) }));
process.exit(code);
