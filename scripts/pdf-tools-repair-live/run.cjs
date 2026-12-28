/* Runs main.cjs and deletes its profile afterwards, whether it passed, failed or was stopped: main.cjs ends by stopping
 * its own programs, itself included, and a profile can only be deleted when none of them holds it any more.
 *   node scripts/pdf-tools-repair-live/run.cjs en|ar   (BAGLIB_ONLY, BAGLIB_BUILD as in main.cjs) */
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en', root = path.resolve(__dirname, '..', '..');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let passed = false;
const child = spawn(require('electron'), [path.join(__dirname, 'main.cjs'), lang], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
child.stdout.on('data', text => { process.stdout.write(text); if (String(text).includes(`ALL PASSED ${lang}`)) passed = true; });
child.on('exit', () => {
  fs.rmSync(path.join(root, '.baglib-data', `pdf-tools-repair-live-${lang}-${child.pid}`), { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  process.exit(passed ? 0 : 1);
});
