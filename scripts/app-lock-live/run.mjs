// KEY-500: the app lock over every view, with a test PIN in a throwaway profile. Needs the dev server on port 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-500-live-'));
const evidence = path.join(data, 'KEY-500-evidence');
fs.mkdirSync(evidence, { recursive: true });
let code = 1;
try {
  for (const phase of ['set', 'start']) {
    const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY500_DIR: directory, BAGLIB_KEY500_EVIDENCE: evidence, BAGLIB_KEY500_PHASE: phase };
    delete env.ELECTRON_RUN_AS_NODE;
    code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/app-lock-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => child.kill(), 150000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    console.log('PHASE', phase, code);
    if (code) break;
  }
} finally {
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  assert.ok(path.basename(resolved).startsWith('KEY-500-live-'));
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
}
process.exit(code);
