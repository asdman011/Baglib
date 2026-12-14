// KEY-684 live repro & verification: open real Arabic & English PDFs from Today's Resume,
// from Library, and at saved pages > 1; capture all console messages, page errors,
// render-process-gone, unresponsive, and verify the reader stays open.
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

const mainWarnings = [];
process.on('warning', (w) => {
  mainWarnings.push(`${w.name}: ${w.message}`);
});

require('../../dist/main/index.js');

const REAL = [
  {
    id: 'key684-ar-text',
    title: 'مآلات الخطاب المدني',
    author: 'إبراهيم السكران',
    language: 'en',
    file: 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
    lastReadLocation: '12',
    expectedPage: 12,
  },
  {
    id: 'key684-en-mag',
    title: 'New Scientist International Edition',
    author: 'New Scientist',
    language: 'en',
    file: 'tests/real-files/pdf/en/text-layer/New Scientist International Edition - 19_November_2016.pdf',
    lastReadLocation: JSON.stringify({ page: 7 }),
    expectedPage: 7,
  },
  {
    id: 'key684-ar-scan',
    title: 'تهافت الفلاسفة',
    author: 'الغزالي',
    language: 'ar',
    file: 'tests/real-files/pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf',
    lastReadLocation: '25',
    expectedPage: 25,
  },
];

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleMessages = [];
  const consoleErrors = [];
  const pageErrors = [];
  const events = [];

  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    const entry = { level, message: String(message).slice(0, 600), line, sourceId };
    consoleMessages.push(entry);
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
      consoleErrors.push(entry);
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });
  win.on('unresponsive', () => {
    events.push({ at: Date.now(), type: 'unresponsive' });
  });
  win.on('responsive', () => {
    events.push({ at: Date.now(), type: 'responsive' });
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 160)}`);
    });

  const until = async (code, label, tries = 200, every = 250) => {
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

  const inspectView = () =>
    evaluate(`(() => {
      const selectedTab = document.querySelector('[data-tab-id][aria-selected="true"]');
      const hasLibrary = !!document.querySelector('[data-library-view], [data-library-grid]');
      const hasDashboard = !!document.querySelector('[data-dashboard-view]');
      const hasPdfCanvas = !!document.querySelector('canvas');
      const hasReader = !!document.querySelector('[data-reader-root], [data-pdf-viewer], [data-reader-header], [data-zen-topbar]');
      const pageInput = document.querySelector('input[aria-label*="Page"], input[aria-label*="صفحة"]');
      const noBook = !!document.body.innerText.match(/No Book Selected|لم يتم اختيار كتاب/u);
      return {
        tabTitle: selectedTab?.textContent?.trim() || '',
        hasLibrary,
        hasDashboard,
        hasReader,
        hasPdfCanvas,
        noBook,
        pageInputValue: pageInput ? pageInput.value : null,
        url: location.href,
      };
    })()`);

  const reloadToToday = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("!!document.querySelector('[data-today-focus]')", 'today-focus');
    await pause(800);
  };

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI?.settings', 'api');
    await evaluate(`
      window.__key684Errors = [];
      window.addEventListener('error', (e) => window.__key684Errors.push('error: ' + (e.message || e.error)));
      window.addEventListener('unhandledrejection', (e) => window.__key684Errors.push('rejection: ' + String(e.reason)));
    `);
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);

    for (const book of REAL) {
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({
        id: book.id,
        title: book.title,
        author: book.author,
        language: book.language,
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: path.resolve(book.file),
        readingStatus: 'reading',
        readingProgress: 10,
        lastReadLocation: book.lastReadLocation,
      })})`);
      await evaluate(`window.electronAPI.reader.updateLastLocation(${JSON.stringify(book.id)}, ${JSON.stringify(book.lastReadLocation)})`);
    }

    await reloadToToday();
    await until("document.querySelectorAll('[data-today-book]').length >= 3", 'three books on Today');

    const checks = [];

    // 1. Open each book from Today's Resume button
    for (const book of REAL) {
      await reloadToToday();
      await until(`!!document.querySelector('[data-today-book-open="${book.id}"]')`, `today button ${book.id}`);
      const t0 = Date.now();
      await evaluate(`document.querySelector('[data-today-book-open="${book.id}"]').click()`);
      await pause(500);
      const after500 = await inspectView();
      await pause(2500);
      const after3000 = await inspectView();
      await pause(3000);
      const after6000 = await inspectView();
      await shot(`today-open-${book.id}`);
      checks.push({
        via: 'today',
        bookId: book.id,
        expectedPage: book.expectedPage,
        elapsedMs: Date.now() - t0,
        after500,
        after3000,
        after6000,
      });
    }

    // 2. Open from Library
    await reloadToToday();
    await evaluate("document.querySelector('[data-today-books] button')?.click()");
    await until("!!document.querySelector('[data-library-view], [data-book-card], [data-library-card]')", 'library view', 80, 250).catch(() => {});
    await pause(1200);
    const libClicked = await evaluate(`(() => {
      const headings = [...document.querySelectorAll('h2, h3, p, span, button')].filter(el => el.textContent && el.textContent.includes('New Scientist'));
      const target = headings[0]?.closest('[role="button"], article, [data-book-card], [data-library-card], div.group');
      if (!target) return false;
      const openBtn = target.querySelector('button') || target;
      openBtn.click();
      return true;
    })()`);
    await pause(3500);
    const libAfter = await inspectView();
    await shot('library-open');
    checks.push({ via: 'library', libClicked, libAfter });

    const windowErrors = await evaluate('window.__key684Errors || []').catch(() => []);
    for (const err of windowErrors) pageErrors.push(err);

    fs.writeFileSync(
      path.join(evidence, `result-${lang}.json`),
      JSON.stringify({ lang, checks, mainWarnings, events, consoleErrors, pageErrors, consoleMessageCount: consoleMessages.length }, null, 2),
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
