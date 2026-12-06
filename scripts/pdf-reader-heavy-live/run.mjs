import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';

const dataRoot = fs.realpathSync('.baglib-data');
const directory = fs.mkdtempSync(path.join(dataRoot, 'phr-'));
const evidence = path.join(dataRoot, 'pdf-reader-heavy-evidence', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(evidence, { recursive: true });

const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const wantedPaths = [
  'pdf/en/text-layer/New Scientist International Edition - 19_November_2016.pdf',
  'pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
  'pdf/ar/scanned-image-only/شرح لغة المحدث - طارق عوض الله.pdf',
  'pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf',
  'epub/en/Fundamentals of Cost Accounting - Lanen, William;Anderson, Shanno.epub',
];

const hash = (filename) => createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const files = wantedPaths.map((relPath, index) => {
  const entry = manifest.files.find((f) => f.path === relPath);
  if (!entry) throw new Error(`Missing manifest entry: ${relPath}`);
  const filename = path.resolve('tests/real-files', entry.path);
  return {
    ...entry,
    filename,
    id: `heavy-${index}`,
    title: path.basename(entry.path, path.extname(entry.path)),
    before: hash(filename),
  };
});

fs.writeFileSync(path.join(directory, 'inputs.json'), JSON.stringify(files, null, 2));

const env = {
  ...process.env,
  BAGLIB_DATA_DIR: directory,
  BAGLIB_HEAVY_DIR: directory,
  BAGLIB_HEAVY_EVIDENCE: evidence,
};
delete env.ELECTRON_RUN_AS_NODE;

let server;
let code = 1;
try {
  let ready = false;
  try { ready = (await fetch('http://127.0.0.1:3000')).ok; } catch {}
  if (!ready) {
    server = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'dev', 'src/renderer', '-p', '3000', '-H', '127.0.0.1'],
      {
        stdio: ['ignore', fs.openSync(path.join(evidence, 'next.log'), 'a'), fs.openSync(path.join(evidence, 'next.err'), 'a')],
        windowsHide: true,
      },
    );
    for (let attempt = 0; attempt < 180; attempt++) {
      try { if ((await fetch('http://127.0.0.1:3000')).ok) { ready = true; break; } } catch {}
      if (server.exitCode !== null) throw new Error('Next dev renderer failed to start');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (!ready) throw new Error('Renderer did not become ready');

  code = await new Promise((resolve, reject) => {
    const child = spawn(
      electron,
      ['scripts/pdf-reader-heavy-live/main.cjs', `--user-data-dir=${directory}`, '--disable-features=CalculateNativeWinOcclusion'],
      { env, stdio: 'inherit', windowsHide: true },
    );
    const timer = setTimeout(() => child.kill(), 1200000);
    child.once('error', reject);
    child.once('exit', (status) => { clearTimeout(timer); resolve(status ?? 1); });
  });
} finally {
  if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  for (const file of files) {
    if (hash(file.filename) !== file.before) {
      throw new Error(`Real input file was modified unexpectedly: ${file.filename}`);
    }
  }
  if (code === 0) {
    const target = fs.realpathSync(directory);
    if (target.startsWith(dataRoot + path.sep) && path.basename(target).startsWith('phr-')) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  }
}

console.log(JSON.stringify({ directory, evidence, code }));
process.exitCode = code;
