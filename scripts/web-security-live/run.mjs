// Live run (2026-12-07, KEY-568): with the main window's same-origin protection on, the main screens and real
// Arabic/English PDF and EPUB books still load, and nothing is blocked. Off-screen, throwaway profile, AR and EN.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'web-security-evidence');
fs.mkdirSync(evidence, { recursive: true });
const wanted = [
  ['pdf', 'pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf'],
  ['pdf', 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf'],
  ['epub', 'epub/en/Why Would Feminists Trust the Police -- Leah Cowan -- Verso 2024 -- Anna’s Archive.epub'],
];
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = wanted.map(([kind, rel], index) => {
  const filename = path.resolve('tests/real-files', rel);
  return { kind, filename, id: `ws-${index}`, title: path.basename(rel, path.extname(rel)), before: hash(filename) };
});
let failed = 0;
for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
  const directory = fs.mkdtempSync(path.join(data, 'web-security-live-'));
  fs.writeFileSync(path.join(directory, 'inputs.json'), JSON.stringify(files));
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LIVE_DIR: directory, BAGLIB_LIVE_EVIDENCE: evidence, BAGLIB_LIVE_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  const code = await new Promise(resolve => {
    const child = spawn(electron, ['scripts/web-security-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 420_000);
    child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
  });
  failed ||= code;
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
}
for (const file of files) if (hash(file.filename) !== file.before) { console.error('Real file changed: ' + file.filename); failed ||= 3; }
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
