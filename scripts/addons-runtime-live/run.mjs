// Live run (2026-12-08, KEY-588 A2): verifies main-process AddonHost runtime gating and
// background-job lifecycle in Arabic (RTL) and English (LTR), plus startup & 20s memory
// measurements (all add-ons on vs all switchable add-ons off, 3 runs each, median).
// Off-screen windows, throwaway profiles under .baglib-data/, never touches the real profile.

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';

const data = fs.realpathSync('.baglib-data');
const evidence = path.join(data, 'key588-evidence');
fs.mkdirSync(evidence, { recursive: true });

const wanted = [
  ['pdf', 'ar', 'pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf', 'الدفاع عن أراضي المسلمين', 'عبدالله عزام'],
  ['pdf', 'en', 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf', 'Why lyrics last: evolution, cognition, and Shakespeare', 'Brian Boyd'],
];

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = wanted.map(([kind, fileLang, rel, title, author], index) => {
  const filename = path.resolve('tests/real-files', rel);
  assert.ok(fs.existsSync(filename), `Missing real test file: ${filename}`);
  return { kind, lang: fileLang, filename, id: `addon588-${index}`, title, author, before: hash(filename) };
});

function checkPort3000() {
  return new Promise(resolve => {
    const req = http.get('http://localhost:3000', res => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

let devServer = null;
async function ensureRendererServer() {
  if (await checkPort3000()) {
    console.log('[addons-runtime-live] Reusing existing renderer on :3000');
    return;
  }
  console.log('[addons-runtime-live] Starting renderer dev server on :3000...');
  devServer = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev:renderer'] : ['run', 'dev:renderer'],
    { stdio: 'ignore', windowsHide: true }
  );
  for (let i = 0; i < 120; i++) {
    if (await checkPort3000()) {
      console.log('[addons-runtime-live] Renderer ready on :3000');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Timed out waiting for renderer on :3000');
}

function stopRendererServer() {
  if (!devServer || !devServer.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(devServer.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try { devServer.kill('SIGTERM'); } catch {}
  }
  devServer = null;
}

function removeProfileDir(directory) {
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  try {
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (error) {
    console.error('Cleanup warning:', String(error));
  }
}

function runElectronStage({ directory, lang, stage, extraEnv = {}, timeoutMs = 240_000 }) {
  return new Promise(resolve => {
    const launchMs = Date.now();
    const env = {
      ...process.env,
      BAGLIB_DATA_DIR: directory,
      BAGLIB_LIVE_DIR: directory,
      BAGLIB_LIVE_EVIDENCE: evidence,
      BAGLIB_LIVE_LANG: lang,
      BAGLIB_STAGE: stage,
      BAGLIB_LAUNCH_MS: String(launchMs),
      BAGLIB_REGISTER_PROTOCOL: '0',
      ...extraEnv,
    };
    delete env.ELECTRON_RUN_AS_NODE;

    let stdoutBuf = '';
    const child = spawn(
      electron,
      ['scripts/addons-runtime-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion'],
      { env, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true }
    );
    child.stdout.on('data', chunk => {
      const text = chunk.toString('utf8');
      stdoutBuf += text;
      process.stdout.write(text);
    });
    const timeout = setTimeout(() => {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    }, timeoutMs);
    child.once('exit', value => {
      clearTimeout(timeout);
      resolve({ code: value ?? 1, stdout: stdoutBuf });
    });
  });
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function parseMeasureLine(stdout) {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith('MEASURE_JSON ')) {
      return JSON.parse(line.slice('MEASURE_JSON '.length));
    }
  }
  return null;
}

let failed = 0;
const runFunctional = process.env.BAGLIB_SKIP_FUNCTIONAL !== '1';
const runMeasure = process.env.BAGLIB_SKIP_MEASURE !== '1';
const measureSummary = { allOn: [], allOff: [], medians: null };

try {
  await ensureRendererServer();

  // 1. Functional checks in Arabic (RTL) and English (LTR)
  if (runFunctional) {
    for (const lang of (process.env.BAGLIB_LIVE_LANGS || 'ar,en').split(',')) {
      const directory = fs.mkdtempSync(path.join(data, 'addons-rt-'));
      fs.writeFileSync(path.join(directory, 'inputs.json'), JSON.stringify(files));

      for (const stage of ['runtime', 'athan-off-launch']) {
        const res = await runElectronStage({ directory, lang, stage });
        failed ||= res.code;
        if (res.code) break;
      }

      removeProfileDir(directory);
    }
  }

  // 2. Startup & 20s memory measurements: all add-ons ON vs all switchable add-ons OFF (3 runs each)
  if (runMeasure && !failed) {
    const onDir = fs.mkdtempSync(path.join(data, 'addons-m-on-'));
    const offDir = fs.mkdtempSync(path.join(data, 'addons-m-off-'));
    try {
      const seedOn = await runElectronStage({ directory: onDir, lang: 'en', stage: 'seed-all-on' });
      const seedOff = await runElectronStage({ directory: offDir, lang: 'en', stage: 'seed-all-off' });
      failed ||= seedOn.code || seedOff.code;

      if (!failed) {
        for (let runIdx = 1; runIdx <= 3; runIdx++) {
          // Alternate all-on and all-off to minimize ordering bias
          const onRes = await runElectronStage({
            directory: onDir,
            lang: 'en',
            stage: 'measure',
            extraEnv: { BAGLIB_MEASURE_MODE: 'all-on', BAGLIB_MEASURE_RUN: String(runIdx) },
            timeoutMs: 90_000,
          });
          failed ||= onRes.code;
          const onParsed = parseMeasureLine(onRes.stdout);
          if (onParsed) measureSummary.allOn.push(onParsed);
          else failed ||= 4;

          const offRes = await runElectronStage({
            directory: offDir,
            lang: 'en',
            stage: 'measure',
            extraEnv: { BAGLIB_MEASURE_MODE: 'all-off', BAGLIB_MEASURE_RUN: String(runIdx) },
            timeoutMs: 90_000,
          });
          failed ||= offRes.code;
          const offParsed = parseMeasureLine(offRes.stdout);
          if (offParsed) measureSummary.allOff.push(offParsed);
          else failed ||= 4;
        }

        if (measureSummary.allOn.length === 3 && measureSummary.allOff.length === 3) {
          const summarize = runs => ({
            readyToShowMs: Math.round(median(runs.map(r => r.readyToShowMs))),
            firstPaintMs: Math.round(median(runs.map(r => r.firstPaintMs))),
            mainMemoryMB: Number(median(runs.map(r => r.mainMemoryMB)).toFixed(1)),
            totalMemoryMB: Number(median(runs.map(r => r.totalMemoryMB)).toFixed(1)),
            processCount: median(runs.map(r => r.processCount)),
            runningAddonJobs: median(runs.map(r => r.runningAddonJobs)),
          });
          measureSummary.medians = {
            allOn: summarize(measureSummary.allOn),
            allOff: summarize(measureSummary.allOff),
          };
          fs.writeFileSync(path.join(evidence, 'measurements.json'), JSON.stringify(measureSummary, null, 2));
          console.log('MEASURE_MEDIANS', JSON.stringify(measureSummary.medians));
        }
      }
    } finally {
      removeProfileDir(onDir);
      removeProfileDir(offDir);
    }
  }

  for (const file of files) {
    if (hash(file.filename) !== file.before) {
      console.error('Real file changed: ' + file.filename);
      failed ||= 3;
    }
  }
} finally {
  stopRendererServer();
}

console.log(JSON.stringify({ code: failed, evidence, medians: measureSummary.medians }));
process.exit(failed);
