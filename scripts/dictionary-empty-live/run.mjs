// KEY-492: see main.cjs. Needs the dev server on port 3000 and repos/arabic_lexicons-main.zip.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-492-live-'));
const evidence = path.join(data, 'KEY-492-evidence');
fs.mkdirSync(evidence, { recursive: true });
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY492_DIR: directory, BAGLIB_KEY492_EVIDENCE: evidence };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, [process.env.BAGLIB_KEY492_ENTRY || 'scripts/dictionary-empty-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
  const timeout = setTimeout(() => child.kill(), 300000);
  child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
});
if (path.dirname(directory) === data) fs.rmSync(directory, { recursive: true, force: true });
console.log(JSON.stringify({ profileDeleted: !fs.existsSync(directory) }));
process.exit(code);
