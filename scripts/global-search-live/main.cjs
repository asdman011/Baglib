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

  await until(win, '!!window.electronAPI?.addBook && !!document.querySelector("footer")', 'app boot', 360);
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

  // Index both real PDFs through BagLib's existing index-all path (KEY-504 BookIndexer)
  await evalIn(win, 'window.electronAPI.searchIndex.setAll(true)');
  for (let i = 0; i < 400; i++) {
    const st = await evalIn(win, 'window.electronAPI.searchIndex.status()');
    if (st && !st.running && st.waiting === 0) break;
    await pause(250);
  }
  const indexStatus = await evalIn(win, 'window.electronAPI.searchIndex.status()');
  const indexStates = await evalIn(win, "window.electronAPI.settings.get('search.bookIndex.v1')");
  const arIndexed = await evalIn(win, `window.electronAPI.isBookIndexed(${JSON.stringify(files[0].id)})`);
  const enIndexed = await evalIn(win, `window.electronAPI.isBookIndexed(${JSON.stringify(files[1].id)})`);
  check(
    'both real PDFs indexed via existing index-all path',
    Boolean(arIndexed && enIndexed && indexStatus?.searchable >= 2),
    { arIndexed, enIndexed, indexStatus, indexStates }
  );
  if (!arIndexed || !enIndexed) {
    throw new Error(`Real PDF indexing failed: ${JSON.stringify({ arIndexed, enIndexed, indexStatus, indexStates })}`);
  }

  // Pick a real Arabic word from the indexed Arabic PDF (الدفاع عن أراضي المسلمين)
  const arBookHits = await evalIn(
    win,
    `window.electronAPI.searchLibraryFullText('الفتوى', { scope: 'books', limit: 5 })`
  );
  const arWord = Array.isArray(arBookHits) && arBookHits.some(h => h.bookId === files[0].id) ? 'الفتوى' : 'المسلمين';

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
  await pause(300);

  // Verify RTL/LTR direction
  const rootDir = await evalIn(win, 'document.documentElement.dir');
  check('root direction matches language', rootDir === (lang === 'ar' ? 'rtl' : 'ltr'), { rootDir });

  // Open top-bar search modal
  await openTopBarSearch(win);

  // (a) Arabic query that hits Quran and Sunnah shows those groups WITH highlights in Quran & centred Sunnah snippets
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
  const quranMarks = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group="quran"] [data-global-search-snippet] mark')].map(m => m.textContent)`
  );
  const sunnahRows = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group="sunnah"] [data-global-search-result]')].map(r => ({
      title: r.querySelector('[data-global-search-title]')?.textContent || '',
      marks: [...r.querySelectorAll('[data-global-search-snippet] mark')].map(m => m.textContent)
    }))`
  );
  check(
    '(a1) Arabic query shows Quran and Sunnah groups',
    arGroups.includes('quran') && arGroups.includes('sunnah'),
    { arGroups }
  );
  check(
    '(a2) Quran Uthmani snippets highlight matched word',
    quranMarks.length > 0 && quranMarks.every(t => t && t.trim().length > 0),
    { quranMarks: quranMarks.slice(0, 4) }
  );
  check(
    '(a3) every visible Sunnah snippet is centred with a visible highlighted hit',
    sunnahRows.length > 0 && sunnahRows.every(r => r.marks.length > 0),
    { sunnahRows }
  );
  await capture(win, `wide-arabic-query-${lang}`);

  // (b) English query "Shakespeare": shows Library (highlighted title!) + Inside books (with page number!) and NO Quran/Sunnah
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'Shakespeare');
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="library"]') &&
     !!document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"]') &&
     !document.querySelector('[data-global-search-modal] [data-global-search-status]')`,
    'English Shakespeare query with Library and Inside books'
  );
  const enGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  const libTitleMarks = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group="library"] [data-global-search-title] mark')].map(m => m.textContent)`
  );
  const enInsideMeta = await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"] [data-global-search-meta]')?.textContent || ''`
  );
  check(
    '(b1) English query shows Library & Inside books and omits Quran/Sunnah headers completely',
    enGroups.includes('library') && enGroups.includes('insideBooks') && !enGroups.includes('quran') && !enGroups.includes('sunnah'),
    { enGroups }
  );
  check(
    '(b2) Library title highlights "Shakespeare"',
    libTitleMarks.some(m => m && m.toLowerCase() === 'shakespeare'),
    { libTitleMarks }
  );
  check(
    '(b3) English Inside books hit displays page number',
    /\d+/.test(enInsideMeta),
    { enInsideMeta }
  );
  await capture(win, `wide-english-query-${lang}`);

  // (b4) Arabic query inside the real Arabic PDF shows Inside books + Go to source opens the book at that page
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', arWord);
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"]') &&
     !document.querySelector('[data-global-search-modal] [data-global-search-status]')`,
    'Arabic Inside books query settled'
  );
  const arInsideInfo = await evalIn(
    win,
    `(() => {
      const row = document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"] [data-global-search-result]');
      if (!row) return null;
      const id = row.getAttribute('data-global-search-result') || '';
      const meta = row.querySelector('[data-global-search-meta]')?.textContent || '';
      const parts = id.split(':');
      const page = Number(parts[2] || 0);
      return { id, meta, page };
    })()`
  );
  check(
    '(b4) Arabic query inside real Arabic book shows Inside books with page number',
    Boolean(arInsideInfo && arInsideInfo.page > 0 && /\d+/.test(arInsideInfo.meta)),
    { arWord, arInsideInfo }
  );
  await capture(win, `wide-arabic-insidebooks-${lang}`);

  // Click Go to source on the Inside books result and verify reader opens at that exact page
  await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"] [data-result-action="go"]').click()`
  );
  await until(win, "!!document.querySelector('[data-reader-shared-header]')", 'book reader opened from Inside books hit');
  await until(
    win,
    `Number(document.querySelector('[data-reader-go-to]')?.getAttribute('aria-valuenow')) === ${arInsideInfo.page}`,
    `reader jumped to page ${arInsideInfo.page}`,
    160
  );
  const openedPage = await evalIn(
    win,
    "Number(document.querySelector('[data-reader-go-to]')?.getAttribute('aria-valuenow'))"
  );
  check(
    '(b5) Inside books Go to source opens the book at the exact page',
    openedPage === arInsideInfo.page,
    { expectedPage: arInsideInfo.page, openedPage }
  );

  // Reopen search modal to check (e) fast typing and (c) Settings Go to source
  await openTopBarSearch(win);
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
  await pause(300);
  const fastGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  check(
    '(e) fast typing leaves only the last query results',
    fastGroups[0] === 'settings' && !fastGroups.includes('quran') && !fastGroups.includes('library'),
    { fastGroups }
  );

  // (c) Settings word shows Settings group and Go to source opens that setting
  await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-source="settings"] [data-result-action="go"]').click()`
  );
  await until(
    win,
    "!!document.querySelector('[data-settings-directory]') && !!document.querySelector('[data-settings-theme-panel]')",
    'settings theme panel opened'
  );
  check('(c) Settings word shows Settings group and Go to source opens Theme setting', true);
  await capture(win, `wide-settings-opened-${lang}`);

  // Close theme modal & open a real note in Notes view so we can test "Insert into open note" from the separate window!
  await evalIn(win, `(() => {
    const closeBtn = document.querySelector('[role="dialog"] button[aria-label]');
    if (closeBtn) closeBtn.click();
  })()`);
  await pause(250);

  const noteId = 'live-note-581';
  await evalIn(
    win,
    `window.electronAPI.studyNotes.save(${JSON.stringify({
      id: noteId,
      title: 'Live Search Note',
      content: 'Initial note body.',
      aliases: [],
      tags: [],
    })})`
  );
  await evalIn(win, "window.dispatchEvent(new CustomEvent('baglib:notes-changed'))");
  await pause(250);

  // Open Notes workspace via AppLauncher; Notes auto-opens the newest note ("Live Search Note")
  await evalIn(win, `document.querySelector('[data-app-launcher]')?.click()`);
  await until(win, "!!document.querySelector('[data-nav-item=\"notes\"]')", 'notes nav item visible');
  await evalIn(win, `document.querySelector('[data-nav-item="notes"]').click()`);
  await until(
    win,
    `(async () => {
      const s = await window.electronAPI.searchWindow.getNoteState();
      return !!(s && s.open);
    })()`,
    'open note registered with searchWindow IPC'
  );

  // (d) Open separate always-on-top search window from top-bar button
  searchWin = null;
  await evalIn(win, `document.querySelector('[data-open-search-window]').click()`);
  for (let i = 0; i < 80 && !searchWin; i++) await pause(150);
  assert.ok(searchWin && !searchWin.isDestroyed(), 'Standalone search window failed to open');
  await until(searchWin, "!!document.querySelector('[data-search-mini-window] [data-global-search-input]')", 'search mini window loaded');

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

  // (d4-note) Exercise "Insert into open note" from the separate window and assert the text lands in the note!
  await evalIn(
    searchWin,
    `(() => {
      const menuBtn = document.querySelector('[data-search-mini-window] [data-global-search-source="quran"] [data-result-action="menu"]');
      if (!menuBtn) throw new Error('menu btn missing for insert-note');
      menuBtn.click();
    })()`
  );
  await until(searchWin, "!!document.querySelector('[data-result-menu-item=\"insert-note\"]')", 'insert-note menu item visible');
  await evalIn(searchWin, "document.querySelector('[data-result-menu-item=\"insert-note\"]').click()");
  await until(
    win,
    `(async () => {
      const notes = await window.electronAPI.studyNotes.list();
      const target = notes.find(n => n.id === ${JSON.stringify(noteId)});
      return !!(target && (target.content.includes('quran:hafs:') || target.content.includes('ٱلۡإِيمَٰنِ') || target.content.length > 40));
    })()`,
    'inserted text persisted in open note',
    120
  );
  const updatedNote = await evalIn(
    win,
    `(async () => {
      const notes = await window.electronAPI.studyNotes.list();
      return notes.find(n => n.id === ${JSON.stringify(noteId)}) || null;
    })()`
  );
  await pause(250);
  await capture(win, `note-inserted-${lang}`);
  check(
    '(d4) Insert into open note from separate window inserts text into open note',
    Boolean(updatedNote && updatedNote.content.includes('Initial note body.') && updatedNote.content.includes('quran:hafs:')),
    { contentPreview: updatedNote?.content?.slice(0, 140) }
  );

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
  check('(d5) Go to source from separate window navigates main window', true);

  // Close separate window cleanly
  await evalIn(searchWin, "document.querySelector('[data-search-window-close]').click()");
  await pause(300);
  check('(d6) separate window closes cleanly', !searchWin || searchWin.isDestroyed());

  check('zero renderer console errors', errors.length === 0, errors);

  const passed = checks.filter(Boolean).length;
  const allOk = checks.every(Boolean);
  console.log('RESULT', lang, allOk ? 'PASS' : 'FAIL', `${passed}/${checks.length}`);
  app.exit(allOk ? 0 : 1);
}

require('../../dist/main/index.js');
