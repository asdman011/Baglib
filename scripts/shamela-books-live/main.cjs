// KEY-495: the table of Shamela books, one book taken as an EPUB, added to the library and read, in ar and en.
const { app, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { strFromU8, unzipSync } = require('fflate');
const directory = path.resolve(process.env.BAGLIB_KEY495_DIR);
const evidence = process.env.BAGLIB_KEY495_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
const downloads = path.join(directory, 'downloads');
fs.mkdirSync(downloads, { recursive: true });
app.setPath('userData', directory);
app.setPath('downloads', downloads);
app.setAppPath(path.resolve(__dirname, '../..'));
const opened = [];
shell.openExternal = async url => { opened.push(url); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3 || /Error creating doc/u.test(message)) errors.push(message); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(0, 600)')); };
  const shot = async name => { await pause(700); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const type = (selector, value, tag = 'HTMLInputElement', event = 'input') => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(${tag}.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('${event}', { bubbles: true })); return true; })()`);
  const search = async value => { await type('[data-shamela-search]', value); await pause(900); };
  const ids = () => evaluate("[...document.querySelectorAll('[data-shamela-book]')].map(e => Number(e.dataset.shamelaBook))");
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const openHub = async () => {
    await evaluate("document.querySelector('[data-nav-item=library]').click()");
    await until("!!document.querySelector('[data-library-dialog=more-menu]')", 'library menu', 300);
    await pause(1000);
    await evaluate("(() => { const e = document.querySelector('[data-library-dialog=more-menu]'); (e.matches('button') ? e : e.querySelector('button') || e.parentElement.querySelector('button')).click(); })()");
    await until("!!document.querySelector('[data-library-online]')", 'menu item');
    await evaluate("document.querySelector('[data-library-online]').click()");
    await until("!!document.querySelector('[data-online-source=Shamela]')", 'hub');
    await evaluate("document.querySelector('[data-online-source=Shamela]').click()");
    await until("!!document.querySelector('[data-shamela-count]')", 'table');
  };
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!window.electronAPI && !!document.querySelector('[data-app-shell]')");
    const report = {};
    for (const lang of ['ar', 'en']) {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
      await pause(800);
      const at = Date.now();
      const catalogue = await evaluate('window.electronAPI.shamela.catalogue()');
      report.catalogueMs = Date.now() - at;
      assert.equal(catalogue.books.length, 8598);
      assert.equal(catalogue.books.filter(book => book.pages > 0).length, 8538);
      await openHub();
      assert.equal(await evaluate("document.querySelector('[data-shamela-count]').dataset.shamelaCount"), '8598');
      await shot(`table-${lang}`);
      // Vowels, hamzas and digits are read through; author and number are found too.
      await search('صَحيحُ البُخاري');
      assert.ok((await ids()).slice(0, 12).includes(1681));
      await search('امثال العرب');
      assert.ok((await ids()).slice(0, 4).includes(1034), String(await ids()));
      await search('١٠٣٤');
      assert.ok((await ids()).slice(0, 4).includes(1034), String(await ids()));
      await search('ابن حزم');
      assert.ok((await ids()).length > 5);
      await search('zzzz');
      assert.equal((await ids()).length, 0);
      await search('');
      await type('[data-shamela-section]', '0', 'HTMLSelectElement', 'change');
      await pause(500);
      const inSection = Number(await evaluate("document.querySelector('[data-shamela-count]').dataset.shamelaCount"));
      assert.ok(inSection > 100 && inSection < 8598);
      await type('[data-shamela-section]', '-1', 'HTMLSelectElement', 'change');
      for (const order of ['title', 'death', 'pages', 'match']) { await type('[data-shamela-order]', order, 'HTMLSelectElement', 'change'); await pause(400); }
      await evaluate("document.querySelector('[data-shamela-available]').click()");
      await pause(500);
      assert.equal(await evaluate("document.querySelector('[data-shamela-count]').dataset.shamelaCount"), '8538');
      await evaluate("document.querySelector('[data-shamela-more]').click()");
      await pause(400);
      assert.equal((await ids()).length, 120);
      // A large book can be cancelled, and nothing of it stays.
      await search("5678");
      const before = fs.readdirSync(downloads).length;
      await evaluate("document.querySelector('[data-shamela-take=\"5678\"]').click()");
      await until("!!document.querySelector('[data-shamela-progress] button')", 'progress');
      await shot(`progress-${lang}`);
      await evaluate("document.querySelector('[data-shamela-progress] button').click()");
      await until("!document.querySelector('[data-shamela-progress]')", 'cancelled');
      assert.equal(fs.readdirSync(downloads).length, before);
      // From the user's own Shamela (read only): exact pages. 1621 is not there, so it comes from the dataset.
      const disk = await evaluate('window.electronAPI.shamela.onDisk()');
      assert.ok(disk.program && disk.books.length > 50 && !disk.books.includes(1621));
      assert.equal(await evaluate("document.querySelector('[data-shamela-exact]').dataset.shamelaExact"), String(disk.books.length));
      for (const [id, pages, source] of lang === 'ar' ? [[1034, 183, 'shamela'], [28107, 4600, 'shamela'], [1621, 9, 'dataset']] : [[1681, 11208, 'shamela'], [22669, 9721, 'shamela'], [6907, 869, 'shamela']]) {
        await search(String(id));
        assert.equal(await evaluate(`!!document.querySelector('[data-shamela-exact-book="${id}"]')`), source === 'shamela');
        assert.equal(await evaluate(`!!document.querySelector('[data-shamela-flat-book="${id}"]')`), source === 'dataset');
        const from = Date.now();
        await evaluate(`document.querySelector('[data-shamela-take="${id}"]').click()`);
        await until(`!!document.querySelector('[data-shamela-owned="${id}"]')`, 'owned ' + id, 1200);
        report[`${id} seconds`] = (Date.now() - from) / 1000;
        assert.equal(await evaluate("document.querySelector('[data-online-toast]')?.dataset.onlineToast"), 'success');
        const book = (await evaluate('window.electronAPI.getAllBooks()')).find(item => item.sourceUrl === `https://shamela.ws/book/${id}`);
        assert.ok(book && book.digitalFormat === 'EPUB' && fs.existsSync(book.filePath), 'in the library');
        const zip = unzipSync(new Uint8Array(fs.readFileSync(book.filePath)));
        const text = Object.keys(zip).filter(name => /text-\d+/u.test(name)).map(name => strFromU8(zip[name])).join('\n');
        report[id] = { bytes: fs.statSync(book.filePath).size, pages: (text.match(/<section /gu) ?? []).length - 1, contents: (strFromU8(zip['OEBPS/toc.ncx']).match(/<navPoint /gu) ?? []).length, title: book.title, publisher: book.publisher };
        assert.equal(report[id].pages, pages);
      }
      await shot(`done-${lang}`);
      await evaluate("[...document.querySelectorAll('[data-shamela-book] button')].at(-1).click()");
      await pause(500);
      win.setContentSize(480, 900);
      await search('ابن تيمية');
      await shot(`narrow-${lang}`);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('[data-shamela-panel] *')].every(e => e.scrollWidth <= e.clientWidth + 2 || getComputedStyle(e).display === 'inline' || e.tagName === 'SELECT' || e.tagName === 'INPUT')"), true, 'narrow');
      win.setContentSize(1280, 900);
      // Read it: each printed page is one page, with its own number, as Shamela shows it.
      for (const id of lang === 'ar' ? [1034, 28107, 1621] : [1681, 22669, 6907]) {
        const book = (await evaluate('window.electronAPI.getAllBooks()')).find(item => item.sourceUrl === `https://shamela.ws/book/${id}`);
        await win.loadURL('http://localhost:3000');
        await until("!!document.querySelector('[data-nav-item=library]')");
        await pause(1500);
        await evaluate("document.querySelector('[data-nav-item=library]').click()");
        const read = lang === 'ar' ? 'قراءة' : 'Read';
        await until(`[...document.querySelectorAll('button')].some(b => b.title === '${read}' || b.textContent.trim() === '${read}')`, 'read button');
        await pause(1500);
        await evaluate(`(() => { const isRead = b => b.title === '${read}' || b.textContent.trim() === '${read}'; for (const node of [...document.querySelectorAll('*')].filter(e => !e.children.length && e.textContent.trim() === ${JSON.stringify(book.title)})) { let up = node; while (up && ![...up.querySelectorAll('button')].some(isRead)) up = up.parentElement; if (up) { [...up.querySelectorAll('button')].find(isRead).click(); return; } } throw Error('no read button'); })()`);
        const opening = Date.now();
        await until("!!document.querySelector('[data-epub-marks-status]') && !!document.querySelector('.prose section')", 'reader', 600);
        report[`${id} opens in ms`] = Date.now() - opening;
        await pause(1200);
        assert.equal(await evaluate("getComputedStyle(document.querySelector('.prose p')).direction"), 'rtl');
        for (let i = 0; i < 2; i++) { await evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))"); await pause(700); }
        report[`${id} label`] = await evaluate("document.querySelector('[data-printed-page-label]')?.textContent");
        assert.equal(await evaluate("document.querySelectorAll('.prose section').length"), 1);
        assert.equal(await evaluate("document.querySelector('.prose section').dataset.printedPage === document.querySelector('[data-printed-page-label]').textContent"), true);
        await shot(`reader-${id}`);
        if ([28107, 1681].includes(id)) {
          const at = Date.now();
          await evaluate("document.querySelector('[data-reader-panel-toggle]').click()");
          await pause(1200);
          await evaluate("[...document.querySelectorAll('[role=tab], button')].find(e => /^(Table of Contents|Contents|فهرس المحتويات|الفهرس|المحتويات)$/iu.test((e.textContent || '').trim()) || /Table of Contents|فهرس|المحتويات/iu.test(e.getAttribute('aria-label') || ''))?.click()");
          await until("/موطأ|وقوت الصلاة|باب كيف كان بدء الوحي|بدء الوحي/u.test(document.body.innerText)", 'contents');
          report[`${id} contents ms`] = Date.now() - at;
          await pause(800);
          await shot(`contents-${id}`);
          await evaluate("document.querySelector('[data-reader-panel-toggle]').click()");
          await pause(500);
        }
        // The pages photographed in Shamela itself for the comparison.
        for (const page of { 1034: [12], 28107: [3771, 4095], 1621: [4], 1681: [10, 11], 22669: [3590], 6907: [5] }[id]) {
          await evaluate("document.querySelector('[data-reader-go-to]').focus()");
          await type('[data-reader-go-to]', String(page));
          await pause(150);
          await evaluate("document.querySelector('[data-reader-go-to]').form.requestSubmit()");
          await until(`document.querySelector('[data-reader-page]').dataset.readerPage === '${page}'`, 'page ' + page);
          report[`${id}/${page}`] = await evaluate("document.querySelector('[data-printed-page-label]')?.textContent");
          await shot(`compare-${id}-${page}`);
        }
      }
    }
    report.opened = opened;
    report.errors = errors;
    console.log(JSON.stringify(report, null, 1));
    assert.ok(opened.every(url => url.startsWith('https://shamela.ws/book/')) && opened.length === 2);
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
