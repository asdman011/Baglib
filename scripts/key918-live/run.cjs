// Runs KEY-918 & KEY-919 live verification in English (light) and Arabic (dark)
// against the isolated static export build (.baglib-data/key918-build/ws) with throwaway profiles.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const buildMain = process.env.BAGLIB_KEY918_MAIN || path.join(root, 'dist', 'main', 'index.js');

function runLang(lang) {
  return new Promise(resolve => {
    const profile = path.join(root, '.baglib-data', `key918-live-${lang}-${process.pid}-${Date.now()}`);
    const env = {
      ...process.env,
      BAGLIB_RENDERER: 'export',
      BAGLIB_KEY918_MAIN: buildMain,
      BAGLIB_KEY918_PROFILE: profile,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;

    let passed = false;
    const child = spawn(require('electron'), [path.join(__dirname, 'main.cjs'), lang], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
      windowsHide: true,
    });
    child.stdout.on('data', chunk => {
      process.stdout.write(chunk);
      if (String(chunk).includes(`ALL PASSED ${lang}`)) passed = true;
    });
    child.on('exit', () => {
      try {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 400 });
      } catch {}
      resolve(passed);
    });
  });
}

(async () => {
  if (!fs.existsSync(buildMain)) {
    throw new Error(`Missing isolated build at ${buildMain}`);
  }
  const okEn = await runLang('en');
  const okAr = await runLang('ar');
  process.exit(okEn && okAr ? 0 : 1);
})();
