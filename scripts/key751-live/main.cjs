// KEY-751 live check: the tabs bar hides and slides out, the full screen button, greyed tools with Convert to PDF
// on a real EPUB, the dock's toggle, Fade and shortcuts, a comment in Full view, and F11 from reading mode.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K751_PROFILE;
const evidence = process.env.BAGLIB_K751_EVIDENCE;
const lang = process.env.BAGLIB_K751_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K751_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

const repoRootForDialog = path.resolve(__dirname, '../..');
const epub = path.join(repoRootForDialog, 'tests/real-files/epub/en/Why Would Feminists Trust the Police -- Leah Cowan -- Verso 2024 -- Anna’s Archive.epub');
// The system file windows cannot be clicked off-screen: the harness answers them.
require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [epub] });
require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(evidence, `converted-${lang}.pdf`) });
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
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.addBook', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

    const repoRoot = path.resolve(__dirname, '../..');
    const book = lang === 'ar'
      ? { id: 'k751-ar-book', title: 'الدفاع عن أراضي المسلمين', author: 'عبد الله عزام', file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf' }
      : { id: 'k751-en-book', title: 'Why Lyrics Last', author: 'Brian Boyd', file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf' };
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: book.id, title: book.title, author: book.author, bookType: 'digital', digitalFormat: 'PDF', filePath: path.join(repoRoot, book.file),
      readingStatus: 'unread', readingProgress: 0, categories: [], tags: [], lendingHistory: [],
    })})`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"library\"]')");
    if (directNav) await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]')", 'launcher-library');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]').click()");
    }
    await until("!!document.querySelector('[data-library-book-card] [data-card-read-button]')", 'library-card');
    await evaluate("document.querySelector('[data-library-book-card] [data-card-read-button]').click()");
    await until("!!document.querySelector('[data-reader-bar-section]') && !!document.querySelector('[data-reader-tool-dock]')", 'reader-bar-and-dock', 300);
    await until("[...document.querySelectorAll('canvas')].some(c => c.width > 200 && c.height > 200)", 'pdf-page-drawn', 300);
    await pause(800);
    const screenshots = [];
    const r = { dir: await evaluate('document.documentElement.dir'), checks: {} };
    const check = (name, ok, detail) => { r.checks[name] = !!ok; if (detail !== undefined) r[name] = detail; };
    const move = async (x, y) => { win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) }); await pause(60); };
    const rect = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const x = e.getBoundingClientRect(); return { left: x.left, right: x.right, top: x.top, bottom: x.bottom, width: x.width, height: x.height }; })()`);
    const tabsShown = () => evaluate("(() => { const s = document.querySelector('[data-tabs-slot]'); return !!s && getComputedStyle(s).opacity === '1' && s.style.pointerEvents !== 'none'; })()");
    const readerTop = () => evaluate("getComputedStyle(document.querySelector('[data-app-shell]')).getPropertyValue('--workspace-reader-top').trim()");

    // 1. The tabs bar is hidden by default and slides out when the pointer comes up to the titlebar.
    await move(700, 500); await pause(700);
    check('tabsHiddenByDefault', (await evaluate("document.querySelector('[data-top-chrome]').dataset.tabsMode")) === 'hover' && !(await tabsShown()));
    check('readerStartsUnderTitlebarOnly', (await readerTop()) === '3rem', await readerTop());
    await move(700, 20); await move(700, 500); await pause(500);
    check('quickPassNoReveal', !(await tabsShown()));
    await move(700, 20); await pause(700);
    check('tabsSlideOutOnHover', await tabsShown());
    screenshots.push(await shot('tabs-revealed'));
    await move(700, 500); await pause(900);
    check('tabsHideAgain', !(await tabsShown()));
    screenshots.push(await shot('tabs-hidden'));

    // 2. Keep it shown from the titlebar; hide it again from the tabs bar's own button.
    await evaluate("document.querySelector('[data-titlebar-tabs-toggle]').click()"); await pause(500);
    check('pinFromTitlebar', (await evaluate("document.querySelector('[data-top-chrome]').dataset.tabsMode")) === 'fixed' && (await readerTop()) === '5.5rem' && await tabsShown());
    screenshots.push(await shot('tabs-kept'));
    await evaluate("document.querySelector('[data-tabs-bar-toggle]').click()"); await pause(500);
    await move(700, 500); await pause(900);
    check('hideFromTabsBar', (await evaluate("document.querySelector('[data-top-chrome]').dataset.tabsMode")) === 'hover' && !(await tabsShown()));

    // 3. The corner pop-up is gone; full screen sits beside language and theme and hides both bars until the top edge is touched.
    check('cornerPopupGone', !(await evaluate("[...document.querySelectorAll('[aria-label]')].some(e => /Toggle Fullscreen|ملء الشاشة/.test(e.getAttribute('aria-label')) && !e.closest('[data-top-chrome]'))")));
    await evaluate("document.querySelector('[data-titlebar-full-screen]').click()");
    await until('!!document.fullscreenElement', 'app-full-screen', 50);
    await move(700, 500); await pause(900);
    const full = await evaluate("(() => { const c = document.querySelector('[data-top-chrome]'); return { mode: c.dataset.titlebarMode, height: c.getBoundingClientRect().height }; })()");
    const titleHidden = (await rect('[data-top-chrome] header')).bottom <= 1;
    check('fullScreenHidesBars', full.mode === 'hover' && full.height < 1 && titleHidden, full);
    screenshots.push(await shot('full-screen-bars-hidden'));
    await move(700, 2); await pause(600);
    check('topEdgeBringsBothBars', (await rect('[data-top-chrome] header')).top >= -1 && await tabsShown());
    screenshots.push(await shot('full-screen-bars-revealed'));
    await evaluate('document.exitFullscreen()'); await until('!document.fullscreenElement', 'app-full-screen-off', 50);
    await move(700, 500); await pause(700);

    // 4. The dock: a toggle on the reader's bar hides and brings it back.
    // A real click (not a script click) on the reader's bar, under where the hidden tabs bar sleeps.
    const toggle = await rect('[data-reader-dock-toggle]');
    const click = async (x, y) => { await move(x, y); win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }); await pause(300); };
    await click(toggle.left + toggle.width / 2, toggle.top + toggle.height / 2);
    check('readerBarTakesRealClicks', toggle.top < 88 && !(await evaluate("!!document.querySelector('[data-reader-tool-dock]')")), toggle);
    const dockGone = !(await evaluate("!!document.querySelector('[data-reader-tool-dock]')"));
    await evaluate("document.querySelector('[data-reader-dock-toggle]').click()"); await pause(300);
    check('dockToggleOnBar', dockGone && await evaluate("!!document.querySelector('[data-reader-tool-dock]')"));

    // 5. Dock options: Fade only fades (the dock stays where it is); reader shortcuts list only the reader, from the top.
    const before = await rect('[data-reader-tool-dock]');
    await evaluate("document.querySelector('[data-dock-options]').click()");
    await until("!!document.querySelector('[data-menu-action=\"dock-fade\"]')", 'dock-menu');
    r.dockMenu = await evaluate("[...document.querySelectorAll('[data-baglib-menu] [role=menuitem]')].map(e => e.dataset.menuAction + ': ' + e.textContent.trim())");
    screenshots.push(await shot('dock-menu'));
    await evaluate("document.querySelector('[data-menu-action=\"dock-fade\"]').click()"); await pause(300);
    await evaluate('document.activeElement?.blur()'); await move(200, 500); await pause(500);
    const after = await rect('[data-reader-tool-dock]');
    const faded = await evaluate("getComputedStyle(document.querySelector('[data-reader-tool-dock]')).opacity");
    check('fadeKeepsPlace', Math.abs(after.left - before.left) < 2 && Math.abs(after.top - before.top) < 2 && Number(faded) < 0.6, { before, after, faded });
    await evaluate("document.querySelector('[data-dock-options]').click()");
    await until("!!document.querySelector('[data-menu-action=\"dock-fade\"]')", 'dock-menu-2');
    await evaluate("document.querySelector('[data-menu-action=\"dock-fade\"]').click()"); await pause(300);
    await evaluate("document.querySelector('[data-dock-options]').click()");
    await until("!!document.querySelector('[data-menu-action=\"dock-shortcuts\"]')", 'dock-menu-3');
    await evaluate("document.querySelector('[data-menu-action=\"dock-shortcuts\"]').click()");
    await until("!!document.querySelector('[data-reader-shortcuts]')", 'shortcut-sheet');
    await pause(400);
    const sheet = await evaluate("(() => { const d = document.querySelector('[data-reader-shortcuts]'); return { scopes: [...d.querySelectorAll('[data-shortcut-scope]')].map(e => e.dataset.shortcutScope), scrollTop: d.scrollTop }; })()");
    check('shortcutsReaderOnlyFromTop', !sheet.scopes.includes('global') && !sheet.scopes.includes('library') && sheet.scopes[0] === 'reader' && sheet.scrollTop === 0, sheet);
    screenshots.push(await shot('reader-shortcuts'));
    await evaluate("document.querySelector('[data-reader-shortcuts] button').click()"); await pause(300);

    // A page with a text layer for the comment below (the English book's first pages are pictures).
    if (lang === 'en') {
      await evaluate(`(() => { const box = document.querySelector('[data-reader-go-to]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(box, '20'); box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); box.form?.requestSubmit?.(); })()`);
      await until("[...document.querySelectorAll('.textLayer span')].some(s => s.textContent.trim().length > 3 && s.getBoundingClientRect().top > 60 && s.getBoundingClientRect().bottom < innerHeight - 40)", 'text-layer-page', 100).catch(() => undefined);
    }
    // 6. F11 from reading mode goes straight to Full view.
    await evaluate("document.querySelector('[data-reader-reading-mode]').click()"); await pause(500);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F11' });
    await until("!!document.fullscreenElement && !!document.querySelector('[data-reader-focus-mode]')", 'f11-from-reading-mode', 50).then(() => check('f11FromReadingMode', true), () => check('f11FromReadingMode', false));
    screenshots.push(await shot('full-view-from-reading-mode'));

    // 7. A comment in Full view: its window opens over the page.
    if (!(await evaluate("!!document.querySelector('[data-reader-focus-mode]')"))) {
      await evaluate("document.querySelector('[data-reader-focus-toggle]').click()"); await until('!!document.fullscreenElement', 'full-view', 50);
    }
    await pause(800);
    const span = await evaluate(`(() => {
      const spans = [...document.querySelectorAll('.textLayer span')].filter(s => s.textContent.trim().length > 3).map(s => s.getBoundingClientRect()).filter(x => x.width > 30 && x.top > 60 && x.bottom < innerHeight - 40);
      const x = spans[0]; return x ? { left: x.left, right: x.right, y: x.top + x.height / 2 } : null;
    })()`);
    if (span) {
      // The comment tool, from its key (the dock is away in Full view).
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', bubbles: true }))"); await pause(200);
      r.markupToolAfterKey = await evaluate("document.querySelector('[data-reader-focus-mode]')?.dataset.markupTool ?? null");
      const y = span.y; const x0 = span.left + 2; const x1 = Math.min(span.right - 2, span.left + 160);
      win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x0), y: Math.round(y), button: 'left', clickCount: 1 });
      for (let i = 1; i <= 8; i += 1) { win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x0 + (x1 - x0) * i / 8), y: Math.round(y), button: 'left' }); await pause(30); }
      win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x1), y: Math.round(y), button: 'left', clickCount: 1 });
      await pause(1200);
    }
    const commentVisible = await evaluate("(() => { const w = document.querySelector('[data-comment-window]'); if (!w) return false; const x = w.getBoundingClientRect(); const hit = document.elementFromPoint(x.left + x.width / 2, x.top + 20); return !!hit && w.contains(hit); })()");
    check('commentWindowInFullView', !!span && commentVisible, { span: !!span });
    screenshots.push(await shot('full-view-comment'));
    await evaluate("document.querySelector('[data-comment-window] textarea, [data-comment-window] [contenteditable]')?.blur()");
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await pause(300);
    if (await evaluate('!!document.fullscreenElement')) { await evaluate('document.exitFullscreen()'); }
    await until('!document.fullscreenElement', 'full-view-off', 50);
    await evaluate("document.querySelector('[data-reader-focus-mode]') && document.querySelector('[data-reader-focus-toggle]')?.click()");
    await pause(800);

    // 8. A book that is not a PDF: the same buttons greyed out; the tip offers Convert to PDF, which opens the PDF copy.
    const tabsBefore = await evaluate("document.querySelectorAll('[role=tablist] [role=tab]').length");
    const booksBefore = (await evaluate('window.electronAPI.getAllBooks()')).length;
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', ctrlKey: true, bubbles: true }))");
    await until("!!document.querySelector('[data-reader-not-pdf]')", 'epub-greyed-bar', 200);
    await pause(1500);
    check('commentHiddenInOtherTab', !(await evaluate("!!document.querySelector('[data-comment-window]')")));
    const greyed = await evaluate("[...document.querySelectorAll('[data-reader-not-pdf] [data-reader-bar-section]')].map(e => e.getAttribute('aria-disabled'))");
    check('greyedSections', greyed.length >= 1 && greyed.every(v => v === 'true'), greyed);
    const edit = await rect('[data-reader-not-pdf] [data-reader-bar-section="menu"]');
    await move(edit.left + edit.width / 2, edit.top + edit.height / 2); await pause(400);
    const tip = await evaluate("(() => { const t = document.querySelector('[data-reader-not-pdf-tip]'); const x = t.getBoundingClientRect(); return { visible: getComputedStyle(t.parentElement).visibility === 'visible', text: t.textContent.trim(), onScreen: x.left >= 0 && x.right <= innerWidth, hit: (h => h ? h.tagName + ' ' + [...h.attributes].map(a => a.name + '=' + a.value.slice(0, 60)).join(' ') : null)(document.elementFromPoint(" + Math.round(edit.left + edit.width / 2) + ", " + Math.round(edit.top + edit.height / 2) + ")), edit: " + JSON.stringify(edit) + " }; })()");
    check('tipOnHover', tip.visible && tip.onScreen, tip);
    screenshots.push(await shot('not-pdf-tip'));
    const btn = await rect('[data-reader-convert-pdf]');
    await move(edit.left + edit.width / 2, edit.bottom + 4); await move(btn.left + btn.width / 2, btn.top + btn.height / 2); await pause(200);
    check('tipStaysWhileReachingButton', await evaluate("getComputedStyle(document.querySelector('[data-reader-not-pdf-tip]').parentElement).visibility === 'visible'"));
    await evaluate("document.querySelector('[data-reader-convert-pdf]').click()");
    let converted = false;
    for (let i = 0; i < 120 && !converted; i += 1) {
      await pause(500);
      converted = (await evaluate("document.querySelectorAll('[role=tablist] [role=tab]').length")) >= tabsBefore + 2;
    }
    const books = await evaluate('window.electronAPI.getAllBooks()');
    const copy = books.find(b => (b.filePath || '').endsWith(`converted-${lang}.pdf`));
    r.convertToast = await evaluate("[...document.querySelectorAll('[role=status], [role=alert]')].map(e => e.textContent.trim()).filter(Boolean).slice(-3)");
    check('convertOpensPdfCopy', converted && !!copy && copy.digitalFormat === 'PDF' && fs.existsSync(path.join(evidence, `converted-${lang}.pdf`)), { converted, copy: copy && { title: copy.title, author: copy.author, format: copy.digitalFormat }, booksAdded: books.length - booksBefore });
    if (converted) {
      await until("!!document.querySelector('[data-reader-bar-section]:not([aria-disabled])')", 'converted-has-tools', 200).then(() => check('convertedHasTools', true), () => check('convertedHasTools', false));
      screenshots.push(await shot('converted-pdf'));
    }

    fs.writeFileSync(path.join(evidence, `result-${lang}-${theme}.json`), JSON.stringify({ ...r, screenshots, consoleErrors, pageErrors }, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    try { fs.writeFileSync(path.join(evidence, `${lang}-${theme}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err) + '\n' + consoleErrors.join('\n'));
    app.exit(1);
  });
});
