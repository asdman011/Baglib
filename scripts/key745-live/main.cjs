// KEY-745 live check: Toolbar More menu, Add material window, and Online libraries window (no RSS).
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K745_PROFILE;
const evidence = process.env.BAGLIB_K745_EVIDENCE;
const lang = process.env.BAGLIB_K745_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K745_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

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

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });

  const until = async (code, label, tries = 160, every = 200) => {
    for (let i = 0; i < tries; i += 1) {
      try {
        if (await evaluate(code)) return;
      } catch { /* still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(300);
    const out = path.join(evidence, `${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    // Navigate to Library
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"library\"]')");
    if (directNav) {
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    } else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]')", 'launcher-library');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]').click()");
    }
    await until("!!document.querySelector('[data-library-dialog=\"more-menu\"]')", 'library-more-btn');
    await pause(300);

    const screenshots = [];

    // 1. Open toolbar More menu and verify Add group
    await evaluate("document.querySelector('[data-library-dialog=\"more-menu\"]').click()");
    await until("!!document.querySelector('[role=\"menu\"] [data-library-add-material]')", 'more-menu-open');
    await pause(250);
    screenshots.push(await shot('toolbar-more-menu'));

    const menuState = await evaluate(`(() => {
      const items = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(el => el.textContent?.trim() || '');
      return {
        dir: document.documentElement.dir,
        items,
        hasAddMaterialInMenu: !!document.querySelector('[role="menu"] [data-library-add-material]'),
        hasNewSeriesInMenu: !!document.querySelector('[role="menu"] [data-library-new-series]'),
        hasImportFolderInMenu: !!document.querySelector('[role="menu"] [data-library-import-options]'),
        hasImportWizardInMenu: items.some(x => /Import Wizard|معالج استيراد/i.test(x)),
        hasOnlineLibrariesInMenu: items.some(x => /Online libraries|Open Library|المكتبات/i.test(x)),
      };
    })()`);

    // 2. Click Add material -> verify Add material window (manual fields, file picker, choose cover, Online libraries header button)
    await evaluate("document.querySelector('[role=\"menu\"] [data-library-add-material]').click()");
    await until("!!document.querySelector('[data-online-libraries-btn]')", 'add-material-open');
    await pause(250);
    screenshots.push(await shot('add-material-window'));

    const addModalState = await evaluate(`(() => ({
      onlineLibrariesButtonText: document.querySelector('[data-online-libraries-btn]')?.textContent?.trim() || '',
      hasChooseCoverButton: !!document.querySelector('[data-choose-cover-image]'),
    }))()`);

    // 3. Click Online libraries header button -> verify OnlineLibraryHub without RSS
    await evaluate("document.querySelector('[data-online-libraries-btn]').click()");
    await until("!!document.querySelector('[data-online-library-hub]')", 'online-hub-open');
    await pause(250);
    screenshots.push(await shot('online-libraries-window'));

    const onlineSourceIds = await evaluate("[...document.querySelectorAll('[data-online-source]')].map(el => el.getAttribute('data-online-source'))");

    fs.writeFileSync(
      path.join(evidence, `result-${lang}-${theme}.json`),
      JSON.stringify({
        ...menuState,
        ...addModalState,
        onlineSourceIds,
        screenshots,
        consoleErrors,
        pageErrors,
      }, null, 2)
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
