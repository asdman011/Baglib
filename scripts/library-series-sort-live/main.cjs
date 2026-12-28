// KEY-529 and KEY-530 live run. BAGLIB_SERIES_FILES is a folder with the parts of one work; its files are only read.
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const directory = path.resolve(process.env.BAGLIB_SERIES_DIR), evidence = process.env.BAGLIB_SERIES_EVIDENCE, lang = process.env.BAGLIB_SERIES_LANG;
const folder = process.env.BAGLIB_SERIES_FILES;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
const files = fs.readdirSync(folder).filter(name => name.endsWith('.pdf')).map(name => path.join(folder, name));
assert.equal(files.length, 4, 'four parts');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const before = files.map(hash);
const first = files.find(file => file.includes('الأول'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const choices = [];
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: choices.shift() || [] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 150) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const click = async selector => { await until(`!!document.querySelector(${JSON.stringify(selector)})`); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await pause(350); };
  const set = async (selector, value, kind = 'HTMLInputElement') => { await until(`!!document.querySelector(${JSON.stringify(selector)})`); await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); Object.getOwnPropertyDescriptor(${kind}.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event(${JSON.stringify(kind === 'HTMLSelectElement' ? 'change' : 'input')}, { bubbles: true })); })()`); await pause(350); };
  const stored = () => evaluate('window.electronAPI.librarySeries.list()');
  const parts = () => evaluate("[...document.querySelectorAll('[data-series-item]')].map(e => e.dataset.seriesItem)");
  const toast = async () => { await evaluate(`[...document.querySelectorAll('button')].filter(b => b.textContent.trim() === ${JSON.stringify(lang === 'ar' ? 'تراجع' : 'Undo')}).at(-1)?.click()`); await pause(900); };
  const menu = async (selector, id) => {
    await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); const b = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.x + 20, clientY: b.y + 20 })); })()`);
    await until("!!document.querySelector('[role=menu]')"); await pause(250);
    const labels = await evaluate("[...document.querySelectorAll('[role=menu] [role^=menuitem]')].map(e => e.textContent.trim())");
    if (id) { await evaluate(`[...document.querySelectorAll('[role=menu] [role^=menuitem]')].find(e => e.textContent.trim() === ${JSON.stringify(id)}).click()`); await pause(500); }
    else { await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(300); }
    return labels;
  };
  const close = async () => { await evaluate("document.querySelector('[role=dialog] [data-dialog-close], [role=dialog] button[aria-label]')?.closest('[role=dialog]') && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(500); };
  const open = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`); await pause(1500);
    await evaluate("document.querySelector('[data-nav-item=library]').click()");
    await until("!!document.querySelector('[data-library-view]')", 'library'); await until("!document.querySelector('[data-splash-brand]')"); await pause(1500);
  };
  const groups = () => evaluate("[...document.querySelectorAll('[data-library-group]')].map(e => e.dataset.libraryGroup)");
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.librarySeries && !!document.querySelector("[data-app-shell]")');
    for (const [id, title, author, more] of [['sabr', 'كتاب الصبر', 'ابن القيم', { tags: ['فقه', 'رقائق'], readingStatus: 'completed', pagesCount: 90 }], ['patience', 'Patience', 'Smith', { tags: ['Law'], readingStatus: 'reading', pagesCount: 300, language: 'English' }],
      ['ep1', 'Great Speeches Volume I', 'Smith', { tags: [] }], ['ep3', 'Great Speeches Volume III', 'Smith', { tags: ['Law'] }], ['paper', 'كتاب ورقي', '', { bookType: 'physical', room: 'غرفة' }]])
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id, title, author, workType: 'book', bookType: 'digital', digitalFormat: 'PDF', categories: [], ...more })})`);
    const one = await evaluate(`window.electronAPI.importDigitalFile({ filePath: ${JSON.stringify(first)}, duplicateAction: 'skip', skipExactDuplicatesOnly: true })`);
    check('the first volume was imported', one.success && one.workId, one.extractedMetadata?.title);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await open();
    check('the line with all, opened and imported is gone', !(await evaluate("!!document.querySelector('[data-recent-view], [data-library-recent]')")));
    await shot('library');

    // From one book.
    const cards = await evaluate("[...document.querySelectorAll('[data-library-book-card]')].map(e => e.getAttribute('aria-label'))");
    const title = cards.find(name => name.includes('المعايير'));
    check('the volume is in the library', !!title, cards);
    const fromBook = lang === 'ar' ? 'إنشاء سلسلة من هذا' : 'Create a series from this';
    await menu(`[data-library-book-card][aria-label=${JSON.stringify(title)}]`, fromBook);
    check('the name is the work, without its part', (await evaluate("document.querySelector('[data-new-series-name]').value")).endsWith('دراسات المعايير الشرعية'), await evaluate("document.querySelector('[data-new-series-name]').value"));
    await click('[data-new-series-create]');
    await until("!!document.querySelector('[data-series-sheet]')"); await pause(600);
    check('a series of one part', (await parts()).length === 1);
    choices.push(files.filter(file => file !== first));
    await click('[data-series-add-toggle]'); await click('[data-series-import]');
    await until("document.querySelectorAll('[data-series-item]').length === 4", 'four parts', 600); await pause(800);
    const numbers = () => evaluate("[...document.querySelectorAll('[data-series-part]')].map(e => e.textContent)");
    check('the other volumes were imported in order', /[1١].*[2٢].*[3٣].*[4٤]/.test((await numbers()).join(' ')), await numbers());
    check('nothing is missing', !(await evaluate("!!document.querySelector('[data-series-missing]')")));
    const order = await parts();
    await click('[data-series-row]:nth-child(1) [data-series-down]'); await pause(500);
    check('moved down', (await parts())[1] === order[0]);
    await evaluate(`(() => { const rows = document.querySelectorAll('[data-series-row]'); const data = new DataTransfer(); rows[3].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data })); rows[0].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data })); rows[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data })); })()`); await pause(800);
    check('dragged to the top', (await parts())[0] === order[3]);
    await click('[data-series-sort]'); await pause(500);
    check('in the order of the parts again', JSON.stringify(await parts()) === JSON.stringify(order));
    await click('[data-series-row]:nth-child(2) [data-series-take]'); await pause(500);
    check('taken out, and named as missing', (await parts()).length === 3 && (await evaluate("document.querySelector('[data-series-missing-part]')?.dataset.seriesMissingPart")) === '2');
    check('the part is offered again', (await evaluate("document.querySelectorAll('[data-series-suggested] [data-series-candidate]').length")) === 1);
    await shot('series-suggested');
    await toast();
    check('undo puts it back where it was', JSON.stringify(await parts()) === JSON.stringify(order));
    await click('[data-series-rename]'); await set('[data-series-sheet-name]', 'دراسات المعايير'); await evaluate("document.querySelector('[data-series-sheet-name]').form.requestSubmit()"); await pause(700);
    const own = (await stored())[0];
    check('renamed', own.name === 'دراسات المعايير');
    await click('[data-series-sheet] [data-list-star]'); await pause(500);
    check('starred', (await evaluate("document.querySelector('[data-series-sheet] [data-list-star]').getAttribute('aria-pressed')")) === 'true');
    await shot('series-full');
    await evaluate("window.electronAPI.personalLists.invoke('create', 'شرعي')");
    await open();
    check('its card has a star, lists and a menu', await evaluate("(() => { const c = document.querySelector('[data-library-series]'); return !!c.querySelector('[data-list-star][aria-pressed=true]') && !!c.querySelector('[data-list-add]') && !!c.querySelector('[data-series-menu]'); })()"));
    check('one entry for four volumes', (await evaluate("[...document.querySelectorAll('[data-library-book-card]')].filter(e => (e.getAttribute('aria-label') || '').includes('المعايير')).length")) === 1, await evaluate("[...document.querySelectorAll('[data-library-book-card]')].map(e => e.getAttribute('aria-label'))"));
    await click('[data-library-series] [data-list-add]'); await click('[data-list-menu] input'); await pause(400);
    const held = await evaluate(`window.electronAPI.personalLists.invoke('membership', 'book', ['book:series-${own.id}'])`);
    check('added to a list', Object.values(held.data)[0].length === 2, held.data);
    await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(300);
    const items = await menu('[data-library-series]');
    check('its menu: edit, add, star, list, delete', items.length >= 5, items);
    await click('[data-list-filter-option=starred]'); await pause(700);
    check('the star filter shows the series alone', (await evaluate("[...document.querySelectorAll('[data-library-book-card]')].map(e => e.dataset.librarySeries ?? e.getAttribute('aria-label'))")).join() === 'lecture-series-' + own.id);
    await click('[data-list-filter-clear]');

    // An empty series, and one BagLib finds.
    await click('[data-library-dialog=more-menu]'); await click('[data-library-new-series]');
    await until("!!document.querySelector('[data-new-series]')");
    check('parts of one work in the library are offered', (await evaluate("[...document.querySelectorAll('[data-new-series-suggestion]')].map(e => e.dataset.newSeriesSuggestion)")).join() === 'Great Speeches');
    await shot('series-new');
    await set('[data-new-series-name]', 'سلسلة لاحقة'); await click('[data-new-series-create]');
    await until("!!document.querySelector('[data-series-sheet-empty]')");
    check('an empty series opens ready to be filled', await evaluate("!!document.querySelector('[data-series-search]')"));
    await open();
    check('it waits in the library', await evaluate("!!document.querySelector('[data-series-empty]')"));
    await shot('series-empty');
    await evaluate("document.querySelector('[data-series-empty]').closest('[data-library-series]').click()"); await set('[data-series-search]', 'الصبر');
    await click('[data-series-results] [data-series-candidate=sabr]'); await pause(700);
    check('a book was added to it by search', (await stored())[1].workIds.join() === 'sabr');
    await click('[data-series-remove]'); await pause(700);
    check('deleted, its book stays', (await stored()).length === 1 && (await evaluate("window.electronAPI.getAllBooks().then(all => all.some(b => b.id === 'sabr'))")));
    await toast();
    check('undo brings it back with its book', (await stored()).find(item => item.name === 'سلسلة لاحقة')?.workIds.join() === 'sabr');
    await evaluate(`window.electronAPI.librarySeries.list().then(all => window.electronAPI.librarySeries.remove(all.find(item => item.name === 'سلسلة لاحقة').id))`);
    await open();
    await click('[data-library-dialog=more-menu]'); await click('[data-library-new-series]'); await click('[data-new-series-suggestion]'); await pause(800);
    check('made from what BagLib found, its gap named', (await parts()).join() === 'ep1,ep3' && (await evaluate("document.querySelector('[data-series-missing-part]').dataset.seriesMissingPart")) === '2');
    check('lectures do not show series of books', (await evaluate('window.electronAPI.lectures.series.list()')).length === 0);

    // Sorting and headings.
    await open();
    const fields = await evaluate("[...document.querySelectorAll('[data-library-sort] option')].map(e => e.value)");
    check('what to sort by', ['tags', 'category', 'author', 'status', 'workType', 'format', 'opened'].every(field => fields.includes(field)), fields);
    const sort = async field => { await set('[data-library-sort] select', field, 'HTMLSelectElement'); await pause(700); };
    await sort('tags');
    check('a list for each tag, the rest last', (await groups()).length >= 3 && (await groups()).at(-1) === 'tags:', await groups());
    check('open at first', await evaluate("[...document.querySelectorAll('[data-group-toggle]')].every(e => e.getAttribute('aria-expanded') === 'true')"));
    await shot('tags');
    const count = () => evaluate("document.querySelectorAll('[data-library-book-card]').length");
    const all = await count();
    await click('[data-group-toggle]');
    check('closed', (await count()) < all && (await groups()).length >= 3);
    await click('[data-group-toggle]');
    check('and opened', (await count()) === all);
    await click('[data-groups-all]');
    check('all closed', (await count()) === 0 && (await groups()).length >= 3);
    await click('[data-groups-all]');
    for (const field of ['author', 'category', 'status', 'workType', 'format', 'language', 'publisher', 'year', 'location']) { await sort(field); check('headings: ' + field, (await groups()).length > 0, await evaluate("[...document.querySelectorAll('[data-group-toggle] bdi')].map(e => e.textContent)")); }
    await sort('status'); await shot('status');
    const down = await groups(); await click('[data-library-sort-direction]'); check('the other way', (await groups()).join() !== down.join());
    await evaluate(`[...document.querySelectorAll('[data-library-controls] button')].find(b => b.getAttribute('aria-label') === ${JSON.stringify(lang === 'ar' ? 'عرض القائمة' : 'List View')} || b.querySelector('.lucide-list'))?.click()`); await pause(700);
    check('headings in the table too', await evaluate("!!document.querySelector('tr[data-library-group]') && !!document.querySelector('[data-library-series-row]')"));
    await shot('table');
    await evaluate("window.electronAPI.settings.saveViewPreferences({ viewMode: 'grid' })");
    await sort('title'); check('one list for the title', (await groups()).length === 0);
    await sort('tags'); await open(); check('kept after a start', (await groups()).length >= 3);
    win.setContentSize(420, 800); await pause(800);
    check('fits a narrow window', await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    await shot('narrow');
    await evaluate("document.querySelector('[data-library-series]').click()"); await until("!!document.querySelector('[data-series-sheet]')"); await pause(600);
    check('the series fits it too', await evaluate("(() => { const d = document.querySelector('[data-series-sheet]'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }); })()"));
    await shot('narrow-series');

    // Opening it from its list.
    win.setContentSize(1300, 900);
    await open();
    await evaluate("document.querySelector('[data-nav-item=notes]').click()");
    await click('[data-notes-tab=lists]'); await click('[data-lists-open=starred]');
    await click(`[data-lists-item-open="book:series-${own.id}"]`);
    await until("!!document.querySelector('[data-series-sheet]')", 'opened from its list', 60).then(() => check('its list opens it', true), async () => { await shot('from-list'); check('its list opens it', false); });
    await evaluate(`window.electronAPI.librarySeries.remove('${own.id}')`);
    check('the files were only read', JSON.stringify(files.map(hash)) === JSON.stringify(before));
    check('no errors', errors.length === 0, errors.slice(0, 2));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} console.error(errors.slice(0, 3)); app.exit(1); });
});
require('../../dist/main/index.js');
