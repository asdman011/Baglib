// Live check (KEY-605) on a throwaway profile under .baglib-data/ (window off-screen), in Arabic or English:
//   1. Settings → Saving offers After every change / every 1, 5, 10, 30 minutes / Manual only, and keeps the choice.
//   2. In Manual mode, a highlight on the real Arabic PDF is NOT written into the file, but "Export my data"
//      with book files exports a PDF copy that holds it (the original stays byte-identical).
//   3. A highlight + note on the real English EPUB (and on a generated Arabic EPUB, as tests/real-files has no
//      Arabic EPUB) comes out coloured in the EPUB copy, with a notes chapter and the hidden full copy.
//   4. The export page describes this in the UI language; zero console errors.
const { app, dialog } = require('electron');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { strFromU8, strToU8, unzipSync, zipSync } = require('fflate');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
const realFiles = JSON.parse(process.env.BAGLIB_LIVE_FILES || '[]');

assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const python = path.resolve(__dirname, '../../.baglib-data/pdf-engine/venv/Scripts/python.exe');
const helper = path.resolve(__dirname, '../../assets/pdf-editor/baglib_marks.py');
const engine = fs.existsSync(python);
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// A small Arabic EPUB (generated: tests/real-files has no Arabic EPUB yet).
const arEpub = path.join(directory, 'كتاب عربي.epub');
fs.writeFileSync(arEpub, zipSync({
  mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
  'OEBPS/content.opf': strToU8('<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">ar-live</dc:identifier><dc:title>كتاب عربي</dc:title><dc:language>ar</dc:language></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine page-progression-direction="rtl"><itemref idref="c1"/></spine></package>'),
  'OEBPS/c1.xhtml': strToU8('<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ar" dir="rtl"><head><title>الفصل</title></head><body><p>طَلَبُ العِلْمِ فَرِيضَةٌ عَلَى كُلِّ مُسْلِمٍ</p></body></html>'),
}));
const arEpubBefore = sha(arEpub);

