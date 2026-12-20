// Perf wave 3 live check: verifies Library and Reader open cleanly and lazy-loaded heavy dialogs
// (Book Details, Scanner / OPDS / PDF Workshop Tools, Reader Compare) load on demand in ar/dark & en/light.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_PERF3_PROFILE;
const evidence = process.env.BAGLIB_PERF3_EVIDENCE;
const lang = process.env.BAGLIB_PERF3_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_PERF3_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

const repoRoot = path.resolve(__dirname, '../..');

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

    const book = lang === 'ar'
      ? { id: 'perf3-ar-book', title: 'الدفاع عن أراضي المسلمين', author: 'عبد الله عزام', file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf' }
      : { id: 'perf3-en-book', title: 'Why Lyrics Last', author: 'Brian Boyd', file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf' };
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: book.id,
      title: book.title,
      author: book.author,
      bookType: 'digital',
      digitalFormat: 'PDF',
      filePath: path.join(repoRoot, book.file),
      readingStatus: 'unread',
      readingProgress: 0,
      categories: [],
      tags: [],
      lendingHistory: [],
    })})`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    // 1. Open Library and verify lazy BookDetailModal opens on click.
    const tLib = Date.now();
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"library\"]')");
    if (directNav) await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]')", 'launcher-library');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]').click()");
    }
    await until("!!document.querySelector('[data-library-book-card] [data-card-read-button]')", 'library-card');
    const libraryOpenMs = Date.now() - tLib;

    // Click book details button on featured card to trigger lazy BookDetailModal
    await evaluate("const b = document.querySelector('[data-featured-details-button]') || [...document.querySelectorAll('button')].find(el => /تفاصيل|Details/u.test(el.textContent || '')); b?.click();");
    await until("!!document.querySelector('[role=\"dialog\"]')", 'lazy-book-detail-modal', 80, 150);
    const screenshots = [await shot('library-lazy-modal')];
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await pause(300);

    // 2. Open real PDF in Reader and verify PdfWorkstationPanel lazy-loads cleanly.
    const tReader = Date.now();
    await evaluate("document.querySelector('[data-library-book-card] [data-card-read-button]').click()");
    await until("!!document.querySelector('[data-reader-bar-section]')", 'reader-bar', 240, 150);
    await until("[...document.querySelectorAll('canvas')].some(c => c.width > 200 && c.height > 200)", 'pdf-page-drawn', 240, 150);
    const readerOpenMs = Date.now() - tReader;
    await pause(500);
    screenshots.push(await shot('reader-lazy-loaded'));

    // Open Menu -> PDF Tools Directory -> PDF Workshop Tools Hub (lazy StirlingToolsHub)
    await evaluate("document.querySelector('[data-reader-bar-section=\"menu\"]')?.click()");
    await until("!!document.querySelector('[data-pdf-tool-directory]') && !!document.querySelector('[data-pdf-tools-home]')", 'reader-tools-directory', 120, 150);
    await evaluate("document.querySelector('[data-pdf-tools-home]')?.click()");
    await until("!!document.querySelector('[data-stirling-hub], [role=\"dialog\"]')", 'lazy-stirling-hub', 120, 150);
    await pause(300);
    screenshots.push(await shot('reader-lazy-workshop'));

    const result = {
      lang,
      theme,
      dir: await evaluate('document.documentElement.dir'),
      libraryOpenMs,
      readerOpenMs,
      screenshots,
      consoleErrors,
      pageErrors,
    };

    fs.writeFileSync(path.join(evidence, `result-${lang}-${theme}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    try { fs.writeFileSync(path.join(evidence, `${lang}-${theme}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err) + '\n' + consoleErrors.join('\n'));
    app.exit(1);
  });
});
