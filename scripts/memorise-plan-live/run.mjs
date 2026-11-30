// KEY-532 live run: memorising plans, in the Quran and a poem. Off-screen, throwaway profile, copies of
// the installed texts that are removed afterwards; the originals are checked to be unchanged.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';
import { setupThrowawayCorpus } from '../lib/corpus-copy.mjs';

const data = path.resolve('.baglib-data');
const evidence = path.join(data, 'KEY-532-evidence');
fs.mkdirSync(evidence, { recursive: true });
let failed = 0;
for (const lang of (process.env.BAGLIB_MEMOPLAN_LANGS || 'ar,en').split(',')) {
  const directory = fs.mkdtempSync(path.join(data, 'KEY-532-live-'));
  const corpus = setupThrowawayCorpus({ targetDir: directory, includeMushafLayout: true });
  try {
    const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_MEMOPLAN_DIR: directory, BAGLIB_MEMOPLAN_EVIDENCE: evidence, BAGLIB_MEMOPLAN_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
    delete env.ELECTRON_RUN_AS_NODE;
    const code = await new Promise(resolve => {
      const child = spawn(electron, ['scripts/memorise-plan-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 400_000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
    failed ||= code;
  } finally {
    const report = corpus.cleanup();
    assert.equal(report.copiesDeleted, true);
    assert.equal(report.originalsUnchanged, true);
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), data);
    try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
  }
}
console.log(JSON.stringify({ code: failed }));
process.exit(failed);
