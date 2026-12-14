// KEY-652 live stress harness: fast scroll (mouse wheel bursts, PageDown repeats, rapid jumps,
// and mid-scroll close) through long real Arabic (359p) and English (240p) PDFs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_LIVE_PROFILE;
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG === 'en' ? 'en' : 'ar';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

const BOOKS = [
  {
    id: 'key652-ar-long',
    title: 'مآلات الخطاب المدني',
    author: 'إبراهيم السكران',
    language: 'ar',
    file: 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
  },
  {
    id: 'key652-en-long',
    title: 'Why lyrics last',
    author: 'Brian Boyd',
    language: 'en',
    file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
  },
];

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;

  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    const text = String(message).slice(0, 800);
    if (/::highlight|Download the React DevTools|net::ERR_/u.test(text)) return;
    if (level >= 3) consoleErrors.push({ level, message: text, line, sourceId });
    else if (level === 2) consoleWarnings.push({ level, message: text, line, sourceId });
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 160)}`);
    });

  const until = async (code, label, tries = 200, every = 200) => {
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

  const press = (keyCode) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
  };

  const wheel = (deltaY) => {
    win.webContents.sendInputEvent({
      type: 'mouseWheel',
      x: 640,
      y: 480,
      deltaX: 0,
      deltaY,
      canScroll: true,
    });
  };

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);

    for (const book of BOOKS) {
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({
        id: book.id,
        title: book.title,
        author: book.author,
        language: book.language,
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: path.resolve(book.file),
        readingStatus: 'reading',
        readingProgress: 5,
        lastReadLocation: '1',
      })})`);
    }

    const runs = [];
    for (const book of BOOKS) {
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-today-focus]')`, 'today');
      await evaluate(`
        window.__key652Errors = [];
        window.addEventListener('error', (e) => window.__key652Errors.push('window.error: ' + (e.message || String(e.error))));
        window.addEventListener('unhandledrejection', (e) => window.__key652Errors.push('unhandledrejection: ' + String(e.reason?.stack || e.reason)));
      `);
      await until(`!!document.querySelector('[data-today-book-open="${book.id}"]')`, `open btn ${book.id}`);
      await evaluate(`document.querySelector('[data-today-book-open="${book.id}"]').click()`);
      await until('!!document.querySelector(".pdf-page-container canvas.pdf-canvas[data-pdf-painted-at]")', `first paint ${book.id}`);
      await pause(1200);

      // Focus viewer area
      await evaluate('document.activeElement?.blur?.()');

      // 1. Rapid PageDown & PageUp repeats in single-page mode (120 down at 8ms, 60 up at 8ms)
      for (let i = 0; i < 120; i++) {
        press('PageDown');
        await pause(8);
      }
      await pause(300);
      for (let i = 0; i < 60; i++) {
        press('PageUp');
        await pause(8);
      }
      await pause(500);
      const afterKeysPage = await evaluate('Number(document.querySelector(".pdf-page-container[data-page-number]")?.dataset.pageNumber || 0)');

      // 2. Switch to Continuous Scroll mode (via ⋯ -> View & layout -> Continuous Scroll)
      const scrolledLabel = lang === 'ar' ? 'تمرير مستمر' : 'Continuous Scroll';
      const viewMenuLabel = lang === 'ar' ? 'العرض والتكبير' : 'View & layout';
      const switchedToScrolled = await evaluate(`(async () => {
        const more = document.querySelector('[data-pdf-header-more]');
        if (!more) return false;
        more.click();
        await new Promise(r => setTimeout(r, 300));
        const viewItem = [...document.querySelectorAll('[role=menuitem], button')].find(
          el => (el.textContent || '').includes(${JSON.stringify(viewMenuLabel)})
        );
        if (viewItem) {
          viewItem.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
          viewItem.click();
          await new Promise(r => setTimeout(r, 300));
        }
        const scrollItem = [...document.querySelectorAll('[role=menuitem], button')].find(
          el => (el.textContent || '').trim() === ${JSON.stringify(scrolledLabel)}
        );
        if (!scrollItem) return false;
        scrollItem.click();
        return true;
      })()`);
      await pause(1200);

      // 2a. Rapid mouse wheel bursts in Continuous Scroll (300 down at 5ms, 150 up at 5ms)
      const box = await evaluate(`(() => {
        const r = document.querySelector('.pdf-native-viewer-container')?.getBoundingClientRect();
        return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : { x: 640, y: 480 };
      })()`);
      const wheelAt = (deltaY) => {
        win.webContents.sendInputEvent({
          type: 'mouseWheel',
          x: box.x,
          y: box.y,
          deltaX: 0,
          deltaY,
          canScroll: true,
        });
      };
      for (let i = 0; i < 300; i++) {
        wheelAt(-900);
        await pause(5);
      }
      await pause(300);
      for (let i = 0; i < 150; i++) {
        wheelAt(900);
        await pause(5);
      }
      await pause(500);

      // 2b. Rapid programmatic scrollTop jumps across the full document
      const jumpResult = await evaluate(`(async () => {
        const scroller = document.querySelector('.pdf-native-viewer-container');
        if (!scroller) return { found: false, maxScroll: 0 };
        const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const fractions = [0.25, 0.75, 0.1, 0.9, 0.5, 0.95, 0.05, 0.6, 0.3, 0.85, 0.15, 0.4];
        for (const f of fractions) {
          scroller.scrollTop = Math.round(max * f);
          await new Promise(r => setTimeout(r, 20));
        }
        return { found: true, maxScroll: max, finalScrollTop: scroller.scrollTop };
      })()`);
      await pause(1000);

      // 3. Turn modesty filter ON via ⋯ menu (also live-verifies KEY-685 notice!) and fast-scroll again
      let modestyNoticeSeen = false;
      const toggledModesty = await evaluate(`(async () => {
        const more = document.querySelector('[data-pdf-header-more]');
        if (!more) return false;
        more.click();
        await new Promise(r => setTimeout(r, 300));
        const item = document.querySelector('[data-menu-item-id="menu-book-modesty"]') ||
          [...document.querySelectorAll('[role=menuitem], button')].find(el =>
            /Blur pictures of people|إخفاء صور الأشخاص/u.test(el.textContent || '')
          );
        if (!item) return false;
        item.click();
        return true;
      })()`);
      if (toggledModesty) {
        await pause(400);
        modestyNoticeSeen = await evaluate('!!document.querySelector("[data-pdf-modesty-notice]")');
        await evaluate('document.querySelector("[data-pdf-modesty-notice-dismiss]")?.click()');
        await pause(300);
        for (let i = 0; i < 150; i++) {
          wheelAt(-900);
          await pause(6);
        }
        await pause(600);
      }

      // 4. Close reader mid-scroll to test unmount cancellation
      wheelAt(-900);
      await pause(10);
      await evaluate(`(() => {
        const backBtn = document.querySelector('button[aria-label*="Library"], button[aria-label*="المكتبة"]');
        if (backBtn) backBtn.click();
      })()`);
      await pause(1000);

      const windowErrors = await evaluate('window.__key652Errors || []').catch(() => []);
      for (const err of windowErrors) pageErrors.push(`${book.id}: ${err}`);

      runs.push({
        bookId: book.id,
        afterKeysPage,
        switchedToScrolled,
        jumpResult,
        toggledModesty,
        modestyNoticeSeen,
      });
    }

    fs.writeFileSync(
      path.join(evidence, `result-${lang}.json`),
      JSON.stringify({ lang, runs, consoleErrors, consoleWarnings, pageErrors }, null, 2),
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
