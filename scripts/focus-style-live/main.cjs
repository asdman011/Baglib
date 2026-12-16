// KEY-693 live check: calm focus styles on text fields + keyboard-only focus indicator on non-text controls.
// Tests Arabic (RTL) and English (LTR), light and dark themes, mouse click and Tab focus across:
// 1. Top global search bar
// 2. Library search
// 3. Note editor (CodeMirror)
// 4. Settings search text field (own Settings window)
// 5. Feed "add source" dialog text field
// 6. Dictionary search
// 7. Reader in-book search (real Arabic & English PDFs)
// 8. Research editor (sidebar & shell inputs)
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_FOCUS_PROFILE;
const evidence = process.env.BAGLIB_FOCUS_EVIDENCE;
const lang = process.env.BAGLIB_FOCUS_LANG === 'en' ? 'en' : 'ar';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;
let mainWin = null;
let settingsWin = null;

require('../../dist/main/index.js');

const REAL_BOOKS = {
  ar: {
    id: 'focus-live-ar',
    title: 'الدفاع عن أراضي المسلمين أهم فروض الأعيان',
    author: 'عبد الله عزام',
    file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf',
  },
  en: {
    id: 'focus-live-en',
    title: 'Why lyrics last',
    author: 'Brian Boyd',
    file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
  },
};

app.on('browser-window-created', (_event, win) => {
  if (!started) {
    started = true;
    mainWin = win;
    runHarness(win);
    return;
  }
  settingsWin = win;
});

function makeHelpers(win) {
  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 160)}`);
    });

  const until = async (code, label, tries = 160, every = 200) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return;
      } catch {
        /* still loading */
      }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(300);
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG());
  };

  const clickCenter = async (selector) => {
    const rect = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: r.width, h: r.height };
    })()`);
    if (!rect || rect.w < 2 || rect.h < 2) throw new Error(`Element not visible for click: ${selector}`);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: rect.x, y: rect.y });
    win.webContents.sendInputEvent({ type: 'mouseDown', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await pause(180);
  };

  const sendTab = async (shift = false) => {
    const modifiers = shift ? ['shift'] : [];
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers });
    await pause(180);
  };

  const sendEscape = async () => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await pause(200);
  };

  const measureFocused = (selector, wrapperSelector = null) =>
    evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return { missing: true };
      const s = getComputedStyle(el);
      const w = ${wrapperSelector ? `document.querySelector(${JSON.stringify(wrapperSelector)})` : 'el.closest(".focus-field-shell, .focus-field-bar, [data-study-note-editor], [data-note-box]")'};
      const ws = w ? getComputedStyle(w) : null;
      return {
        missing: false,
        focused: document.activeElement === el || el.contains(document.activeElement),
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: s.outlineStyle,
        outlineWidth: s.outlineStyle === 'none' ? 0 : (parseFloat(s.outlineWidth) || 0),
        outlineColor: s.outlineColor,
        boxShadow: s.boxShadow,
        borderColor: s.borderColor,
        wrapperBoxShadow: ws ? ws.boxShadow : null,
        wrapperBorderColor: ws ? ws.borderColor : null,
      };
    })()`);

  const probeField = async (name, selector, wrapperSelector = null) => {
    win.webContents.focus();
    // 1. Mouse click focus
    await clickCenter(selector);
    const clickMetrics = await measureFocused(selector, wrapperSelector);

    // 2. Keyboard Tab focus: blur/move to a temporary focusable sibling right before or shift-tab + tab
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return;
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.setAttribute('data-focus-probe-prev', '1');
      prev.textContent = 'probe';
      prev.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
      el.parentElement.insertBefore(prev, el);
      prev.focus();
    })()`);
    await pause(80);
    await sendTab(false);
    const tabMetrics = await measureFocused(selector, wrapperSelector);
    await evaluate(`document.querySelectorAll('[data-focus-probe-prev]').forEach(n => n.remove())`);

    return { name, selector, click: clickMetrics, tab: tabMetrics };
  };

  return { evaluate, until, shot, clickCenter, sendTab, sendEscape, measureFocused, probeField };
}

