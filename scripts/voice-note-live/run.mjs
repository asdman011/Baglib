// KEY-757 live check runner: Arabic then English (or only the one named, `ar` or `en`), off-screen, throwaway profiles under .baglib-data.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import electron from 'electron';
import { rendererAnswers } from '../lib/renderer.mjs';

const directory = fs.mkdtempSync(path.resolve('.baglib-data/voice-note-live-'));
const evidence = path.resolve('.baglib-data/voice-note-evidence');
const nextProcess = (await rendererAnswers()) ? null : spawn(process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
for (let i = 0; i < 90 && !(await rendererAnswers()); i++) await new Promise(resolve => setTimeout(resolve, 1000));
const run = lang => new Promise((resolve, reject) => {
  const env = { ...process.env, BAGLIB_DATA_DIR: path.join(directory, lang), BAGLIB_VOICE_EVIDENCE: evidence, BAGLIB_VOICE_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, ['scripts/voice-note-live/main.cjs'], { stdio: 'inherit', env });
  child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`${lang} exited with ${code}`))));
});
try { const only = process.argv.slice(2).filter(lang => lang === 'ar' || lang === 'en'); for (const lang of only.length ? only : ['ar', 'en']) await run(lang); console.log(`[voice-live] all passed; screenshots in ${evidence}`); process.exitCode = 0; }
catch (error) { console.error(error); process.exitCode = 1; }
finally {
  try { nextProcess?.kill('SIGTERM'); } catch {}
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch {}
  setTimeout(() => process.exit(process.exitCode ?? 0), 500);
}
