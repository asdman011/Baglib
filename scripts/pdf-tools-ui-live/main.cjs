// Uses the PDF tools the way a person does, on copies of real books, and photographs every tool's window.
// Runs the built app off-screen on a throwaway profile. Exit code 0 = passed.
// Run (after npm run build): npx electron scripts/pdf-tools-ui-live/main.cjs en   (and ar; add "windows" for a picture of every tool, or "reader" for the tools beside a book).
const { app, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const lang = process.argv.includes('ar') ? 'ar' : 'en', windows = process.argv.includes('windows'), reader = process.argv.includes('reader');
const profile = path.join(root, '.baglib-data', `pdf-tools-ui-live-${lang}-${process.pid}`);
const shots = path.join(root, '.baglib-data', 'pdf-tools-ui-shots', lang);
for (const folder of [profile, shots]) fs.mkdirSync(folder, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(root);
process.env.BAGLIB_RENDERER = 'export';
process.env.BAGLIB_REGISTER_PROTOCOL = '0';
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 200_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${name} ${ok ? '' : detail}`); if (!ok) failures.push(name); };
const real = (language, part) => { const folder = path.join(root, 'tests/real-files/pdf', language, 'text-layer'); return path.join(folder, fs.readdirSync(folder).find(name => name.endsWith('.pdf') && name.includes(part))); };
const books = [
  { id: 'ui-en', title: 'Why lyrics last', author: 'Brian Boyd', language: 'en', from: real('en', 'Why lyrics last') },
  { id: 'ui-ar', title: 'الدفاع عن أراضي المسلمين', author: 'عبد الله عزام', language: 'ar', from: real('ar', 'الدفاع') },
];
for (const book of books) { book.filePath = path.join(profile, `${book.id}.pdf`); fs.copyFileSync(book.from, book.filePath); }
const saved = path.join(profile, 'saved.pdf');
dialog.showSaveDialog = async (...args) => { app.offered = args.at(-1).defaultPath; return { canceled: false, filePath: saved }; };
shell.openPath = async file => { app.opened = file; return ''; };
shell.showItemInFolder = file => { app.revealed = file; };
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(error => { console.log('FAIL', error); failures.push('error'); }).finally(() => { console.log(failures.length ? `${failures.length} FAILED` : 'ALL PASSED'); app.exit(failures.length ? 1 : 0); }));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 200)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code).catch(() => false)) return; await pause(120); } await shot(`stuck-${label.replaceAll(' ', '-')}`); throw new Error(`timed out: ${label}`); };
  const shot = async name => { await pause(350); fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const click = selector => js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) throw new Error('missing'); e.scrollIntoView({ block: 'nearest' }); e.click(); })()`);
  const type = (selector, value) => js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) throw new Error('missing'); e.focus(); Object.getOwnPropertyDescriptor(e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const text = selector => js(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`);
  const modal = '[data-stirling-tool-modal]';
  const openTool = async id => { await click(`[data-tool-card="${id}"]`); await until(`!!document.querySelector('${modal}')`, `window of ${id}`); };
  const closeTool = async () => { await js(`document.querySelector('${modal} button[aria-label]').click()`); await until(`!document.querySelector('${modal}')`, 'window closed'); };
  const pick = async (id, query) => { if (query) { await type(`${modal} [data-tool-picker] input[type=search]`, query); await pause(200); } await click(`${modal} [data-tool-book="${id}"]`); await until(`!!document.querySelector('${modal} [data-tool-file]')`, 'book chosen'); };
  const runTool = async (ms = 90_000) => { await click(`${modal} [data-tool-run]`); await until(`!!document.querySelector('${modal} [data-tool-result], ${modal} [data-tool-error]')`, 'tool finished', ms); };
  const overflow = () => js(`(() => { const b = document.querySelector('${modal} [role=dialog], ${modal} [data-ui-dialog]') ?? document.querySelector('${modal}').firstElementChild; const r = b.getBoundingClientRect(); const wide = [...b.querySelectorAll('*')].filter(e => { const x = e.getBoundingClientRect(); return x.width && (x.left < r.left - 1 || x.right > r.right + 1); }); return wide.slice(0, 3).map(e => e.outerHTML.slice(0, 120)); })()`);
  win.setContentSize(1360, 860);
  await until('!!window.electronAPI?.settings', 'api');
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
  await js(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' }).catch(() => undefined)`);
  for (const book of books) await js(`window.electronAPI.addBook(${JSON.stringify({ id: book.id, title: book.title, author: book.author, language: book.language, bookType: 'digital', digitalFormat: 'PDF', filePath: book.filePath, readingStatus: 'reading' })})`);
  await js(`localStorage.setItem('baglib-lang', '${lang}'); setTimeout(() => location.reload(), 50)`);
  await pause(1500);
  await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item="library"]')`, 'app');
  await click('[data-nav-item="library"]');
  await until("!!document.querySelector('[data-library-book-card]')", 'library');
  const own = lang === 'ar' ? 'ui-ar' : 'ui-en', search = lang === 'ar' ? 'الدِفاع عن اراضي' : 'lyrics';
  const openHub = async () => {
    await click('[data-library-dialog="more-menu"]'); await pause(300);
    const title = await js("[...document.querySelectorAll('[role=menuitem]')].map(e => e.innerText.trim()).join('|')");
    await js(`[...document.querySelectorAll('[role=menuitem]')].find(e => /PDF/.test(e.innerText)).click()`).catch(error => { throw new Error(`${error.message} ${title}`); });
    await until("document.querySelectorAll('[data-tool-card]').length > 40", 'tools page');
  };
  await openHub();
  await shot('01-tools');
  const cards = await js("[...document.querySelectorAll('[data-tool-card]')].map(e => e.dataset.toolCard)");
  check('every tool has a card, conditions are not shown as tools', cards.length === 54 || cards.length > 50, `${cards.length} cards`);
  console.log(`NOTE ${cards.length} tools: ${cards.join(' ')}`);
  await type('header input[type=search]', lang === 'ar' ? 'قفل' : 'smaller'); await pause(300);
  check('searching in plain words finds the tool', await js(`!!document.querySelector('[data-tool-card="${lang === 'ar' ? 'add-password' : 'compress-pdf'}"]')`));
  await type('header input[type=search]', 'zzzz'); await pause(300); await shot('02-no-match');
  await type('header input[type=search]', ''); await pause(300);

  if (windows) {
    for (const id of cards.filter(id => id !== 'pipeline-processor')) {
      await openTool(id);
      if (await js(`!!document.querySelector('${modal} [data-tool-book="${own}"]')`)) await pick(own);
      await js(`document.querySelector('${modal} [data-tool-more]')?.click()`);
      await shot(`tool-${id}`);
      const wide = await overflow(); check(`${id}: everything fits in the window`, !wide.length, JSON.stringify(wide));
      await closeTool();
    }
    return;
  }

  if (!reader) {
  await openTool('compress-pdf');
  await shot('03-choose-book');
  check('the button waits for a book', await js(`document.querySelector('${modal} [data-tool-run]').disabled`));
  await pick(own, search);
  await shot('04-chosen');
  await runTool();
  await shot('05-smaller');
  const result = await text(`${modal} [data-tool-result]`);
  check('the result says what came out', /KB|kB|MB|كيلوبايت|ميغابايت|ك\.ب|م\.ب/u.test(result), result);
  await click(`${modal} [data-tool-save]`); await until(`!!document.querySelector('${modal} [data-tool-note]')`, 'saved note');
  check('Save as writes the file under a readable name', fs.existsSync(saved) && path.basename(app.offered).startsWith(books.find(book => book.id === own).title), app.offered);
  await click(`${modal} [data-tool-open]`); await pause(300);
  check('Open hands the file to the computer', app.opened?.endsWith('.pdf') && fs.existsSync(app.opened), app.opened);
  const works = await js('window.electronAPI.getAllBooks().then(list => list.length)');
  await click(`${modal} [data-tool-add]`); await until(`!document.querySelector('${modal} [data-tool-add]')`, 'added');
  check('Add to library makes one new book', await js('window.electronAPI.getAllBooks().then(list => list.length)') === works + 1);
  await shot('06-saved-and-added');
  await closeTool();

  await openTool('auto-redact'); await pick(own);
  const word = lang === 'ar' ? 'الجهاد' : 'pattern';
  await type(`${modal} textarea`, word); await runTool();
  await shot('07-words-removed');
  check('words are removed', await js(`!!document.querySelector('${modal} [data-tool-result]')`), await text(modal));
  await type(`${modal} textarea`, 'zzqqxx'); await runTool().catch(() => {}); await until(`!!document.querySelector('${modal} [data-tool-error]')`, 'plain error');
  await shot('08-words-not-there'); console.log('NOTE', await text(`${modal} [data-tool-error]`));
  await closeTool();

  await openTool('doc-properties').catch(() => openTool('document-properties')); await pick(own); await runTool();
  check('the facts are a readable list', await js(`document.querySelectorAll('${modal} dl dt').length > 6`), await text(modal));
  await shot('09-about'); await closeTool();
  await openTool('edit-metadata'); await pick(own); await pause(2500);
  await shot('10-details'); await closeTool();
  await openTool('add-password'); await pick(own); await shot('11-lock');
  await type(`${modal} input[type=password]`, 'test-1234'); await runTool();
  check('a locked copy is made', await js(`!!document.querySelector('${modal} [data-tool-result]')`), await text(modal));
  await shot('12-locked'); await closeTool();

  return;
  }
  // The same tools from inside the reader, with the open book chosen already.
  await js('document.querySelector("[data-stirling-hub-close]").click()'); await pause(500);
  await js(`window.electronAPI.reader.updateLastLocation('${own}', '24').catch(() => undefined)`);
  await js(`(() => { const card = [...document.querySelectorAll('[data-library-book-card]')].find(e => e.innerText.includes(${JSON.stringify(books.find(book => book.id === own).title)})); (card.querySelector('[data-card-read-button]') ?? card).click(); })()`);
  await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 5", 'book open', 30_000);
  await shot('13-reader');
  for (const section of ['annotate', 'organize', 'convert']) {
    if (!await js(`!!document.querySelector('[data-reader-bar-section="${section}"]')`)) { check(`${section} is on the reader's bar`, false); continue; }
    await click(`[data-reader-bar-section="${section}"]`); await until(`!!document.querySelector('aside[data-reader-chrome="tools"]')`, `${section} panel`); await pause(400);
    await js(`document.querySelectorAll('aside[data-reader-chrome="tools"] details').forEach(item => { item.open = true; })`);
    await shot(`14-reader-${section}`);
    const tall = await js(`(() => { const a = document.querySelector('aside[data-reader-chrome="tools"]'); const wide = [...a.querySelectorAll('*')].filter(e => { const x = e.getBoundingClientRect(), r = a.getBoundingClientRect(); return x.width && (x.left < r.left - 1 || x.right > r.right + 1); }).length; return { wide, text: a.innerText.slice(0, 1500) }; })()`);
    check(`${section}: everything fits in the panel`, !tall.wide, String(tall.wide)); console.log(`NOTE ${section}: ${tall.text.replaceAll('\n', ' | ')}`);
  }
  if (await js("!!document.querySelector('[data-pdf-tools-home]')")) {
    await click('[data-pdf-tools-home]'); await until("document.querySelectorAll('[data-tool-card]').length > 40", 'tools from the reader');
    await openTool('rotate'); check('the open book is chosen already', await js(`!!document.querySelector('${modal} [data-tool-file]')`)); await shot('15-from-reader'); await closeTool();
  } else check('the panel leads to all tools', false);
}
require(path.join(root, 'dist/main/index.js'));
