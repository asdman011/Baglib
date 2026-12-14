// KEY-686 live off-screen verification runner (AR & EN).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.resolve('docs/agent-ops/reports/KEY-684b-686');
fs.mkdirSync(evidence, { recursive: true });

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(3000, '127.0.0.1', resolve);
  });
}

const runOne = (lang) =>
  new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(root, `key686-live-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_LIVE_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_LIVE_EVIDENCE: evidence,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_DISABLE_STARTUP_TRACE: '1',
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key686-crash-log-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: 'ignore',
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* gone */ }
    }, 90_000);
    child.once('error', (err) => { clearTimeout(timer); reject(err); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      fs.rmSync(profile, { recursive: true, force: true });
      resolve(code ?? 1);
    });
  });

let exitCode = 0;
try {
  for (const lang of ['ar', 'en']) {
    const code = await runOne(lang);
    const errFile = path.join(evidence, `key686-error-${lang}.txt`);
    if (code !== 0) {
      console.error(`[key686-live] ${lang} exited ${code}`, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : '');
      exitCode = 1;
      continue;
    }
    const res = JSON.parse(fs.readFileSync(path.join(evidence, `key686-result-${lang}.json`), 'utf8'));
    console.log(`[key686-live] ${lang}:`, JSON.stringify(res, null, 2));
    if (!res.logExists || !res.hasRejectionEntry || !res.hasUncaughtEntry || !res.uiCheck.visible || res.uiCheck.overflowX) {
      console.error(`[key686-live] ${lang}: assertion failed`);
      exitCode = 1;
    }
  }
} finally {
  await Promise.race([
    (async () => {
      try { server?.closeAllConnections?.(); server?.close(); } catch { /* closed */ }
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  process.exit(exitCode);
}
