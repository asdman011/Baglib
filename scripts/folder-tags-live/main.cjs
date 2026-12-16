// KEY-694 live Electron check: exercises folder import tagging end-to-end through the real Import Wizard
// in Arabic (RTL) and English (LTR) using copies of real files under .baglib-data/.
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const profileDir = path.resolve(process.env.BAGLIB_FT_PROFILE);
const evidenceDir = path.resolve(process.env.BAGLIB_FT_EVIDENCE);
const lang = process.env.BAGLIB_FT_LANG === 'en' ? 'en' : 'ar';
const importRoot = path.resolve(process.env.BAGLIB_FT_ROOT);
const arPdfCopy = path.resolve(process.env.BAGLIB_FT_AR_PDF);
const enEpubCopy = path.resolve(process.env.BAGLIB_FT_EN_EPUB);
const arVideoCopy = path.resolve(process.env.BAGLIB_FT_AR_VIDEO);

assert.ok(profileDir.startsWith(path.resolve('.baglib-data')), 'profile must stay under .baglib-data');
app.setPath('userData', profileDir);
app.setAppPath(path.resolve(__dirname, '../..'));

// Stub directory picker so clicking "Import folder" in the real UI selects our nested test folder.
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [importRoot] });

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const normPath = (p) => path.resolve(p).toLowerCase();

function queryDbTags(dbPath, workId) {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare(
        'SELECT t.name, t.origin FROM tag t JOIN work_tag wt ON wt.tag_id = t.id WHERE wt.work_id = ? ORDER BY t.name'
      )
      .all(workId);
  } finally {
    db.close();
  }
}

