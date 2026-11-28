// KEY-487: reading views, word quick actions and the verse window, with the installed Quran packs copied to a throwaway profile.
// Needs the dev server on port 3000. Never writes to the user's profile.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import { DatabaseSync } from 'node:sqlite';
import { defaultUserDataDir, setupThrowawayCorpus } from '../lib/corpus-copy.mjs';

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
  // Take the catalogue with its pending (WAL) changes, so packs installed while BagLib is open are included.
  const catalogCopy = path.join(corpus.quran.directory, 'catalog.sqlite');
  const locationFile = path.join(defaultUserDataDir(), 'quran-location.json');
  const quranRoot = fs.existsSync(locationFile) ? JSON.parse(fs.readFileSync(locationFile, 'utf8')).directory : path.join(defaultUserDataDir(), 'quran');
  const source = new DatabaseSync(path.join(quranRoot, 'catalog.sqlite'), { readOnly: true });
  fs.rmSync(catalogCopy, { force: true });
  source.prepare('VACUUM INTO ?').run(catalogCopy);
  source.close();
  const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_KEY487_DIR: directory, BAGLIB_KEY487_EVIDENCE: evidence };
  delete env.ELECTRON_RUN_AS_NODE;
  code = await new Promise(resolve => {
    const child = spawn(electron, [process.env.BAGLIB_KEY487_ENTRY || 'scripts/quran-views-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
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
