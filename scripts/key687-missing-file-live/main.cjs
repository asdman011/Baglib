// KEY-687 live verification: missing PDF & EPUB calm screen, Remove confirmation,
// and Locate file -> relinkFile -> reopen at saved page, in Arabic (RTL) and English (LTR).
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_LIVE_PROFILE;
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG === 'en' ? 'en' : 'ar';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

let nextPickedFile = null;
dialog.showOpenDialog = async () => {
  if (!nextPickedFile) return { canceled: true, filePaths: [] };
  const chosen = nextPickedFile;
  nextPickedFile = null;
  return { canceled: false, filePaths: [chosen] };
};

require('../../dist/main/index.js');

const REAL_PDF =
  lang === 'ar'
    ? 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf'
    : 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf';

const REAL_EPUB =
  'tests/real-files/epub/en/Why Would Feminists Trust the Police -- Leah Cowan -- Verso 2024 -- Anna’s Archive.epub';

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleMessages = [];
  const consoleErrors = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    const text = String(message).slice(0, 600);
    const entry = { level, message: text, line, sourceId };
    consoleMessages.push(entry);
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(text)) {
      consoleErrors.push(entry);
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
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

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.fileExists', 'api');
    await evaluate(`
      window.__key687Errors = [];
      window.addEventListener('error', (e) => window.__key687Errors.push('error: ' + (e.message || e.error)));
      window.addEventListener('unhandledrejection', (e) => window.__key687Errors.push('rejection: ' + String(e.reason)));
    `);
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);

    // Prepare copies inside the throwaway profile under .baglib-data/
    const copiesDir = path.join(profile, 'book-copies');
    fs.mkdirSync(copiesDir, { recursive: true });
    const pdfCopyA = path.join(copiesDir, lang === 'ar' ? 'arabic-book-copy-a.pdf' : 'english-book-copy-a.pdf');
    const pdfCopyB = path.join(copiesDir, lang === 'ar' ? 'arabic-book-copy-b.pdf' : 'english-book-copy-b.pdf');
    const epubCopyA = path.join(copiesDir, 'sample-epub-copy-a.epub');
    const epubCopyB = path.join(copiesDir, 'sample-epub-copy-b.epub');

    fs.copyFileSync(path.resolve(REAL_PDF), pdfCopyA);
    fs.copyFileSync(path.resolve(REAL_PDF), pdfCopyB);
    fs.copyFileSync(path.resolve(REAL_EPUB), epubCopyA);
    fs.copyFileSync(path.resolve(REAL_EPUB), epubCopyB);

    const pdfBookId = `key687-pdf-${lang}`;
    const pdfTitle = lang === 'ar' ? 'مآلات الخطاب المدني' : 'Why lyrics last';
    const epubBookId = `key687-epub-${lang}`;
    const epubTitle = 'Why Would Feminists Trust the Police';

    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: pdfBookId,
      title: pdfTitle,
      author: lang === 'ar' ? 'إبراهيم السكران' : 'Brian Boyd',
      language: lang,
      bookType: 'digital',
      digitalFormat: 'PDF',
      filePath: pdfCopyA,
      readingStatus: 'reading',
      readingProgress: 10,
      lastReadLocation: '7',
    })})`);
    await evaluate(`window.electronAPI.reader.updateLastLocation(${JSON.stringify(pdfBookId)}, '7')`);

    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: epubBookId,
      title: epubTitle,
      author: 'Leah Cowan',
      language: 'en',
      bookType: 'digital',
      digitalFormat: 'EPUB',
      filePath: epubCopyA,
      readingStatus: 'reading',
      readingProgress: 5,
      lastReadLocation: '2',
    })})`);
    await evaluate(`window.electronAPI.reader.updateLastLocation(${JSON.stringify(epubBookId)}, '2')`);

    // Delete copy A of both books so their files are missing
    fs.unlinkSync(pdfCopyA);
    fs.unlinkSync(epubCopyA);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until(`!!document.querySelector('[data-today-book-open="${pdfBookId}"]')`, 'today-pdf-book');
    await pause(600);

    // Open the missing PDF book from Today
    await evaluate(`document.querySelector('[data-today-book-open="${pdfBookId}"]')?.click()`);

    await until("!!document.querySelector('[data-book-file-missing]')", 'pdf-missing-screen');
    // Wait 2.4s to ensure the 2s location-save debounce does not clobber saved page 7
    await pause(2400);

    const pdfMissingState = await evaluate(`(() => {
      const screen = document.querySelector('[data-book-file-missing]');
      const title = document.querySelector('[data-missing-file-title]')?.textContent?.trim() || '';
      const msg = document.querySelector('[data-missing-file-message]')?.textContent?.trim() || '';
      const dir = screen?.getAttribute('dir') || '';
      const hasLocate = !!document.querySelector('[data-missing-file-locate]');
      const hasRemove = !!document.querySelector('[data-missing-file-remove]');
      const hasBack = !!document.querySelector('[data-missing-file-back]');
      const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      return { title, msg, dir, hasLocate, hasRemove, hasBack, overflow };
    })()`);
    await shot('01-pdf-missing');

    // Click Remove from library -> verify confirm step appears, then cancel
    await evaluate("document.querySelector('[data-missing-file-remove]')?.click()");
    await until("!!document.querySelector('[data-missing-file-remove-confirm-box]')", 'remove-confirm-box');
    const confirmState = await evaluate(`(() => {
      const box = document.querySelector('[data-missing-file-remove-confirm-box]');
      return { text: box?.textContent?.trim() || '', hasCancel: !!document.querySelector('[data-missing-file-remove-cancel]'), hasConfirm: !!document.querySelector('[data-missing-file-remove-confirm]') };
    })()`);
    await shot('02-remove-confirm');
    await evaluate("document.querySelector('[data-missing-file-remove-cancel]')?.click()");
    await until("!document.querySelector('[data-missing-file-remove-confirm-box]')", 'remove-confirm-closed');

    // Use Locate file pointing at pdfCopyB -> book should reopen at saved page 7
    nextPickedFile = pdfCopyB;
    await evaluate("document.querySelector('[data-missing-file-locate]')?.click()");
    await until("!document.querySelector('[data-book-file-missing]') && !!document.querySelector('canvas')", 'pdf-reopened-after-locate');
    await pause(1200);
    const pdfReopenedState = await evaluate(`(() => {
      const pageInput = document.querySelector('input[aria-label*="page" i], input[aria-label*="صفحة"]');
      const hasCanvas = !!document.querySelector('canvas');
      const hasMissing = !!document.querySelector('[data-book-file-missing]');
      const raw = pageInput ? String(pageInput.value) : null;
      const normalized = raw ? raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) : null;
      return { hasCanvas, hasMissing, pageValue: raw, normalizedPage: normalized };
    })()`);
    await shot('03-pdf-relinked-reopened');

    // Now test EPUB missing-file screen + Locate file -> reopen
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang-epub');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-epub');
    await until(`!!document.querySelector('[data-today-book-open="${epubBookId}"]')`, 'today-epub-book');
    await pause(400);

    await evaluate(`document.querySelector('[data-today-book-open="${epubBookId}"]')?.click()`);

    await until("!!document.querySelector('[data-book-file-missing]')", 'epub-missing-screen');
    await pause(400);
    const epubMissingState = await evaluate(`(() => {
      const title = document.querySelector('[data-missing-file-title]')?.textContent?.trim() || '';
      const dir = document.querySelector('[data-book-file-missing]')?.getAttribute('dir') || '';
      return { title, dir };
    })()`);
    await shot('04-epub-missing');

    nextPickedFile = epubCopyB;
    await evaluate("document.querySelector('[data-missing-file-locate]')?.click()");
    await until("!document.querySelector('[data-book-file-missing]') && !!document.querySelector('[data-reader-text]')", 'epub-reopened-after-locate');
    await pause(800);
    const epubReopenedState = await evaluate(`(() => {
      const text = document.querySelector('[data-reader-text]')?.textContent?.trim() || '';
      return { hasReaderText: text.length > 20, snippet: text.slice(0, 80) };
    })()`);
    await shot('05-epub-relinked-reopened');

    const rendererErrors = await evaluate('window.__key687Errors || []');
    const missingPdfWarnings = consoleMessages.filter((m) => /Missing PDF|PDF parsing notice/u.test(m.message));

    fs.writeFileSync(
      path.join(evidence, `result-${lang}.json`),
      JSON.stringify(
        {
          lang,
          pdfMissingState,
          confirmState,
          pdfReopenedState,
          epubMissingState,
          epubReopenedState,
          missingPdfWarnings,
          consoleErrors,
          rendererErrors,
          pageErrors,
        },
        null,
        2,
      ),
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