function queryDbCounts(dbPath) {
  const db = new Database(dbPath, { readonly: true });
  try {
    const tagCount = db.prepare('SELECT COUNT(*) AS c FROM tag').get().c;
    const workTagCount = db.prepare('SELECT COUNT(*) AS c FROM work_tag').get().c;
    const folderTags = db.prepare("SELECT name, origin FROM tag WHERE origin = 'folder' ORDER BY name").all();
    return { tagCount, workTagCount, folderTags };
  } finally {
    db.close();
  }
}

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3 && !/Download the React DevTools|net::ERR_|::highlight/u.test(message)) {
      errors.push(String(message).slice(0, 300));
    }
  });

  const evaluate = (code) => win.webContents.executeJavaScript(code, true);
  const until = async (code, label, tries = 180) => {
    for (let i = 0; i < tries; i++) {
      try {
        const val = await evaluate(code);
        if (val) return val;
      } catch {}
      await pause(250);
    }
    throw new Error('Timeout waiting for: ' + label);
  };
  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(400);
    fs.writeFileSync(path.join(evidenceDir, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG());
  };

  const results = [];
  const check = (name, ok, extra) => {
    results.push(Boolean(ok));
    console.log('CHECK', lang, name, ok ? 'ok' : 'FAULT', extra === undefined ? '' : JSON.stringify(extra));
  };

  const openFolderInWizard = async () => {
    await until('!!document.querySelector(\'[data-library-dialog="more-menu"]\')', 'more-menu button');
    await evaluate('document.querySelector(\'[data-library-dialog="more-menu"]\').click()');
    await until(
      `[...document.querySelectorAll('[role="menuitem"]')].some(b => /Import folder|استيراد مجلد/iu.test(b.textContent || ''))`,
      'import folder menuitem'
    );
    await evaluate(
      `[...document.querySelectorAll('[role="menuitem"]')].find(b => /Import folder|استيراد مجلد/iu.test(b.textContent || '')).click()`
    );
    await until(
      `!!document.querySelector('[data-import-folder-tags]') && !!document.querySelector('[data-import-folder-tags-preview]')`,
      'import wizard folder tags preview'
    );
    await pause(400);
  };

  const runWizardImport = async (expectDuplicatesStep) => {
    await evaluate(
      `[...document.querySelectorAll('[role="dialog"] button')].find(b => /Check Duplicates|فحص التكرارات/u.test(b.textContent || '')).click()`
    );
    if (expectDuplicatesStep) {
      await until(
        `[...document.querySelectorAll('[role="dialog"] button')].some(b => /Start Batch Import|Start Import|بدء الاستيراد|بدء استيراد|Import Now|استيراد الآن/iu.test(b.textContent || '') && !b.disabled)`,
        'duplicate review start button'
      );
      await evaluate(
        `[...document.querySelectorAll('[role="dialog"] button')].find(b => /Start Batch Import|Start Import|بدء الاستيراد|بدء استيراد|Import Now|استيراد الآن/iu.test(b.textContent || '')).click()`
      );
    }
    await until(`!!document.querySelector('[data-import-summary]')`, 'import summary');
    await pause(500);
  };

  const closeWizard = async () => {
    await evaluate(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find(d => d.querySelector('[data-import-summary], [data-import-folder-tags]'));
      if (!dialog) return;
      const closeBtn = [...dialog.querySelectorAll('button')].find(b => /Done|Close|إنهاء|إغلاق/u.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')));
      if (closeBtn) closeBtn.click();
    })()`);
    await until(`![...document.querySelectorAll('[role="dialog"]')].find(d => d.querySelector('[data-import-summary], [data-import-folder-tags]'))`, 'wizard closed');
    await pause(300);
  };

  (async () => {
    win.setContentSize(1360, 900);
    win.show();

    await until('!!window.electronAPI?.discoverDigitalFiles && !!document.querySelector("[data-app-shell]")', 'app api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`, 'shell ready');
    await until("!document.querySelector('[data-splash-brand]')", 'splash hidden');
    await pause(600);

    await evaluate("document.querySelector('[data-nav-item=library]').click()");
    await until('!!document.querySelector(\'[data-library-dialog="more-menu"]\')', 'library loaded');
    await pause(400);

    // 1. Open folder through Import Wizard & inspect preview line + screenshot
    await openFolderInWizard();
    const previewInfo = await evaluate(`(() => {
      const cb = document.querySelector('[data-import-folder-tags]');
      const preview = document.querySelector('[data-import-folder-tags-preview]');
      const bdis = preview ? [...preview.querySelectorAll('bdi[dir="auto"]')].map(el => el.textContent) : [];
      return {
        checked: Boolean(cb && cb.checked),
        previewText: preview ? preview.textContent.trim() : '',
        bdis,
        dir: document.documentElement.dir,
      };
    })()`);
    check(
      'checkbox on by default & preview shows folder tags with dir=auto and one more',
      previewInfo.checked &&
        previewInfo.bdis.length === 5 &&
        previewInfo.previewText.includes('كتب') &&
        previewInfo.previewText.includes('علوم البلاغة') &&
        /(and others|وغيرها) \(1\)/u.test(previewInfo.previewText),
      previewInfo
    );
    await shot('import-preview');

    // 2. Complete first import
    await runWizardImport(false);
    await closeWizard();

    const dbPath = path.join(profileDir, 'data', 'baglib.db');
    const allBooks = await evaluate('window.electronAPI.getAllBooks()');
    const importedFromTree = allBooks.filter(
      (b) => b.filePath && normPath(b.filePath).startsWith(normPath(importRoot))
    );
    check('exactly 3 supported files imported, code files (.js/.py) excluded', importedFromTree.length === 3, {
      paths: importedFromTree.map((b) => path.basename(b.filePath)),
    });

    const arPdfBook = importedFromTree.find((b) => normPath(b.filePath) === normPath(arPdfCopy));
    const enEpubBook = importedFromTree.find((b) => normPath(b.filePath) === normPath(enEpubCopy));
    const arVideoBook = importedFromTree.find((b) => normPath(b.filePath) === normPath(arVideoCopy));

    const eqTags = (actual, expected) =>
      JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());

    const arPdfDbTags = arPdfBook ? queryDbTags(dbPath, arPdfBook.id) : [];
    const enEpubDbTags = enEpubBook ? queryDbTags(dbPath, enEpubBook.id) : [];
    const arVideoDbTags = arVideoBook ? queryDbTags(dbPath, arVideoBook.id) : [];

    check(
      'Arabic PDF Work has exact tags [كتب, علوم البلاغة, للمبتدئين]',
      Boolean(arPdfBook) &&
        eqTags(arPdfDbTags.map((t) => t.name), ['كتب', 'علوم البلاغة', 'للمبتدئين']) &&
        eqTags(arPdfBook.tags || [], ['كتب', 'علوم البلاغة', 'للمبتدئين']) &&
        arPdfDbTags.every((t) => t.origin === 'folder'),
      { db: arPdfDbTags, bookTags: arPdfBook?.tags }
    );
    check(
      'English EPUB Work has exact tags [كتب, English Studies] (New folder (3) & .hidden skipped)',
      Boolean(enEpubBook) &&
        eqTags(enEpubDbTags.map((t) => t.name), ['كتب', 'English Studies']) &&
        eqTags(enEpubBook.tags || [], ['كتب', 'English Studies']) &&
        enEpubDbTags.every((t) => t.origin === 'folder'),
      { db: enEpubDbTags, bookTags: enEpubBook?.tags }
    );
    check(
      'Arabic MP4 video Work has exact tags [كتب, محاضرات, التربية]',
      Boolean(arVideoBook) &&
        eqTags(arVideoDbTags.map((t) => t.name), ['كتب', 'محاضرات', 'التربية']) &&
        eqTags(arVideoBook.tags || [], ['كتب', 'محاضرات', 'التربية']) &&
        arVideoDbTags.every((t) => t.origin === 'folder'),
      { db: arVideoDbTags, bookTags: arVideoBook?.tags }
    );

    const countsAfterFirst = queryDbCounts(dbPath);
    check(
      'no skipped folder names or code files created tags',
      countsAfterFirst.folderTags.length === 6 &&
        !countsAfterFirst.folderTags.some((t) => /New folder|\.hidden|helper|analyze/i.test(t.name)),
      countsAfterFirst
    );

    // 3. Re-import the same folder -> assert no new tags and no duplicate work_tag links
    await openFolderInWizard();
    await runWizardImport(true);
    await closeWizard();

    const countsAfterSecond = queryDbCounts(dbPath);
    check(
      're-importing same folder creates 0 new tags and 0 duplicate links',
      countsAfterSecond.tagCount === countsAfterFirst.tagCount &&
        countsAfterSecond.workTagCount === countsAfterFirst.workTagCount,
      { first: countsAfterFirst, second: countsAfterSecond }
    );

    // 4. Remove one tag from one book by hand through normal API, re-import, assert it is NOT added back
    const updatedPayload = {
      ...arPdfBook,
      tags: ['كتب', 'علوم البلاغة'],
      categories: ['كتب', 'علوم البلاغة'],
    };
    await evaluate(`window.electronAPI.updateBook(${JSON.stringify(updatedPayload)})`);
    const afterManualRemove = queryDbTags(dbPath, arPdfBook.id).map((t) => t.name);
    check(
      'removing one tag by hand updates work_tag',
      eqTags(afterManualRemove, ['كتب', 'علوم البلاغة']),
      afterManualRemove
    );

    await openFolderInWizard();
    await runWizardImport(true);
    await closeWizard();

    const afterThirdImportDb = queryDbTags(dbPath, arPdfBook.id).map((t) => t.name);
    const booksAfterThird = await evaluate('window.electronAPI.getAllBooks()');
    const arPdfAfterThird = booksAfterThird.find((b) => b.id === arPdfBook.id);
    check(
      'manually removed tag is NOT added back on re-import',
      eqTags(afterThirdImportDb, ['كتب', 'علوم البلاغة']) &&
        eqTags(arPdfAfterThird?.tags || [], ['كتب', 'علوم البلاغة']),
      { db: afterThirdImportDb, bookTags: arPdfAfterThird?.tags }
    );

    check('no renderer errors', errors.length === 0, errors.slice(0, 3));
    console.log('DONE', lang, results.filter(Boolean).length, '/', results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async (err) => {
    console.error('[folder-tags-live] Fatal error:', err);
    try {
      await shot('failure');
    } catch {}
    app.exit(1);
  });
});

require('../../dist/main/index.js');
