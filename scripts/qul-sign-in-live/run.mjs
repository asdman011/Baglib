// KEY-488: the QUL sign-in lasts between runs, shows its state and can be signed out. QUL itself is simulated; no account is used.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-488-live-'));
const evidence = path.join(data, 'KEY-488-evidence');
fs.mkdirSync(evidence, { recursive: true });
let code = 0;
for (const phase of ['sign-in', 'restart']) {
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY488_DIR: directory, BAGLIB_KEY488_EVIDENCE: evidence, BAGLIB_KEY488_PHASE: phase };
  delete env.ELECTRON_RUN_AS_NODE;
  code = await new Promise(resolve => {
    const child = spawn(electron, ['scripts/qul-sign-in-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 150000);
    child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
  });
  if (code) break;
}
if (path.dirname(directory) === data) fs.rmSync(directory, { recursive: true, force: true });
console.log(JSON.stringify({ profileDeleted: !fs.existsSync(directory) }));
process.exit(code);
