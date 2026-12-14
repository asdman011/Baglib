// KEY-679 live check: standalone Settings window, per-screen ⋯ menus (Today, Library, Reader),
// cross-window live sync, single-instance reuse, and Today sharh switches in Arabic (RTL) and English (LTR).
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_SETTINGS_PROFILE;
const evidence = process.env.BAGLIB_SETTINGS_EVIDENCE;
const lang = process.env.BAGLIB_SETTINGS_LANG === 'en' ? 'en' : 'ar';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

const REAL_BOOKS = [
  {
    id: 'settings-live-ar',
    title: 'الدفاع عن أراضي المسلمين أهم فروض الأعيان',
    author: 'عبد الله عزام',
    file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf',
    page: 2,
  },
  {
    id: 'settings-live-en',
    title: 'Why lyrics last',
    author: 'Brian Boyd',
    file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
    page: 2,
  },
];

function getSettingsWindows() {
  return BrowserWindow.getAllWindows().filter((w) => {
    if (w.isDestroyed()) return false;
    try {
      const u = new URL(w.webContents.getURL());
      return u.searchParams.get('widget') === 'settings';
    } catch {
      return false;
    }
  });
}

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;

  const consoleErrors = [];
  const pageErrors = [];
  const attachErrorListeners = (w, label) => {
    w.webContents.on('console-message', (_e, level, message) => {
      if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
        consoleErrors.push(`[${label}] ${message.slice(0, 400)}`);
      }
    });
    w.webContents.on('render-process-gone', (_e, details) => {
      pageErrors.push(`[${label}] render-process-gone: ${JSON.stringify(details)}`);
    });
  };
  attachErrorListeners(win, 'main');

  const evaluateIn = (targetWin, code) =>
    targetWin.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 160)}`);
    });

  const untilIn = async (targetWin, code, label, tries = 180, every = 250) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (!targetWin.isDestroyed() && (await evaluateIn(targetWin, code))) return;
      } catch {
        /* still loading */
      }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const waitForSettingsWindow = async (label = 'settings-window') => {
    for (let i = 0; i < 120; i++) {
      const wins = getSettingsWindows();
      if (wins.length > 0) {
        const sw = wins[0];
        await untilIn(sw, "!!document.querySelector('[data-settings-directory]')", `${label}-dom`, 120, 200);
        return sw;
      }
      await pause(200);
    }
    throw new Error(`timed out waiting for ${label}`);
  };

  const shot = async (targetWin, name) => {
    targetWin.webContents.invalidate();
    await pause(500);
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await targetWin.webContents.capturePage()).toPNG());
  };

  (async () => {
    win.setContentSize(1440, 960);
    await untilIn(win, '!!window.electronAPI?.settings', 'main-api');
    await evaluateIn(win, "window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluateIn(win, `localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluateIn(win, "localStorage.setItem('baglib-theme', 'dark')");
    await evaluateIn(
      win,
      `window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`
    ).catch(() => undefined);

    for (const book of REAL_BOOKS) {
      await evaluateIn(
        win,
        `window.electronAPI.addBook(${JSON.stringify({
          id: book.id,
          title: book.title,
          author: book.author,
          bookType: 'digital',
          digitalFormat: 'PDF',
          filePath: path.resolve(book.file),
          readingStatus: 'reading',
          readingProgress: 5,
          lastReadLocation: JSON.stringify({ page: book.page }),
        })})`
      );
    }

    await win.loadURL('http://localhost:3000');
    await untilIn(win, `document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'main-lang');
    await untilIn(win, "!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await untilIn(win, "!!document.querySelector('[data-today-focus]')", 'today-focus');
    await pause(1200);

    // 1. Open Settings from the App Launcher
    await evaluateIn(win, "document.querySelector('[data-app-launcher]').click()");
    await untilIn(win, "!!document.querySelector('[data-nav-item=\"settings\"]')", 'launcher-settings');
    await evaluateIn(win, "document.querySelector('[data-nav-item=\"settings\"]').click()");
    const settingsWin = await waitForSettingsWindow('launcher-settings-win');
    attachErrorListeners(settingsWin, 'settings');
    await pause(600);

    const launcherCheck = await evaluateIn(
      settingsWin,
      `(() => {
        const root = document.querySelector('[data-settings-directory]');
        const sidebar = document.querySelector('[data-settings-sidebar]');
        const content = document.querySelector('[data-settings-content]');
        const sr = sidebar?.getBoundingClientRect();
        const cr = content?.getBoundingClientRect();
        return {
          dir: root?.getAttribute('dir'),
          activeSection: root?.getAttribute('data-settings-active-section'),
          hasOptionsGroup: !!document.querySelector('[data-settings-sidebar-group="options"]'),
          hasAppsGroup: !!document.querySelector('[data-settings-sidebar-group="apps"]'),
          sidebarOnRight: !!sr && !!cr && sr.left > cr.left,
          sidebarOnLeft: !!sr && !!cr && sr.left < cr.left,
        };
      })()`
    );
    await shot(settingsWin, '1-settings-launcher');

    // 2. Open Settings a second time -> confirm still ONLY ONE settings window
    await evaluateIn(win, "window.electronAPI.settingsWindow.open()");
    await pause(500);
    const windowCountAfterSecondOpen = getSettingsWindows().length;

    // 3. Change a setting (Theme) in Settings window -> confirm main window follows immediately
    const themeBeforeMain = await evaluateIn(win, "document.documentElement.classList.contains('dark')");
    await evaluateIn(settingsWin, "document.querySelector('[data-settings-section=\"appearance\"]').click()");
    await untilIn(settingsWin, "!!document.querySelector('[data-settings-entry=\"theme\"]')", 'theme-entry');
    await evaluateIn(settingsWin, "document.querySelector('[data-settings-entry=\"theme\"]').click()");
    await pause(600);
    const themeAfterMain = await evaluateIn(win, "document.documentElement.classList.contains('dark')");
    // Flip back to dark
    await evaluateIn(settingsWin, "document.querySelector('[data-settings-entry=\"theme\"]').click()");
    await pause(400);

    // 4a. Open Settings from Today's ⋯ menu -> confirm 'today' section selected
    await evaluateIn(win, "document.querySelector('[data-dashboard-more-menu]').setAttribute('open', '')");
    await untilIn(win, "!!document.querySelector('[data-screen-settings-entry=\"today\"]')", 'today-menu-entry');
    await evaluateIn(win, "document.querySelector('[data-screen-settings-entry=\"today\"]').click()");
    await untilIn(settingsWin, "document.querySelector('[data-settings-directory]')?.getAttribute('data-settings-active-section') === 'today'", 'section-today');
    await pause(400);
    const todaySectionSelected = await evaluateIn(settingsWin, "document.querySelector('[data-settings-directory]')?.getAttribute('data-settings-active-section')");
    await shot(settingsWin, '2-settings-today-section');

    // 5. Flip BOTH Today sharh switches in Settings window -> check Today hadith card in main window
    const hadithBefore = await evaluateIn(
      win,
      `({
        hasCard: !!document.querySelector('[data-today-hadith]'),
        hasSharh: !!document.querySelector('[data-today-hadith-sharh]'),
        sharhShared: document.querySelector('[data-today-hadith-sharh]')?.getAttribute('data-today-hadith-sharh-shared') || null,
        hasEnTranslation: !!document.querySelector('[data-today-hadith] p[lang="en"]'),
      })`
    );
    // Turn ON grouped fallback switch
    await evaluateIn(settingsWin, "document.querySelector('[data-settings-switch=\"today.hadith.sharhGrouped.v1\"]').click()");
    await pause(900);
    const hadithGroupedOn = await evaluateIn(
      win,
      `({
        hasSharh: !!document.querySelector('[data-today-hadith-sharh]'),
        sharhShared: document.querySelector('[data-today-hadith-sharh]')?.getAttribute('data-today-hadith-sharh-shared') || null,
        sharhText: (document.querySelector('[data-today-hadith-sharh]')?.textContent || '').slice(0, 200),
        hasEnTranslation: !!document.querySelector('[data-today-hadith] p[lang="en"]'),
      })`
    );
    await shot(win, '3-today-grouped-on');

    // Turn OFF show sharh switch -> sharh box must be hidden in AR, EN keeps translation
    await evaluateIn(settingsWin, "document.querySelector('[data-settings-switch=\"today.hadith.sharh.v1\"]').click()");
    await pause(900);
    const hadithSharhOff = await evaluateIn(
      win,
      `({
        hasSharh: !!document.querySelector('[data-today-hadith-sharh]'),
        hasEnTranslation: !!document.querySelector('[data-today-hadith] p[lang="en"]'),
      })`
    );
    await shot(win, '4-today-sharh-off');

    // 4b. Open a real PDF in Reader from Today, open Reader's ⋯ menu -> confirm 'reader' section selected
    const bookToOpen = lang === 'ar' ? 'settings-live-ar' : 'settings-live-en';
    await untilIn(win, `!!document.querySelector('[data-today-book-open="${bookToOpen}"]')`, 'today-book-open');
    await evaluateIn(win, `document.querySelector('[data-today-book-open="${bookToOpen}"]').click()`);
    await untilIn(win, "!!document.querySelector('[data-pdf-header-more]')", 'reader-more-btn', 120, 300);
    await evaluateIn(win, "document.querySelector('[data-pdf-header-more]').click()");
    await untilIn(
      win,
      "!!document.querySelector('[data-pdf-header-item=\"screen-settings\"]') || [...document.querySelectorAll('[role=\"menuitem\"]')].some(el => el.textContent && (el.textContent.includes('Settings for this screen') || el.textContent.includes('إعدادات هذه الشاشة')))",
      'reader-settings-item',
      60,
      200
    );
    await evaluateIn(
      win,
      `(() => {
        const item = document.querySelector('[data-pdf-header-item="screen-settings"]')
          || [...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent && (el.textContent.includes('Settings for this screen') || el.textContent.includes('إعدادات هذه الشاشة')));
        if (item) item.click();
      })()`
    );
    await untilIn(settingsWin, "document.querySelector('[data-settings-directory]')?.getAttribute('data-settings-active-section') === 'reader'", 'section-reader');
    await pause(400);
    const readerSectionSelected = await evaluateIn(settingsWin, "document.querySelector('[data-settings-directory]')?.getAttribute('data-settings-active-section')");
    await shot(settingsWin, '5-settings-reader-section');

    // 4c. Open Settings from Library's ⋯ menu -> confirm 'library' section selected
    await evaluateIn(win, "document.querySelector('[data-app-launcher]').click()");
    await untilIn(win, "!!document.querySelector('[data-nav-item=\"library\"]')", 'launcher-library');
    await evaluateIn(win, "document.querySelector('[data-nav-item=\"library\"]').click()");
    await untilIn(win, "!!document.querySelector('[data-library-dialog=\"more-menu\"]')", 'library-more-btn');
    await evaluateIn(win, "document.querySelector('[data-library-dialog=\"more-menu\"]').click()");
    await untilIn(win, "!!document.querySelector('[data-screen-settings-entry=\"library\"]')", 'library-settings-entry');
    await evaluateIn(win, "document.querySelector('[data-screen-settings-entry=\"library\"]').click()");
    await untilIn(settingsWin, "document.querySelector('[data-settings-directory]')?.getAttribute('data-settings-active-section') === 'library'", 'section-library');
    await pause(400);
    const librarySectionSelected = await evaluateIn(settingsWin, "document.querySelector('[data-settings-directory]')?.getAttribute('data-settings-active-section')");
    await shot(settingsWin, '6-settings-library-section');

    const finalSettingsWindowCount = getSettingsWindows().length;

    fs.writeFileSync(
      path.join(evidence, `result-${lang}.json`),
      JSON.stringify(
        {
          lang,
          launcherCheck,
          windowCountAfterSecondOpen,
          finalSettingsWindowCount,
          themeSync: { before: themeBeforeMain, after: themeAfterMain, synced: themeBeforeMain !== themeAfterMain },
          sections: {
            today: todaySectionSelected,
            library: librarySectionSelected,
            reader: readerSectionSelected,
          },
          hadithBefore,
          hadithGroupedOn,
          hadithSharhOff,
          consoleErrors,
          pageErrors,
        },
        null,
        2
      )
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
