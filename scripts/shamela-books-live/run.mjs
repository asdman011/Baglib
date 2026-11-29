// KEY-495 live runner: Shamela books (real network, a few small books) in the real app, off-screen, on a throwaway profile.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'KEY-495-evidence');
fs.mkdirSync(evidence, { recursive: true });
const profile = fs.mkdtempSync(path.join(root, 'KEY-495-live-'));
const log = fs.openSync(path.join(evidence, 'run.log'), 'w');
let code = 1;
const hard = setTimeout(() => process.exit(1), 900_000);
try {
  if (!(await rendererAnswers())) {
    const renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
    await renderer.prepare();
    const server = http.createServer(renderer.getRequestHandler());
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(3000, '127.0.0.1', resolve); });
  }
  const env = { ...process.env, BAGLIB_KEY495_DIR: profile, BAGLIB_KEY495_EVIDENCE: evidence, BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DEV_URL: 'http://localhost:3000' };
  delete env.ELECTRON_RUN_AS_NODE;
  code = await new Promise((resolve, reject) => {
    const child = spawn(electron, ['scripts/shamela-books-live/main.cjs', `--user-data-dir=${profile}`], { env, stdio: ['ignore', log, log], windowsHide: true });
    const timer = setTimeout(() => child.kill(), 800_000);
    child.once('error', reject);
    child.once('exit', value => { clearTimeout(timer); resolve(value ?? 1); });
  });
} catch (error) { console.error(error); }
finally {
  clearTimeout(hard);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(error.message); }
}
console.log(fs.readFileSync(path.join(evidence, 'run.log'), 'utf8').slice(-3000));
process.exit(code);
