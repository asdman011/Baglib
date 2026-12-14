// KEY-686 live off-screen verification:
// 1. Triggers a real renderer unhandledrejection and uncaught error -> verifies <profile>/logs/baglib.log records both with time, version, process, message & stack.
// 2. Opens Settings window -> Advanced section in AR (RTL) & EN (LTR), verifies "Open logs folder" button is visible and captures screenshots.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_LIVE_PROFILE;
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG === 'en' ? 'en' : 'ar';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;

  const evaluate = (w, code) =>
    w.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 140)}`);
    });

  const until = async (w, code, label, tries = 150, every = 200) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(w, code)) return;
      } catch {
        /* still loading */
      }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  (async () => {
    win.setContentSize(1280, 840);
    await until(win, '!!window.electronAPI?.settings', 'api');
    await evaluate(win, "window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(win, `localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(win, `document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until(win, "!document.querySelector('[data-splash-brand]')", 'splash');
    await pause(500);

    // 1. Trigger a real unhandledrejection and uncaught error in the renderer
    await evaluate(win, `(() => {
      Promise.reject(new Error('KEY686_SIMULATED_REJECTION_${lang}'));
      setTimeout(() => { throw new Error('KEY686_SIMULATED_UNCAUGHT_${lang}'); }, 10);
      return true;
    })()`);
    await pause(800);

    // 2. Open Settings window at Advanced section
    await evaluate(win, "window.electronAPI.settingsWindow.open({ section: 'advanced' })");
    let settingsWin = null;
    for (let i = 0; i < 60; i++) {
      settingsWin = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w !== win && w.webContents.getURL().includes('widget=settings'));
      if (settingsWin) break;
      await pause(150);
    }
    if (!settingsWin) throw new Error('Settings window did not open');
    await until(settingsWin, "!!document.querySelector('[data-open-logs-folder]')", 'open-logs-folder button');
    await pause(400);

    const uiCheck = await evaluate(settingsWin, `(() => {
      const root = document.querySelector('[data-settings-directory]');
      const row = document.querySelector('[data-settings-row="crashLogs"]');
      const btn = document.querySelector('[data-open-logs-folder]');
      const rect = btn ? btn.getBoundingClientRect() : null;
      return {
        dir: root?.getAttribute('dir'),
        section: root?.getAttribute('data-settings-active-section'),
        rowText: row?.textContent?.trim() || '',
        btnText: btn?.textContent?.trim() || '',
        visible: !!rect && rect.width > 40 && rect.height > 20,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
      };
    })()`);

    settingsWin.webContents.invalidate();
    await pause(250);
    fs.writeFileSync(
      path.join(evidence, `key686-settings-advanced-${lang}.png`),
      (await settingsWin.webContents.capturePage()).toPNG(),
    );

    const logFile = path.join(profile, 'logs', 'baglib.log');
    const logExists = fs.existsSync(logFile);
    const logContent = logExists ? fs.readFileSync(logFile, 'utf8') : '';
    const info = await evaluate(win, 'window.electronAPI.getSystemInfo()');

    fs.writeFileSync(
      path.join(evidence, `key686-result-${lang}.json`),
      JSON.stringify({
        lang,
        uiCheck,
        logsLocation: info.logsLocation,
        expectedLogsLocation: path.join(profile, 'logs'),
        logExists,
        hasRejectionEntry: logContent.includes(`KEY686_SIMULATED_REJECTION_${lang}`),
        hasUncaughtEntry: logContent.includes(`KEY686_SIMULATED_UNCAUGHT_${lang}`),
        logSample: logContent.slice(0, 1500),
      }, null, 2),
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `key686-error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