const exportDir = path.join(directory, 'live-exports');
fs.mkdirSync(exportDir, { recursive: true });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [exportDir] });

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const consoleErrors = [];
let started = false;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) consoleErrors.push(String(message).slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 180)); });
  const until = async (code, label = code, tries = 300) => {
    for (let i = 0; i < tries; i += 1) { try { if (await evaluate(code)) return true; } catch {} await pause(150); }
    throw Error('Timeout: ' + label);
  };
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const shot = async name => { await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const openSettings = async entry => {
    await evaluate('document.querySelector("[role=dialog] button[aria-label]")?.click()').catch(() => {});
    await until('!!document.querySelector("[data-nav-item=\\"settings\\"]")', 'settings nav');
    await evaluate('document.querySelector("[data-nav-item=\\"settings\\"]").click()');
    await until(`!!document.querySelector('[data-settings-entry="${entry}"]')`, entry);
    await evaluate(`document.querySelector('[data-settings-entry="${entry}"]').click()`);
  };

  (async () => {
    win.setContentSize(1300, 900);
    await until('!!window.electronAPI?.dataExport?.run && !!window.electronAPI?.addBook && !!window.electronAPI?.knowledge?.save && !!document.querySelector("[data-app-shell]")', 'boot');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);

    const pdf = realFiles.find(f => f.format === 'pdf');
    const epub = realFiles.find(f => f.format === 'epub');
    await evaluate(`(async () => {
      const books = ${JSON.stringify([
        { id: 'k605-pdf', title: pdf.title, author: pdf.author, filePath: pdf.filename, format: 'pdf' },
        { id: 'k605-epub-en', title: epub.title, author: epub.author, filePath: epub.filename, format: 'epub' },
        { id: 'k605-epub-ar', title: 'كتاب عربي', author: 'مؤلف', filePath: arEpub, format: 'epub' },
      ])};
      const ids = {};
      for (const book of books) { const saved = await window.electronAPI.addBook(book); ids[book.id] = saved?.id || book.id; }
      window.__k605 = ids;
      await window.electronAPI.materialSave.setPolicy({ mode: 'manual', intervalMinutes: 5 });
      // An unsaved PDF highlight (Manual mode: BagLib records it, the file is not written).
      await window.electronAPI.knowledge.save({ id: 'k605-pdf-hl', workId: ids['k605-pdf'], type: 'highlight', location: JSON.stringify({ page: 1, rects: [{ x: 10, y: 10, width: 40, height: 3 }] }), quotedText: 'الدفاع', color: 'amber' });
      // The user's own Calibre highlight on this book ("FUNDAMENTALS " on the copyright page) and a note on "electronic ".
      await window.electronAPI.saveAnnotation({ id: 'k605-en-1', bookId: ids['k605-epub-en'], type: 'highlight', locationCfiOrPage: JSON.stringify({ cfi: 'epubcfi(/6/6!/4/2/6/1:0,/4/2/6/1:13)', text: 'FUNDAMENTALS ' }), selectedText: 'FUNDAMENTALS ', noteContent: '', color: 'amber', tags: [] });
      await window.electronAPI.saveAnnotation({ id: 'k605-en-2', bookId: ids['k605-epub-en'], type: 'highlight', locationCfiOrPage: JSON.stringify({ cfi: 'epubcfi(/6/6!/4/2/10/1:28,/4/2/10/1:39)', text: 'electronic ' }), selectedText: 'electronic ', noteContent: 'asd', color: 'sky', tags: [] });
      // Arabic: starts inside the word العِلْمِ, so the copy must colour the whole word.
      await window.electronAPI.saveAnnotation({ id: 'k605-ar-1', bookId: ids['k605-epub-ar'], type: 'highlight', locationCfiOrPage: JSON.stringify({ cfi: 'epubcfi(/6/2!/4/2,/1:11,/1:15)', text: 'لْمِ' }), selectedText: 'لْمِ', noteContent: 'حديث مشهور', color: 'emerald', tags: [] });
    })()`);
    const pdfIdsBefore = sha(pdf.filename);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-clear');

    // 1. Settings → Saving
    await openSettings('saving');
    await until("!!document.querySelector('[data-save-settings] [data-save-mode=\"interval\"]')", 'saving panel');
    await evaluate("document.querySelector('[data-save-mode=\"interval\"]').click()");
    await until("document.querySelectorAll('[data-save-interval]').length === 4", 'four interval choices');
    const intervals = await evaluate(`(() => ({
      dir: document.querySelector('[data-save-settings]').getAttribute('dir'),
      labels: [...document.querySelectorAll('[data-save-interval]')].map(b => b.textContent.trim()),
      checked: [...document.querySelectorAll('[data-save-interval]')].filter(b => b.getAttribute('aria-checked') === 'true').map(b => b.dataset.saveInterval),
    }))()`);
    await evaluate("document.querySelector('[data-save-interval=\"10\"]').click()");
    await until("window.electronAPI.materialSave.policy().then(r => r.ok && r.data.policy.mode === 'interval' && r.data.policy.intervalMinutes === 10)", 'policy 10');
    await shot('01-saving-intervals');
    check('saving-offers-1-5-10-30-and-keeps-choice',
      intervals.labels.length === 4 && intervals.checked.join() === '5' && intervals.dir === (lang === 'ar' ? 'rtl' : 'ltr')
      && (lang === 'ar' ? intervals.labels[0] === 'كل دقيقة' && intervals.labels[3] === 'كل ٣٠ دقيقة' : intervals.labels[0] === 'Every minute' && intervals.labels[3] === 'Every 30 minutes'),
      intervals);
    // Back to Manual: the PDF must not be written while we export.
    await evaluate("document.querySelector('[data-save-mode=\"manual\"]').click()");
    await until("window.electronAPI.materialSave.policy().then(r => r.ok && r.data.policy.mode === 'manual')", 'manual');
    check('manual-mode-leaves-pdf-unwritten', sha(pdf.filename) === pdfIdsBefore);

    // 2. Export my data → highlights + book files, to a folder
    await openSettings('dataExport');
    await until('!!document.querySelector("[data-export-data-panel]") && !document.querySelector("[data-export-refresh-estimate]")?.disabled', 'export panel');
    const desc = await evaluate(`document.querySelector('[data-export-part="bookFiles"]').closest('label').textContent`);
    check('book-files-description-mentions-marks', lang === 'ar' ? desc.includes('علاماتك') && desc.includes('لا تتغير') : desc.includes('marks and notes') && desc.includes('not changed'), desc.slice(0, 160));
    await evaluate(`(() => {
      for (const key of ['settings', 'writing', 'books']) { const box = document.querySelector('[data-export-part="' + key + '"]'); if (box?.checked) box.click(); }
      for (const key of ['highlights', 'bookFiles']) { const box = document.querySelector('[data-export-part="' + key + '"]'); if (box && !box.checked) box.click(); }
      document.querySelector('[data-export-format="folder"]')?.click();
    })()`);
    await shot('02-export-book-files');
    await evaluate('document.querySelector("[data-export-start-btn]").click()');
    await until('!!document.querySelector("[data-export-saved]")', 'export saved', 1200);
    await shot('03-export-saved');

    const created = fs.readdirSync(exportDir).filter(n => fs.statSync(path.join(exportDir, n)).isDirectory());
    const root = path.join(exportDir, created[0]);
    const exported = fs.readdirSync(path.join(root, 'files'));
    const pdfCopy = path.join(root, 'files', exported.find(n => n.endsWith('.pdf')));
    if (engine) {
      const owned = JSON.parse(execFileSync(python, ['-I', helper, 'inspect', pdfCopy], { encoding: 'utf8' })).owned;
      check('pdf-copy-holds-unsaved-mark', owned >= 1 && sha(pdfCopy) !== pdfIdsBefore, { owned });
    } else {
      const warned = await evaluate(`!!document.querySelector('[data-export-warnings]')`);
      check('pdf-engine-missing-is-reported', warned);
    }
    check('original-pdf-unchanged', sha(pdf.filename) === pdf.beforeHash);

    const epubCopies = exported.filter(n => n.endsWith('.epub')).map(n => unzipSync(fs.readFileSync(path.join(root, 'files', n))));
    const en = epubCopies.find(z => z['OEBPS/copyright.xhtml']);
    const ar = epubCopies.find(z => z['OEBPS/c1.xhtml']);
    const enPage = en ? strFromU8(en['OEBPS/copyright.xhtml']) : '';
    const arPage = ar ? strFromU8(ar['OEBPS/c1.xhtml']) : '';
    check('english-epub-copy-coloured-with-note-link',
      /data-baglib-id="k605-en-1"[^>]*>FUNDAMENTALS <\/span>/u.test(enPage) && /data-baglib-id="k605-en-2"[^>]*>electronic <\/span>/u.test(enPage) && /epub:type="noteref"/u.test(enPage)
      && !!en['META-INF/baglib-annotations.json'] && /asd/u.test(strFromU8(Object.entries(en).find(([n]) => n.endsWith('baglib-notes.xhtml'))[1])),
      { hasCopy: !!en });
    check('arabic-epub-word-kept-whole',
      /data-baglib-id="k605-ar-1"[^>]*>العِلْمِ<\/span>/u.test(arPage) && /حديث مشهور/u.test(strFromU8(ar['OEBPS/baglib-notes.xhtml'])),
      { snippet: arPage.slice(arPage.indexOf('<p>'), arPage.indexOf('</p>') + 4) });
    check('original-epubs-unchanged', sha(epub.filename) === epub.beforeHash && sha(arEpub) === arEpubBefore);

    win.setContentSize(360, 800);
    await shot('04-narrow-360');
    check('zero-console-errors', consoleErrors.length === 0, { consoleErrors });

    const passed = results.every(Boolean);
    console.log('SUMMARY', lang, { passed, count: results.length, failed: results.filter(x => !x).length });
    process.exit(passed ? 0 : 1);
  })().catch(error => { console.error('FATAL', lang, error); process.exit(1); });
});

app.on('window-all-closed', () => {});
require('../../dist/main/index.js');
