// KEY-750 live check: Open… in the reader Menu opens two real picked files at once (the system file window is
// answered by the harness), each in its own tab; the cover follows in the background; Ctrl+O adds no duplicates.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K750_PROFILE;
const evidence = process.env.BAGLIB_K750_EVIDENCE;
const lang = process.env.BAGLIB_K750_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K750_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

const repoRootForDialog = path.resolve(__dirname, '../..');
const picked = [
  path.join(repoRootForDialog, 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf'),
  path.join(repoRootForDialog, 'tests/real-files/epub/en/Why Would Feminists Trust the Police -- Leah Cowan -- Verso 2024 -- Anna’s Archive.epub'),
];
// The system file window cannot be clicked off-screen: the harness answers it with the two real files.
require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: picked });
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
      ? { id: 'k749-ar-book', title: 'الدفاع عن أراضي المسلمين', author: 'عبد الله عزام', file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf' }
      : { id: 'k749-en-book', title: 'Why Lyrics Last', author: 'Brian Boyd', file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf' };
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
    const r = { dir: await evaluate('document.documentElement.dir') };
    const tabCount = () => evaluate("document.querySelectorAll('[role=tablist] [role=tab]').length");
    const tabsBefore = await tabCount();
    const booksBefore = (await evaluate('window.electronAPI.getAllBooks()')).length;
    await evaluate("document.querySelector('[data-reader-bar-section=\"menu\"]').click()");
    await until("!!document.querySelector('[data-reader-open-files]')", 'open-item');
    r.openItem = await evaluate("document.querySelector('[data-reader-open-files] span').textContent.trim()");
    screenshots.push(await shot('menu-open-item'));
    const t0 = Date.now();
    await evaluate("document.querySelector('[data-reader-open-files]').click()");
    await until(`document.querySelectorAll('[role=tablist] [role=tab]').length >= ${tabsBefore + 2}`, 'two-new-tabs', 100, 50);
    await until("[...document.querySelectorAll('canvas')].some(c => c.width > 200 && c.height > 200) && !!document.querySelector('[data-reader-bar-section]')", 'first-picked-shown', 200, 50);
    r.openMs = Date.now() - t0;
    r.tabs = await tabCount();
    r.firstPickedTitle = 'مآلات الخطاب المدني _إبراهيم السكران';
    r.activeTitle = await evaluate("(document.querySelector('[role=tablist] [role=tab][aria-selected=true]')?.textContent || '').trim()");
    screenshots.push(await shot('opened'));
    const books = () => evaluate('window.electronAPI.getAllBooks()');
    r.booksAfter = (await books()).length;
    r.booksAdded = r.booksAfter - booksBefore;
    // The cover is read after the book opened.
    let cover = false;
    for (let i = 0; i < 60 && !cover; i += 1) { const all = await books(); cover = !!all.find(b => (b.filePath || '').includes('مآلات'))?.coverImage; if (!cover) await pause(500); }
    r.coverLater = cover;
    // KEY-752: the tab's title follows the real title read in the background.
    let liveTitle = '';
    for (let i = 0; i < 20 && liveTitle !== 'مآلات الخطاب المدني'; i += 1) { liveTitle = await evaluate("(document.querySelector('[role=tablist] [role=tab][aria-selected=true]')?.textContent || '').trim()"); if (liveTitle !== 'مآلات الخطاب المدني') await pause(300); }
    r.tabTitleUpdated = liveTitle === 'مآلات الخطاب المدني';
    r.tabTitleNow = liveTitle;
    r.foundDetails = (await books()).map(b => ({ title: b.title, author: b.author, cover: !!b.coverImage, format: b.digitalFormat }));
    // Ctrl+O again with the same two files: they are already open, so nothing new appears.
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', ctrlKey: true, bubbles: true }))");
    await pause(1500);
    r.ctrlONoDuplicates = (await tabCount()) === r.tabs && (await books()).length === r.booksAfter;
    await evaluate("document.querySelector('[data-nav-item=\"library\"]')?.click()");
    await pause(800);
    screenshots.push(await shot('library-after'));

    fs.writeFileSync(path.join(evidence, `result-${lang}-${theme}.json`), JSON.stringify({ ...r, screenshots, consoleErrors, pageErrors }, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    try { fs.writeFileSync(path.join(evidence, `${lang}-${theme}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err) + '\n' + consoleErrors.join('\n'));
    app.exit(1);
  });
});
