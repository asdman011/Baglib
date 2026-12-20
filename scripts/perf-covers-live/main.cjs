// Perf wave 1 live check: measure full library reloads (library:get-all-books) while background
// first-page covers are generated for 4 real PDFs (2 Arabic + 2 English) in ar/dark and en/light.
const { app, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_PERF1_PROFILE;
const evidence = process.env.BAGLIB_PERF1_EVIDENCE;
const lang = process.env.BAGLIB_PERF1_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_PERF1_THEME === 'light' ? 'light' : 'dark';
const phase = process.env.BAGLIB_PERF1_PHASE || 'after';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

// Instrument ipcMain.handle before main registers handlers so we count every real IPC call.
const ipcCounts = { getAllBooks: 0, getAllBooksDuringBackfill: 0, extractPdfCover: 0, updateBook: 0 };
let countingStarted = false;
let backfillStarted = false;
const origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => {
  if (channel === 'library:get-all-books') {
    return origHandle(channel, async (...args) => {
      if (countingStarted) {
        ipcCounts.getAllBooks += 1;
        if (backfillStarted) ipcCounts.getAllBooksDuringBackfill += 1;
      }
      return listener(...args);
    });
  }
  if (channel === 'library:extract-pdf-cover') {
    return origHandle(channel, async (...args) => {
      if (countingStarted) {
        backfillStarted = true;
        ipcCounts.extractPdfCover += 1;
      }
      return listener(...args);
    });
  }
  if (channel === 'library:update-book') {
    return origHandle(channel, async (...args) => {
      if (countingStarted) ipcCounts.updateBook += 1;
      return listener(...args);
    });
  }
  return origHandle(channel, listener);
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

const repoRoot = path.resolve(__dirname, '../..');
const realPdfs = [
  {
    id: 'perf1-ar-1',
    title: 'الدفاع عن أراضي المسلمين',
    author: 'عبد الله عزام',
    file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf',
  },
  {
    id: 'perf1-ar-2',
    title: 'مآلات الخطاب المدني',
    author: 'إبراهيم السكران',
    file: 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
  },
  {
    id: 'perf1-en-1',
    title: 'New Scientist International Edition',
    author: 'New Scientist',
    file: 'tests/real-files/pdf/en/text-layer/New Scientist International Edition - 19_November_2016.pdf',
  },
  {
    id: 'perf1-en-2',
    title: 'Why Lyrics Last',
    author: 'Brian Boyd',
    file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
  },
];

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

  const until = async (code, label, tries = 180, every = 200) => {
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
    const out = path.join(evidence, `${phase}-${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.addBook', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

    // Seed 4 real PDFs (with a placeholder cover first so addBook doesn't spend time extracting synchronously),
    // then clear coverImage directly in SQLite so MediaCoverBackfill generates all 4 in the background on load.
    for (const item of realPdfs) {
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({
        id: item.id,
        title: item.title,
        author: item.author,
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: path.join(repoRoot, item.file),
        coverImage: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
        readingStatus: 'unread',
        readingProgress: 0,
        categories: [],
        tags: [],
        lendingHistory: [],
      })})`);
    }

    // Clear coverImage in the throwaway SQLite DB so all 4 books are genuine missing-cover backfill candidates.
    const Database = require('better-sqlite3');
    const dbPath = path.join(profile, 'data', 'baglib.db');
    const db = new Database(dbPath);
    const rows = db.prepare('SELECT id, metadata_json FROM work WHERE id LIKE ?').all('perf1-%');
    const upd = db.prepare('UPDATE work SET metadata_json = ? WHERE id = ?');
    for (const row of rows) {
      const meta = JSON.parse(row.metadata_json || '{}');
      delete meta.coverImage;
      upd.run(JSON.stringify(meta), row.id);
    }
    db.close();

    // Start counting IPC calls right before reloading the renderer window.
    ipcCounts.getAllBooks = 0;
    ipcCounts.getAllBooksDuringBackfill = 0;
    ipcCounts.extractPdfCover = 0;
    ipcCounts.updateBook = 0;
    backfillStarted = false;
    countingStarted = true;
    const t0 = Date.now();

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

    await until("document.querySelectorAll('[data-library-book-card]').length >= 4", 'four-library-cards', 150, 200);

    // Wait until all 4 real PDF cards have their background-generated cover rendered.
    await until(
      `(() => {
        const cards = [...document.querySelectorAll('[data-library-book-card]')];
        const loaded = cards.filter(c => {
          const img = c.querySelector('[data-book-cover] img');
          return img && img.complete && img.naturalWidth > 20;
        });
        return loaded.length >= 4;
      })()`,
      'four-covers-rendered',
      240,
      250
    );
    const backfillMs = Date.now() - t0;
    await pause(1200);

    const renderedCovers = await evaluate(
      `[...document.querySelectorAll('[data-library-book-card]')].filter(c => {
        const img = c.querySelector('[data-book-cover] img');
        return img && img.complete && img.naturalWidth > 20;
      }).length`
    );
    const dir = await evaluate('document.documentElement.dir');
    const screenshots = [await shot('library-covers')];

    // Verify covers were actually persisted to SQLite too (count without incrementing renderer calls).
    countingStarted = false;
    const dbCheck = new Database(dbPath, { readonly: true });
    const persistedCovers = dbCheck
      .prepare('SELECT metadata_json FROM work WHERE id LIKE ?')
      .all('perf1-%')
      .filter((row) => Boolean(JSON.parse(row.metadata_json || '{}').coverImage)).length;
    dbCheck.close();

    const result = {
      phase,
      lang,
      theme,
      dir,
      booksSeeded: realPdfs.length,
      renderedCovers,
      persistedCovers,
      extractPdfCoverCalls: ipcCounts.extractPdfCover,
      updateBookCalls: ipcCounts.updateBook,
      totalGetAllBooksCalls: ipcCounts.getAllBooks,
      getAllBooksDuringBackfill: ipcCounts.getAllBooksDuringBackfill,
      backfillMs,
      screenshots,
      consoleErrors,
      pageErrors,
    };

    fs.writeFileSync(path.join(evidence, `result-${phase}-${lang}-${theme}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    try { fs.writeFileSync(path.join(evidence, `${phase}-${lang}-${theme}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${phase}-${lang}-${theme}.txt`), String(err?.stack || err) + '\n' + consoleErrors.join('\n'));
    app.exit(1);
  });
});
