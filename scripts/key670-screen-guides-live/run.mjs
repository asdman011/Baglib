// KEY-670 off-screen live check: first-use screen guides in Arabic and English
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.resolve('docs/agent-ops/reports/KEY-670');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const logPath = path.join(evidence, 'main.log');
const log = fs.openSync(logPath, 'a');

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
    const profile = fs.mkdtempSync(path.join(root, `key670-guides-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_LIVE_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_LIVE_EVIDENCE: evidence,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
      BAGLIB_LIVE_GUIDES: '1',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key670-screen-guides-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
    }, 180_000);
    child.once('error', reject);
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
    const errFile = path.join(evidence, `error-${lang}.txt`);
    if (code !== 0) {
      console.error(`[key670-guides] ${lang} exited ${code}`, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : '');
      exitCode = 1;
      continue;
    }
    const res = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}.json`), 'utf8'));
    console.log(`[key670-guides] ${lang}:`, JSON.stringify(res.checks), 'console', res.consoleErrors.length, 'page', res.pageErrors.length);
    const failed = Object.entries(res.checks).filter(([, ok]) => ok !== true);
    if (failed.length || res.consoleErrors.length || res.pageErrors.length) {
      console.error(`[key670-guides] ${lang} failed:`, JSON.stringify({ failed, consoleErrors: res.consoleErrors, pageErrors: res.pageErrors }, null, 2));
      exitCode = 1;
    }
  }
} finally {
  await Promise.race([
    (async () => {
      try {
        server?.closeAllConnections?.();
        server?.close();
      } catch {}
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  fs.closeSync(log);
  process.exit(exitCode);
}
