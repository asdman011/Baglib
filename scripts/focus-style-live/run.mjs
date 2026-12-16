// KEY-693 live check runner: verifies calm focus styles on text fields and keyboard-only focus outlines on buttons
// in Arabic (RTL) and English (LTR), light and dark themes.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'focus-style-live-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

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
    const profile = fs.mkdtempSync(path.join(root, `focus-style-live-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_FOCUS_PROFILE: profile,
      BAGLIB_LIVE_DIR: profile,
      BAGLIB_FOCUS_EVIDENCE: evidence,
      BAGLIB_FOCUS_LANG: lang,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/focus-style-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* gone */
      }
    }, 180_000);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      fs.rmSync(profile, { recursive: true, force: true });
      resolve(code ?? 1);
    });
  });

let exitCode = 1;
try {
  for (const lang of ['ar', 'en']) {
    const code = await runOne(lang);
    const errorFile = path.join(evidence, `error-${lang}.txt`);
    assert.equal(code, 0, fs.existsSync(errorFile) ? fs.readFileSync(errorFile, 'utf8') : `exit ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}.json`), 'utf8'));
    assert.equal(result.dir, lang === 'ar' ? 'rtl' : 'ltr', `${lang}: dir matches UI language`);
    assert.deepEqual(result.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(result.pageErrors, [], `${lang}: 0 page errors`);

    for (const theme of ['light', 'dark']) {
      const data = result.themes[theme];
      assert.ok(data, `${lang}/${theme}: results recorded`);
      assert.equal(data.buttonFocus.focusVisible, true, `${lang}/${theme}: Tab-focused button matches :focus-visible`);
      assert.ok(
        data.buttonFocus.outlineWidth > 0 && data.buttonFocus.outlineStyle !== 'none',
        `${lang}/${theme}: Tab-focused button shows visible outline (${JSON.stringify(data.buttonFocus)})`
      );
      assert.ok(data.fields.length >= 6, `${lang}/${theme}: at least 6 text fields probed (got ${data.fields.length})`);
      for (const field of data.fields) {
        for (const mode of ['click', 'tab']) {
          const m = field[mode];
          assert.equal(m.missing, false, `${lang}/${theme} ${field.name} (${mode}): element present`);
          assert.equal(
            m.outlineStyle === 'none' || m.outlineWidth === 0,
            true,
            `${lang}/${theme} ${field.name} (${mode}): no outline on text field (got ${m.outlineWidth}px ${m.outlineStyle})`
          );
          assert.ok(
            m.outlineWidth < 2,
            `${lang}/${theme} ${field.name} (${mode}): no old 2px outline ring (got ${m.outlineWidth}px)`
          );
        }
      }
      console.log(
        `[focus-style-live] ${lang}/${theme}: PASS (${data.fields.length} fields, button outline=${data.buttonFocus.outlineWidth}px ${data.buttonFocus.outlineStyle})`
      );
    }
  }
  exitCode = 0;
} catch (err) {
  console.error('[focus-style-live] FAIL:', err?.stack || err);
  exitCode = 1;
} finally {
  await Promise.race([
    (async () => {
      try {
        server?.closeAllConnections?.();
        server?.close();
      } catch {
        /* closed */
      }
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  fs.closeSync(log);
  process.exit(exitCode);
}
