// Live harness for KEY-582 (driven by run.mjs).
const { app } = require('electron');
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

let searchWin = null;
let started = false;

app.on('browser-window-created', (_, win) => {
  if (!started) {
    started = true;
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

async function openTopBarSearch(win) {
  await evalIn(win, `(() => {
    const btns = [...document.querySelectorAll('header button')];
    const searchBtn = btns.find(b => b.querySelector('svg') && b.className.includes('text-start'));
    if (!searchBtn) throw new Error('top bar search button not found');
    searchBtn.click();
  })()`);
  await until(win, "!!document.querySelector('[data-global-search-modal] [data-global-search-input]')", 'search modal open');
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

  await until(win, '!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'app boot', 360);
  await evalIn(win, "window.electronAPI.settings.set('onboarding.v1', { seen: true })");
  await evalIn(win, `localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);

  // Seed all 4 real PDFs (read-only)
  const files = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8'));
  for (const file of files) {
    await evalIn(
      win,
      `window.electronAPI.addBook(${JSON.stringify({
        id: file.id,
        title: file.title,
        author: file.author,
        language: file.lang === 'ar' ? 'العربية' : 'English',
        workType: 'book',
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: file.filename,
      })})`
    );
  }

  // 1. Before indexing: all 4 real PDFs start as not_indexed
  const beforeSummary = await evalIn(win, 'window.electronAPI.searchIndex.unsearchedSummary()');
  check(
    'initial 4 real PDFs report not_indexed',
    beforeSummary?.unsearchedCount === 4 && beforeSummary?.counts?.not_indexed === 4,
    beforeSummary
  );

  // 2. Run existing background index-all path (KEY-504 BookIndexer -> KEY-582 classifier)
  await evalIn(win, 'window.electronAPI.searchIndex.setAll(true)');
  for (let i = 0; i < 600; i++) {
    const st = await evalIn(win, 'window.electronAPI.searchIndex.status()');
    if (st && !st.running && st.waiting === 0) break;
    await pause(250);
  }

  // Verify exact per-book classification & FTS indexing state for all 4 real files
  const results = [];
  for (const file of files) {
    const rec = await evalIn(win, `window.electronAPI.searchIndex.getBookTextStatus(${JSON.stringify(file.id)})`);
    const indexed = await evalIn(win, `window.electronAPI.isBookIndexed(${JSON.stringify(file.id)})`);
    results.push({ id: file.id, expected: file.expectedStatus, actual: rec?.status, pagesWithText: rec?.pagesWithText, pageCount: rec?.pageCount, indexed });
  }
  const allStatusesMatch = results.every(r => r.actual === r.expected);
  check('all 4 real PDFs classified accurately', allStatusesMatch, results);

  const corruptNotInFts = results.find(r => r.id === 'ts582-ar-corrupt')?.indexed === false;
  const scanNotInFts = results.find(r => r.id === 'ts582-ar-scan')?.indexed === false;
  const bothGoodInFts =
    results.find(r => r.id === 'ts582-en-good')?.indexed === true &&
    results.find(r => r.id === 'ts582-ar-good')?.indexed === true;
  check('searchable books indexed in FTS; corrupt_text & needs_ocr excluded from FTS', corruptNotInFts && scanNotInFts && bothGoodInFts, results);

  const afterSummary = await evalIn(win, 'window.electronAPI.searchIndex.unsearchedSummary()');
  check(
    'unsearched summary reports exactly 2 unsearched books (needs_ocr + corrupt_text)',
    afterSummary?.unsearchedCount === 2 &&
      afterSummary?.counts?.searchable === 2 &&
      afterSummary?.counts?.needs_ocr === 1 &&
      afterSummary?.counts?.corrupt_text === 1,
    afterSummary
  );

  // 3. Reload in target UI language (AR RTL or EN LTR)
  await win.loadURL('http://localhost:3000');
  await until(
    win,
    `document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('header')`,
    'reloaded target language'
  );
  await pause(400);

  // 4. Open top-bar search modal: notice is NOT shown while query is empty
  await openTopBarSearch(win);
  const noticeWhileEmpty = await evalIn(win, "!!document.querySelector('[data-global-search-modal] [data-unsearched-books-notice]')");
  check('footer notice hidden when query is empty', !noticeWhileEmpty);

  // 5. Type a query -> footer notice appears inside [data-global-search-footer-slot] with count = 2
  const query = lang === 'ar' ? 'الفتوى' : 'Shakespeare';
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', query);
  await until(
    win,
    "!!document.querySelector('[data-global-search-modal] [data-global-search-footer-slot] [data-unsearched-books-notice]')",
    'footer notice visible in modal'
  );
  await pause(400);

  const noticeText = await evalIn(
    win,
    "document.querySelector('[data-global-search-modal] [data-unsearched-books-message]')?.textContent?.trim() || ''"
  );
  const noticeCountAttr = await evalIn(
    win,
    "document.querySelector('[data-global-search-modal] [data-unsearched-books-notice]')?.getAttribute('data-unsearched-count')"
  );
  check(
    'footer notice shows count 2 with localized Arabic/English plural text',
    noticeCountAttr === '2' && (lang === 'ar' ? noticeText.includes('كتابين') : noticeText.includes('2 books')),
    { noticeCountAttr, noticeText }
  );

  // 6. Click "Show them" -> inspect expanded list
  await evalIn(win, "document.querySelector('[data-global-search-modal] [data-unsearched-books-toggle]')?.click()");
  await until(win, "!!document.querySelector('[data-global-search-modal] [data-unsearched-books-list]')", 'unsearched list expanded');
  await pause(250);

  const modalRows = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-unsearched-book-row]')].map(row => ({
      workId: row.getAttribute('data-unsearched-book-row'),
      status: row.getAttribute('data-text-status'),
      title: row.querySelector('[data-unsearched-book-title]')?.textContent?.trim() || '',
      statusText: row.querySelector('[data-unsearched-book-status]')?.textContent?.trim() || '',
      hasOcrBtn: !!row.querySelector('[data-unsearched-action="ocr"]'),
      hasCorruptNote: !!row.querySelector('[data-unsearched-corrupt-note]'),
    }))`
  );
  const scanRow = modalRows.find(r => r.workId === 'ts582-ar-scan');
  const corruptRow = modalRows.find(r => r.workId === 'ts582-ar-corrupt');
  const searchableAbsent = !modalRows.some(r => r.workId === 'ts582-en-good' || r.workId === 'ts582-ar-good');
  check(
    'expanded list shows needs_ocr + corrupt_text (with explanation & Run OCR) and omits searchable books',
    modalRows.length === 2 &&
      Boolean(scanRow?.status === 'needs_ocr' && scanRow.hasOcrBtn) &&
      Boolean(corruptRow?.status === 'corrupt_text' && corruptRow.hasOcrBtn && corruptRow.hasCorruptNote) &&
      searchableAbsent,
    modalRows
  );

  await capture(win, `wide-list-${lang}`);

  // Close modal
  await evalIn(win, "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await pause(250);

  // 7. Standalone search window (?widget=search) at 360px wide
  await evalIn(win, 'window.electronAPI.searchWindow.toggle({ focusOnly: true })');
  for (let i = 0; i < 60 && (!searchWin || searchWin.isDestroyed()); i++) await pause(100);
  check('standalone search window opened', Boolean(searchWin && !searchWin.isDestroyed()));

  if (searchWin && !searchWin.isDestroyed()) {
    await until(searchWin, "!!document.querySelector('[data-search-mini-window] [data-global-search-input]')", 'search window ready', 200);
    searchWin.setContentSize(360, 640);
    await pause(300);

    await setInputValue(searchWin, '[data-global-search-input]', query);
    await until(
      searchWin,
      "!!document.querySelector('[data-global-search-footer-slot] [data-unsearched-books-notice]')",
      'footer notice in 360px window'
    );
    await evalIn(searchWin, "document.querySelector('[data-unsearched-books-toggle]')?.click()");
    await until(searchWin, "!!document.querySelector('[data-unsearched-books-list]')", 'list expanded in 360px window');
    await pause(300);

    const overflow = await evalIn(
      searchWin,
      `({
        docScroll: document.documentElement.scrollWidth,
        docClient: document.documentElement.clientWidth,
        rows: document.querySelectorAll('[data-unsearched-book-row]').length,
        dir: document.documentElement.dir,
      })`
    );
    check(
      '360px standalone window shows 2 unsearched books with 0px horizontal overflow and right dir',
      overflow.rows === 2 && overflow.docScroll <= overflow.docClient + 1 && overflow.dir === (lang === 'ar' ? 'rtl' : 'ltr'),
      overflow
    );

    await capture(searchWin, `window-360-${lang}`);
    try {
      searchWin.close();
    } catch {}
    await pause(200);
  }

  check('zero renderer console errors', errors.length === 0, errors);

  const passed = checks.filter(Boolean).length;
  console.log('SUMMARY', lang, `${passed}/${checks.length}`);
  app.exit(passed === checks.length ? 0 : 1);
}

require(path.resolve(__dirname, '../../dist/main/index.js'));
