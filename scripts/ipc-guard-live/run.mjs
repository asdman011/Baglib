// KEY-501: calls to the main process come from BagLib pages only, in a throwaway profile. Needs the dev server on port 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-501-live-'));
const evidence = path.join(data, 'KEY-501-evidence');
fs.mkdirSync(evidence, { recursive: true });
let code = 1;
try {
  for (const phase of ["all"]) {
    const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY501_DIR: directory, BAGLIB_KEY501_EVIDENCE: evidence, BAGLIB_KEY501_PHASE: phase };
    delete env.ELECTRON_RUN_AS_NODE;
    code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/ipc-guard-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => child.kill(), 150000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    console.log('PHASE', phase, code);
    if (code) break;
  }
} finally {
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  assert.ok(path.basename(resolved).startsWith('KEY-501-live-'));
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
}
process.exit(code);
