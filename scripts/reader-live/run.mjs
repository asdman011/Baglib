// KEY-508 live run: the PDF and EPUB reader on the real files, off-screen, throwaway profile. Needs the dev server on 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const directory = fs.mkdtempSync(path.join(data, 'KEY-508-live-'));
const evidence = path.join(data, 'KEY-508-evidence');
fs.mkdirSync(evidence, { recursive: true });
const real = path.resolve('tests/real-files');
const find = (folder, extension) => fs.readdirSync(path.join(real, folder)).filter(name => name.endsWith(extension)).map(name => path.join(real, folder, name));
const files = {
  arPdf: find('pdf/ar/text-layer', '.pdf')[0],
  enPdf: find('pdf/en/text-layer', '.pdf').find(name => /New Scientist/u.test(name)),
  scan: find('pdf/ar/scanned-image-only', '.pdf')[0],
  epub: find('epub/en', '.epub').find(name => /Cost Accounting/u.test(name)),
  epub2: find('epub/en', '.epub').find(name => /Feminists/u.test(name)),
};
// Copies: nothing a run does can reach the real files.
for (const [key, file] of Object.entries(files)) { const copy = path.join(directory, key + path.extname(file)); fs.copyFileSync(file, copy); files[key] = copy; }
fs.writeFileSync(path.join(directory, 'files.json'), JSON.stringify(files));
let code = 0;
for (const phase of (process.env.BAGLIB_KEY508_PHASES || 'look,select,zoom,scroll,pictures').split(',')) {
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY508_DIR: directory, BAGLIB_KEY508_EVIDENCE: evidence, BAGLIB_KEY508_PHASE: phase };
  delete env.ELECTRON_RUN_AS_NODE;
  code = await new Promise(resolve => {
    const child = spawn(electron, ['scripts/reader-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 420_000);
    child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
  });
  console.log('PHASE', phase, code);
  if (code) break;
}
const resolved = path.resolve(directory);
assert.equal(path.dirname(resolved), data);
try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
console.log(JSON.stringify({ code, profileDeleted: !fs.existsSync(resolved) }));
process.exit(code);
