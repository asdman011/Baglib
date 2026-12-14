// KEY-684 freeze profiler runner (off-screen).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const tag = process.env.BAGLIB_TRACE_TAG || 'before';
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
    const profile = fs.mkdtempSync(path.join(root, `key684b-${tag}-${lang}-`));
    const logPath = path.join(evidence, `${tag}-main-${lang}.log`);
    fs.rmSync(logPath, { force: true });
    const log = fs.openSync(logPath, 'a');
    const env = {
      ...process.env,
      BAGLIB_LIVE_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_LIVE_EVIDENCE: evidence,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_TRACE_TAG: tag,
      BAGLIB_IPC_TIMING: '1',
      BAGLIB_FREEZE_PROFILE: '1',
      BAGLIB_DISABLE_STARTUP_TRACE: '1',
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/key684-freeze-profile-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* gone */ }
    }, 180_000);
    child.once('error', (err) => {
      clearTimeout(timer);
      fs.closeSync(log);
      reject(err);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      fs.closeSync(log);
      // Copy startup-trace.json if written
      const startupTrace = path.join(profile, 'logs', 'startup-trace.json');
      if (fs.existsSync(startupTrace)) {
        fs.copyFileSync(startupTrace, path.join(evidence, `${tag}-startup-trace-${lang}.json`));
      }
      fs.rmSync(profile, { recursive: true, force: true });
      resolve(code ?? 1);
    });
  });

let exitCode = 0;
try {
  for (const lang of ['ar', 'en']) {
    const code = await runOne(lang);
    const errFile = path.join(evidence, `${tag}-error-${lang}.txt`);
    if (code !== 0) {
      console.error(`[key684-prof] ${tag}/${lang} exited ${code}`, fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : '');
      exitCode = 1;
      continue;
    }
    const res = JSON.parse(fs.readFileSync(path.join(evidence, `${tag}-result-${lang}.json`), 'utf8'));
    console.log(`\n=== ${tag.toUpperCase()} (${lang}) ===`);
    for (const s of res.scenarios) {
      console.log(`  ${s.name}: painted=${s.paintedMs}ms maxMainLag=${s.maxMainLagMs}ms (${s.mainLags.length} lags>=100ms) maxRendererLag=${s.maxRendererLagMs ?? 0}ms maxRaf=${s.maxRafMs}ms`);
    }
    // Parse [baglib:freeze] and [baglib:ipc-timing] from main log
    const logText = fs.readFileSync(path.join(evidence, `${tag}-main-${lang}.log`), 'utf8');
    const freezeLines = logText.split(/\r?\n/).filter((l) => l.includes('[baglib:freeze]'));
    console.log(`  [baglib:freeze] lines (${freezeLines.length}):`);
    for (const line of freezeLines) console.log(`    ${line}`);

    const ipcLines = logText
      .split(/\r?\n/)
      .filter((l) => l.includes('[baglib:ipc-timing]'))
      .map((l) => {
        try { return JSON.parse(l.slice(l.indexOf('{'))); } catch { return null; }
      })
      .filter(Boolean);
    const byChannel = new Map();
    for (const item of ipcLines) {
      const prev = byChannel.get(item.channel) || { count: 0, maxSync: 0, sumSync: 0, maxTotal: 0, maxArg: 0, maxRes: 0 };
      prev.count++;
      prev.maxSync = Math.max(prev.maxSync, item.syncMs);
      prev.sumSync += Math.max(0, item.syncMs);
      prev.maxTotal = Math.max(prev.maxTotal, item.totalMs);
      prev.maxArg = Math.max(prev.maxArg, item.argBytes);
      prev.maxRes = Math.max(prev.maxRes, item.resBytes);
      byChannel.set(item.channel, prev);
    }
    const top = [...byChannel.entries()]
      .sort((a, b) => b[1].maxSync - a[1].maxSync || b[1].maxTotal - a[1].maxTotal)
      .slice(0, 20);
    console.log(`  Top IPC handlers (${ipcLines.length} calls):`);
    for (const [ch, s] of top) {
      console.log(`    ${ch.padEnd(36)} n=${String(s.count).padStart(3)} maxSync=${String(s.maxSync).padStart(4)}ms sumSync=${String(s.sumSync).padStart(5)}ms maxTotal=${String(s.maxTotal).padStart(5)}ms maxArg=${s.maxArg}B maxRes=${s.maxRes}B`);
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
