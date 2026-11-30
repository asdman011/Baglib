// KEY-533 live run: translated examples over the real corpora, from copies that are deleted afterwards. Off-screen, throwaway profile.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';
import { setupThrowawayCorpus } from '../lib/corpus-copy.mjs';

const data = path.resolve('.baglib-data');
const evidence = path.join(data, 'KEY-533-evidence');
fs.mkdirSync(evidence, { recursive: true });
const directory = fs.mkdtempSync(path.join(data, 'KEY-533-live-'));
const corpus = setupThrowawayCorpus({ targetDir: directory, copyPoetry: false });
let failed = 0;
try {
  for (const lang of (process.env.BAGLIB_RENDER_LANGS || 'ar,en').split(',')) {
    const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_RENDER_DIR: directory, BAGLIB_RENDER_EVIDENCE: evidence, BAGLIB_RENDER_LANG: lang, BAGLIB_REGISTER_PROTOCOL: '0' };
    delete env.ELECTRON_RUN_AS_NODE;
    failed ||= await new Promise(resolve => {
      const child = spawn(electron, ['scripts/translated-examples-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'], { env, stdio: 'inherit', windowsHide: true });
      const timeout = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }), 400_000);
      child.once('exit', value => { clearTimeout(timeout); resolve(value ?? 1); });
    });
  }
} finally {
  const report = corpus.cleanup();
  assert.equal(path.dirname(path.resolve(directory)), data);
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  console.log(JSON.stringify({ code: failed, copiesDeleted: report.copiesDeleted, originalsUnchanged: report.originalsUnchanged }));
}
process.exit(failed);
