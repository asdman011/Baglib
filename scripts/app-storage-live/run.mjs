// Live runner (KEY-623): scripts/app-storage-live/main.cjs in Arabic and English on throwaway profiles under
// .baglib-data/ (windows off-screen). Real AR and EN PDFs from tests/real-files/ are added as books (read-only).
// Never touches %APPDATA%\baglib. Always calls process.exit.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'key623-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const files = [
  { id: 'live-ar-pdf', title: 'الدفاع عن أراضي المسلمين', author: 'عبدالله عزام', rel: 'pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf' },
  { id: 'live-en-pdf', title: 'Why lyrics last', author: 'Brian Boyd', rel: 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf' },
].map(f => ({ ...f, filename: path.resolve('tests/real-files', f.rel) }));
for (const f of files) if (!fs.existsSync(f.filename)) { console.error('Missing real file', f.filename); process.exit(1); }

let ok = true;
for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
  const dir = path.join(data, `app-storage-${lang}`), target = path.join(data, `app-storage-${lang}-moved`);
  for (const p of [dir, target, `${dir}.location.json`]) fs.rmSync(p, { recursive: true, force: true });
  const env = { ...process.env, BAGLIB_LIVE_DIR: dir, BAGLIB_LIVE_TARGET: target, BAGLIB_LIVE_EVIDENCE: evidence, BAGLIB_LIVE_LANG: lang, BAGLIB_LIVE_FILES: JSON.stringify(files) };
  delete env.ELECTRON_RUN_AS_NODE;
  const out = fs.openSync(path.join(evidence, `main-${lang}.log`), 'a');
  spawn(electron, ['scripts/app-storage-live/main.cjs'], { env, stdio: ['ignore', out, out], detached: false });
  const result = path.join(evidence, `result-${lang}.json`);
  const deadline = Date.now() + 8 * 60_000;
  while (!fs.existsSync(result) && Date.now() < deadline) await new Promise(r => setTimeout(r, 2000));
  console.log(fs.existsSync(path.join(evidence, `log-${lang}.txt`)) ? fs.readFileSync(path.join(evidence, `log-${lang}.txt`), 'utf8') : '(no log)');
  const passed = fs.existsSync(result) && JSON.parse(fs.readFileSync(result, 'utf8')).passed;
  console.log('RESULT', lang, passed ? 'PASS' : 'FAIL');
  ok &&= passed;
  for (const p of [dir, target, `${dir}.location.json`]) fs.rmSync(p, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(ok ? 0 : 1);
