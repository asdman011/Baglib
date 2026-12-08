// Live harness for KEY-581 (driven by run.mjs).
const { app, clipboard } = require('electron');
const { privateClipboard } = require('../lib/clipboard-guard.cjs');
const clip = privateClipboard(clipboard);
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

let mainWin = null;
let searchWin = null;
let started = false;

app.on('browser-window-created', (_, win) => {
  if (!started) {
    started = true;
    mainWin = win;
    runSuite(win).catch(async error => {
      console.error('LIVE-ERROR', lang, error && error.stack ? error.stack : String(error));
      try {
        await capture(win, `failure-${lang}`);
      } catch {}
      app.exit(2);
    });
  } else {
    searchWin = win;
  }
});

async function capture(win, name) {
  if (!win || win.isDestroyed()) return;
  win.webContents.invalidate();
  await pause(350);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(evidence, `${name}.png`), img.toPNG());
}

const evalIn = (win, code) =>
  win.webContents.executeJavaScript(code, true).catch(error => {
    throw new Error(`${error.message} :: ${code.slice(0, 140)}`);
  });

async function until(win, code, label, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await evalIn(win, code)) return true;
    } catch {}
    await pause(150);
  }
  throw new Error(`Timeout waiting for: ${label}`);
}

async function setInputValue(win, selector, value) {
  await evalIn(
    win,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Input not found: ' + ${JSON.stringify(selector)});
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`
  );
}

async function runSuite(win) {
  const errors = [];
  win.webContents.on('console-message', (event, legacyLevel, legacyMessage) => {
    const message = typeof event?.message === 'string' ? event.message : String(legacyMessage ?? '');
    const level =
      typeof event?.level === 'string'
        ? event.level
        : ['verbose', 'info', 'warning', 'error'][legacyLevel] ?? 'info';
    if (level === 'error' && !/ResizeObserver/.test(message)) {
      errors.push(message.slice(0, 200));
    }
  });

  const checks = [];
  const check = (name, ok, extra) => {
    checks.push(Boolean(ok));
    console.log('CHECK', lang, name, ok ? 'ok' : 'FAULT', extra === undefined ? '' : JSON.stringify(extra));
  };

  win.setContentSize(1280, 840);
  win.show();

  await until(win, '!!window.electronAPI?.addBook && !!document.querySelector("footer")', 'app boot');
  await evalIn(win, "window.electronAPI.settings.set('onboarding.v1', { seen: true })");
  await evalIn(win, `localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);

  // Seed real AR & EN books from tests/real-files/ (read-only)
  const files = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8'));
  for (const file of files) {
    await evalIn(
      win,
      `window.electronAPI.addBook(${JSON.stringify({
        id: file.id,
        title: file.title,
        author: file.author,
        workType: 'book',
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: file.filename,
      })})`
    );
  }

  // Reload in target language
  await win.loadURL('http://localhost:3000');
  await until(
    win,
    `document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('header')`,
    'reloaded target language'
  );
  await until(win, "!document.querySelector('[data-splash-brand]')", 'splash dismissed');
  // Trigger first-run bundled Quran pack installation in the fresh throwaway profile and wait until ready
  await until(
    win,
    `(async () => {
      const cat = await window.electronAPI.quran.readerCatalog();
      return !!(cat && cat.ok && cat.data.sources.some(s => s.kind === 'script'));
    })()`,
    'quran script pack installed in throwaway profile',
    240
  );
  await pause(400);

  // Verify RTL/LTR direction
  const rootDir = await evalIn(win, 'document.documentElement.dir');
  check('root direction matches language', rootDir === (lang === 'ar' ? 'rtl' : 'ltr'), { rootDir });

  // Open top-bar search modal
  await evalIn(win, `document.querySelector('header button[aria-label]') && (() => {
    const btns = [...document.querySelectorAll('header button')];
    const searchBtn = btns.find(b => b.querySelector('svg') && b.className.includes('text-start'));
    if (!searchBtn) throw new Error('top bar search button not found');
    searchBtn.click();
  })()`);
  await until(win, "!!document.querySelector('[data-global-search-modal] [data-global-search-input]')", 'search modal open');

  // (a) Arabic query that hits Quran and Sunnah shows those groups
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'الإيمان');
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="quran"]') &&
     !!document.querySelector('[data-global-search-modal] [data-global-search-group="sunnah"]')`,
    'quran and sunnah groups for Arabic query'
  );
  const arGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  check('(a) Arabic query shows Quran and Sunnah groups', arGroups.includes('quran') && arGroups.includes('sunnah'), { arGroups });
  await capture(win, `wide-arabic-query-${lang}`);

  // (b) English query with no Quran/Sunnah hits shows NO Quran or Sunnah header (and hits real English book)
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'Shakespeare');
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="library"]') &&
     !document.querySelector('[data-global-search-modal] [data-global-search-status]')`,
    'English Shakespeare query settled'
  );
  const enGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  check(
    '(b) English query omits Quran and Sunnah headers completely',
    enGroups.includes('library') && !enGroups.includes('quran') && !enGroups.includes('sunnah'),
    { enGroups }
  );
  await capture(win, `wide-english-query-${lang}`);

  // (e) Fast typing leaves ONLY the last query's results (no stale hits)
  const settingsWord = lang === 'ar' ? 'المظهر' : 'theme';
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'الإيمان');
  await pause(30);
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'Shakespeare');
  await pause(30);
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', settingsWord);
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="settings"]') &&
     !document.querySelector('[data-global-search-modal] [data-global-search-status]')`,
    'fast typing settled on settings query'
  );
  await pause(350);
  const fastGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  const fastText = await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-results]')?.textContent || ''`
  );
  check(
    '(e) fast typing leaves only the last query results',
    fastGroups[0] === 'settings' && !fastGroups.includes('quran') && !fastText.includes('Shakespeare'),
    { fastGroups }
  );

  // (c) Settings word shows Settings group and Go to source opens that setting
  await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-source="settings"] [data-result-action="go"]').click()`
  );
  await until(win, "!!document.querySelector('[data-settings-directory]') && !!document.querySelector('[data-settings-theme-panel]')", 'settings theme panel opened');
  check('(c) Settings word shows Settings group and Go to source opens Theme setting', true);
  await capture(win, `wide-settings-opened-${lang}`);

  // Close theme modal & navigate back to dashboard so we can test main-window navigation from the separate window
  await evalIn(win, `(() => {
    const closeBtn = document.querySelector('[role="dialog"] button[aria-label]');
    if (closeBtn) closeBtn.click();
  })()`);
  await pause(250);
  await evalIn(win, `document.querySelector('[data-app-launcher]')?.click()`);
  await until(win, "!!document.querySelector('[data-app-home]')", 'app launcher open');
  await evalIn(win, `document.querySelector('[data-app-home]').click()`);
  await until(win, "!document.querySelector('[data-settings-directory]')", 'navigated away from settings');
  await pause(300);

  // (d) Open separate always-on-top search window from top-bar button
  searchWin = null;
  await evalIn(win, `document.querySelector('[data-open-search-window]').click()`);
  for (let i = 0; i < 80 && !searchWin; i++) await pause(150);
  assert.ok(searchWin && !searchWin.isDestroyed(), 'Standalone search window failed to open');
  await until(searchWin, "!!document.querySelector('[data-search-mini-window] [data-global-search-input]')", 'search mini window loaded');

  // Verify always-on-top state & resize to 360px wide
  const winState = await evalIn(searchWin, 'window.electronAPI.searchWindow.state()');
  const pinPressed = await evalIn(searchWin, "document.querySelector('[data-search-window-pin]')?.getAttribute('aria-pressed')");
  check(
    '(d1) separate search window opens with alwaysOnTop enabled',
    Boolean(winState?.open && winState?.alwaysOnTop && searchWin.isAlwaysOnTop() && pinPressed === 'true'),
    { winState, nativeAlwaysOnTop: searchWin.isAlwaysOnTop(), pinPressed }
  );

  // Test 360px width usability
  searchWin.setContentSize(360, 620);
  await pause(300);
  await setInputValue(searchWin, '[data-search-mini-window] [data-global-search-input]', 'الإيمان');
  await until(
    searchWin,
    `!!document.querySelector('[data-search-mini-window] [data-global-search-group="quran"]')`,
    'separate window quran results'
  );
  const overflow360 = await evalIn(
    searchWin,
    'document.documentElement.scrollWidth - document.documentElement.clientWidth'
  );
  check('(d2) separate window usable at 360px wide without horizontal overflow', overflow360 <= 2, { overflow360 });
  await capture(searchWin, `window-360-${lang}`);

  // Copy from separate window puts text on clipboard (in-memory via privateClipboard so user clipboard is untouched)
  clip.clear();
  await evalIn(
    searchWin,
    `(() => {
      const menuBtn = document.querySelector('[data-search-mini-window] [data-global-search-source="quran"] [data-result-action="menu"]');
      if (!menuBtn) throw new Error('menu btn missing');
      menuBtn.click();
    })()`
  );
  await until(searchWin, "!!document.querySelector('[data-result-menu-item=\"copy\"]')", 'copy menu open');
  await evalIn(searchWin, "document.querySelector('[data-result-menu-item=\"copy\"]').click()");
  await pause(300);
  const copiedText = String(clip.text || '');
  check('(d3) copy from separate window puts result text on clipboard', copiedText.trim().length > 4, {
    copiedLen: copiedText.length,
    sample: copiedText.slice(0, 60),
  });

  // Go to source from separate window navigates the MAIN window
  await setInputValue(searchWin, '[data-search-mini-window] [data-global-search-input]', settingsWord);
  await until(
    searchWin,
    `!!document.querySelector('[data-search-mini-window] [data-global-search-group="settings"]')`,
    'separate window settings result'
  );
  await evalIn(
    searchWin,
    `document.querySelector('[data-search-mini-window] [data-global-search-source="settings"] [data-result-action="go"]').click()`
  );
  await until(
    win,
    "!!document.querySelector('[data-settings-directory]') && !!document.querySelector('[data-settings-theme-panel]')",
    'main window navigated to Theme setting from separate search window'
  );
  check('(d4) Go to source from separate window navigates main window', true);

  // Close separate window cleanly
  await evalIn(searchWin, "document.querySelector('[data-search-window-close]').click()");
  await pause(300);
  check('(d5) separate window closes cleanly', !searchWin || searchWin.isDestroyed());

  check('zero renderer console errors', errors.length === 0, errors);

  const passed = checks.filter(Boolean).length;
  const allOk = checks.every(Boolean);
  console.log('RESULT', lang, allOk ? 'PASS' : 'FAIL', `${passed}/${checks.length}`);
  app.exit(allOk ? 0 : 1);
}

require('../../dist/main/index.js');
