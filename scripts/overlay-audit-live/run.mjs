// KEY-509 live run: opens the popups of every view and reports whatever is drawn over them. Off-screen, throwaway profile,
// copies of real files. Needs the dev server on port 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const evidence = path.join(data, 'KEY-509-evidence');
fs.mkdirSync(evidence, { recursive: true });
const real = path.resolve('tests/real-files');
const find = (folder, extension, part = '') => path.join(real, folder, fs.readdirSync(path.join(real, folder)).find(name => name.endsWith(extension) && name.includes(part)));
let failed = 0;
for (const lang of (process.env.BAGLIB_KEY509_LANGS || 'ar,en').split(',')) {
  const directory = fs.mkdtempSync(path.join(data, 'KEY-509-live-'));
  const files = { pdf: find('pdf/ar/text-layer', '.pdf'), epub: find('epub/en', '.epub', 'Cost') };
  for (const [key, file] of Object.entries(files)) { const copy = path.join(directory, key + path.extname(file)); fs.copyFileSync(file, copy); files[key] = copy; }
  fs.writeFileSync(path.join(directory, 'files.json'), JSON.stringify(files));
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY509_DIR: directory, BAGLIB_KEY509_EVIDENCE: evidence, BAGLIB_KEY509_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  const code = await new Promise(resolve => {
    const child = spawn(electron, ['scripts/overlay-audit-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), Number(process.env.BAGLIB_KEY509_LIMIT || 1_500_000));
    child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
  });
  failed ||= code;
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
}
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
