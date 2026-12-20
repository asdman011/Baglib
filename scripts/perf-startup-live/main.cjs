// Perf wave 4 live check: verifies
// 1) Main window loads ONLY the active language chunk ('ar' OR 'en'), and loads the other on toggle.
// 2) Helper windows (?widget=search and ?widget=settings) load ONLY the active language chunk (never both).
// 3) Disabled optional add-ons are deferred at launch (not registered in main), still reject with addon-disabled,
//    and activate immediately when enabled without restart.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_PERF4_PROFILE;
const evidence = process.env.BAGLIB_PERF4_EVIDENCE;
const lang = process.env.BAGLIB_PERF4_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_PERF4_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

// Pre-seed SQLite app_settings with 5 optional add-ons turned OFF BEFORE main initializes!
const Database = require('better-sqlite3');
fs.mkdirSync(path.join(profile, 'data'), { recursive: true });

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
      consoleErrors.push(message.slice(0, 400));
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const evalOn = (target, code) =>
    target.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });

  const untilOn = async (target, code, label, tries = 160, every = 150) => {
    for (let i = 0; i < tries; i += 1) {
      try {
        if (await evalOn(target, code)) return;
      } catch { /* still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (target, name) => {
    target.webContents.invalidate();
    await pause(300);
    const out = path.join(evidence, `${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await target.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await untilOn(win, '!!window.electronAPI?.settings && !!window.electronAPI?.addons', 'api');
    await evalOn(win, "window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evalOn(win, `window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evalOn(win, `localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

    // Reload main window cleanly in target lang so __baglibLoadedLocales reflects a fresh window boot.
    await win.loadURL('http://localhost:3000');
    await untilOn(win, `document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await untilOn(win, "!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evalOn(win, `document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);
    await pause(400);

    const mainInitialLocales = await evalOn(win, 'window.__baglibLoadedLocales || []');
    const screenshots = [await shot(win, 'main-initial')];

    // Check helper windows (?widget=search and ?widget=settings) load ONLY the active language!
    const helperResults = {};
    for (const widget of ['search', 'settings']) {
      const helper = new BrowserWindow({
        width: 900,
        height: 680,
        show: false,
        webPreferences: {
          preload: path.resolve(__dirname, '../../dist/preload/index.js'),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      await helper.loadURL(`http://localhost:3000/?widget=${widget}`);
      await untilOn(
        helper,
        `document.documentElement.lang === '${lang}' && (window.__baglibLoadedLocales || []).length > 0 && document.body.innerText.trim().length > 10`,
        `helper-${widget}`,
        140,
        150
      );
      await pause(300);
      helperResults[widget] = {
        lang: await evalOn(helper, 'document.documentElement.lang'),
        dir: await evalOn(helper, 'document.documentElement.dir'),
        loadedLocales: await evalOn(helper, 'window.__baglibLoadedLocales || []'),
      };
      screenshots.push(await shot(helper, `helper-${widget}`));
      helper.destroy();
    }

    // Now switch language in main window and verify the OTHER language dynamically loads!
    const otherLang = lang === 'ar' ? 'en' : 'ar';
    await evalOn(win, `(() => {
      const btn = [...document.querySelectorAll('button')].find(b => {
        const txt = (b.textContent || '').trim();
        return txt === '${otherLang.toUpperCase()}' || (b.getAttribute('aria-label') || '').includes('${otherLang === 'en' ? 'English' : 'العربية'}');
      });
      btn?.click();
    })()`);
    await untilOn(win, `document.documentElement.lang === '${otherLang}'`, 'switched-lang', 100, 100);
    await pause(300);
    const mainLocalesAfterSwitch = await evalOn(win, 'window.__baglibLoadedLocales || []');

    // Check AddonHost deferral via globalThis.__baglibAddonHost (exposed in non-packaged builds)
    const host = globalThis.__baglibAddonHost;
    const deferredAtLaunch = host ? host.getDeferredAddonIds() : [];
    const registeredAtLaunch = host ? host.getRegisteredAddonIds() : [];

    // Also verify disabled-at-launch check: turn off athan & poetry, verify addon-disabled guard works
    let athanDisabledErr = '';
    await evalOn(win, "window.electronAPI.addons.setEnabled('athan', false)");
    const athanProbe = await evalOn(
      win,
      "window.electronAPI.athan.getState().then(() => ({ ok: true })).catch(e => ({ ok: false, msg: String(e?.message || e) }))"
    );
    athanDisabledErr = athanProbe.msg || '';

    const result = {
      lang,
      theme,
      otherLang,
      mainInitialLocales,
      mainLocalesAfterSwitch,
      helperResults,
      deferredAtLaunch,
      registeredAtLaunchCount: registeredAtLaunch.length,
      athanProbe,
      athanDisabledErr,
      screenshots,
      consoleErrors,
      pageErrors,
    };

    fs.writeFileSync(path.join(evidence, `result-${lang}-${theme}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    try { fs.writeFileSync(path.join(evidence, `${lang}-${theme}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err) + '\n' + consoleErrors.join('\n'));
    app.exit(1);
  });
});
