// Runs KEY-898 live Electron verification in English (light) and Arabic (dark),
// deleting each throwaway profile immediately when the run ends.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const build = path.resolve(process.env.BAGLIB_BUILD || path.join(root, '.baglib-data', 'key898-build', 'ws'));

function runLang(lang) {
  return new Promise(resolve => {
    const profile = path.join(root, '.baglib-data', `key898-live-${lang}-${process.pid}-${Date.now()}`);
    const env = {
      ...process.env,
      BAGLIB_RENDERER: 'export',
      BAGLIB_BUILD: build,
      BAGLIB_KEY898_PROFILE: profile,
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
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
      } catch {}
      resolve(passed);
    });
  });
}

(async () => {
  if (!fs.existsSync(path.join(build, 'dist', 'main', 'boot.js')) || !fs.existsSync(path.join(build, 'out', 'index.html'))) {
    throw new Error(`Missing isolated build at ${build}. Run node scripts/key898-live/build.cjs first.`);
  }
  const only = process.argv[2];
  const langs = only === 'en' || only === 'ar' ? [only] : ['en', 'ar'];
  let allOk = true;
  for (const lang of langs) {
    const ok = await runLang(lang);
    if (!ok) allOk = false;
  }
  process.exit(allOk ? 0 : 1);
})();
