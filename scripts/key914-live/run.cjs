const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

let passed = false;
const child = spawn(require('electron'), [path.join(__dirname, 'verify.cjs'), lang, ...process.argv.slice(3)], {
  cwd: root,
  env,
  stdio: ['ignore', 'pipe', 'inherit'],
  windowsHide: true,
});
child.stdout.on('data', chunk => {
  process.stdout.write(chunk);
  if (String(chunk).includes(`ALL PASSED ${lang}`)) passed = true;
});
child.on('exit', code => {
  const dir = path.join(root, '.baglib-data', `key914-live-${lang}-${child.pid}`);
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 400 });
  } catch {}
  process.exit(passed ? 0 : 1);
});
