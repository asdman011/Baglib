// Off-screen live check proving an unpacked Chromium extension executes inside BagLib's integrated browser (persist:baglib-feed WebContentsView).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data');
fs.mkdirSync(data, { recursive: true });
const directory = fs.mkdtempSync(path.join(data, 'browser-ext-live-'));
let code = 1;

try {
  const env = { ...process.env, BAGLIB_EXT_LIVE_DIR: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  code = await new Promise((resolve) => {
    const child = spawn(
      electron,
      [
        'scripts/browser-extensions-live/main.cjs',
        `--user-data-dir=${directory}`,
        '--disable-features=CalculateNativeWinOcclusion',
      ],
      { env, stdio: 'inherit', windowsHide: true }
    );
    const timeout = setTimeout(() => {
      child.kill();
      resolve(1);
    }, 60000);
    child.once('exit', (value) => {
      clearTimeout(timeout);
      resolve(value ?? 1);
    });
  });
} finally {
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), data);
  assert.ok(path.basename(resolved).startsWith('browser-ext-live-'));
  try {
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (err) {
    console.error(String(err));
  }
}

process.exit(code);
