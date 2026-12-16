// KEY-554 live run: one Arabic and one English Word file, each imported and opened off-screen in a throwaway profile.
// BAGLIB_DOCX_AR and BAGLIB_DOCX_EN name the user's own .docx files (only read; a copy is imported).
// BAGLIB_DOCX_AR_WORD / BAGLIB_DOCX_EN_WORD: a word each file's text holds. Needs the dev server on port 3000.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
const evidence = path.join(data, 'KEY-554-evidence');
fs.mkdirSync(evidence, { recursive: true });
let failed = 0;
for (const lang of (process.env.BAGLIB_DOCX_LANGS || 'ar,en').split(',')) {
  const file = process.env[lang === 'ar' ? 'BAGLIB_DOCX_AR' : 'BAGLIB_DOCX_EN'];
  assert.ok(file && fs.existsSync(file), `a .docx for ${lang}`);
  const directory = fs.mkdtempSync(path.join(data, 'KEY-554-live-'));
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_DOCX_DIR: directory, BAGLIB_DOCX_EVIDENCE: evidence, BAGLIB_DOCX_LANG: lang, BAGLIB_DOCX_FILE: file, BAGLIB_DOCX_WORD: process.env[lang === 'ar' ? 'BAGLIB_DOCX_AR_WORD' : 'BAGLIB_DOCX_EN_WORD'] || '', BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  const code = await new Promise(resolve => {
    const child = spawn(electron, ['scripts/docx-import-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), Number(process.env.BAGLIB_DOCX_LIMIT || 300_000));
    child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
  });
  failed ||= code;
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
}
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