function runHarness(win) {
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

  const h = makeHelpers(win);

  const openNav = async (id) => {
    await h.evaluate(`document.querySelector('[data-app-launcher]')?.click()`);
    const sel = id === 'home' ? '[data-app-home]' : `[data-nav-item="${id}"]`;
    await h.until(`!!document.querySelector(${JSON.stringify(sel)})`, `nav-${id}`);
    await h.evaluate(`document.querySelector(${JSON.stringify(sel)})?.click()`);
    await pause(500);
  };

  const setTheme = async (theme) => {
    await h.evaluate(`(() => {
      localStorage.setItem('baglib-theme', ${JSON.stringify(theme)});
      document.documentElement.classList.toggle('dark', ${JSON.stringify(theme === 'dark')});
    })()`);
    await pause(300);
  };

  (async () => {
    win.setContentSize(1400, 900);
    await h.until('!!window.electronAPI?.settings', 'api');
    await h.evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await h.evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await h.evaluate(`localStorage.setItem('baglib-theme', 'light')`);
    await h.evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);

    // Seed one real book for this language so reader in-book search can be checked.
    const realBook = REAL_BOOKS[lang];
    await h.evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: realBook.id,
      title: realBook.title,
      author: realBook.author,
      bookType: 'digital',
      digitalFormat: 'PDF',
      filePath: path.resolve(realBook.file),
      readingStatus: 'reading',
    })})`);

    await win.loadURL('http://localhost:3000');
    await h.until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await h.until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await pause(800);

    const results = {
      lang,
      dir: await h.evaluate('document.documentElement.dir'),
      themes: {},
      consoleErrors,
      pageErrors,
    };

    for (const theme of ['light', 'dark']) {
      await setTheme(theme);
      const fields = [];

      // 0. Keyboard focus on a button (Titlebar app launcher) must still show a visible outline!
      win.webContents.focus();
      await h.evaluate(`(() => {
        const b = document.querySelector('[data-app-launcher]');
        const prev = document.createElement('button');
        prev.type = 'button';
        prev.setAttribute('data-btn-probe', '1');
        prev.textContent = 'p';
        prev.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
        b.parentElement.insertBefore(prev, b);
        prev.focus();
      })()`);
      await pause(80);
      await h.sendTab(false);
      const buttonFocus = await h.measureFocused('[data-app-launcher]');
      await h.evaluate(`document.querySelectorAll('[data-btn-probe]').forEach(n => n.remove())`);
      if ((lang === 'ar' && theme === 'light') || (lang === 'en' && theme === 'dark')) {
        await h.shot(`${theme}-button-tab-focus`);
      }

      // 1. Top global search bar (Ctrl+K)
      await h.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`);
      await h.until("!!document.querySelector('[data-global-search-input]')", 'global-search-input');
      fields.push(await h.probeField('global-search', '[data-global-search-input]', '.focus-field-bar'));
      if (theme === 'light' || lang === 'en') await h.shot(`${theme}-global-search`);
      await h.sendEscape();
      await pause(250);

      // 2. Library search
      await openNav('library');
      await h.until("!!document.querySelector('[data-simple-search-input]')", 'library-search');
      fields.push(await h.probeField('library-search', '[data-simple-search-input]'));
      await h.shot(`${theme}-library-search`);

      // 3. Note editor (Notes view: title input + CodeMirror if active)
      await openNav('notes');
      await h.until("!!document.querySelector('[data-note-editor-title]') || !!document.querySelector('[data-new-note-button]')", 'notes-view');
      if (!(await h.evaluate("!!document.querySelector('[data-note-editor-title]')"))) {
        await h.evaluate("document.querySelector('[data-new-note-button]')?.click()");
        await h.until("!!document.querySelector('[data-note-editor-title]')", 'note-editor-title');
      }
      fields.push(await h.probeField('note-editor-title', '[data-note-editor-title]'));
      if (await h.evaluate("!!document.querySelector('[data-study-note-editor] .cm-content')")) {
        fields.push(await h.probeField('note-editor-cm', '[data-study-note-editor] .cm-content', '[data-study-note-editor]'));
      }
      await h.shot(`${theme}-note-editor`);

      // 4. Feed "add source" dialog text field
      await openNav('feed');
      await h.until("!!document.querySelector('[data-feed-sidebar-pane]')", 'feed-sidebar');
      await h.evaluate(`(() => {
        const btns = [...document.querySelectorAll('[data-feed-sidebar-pane] button')];
        const addBtn = btns.find(b => b.querySelector('svg') && /add|source|إضافة|مصدر/i.test(b.textContent + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')));
        (addBtn || btns[0])?.click();
      })()`);
      await h.until("!!document.querySelector('[role=\"dialog\"] input[type=\"text\"], [role=\"dialog\"] input[type=\"url\"], [role=\"dialog\"] input:not([type])')", 'feed-add-dialog-input');
      fields.push(await h.probeField('feed-dialog', '[role="dialog"] input[type="text"], [role="dialog"] input[type="url"], [role="dialog"] input:not([type])'));
      if ((lang === 'ar' && theme === 'light') || (lang === 'en' && theme === 'dark')) {
        await h.shot(`${theme}-feed-dialog`);
      }
      await h.sendEscape();
      await pause(250);

      // 5. Dictionary search
      await h.evaluate(`document.querySelector('[data-app-launcher]')?.click()`);
      await h.until("!!document.querySelector('[data-titlebar-dictionary]')", 'dict-btn');
      await h.evaluate(`document.querySelector('[data-titlebar-dictionary]')?.click()`);
      await h.until("!!document.querySelector('[data-dictionary-search-input]')", 'dict-input');
      fields.push(await h.probeField('dictionary-search', '[data-dictionary-search-input]', '.focus-field-bar'));
      if ((lang === 'ar' && theme === 'dark') || (lang === 'en' && theme === 'light')) {
        await h.shot(`${theme}-dictionary-search`);
      }
      await h.sendEscape();
      await pause(250);

      // 6. Settings search text field (in its own Settings window)
      settingsWin = null;
      await h.evaluate(`window.electronAPI.settingsWindow?.open?.()`);
      await h.until('true', 'noop', 1, 10);
      for (let i = 0; i < 60 && !settingsWin; i++) await pause(150);
      if (settingsWin && !settingsWin.isDestroyed()) {
        const sh = makeHelpers(settingsWin);
        await sh.until("!!document.querySelector('[data-settings-search]')", 'settings-search');
        await sh.evaluate(`document.documentElement.classList.toggle('dark', ${JSON.stringify(theme === 'dark')})`);
        await pause(200);
        fields.push(await sh.probeField('settings-search', '[data-settings-search]', '.focus-field-shell'));
        if ((lang === 'ar' && theme === 'light') || (lang === 'en' && theme === 'dark')) {
          await sh.shot(`${theme}-settings-search`);
        }
        settingsWin.close();
        await pause(300);
      }

      // 7. Reader in-book search (open the real PDF book once in light/dark)
      if (theme === 'light') {
        await openNav('home');
        await h.until(`!!document.querySelector('[data-today-book-open="${realBook.id}"]')`, 'today-book-open', 60, 200);
        await h.evaluate(`document.querySelector('[data-today-book-open="${realBook.id}"]')?.click()`);
        await h.until(
          `[...document.querySelectorAll('[data-tab-id][aria-selected="true"]')].some((e) => e.textContent.includes(${JSON.stringify(realBook.title.slice(0, 12))}))`,
          'reader-open',
          80,
          250
        );
        await pause(1200);
        await h.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))`);
        await h.until("!!document.querySelector('[data-reader-search-drawer] input')", 'reader-search-input', 80, 200);
        fields.push(await h.probeField('reader-search', '[data-reader-search-drawer] input'));
        await h.shot(`${theme}-reader-search`);
      }

      // 8. Research editor (check shell inputs on dark/light)
      if (theme === 'dark') {
        await openNav('notes-editor');
        await h.until("!!document.querySelector('.research-editor-view')", 'research-view', 100, 200);
        await pause(400);
        const hasResearchInput = await h.evaluate("!!document.querySelector('.research-editor-view input')");
        if (hasResearchInput) {
          fields.push(await h.probeField('research-editor', '.research-editor-view input'));
        }
        await h.shot(`${theme}-research-editor`);
      }

      results.themes[theme] = { buttonFocus, fields };
    }

    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(results, null, 2));
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.destroy();
    }
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.destroy();
    }
    app.exit(1);
  });
}
