// KEY-754 live check runner: one Arabic and one English run of the redesigned Pathways screen, off-screen,
// in a throwaway profile under .baglib-data, with copies of real PDFs from tests/real-files as sources.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import { rendererAnswers } from '../lib/renderer.mjs';

const rendererAlreadyRunning = await rendererAnswers();
const directory = fs.mkdtempSync(path.resolve('.baglib-data/key754-live-'));
const evidence = path.resolve('.baglib-data/key754-evidence');
fs.mkdirSync(evidence, { recursive: true });

const real = [
  { id: 'live-ar-book', file: 'pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf', title: 'مآلات الخطاب المدني', author: 'إبراهيم السكران' },
  { id: 'live-en-book', file: 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf', title: 'Why Lyrics Last', author: 'Brian Boyd' },
];

const nextProcess = rendererAlreadyRunning ? null : spawn(process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
let ready = rendererAlreadyRunning;
for (let i = 0; i < 90 && !ready; i++) {
  ready = await rendererAnswers();
  if (!ready) await new Promise(resolve => setTimeout(resolve, 1000));
}
assert.ok(ready, 'renderer did not start');

const runLang = lang => new Promise((resolve, reject) => {
  const profile = path.join(directory, lang);
  const files = path.join(profile, 'files');
  fs.mkdirSync(files, { recursive: true });
  const pdfs = real.map(book => {
    const source = path.resolve('tests/real-files', book.file);
    assert.ok(fs.existsSync(source), `real file exists: ${book.file}`);
    const copy = path.join(files, `${book.id}.pdf`);
    fs.copyFileSync(source, copy);
    return { id: book.id, title: book.title, author: book.author, filePath: copy };
  });
  const child = spawn(electron, ['scripts/key754-live/main.cjs'], {
    stdio: 'inherit',
    env: { ...process.env, BAGLIB_DATA_DIR: profile, BAGLIB_KEY754_EVIDENCE: evidence, BAGLIB_KEY754_LANG: lang, BAGLIB_KEY754_PDFS: JSON.stringify(pdfs), BAGLIB_REGISTER_PROTOCOL: '0' },
  });
  child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`${lang} run exited with ${code}`))));
});

try {
  await runLang('ar');
  await runLang('en');
  console.log(`[live] both languages passed; screenshots in ${evidence}`);
  process.exitCode = 0;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try { nextProcess?.kill('SIGTERM'); } catch {}
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch {}
  setTimeout(() => process.exit(process.exitCode ?? 0), 500);
}
