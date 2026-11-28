// KEY-487: reading views, word quick actions and the verse window, with the installed Quran packs copied to a throwaway profile.
// Needs the dev server on port 3000. Never writes to the user's profile.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import { setupThrowawayCorpus } from '../lib/corpus-copy.mjs';

const data = path.resolve('.baglib-data');
fs.mkdirSync(data, { recursive: true });
const directory = fs.mkdtempSync(path.join(data, 'KEY-487-live-'));
const evidence = path.join(data, 'KEY-487-evidence');
fs.mkdirSync(evidence, { recursive: true });
let corpus;
let code = 1;
try {
  corpus = setupThrowawayCorpus({ targetDir: directory, copyPoetry: false, linkSunnah: true, includeMushafLayout: true });
  assert.ok(corpus.quran.available, 'Installed Quran corpus required');
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY487_DIR: directory, BAGLIB_KEY487_EVIDENCE: evidence };
  delete env.ELECTRON_RUN_AS_NODE;
  code = await new Promise(resolve => {
    const child = spawn(electron, ['scripts/quran-views-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 420000);
    child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
  });
} finally {
  const cleanup = corpus?.cleanup();
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  assert.ok(path.basename(resolved).startsWith('KEY-487-live-'));
  fs.rmSync(resolved, { recursive: true, force: true });
  console.log(JSON.stringify({ cleanup, profileDeleted: !fs.existsSync(resolved) }));
}
process.exit(code);
