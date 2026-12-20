// KEY-768 deep live check runner (performance wave): Arabic then English, off-screen, throwaway profiles under .baglib-data.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import electron from 'electron';
import { rendererAnswers } from '../lib/renderer.mjs';

const directory = fs.mkdtempSync(path.resolve('.baglib-data/perf-deep-live-'));
const evidence = path.resolve('.baglib-data/perf-deep-evidence');
const nextProcess = (await rendererAnswers()) ? null : spawn(process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
for (let i = 0; i < 90 && !(await rendererAnswers()); i++) await new Promise(resolve => setTimeout(resolve, 1000));
const run = lang => new Promise((resolve, reject) => {
  const env = { ...process.env, BAGLIB_DATA_DIR: path.join(directory, lang), BAGLIB_VOICE_EVIDENCE: evidence, BAGLIB_VOICE_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, ['scripts/perf-deep-live/probe.cjs'], { stdio: 'inherit', env });
  child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`${lang} exited with ${code}`))));
});
try { await run(process.env.ONLY || "ar"); if (!process.env.ONLY) await run("en"); console.log(`[deep-live] both passed; screenshots in ${evidence}`); process.exitCode = 0; }
catch (error) { console.error(error); process.exitCode = 1; }
finally {
  try { nextProcess?.kill('SIGTERM'); } catch {}
  try { fs.rmSync(directory, { recursive: true, force: true }); } catch {}
  setTimeout(() => process.exit(process.exitCode ?? 0), 500);
}
