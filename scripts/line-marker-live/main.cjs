// KEY-822 live check of the drawn highlighter; see run.mjs. BAGLIB_MARKER_BEFORE=<folder of an older build> only takes pictures of that build.
const { app, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_MARKER_DIR), evidence = process.env.BAGLIB_MARKER_EVIDENCE;
const { lang, dark, narrow } = JSON.parse(process.env.BAGLIB_MARKER_ARGS), before = process.env.BAGLIB_MARKER_BEFORE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
const root = before ? path.resolve(before) : path.resolve(__dirname, '../..');
app.setPath('userData', directory); app.setAppPath(root);
for (const name of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) dialog[name] = async () => ({ canceled: true, filePaths: [], response: 1 });
const files = JSON.parse(fs.readFileSync(path.join(directory, 'files.json'), 'utf8')), name = `${lang}-${dark ? 'dark' : 'light'}${narrow ? '-narrow' : ''}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false, failures = 0;
app.on('browser-window-created', (_, win) => {
  if (started) return; started = true;
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label, tries = 130) => { for (let i = 0; i < tries; i++) { try { const value = await js(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const check = (label, ok, more) => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, label, more === undefined ? '' : JSON.stringify(more)); };
  const shot = async label => { win.webContents.invalidate(); await pause(350); fs.writeFileSync(path.join(evidence, `${before ? 'before-' : ''}${label}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const send = async (type, x, y, extra = {}) => { win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra }); await pause(40); };
  const click = async (x, y) => { await send('mouseMove', x, y, { button: undefined }); await send('mouseDown', x, y); await send('mouseUp', x, y); await pause(450); };
  const press = async selector => { const at = await until(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`, selector, 40); await click(at.x, at.y); };
  const escape = async () => { for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' }); await pause(350); };
  win.webContents.on('did-finish-load', () => { js("window.electronAPI?.settings.set('onboarding.v1', { seen: true })").catch(() => {}); });
  const openBook = async id => {
    await win.loadURL('app://-/'); await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`, 'the app'); await pause(1000);
    await js("document.querySelector('[data-nav-item=library]').click()"); await pause(1200);
    const read = lang === 'ar' ? 'قراءة' : 'Read';
    await until(`(() => { let e = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === 'Book ${id}'); while (e) { const b = [...e.querySelectorAll('button')].find(b => b.title === '${read}' || b.textContent.trim() === '${read}'); if (b) { b.click(); return true; } e = e.parentElement; } return false; })()`, 'the book ' + id);
    await until("!!document.querySelector('[data-reader-tool-dock]') && !!document.querySelector('.pdf-canvas[data-pdf-painted-at]')", 'the reader', 200); await pause(1200);
  };
  const pageBox = number => js(`(() => { const r = document.querySelector('.pdf-page-container[data-page-number="${number}"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, top: Math.max(r.y, 60), bottom: Math.min(r.bottom, innerHeight - 60) }; })()`);
  const rows = work => js(`window.electronAPI.knowledge.getByWork('${work}').then(rows => rows.map(r => ({ id: r.id, type: r.knowledgeType || r.type, note: r.noteContent, at: JSON.parse(r.location) })))`);
  /** Rows of print on screen: the middle and height of each, from the page's own picture. */
  const print = number => js(`(() => { const page = document.querySelector('.pdf-page-container[data-page-number="${number}"]'), canvas = page.querySelector('.pdf-canvas'), box = page.getBoundingClientRect(); const c = new OffscreenCanvas(canvas.width, canvas.height), g = c.getContext('2d'); g.drawImage(canvas, 0, 0); const w = c.width, h = c.height, d = g.getImageData(0, 0, w, h).data, bands = []; let from = -1;
    for (let y = 0; y < h; y++) { let dark = 0; for (let x = w * .3 | 0; x < w * .7; x += 2) if (d[(y * w + x) * 4] < 130) dark++; const ink = dark / (w * .2) > .02; if (ink && from < 0) from = y; if (!ink && from >= 0) { if (y - from > h * .008) bands.push({ y: box.y + (from + y) / 2 / h * box.height, h: (y - from) / h * box.height }); from = -1; } }
    return bands.filter(b => b.y > 130 && b.y < innerHeight - 130); })()`);
  const drag = async (from, to, { shift = false, wheel = 0, hold = false } = {}) => {
    const modifiers = shift ? ['shift'] : []; await send('mouseMove', from.x, from.y, { modifiers }); await send('mouseDown', from.x, from.y, { modifiers });
    for (let i = 1; i <= 8; i++) await send('mouseMove', from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8 + (shift || i === 8 ? 0 : Math.sin(i) * 5), { modifiers });
    for (let i = 0; i < Math.abs(wheel); i++) { win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(to.x), y: Math.round(to.y), deltaX: 0, deltaY: Math.sign(wheel) * 120 }); await pause(80); }
    if (hold) return; await send('mouseUp', to.x, to.y, { modifiers }); await pause(700);
  };
  (async () => {
    win.setContentSize(narrow ? 760 : 1500, 950); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'start', 250);
    for (const [id, file] of Object.entries(files)) await js(`window.electronAPI.addBook(${JSON.stringify({ id: 'book-' + id, title: 'Book ' + id, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', filePath: file, currentPage: id === 'scan' ? 41 : 24, totalPages: 100, language: lang })})`);
    await js(`window.electronAPI.settings.set('shell.navPinned.v1', true).then(() => { localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${dark ? 'dark' : 'light'}'); })`);
    await openBook('scan');
    win.webContents.send('study:navigate', 'book:book-scan#p=41'); await pause(2500);
    const number = 41; await until(`!!document.querySelector('.pdf-page-container[data-page-number="41"] .pdf-canvas[data-pdf-painted-at]')`, 'page 41'); await pause(900);
    await press('[data-dock-tool=highlight]'); await pause(500);
    if (before) { const box = await pageBox(number); await drag({ x: box.x + box.w * .8, y: 420 }, { x: box.x + box.w * .3, y: 424 }); await shot('scan'); return app.exit(0); }
    check('the drawer opens beside the highlighter', await until("!!document.querySelector('[data-marker-drawer]') && !!document.querySelector('[data-pdf-draw-surface=marker]')", 'the drawer', 40));
    const drawer = await js("(() => { const r = document.querySelector('[data-marker-drawer]').getBoundingClientRect(); return { left: r.left, right: r.right, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, w: r.width }; })()");
    check('the drawer is inside the window', drawer.inside && Math.round(drawer.w) === 208, drawer);
    if (!narrow) check('the drawer leaves the page free', await js("(() => { const d = document.querySelector('[data-marker-drawer]').getBoundingClientRect(), p = document.querySelector('.pdf-page-container[data-page-number=\"41\"]').getBoundingClientRect(); return d.right <= p.left || d.left >= p.right; })()"));
    await shot('drawer');
    const box = await pageBox(number), bands = await print(number);
    check('lines of print on screen', bands.length >= 5, bands.length);
    const colors = ['amber', 'emerald', 'rose'], ends = lang === 'ar' ? [.78, .3] : [.3, .78];
    for (const [index, color] of colors.entries()) {
      const band = bands[1 + index * 2];
      if (await js("!document.querySelector('[data-marker-drawer]')")) await press('[data-dock-color]');
      await press(`[data-marker-color=${color}]`);
      await drag({ x: box.x + box.w * ends[0], y: band.y + 4 }, { x: box.x + box.w * ends[1], y: band.y + 7 });
      const mark = (await rows('book-scan')).find(row => row.at.color === color)?.at;
      const middle = mark && box.y + (mark.from.y + mark.to.y) / 200 * box.h, tall = mark && mark.thickness / 100 * box.w;
      check(`${color}: on its line of print and as tall`, !!mark && Math.abs(middle - band.y) < band.h * .3 && tall > band.h * .6 && tall < band.h * 1.7, mark && { off: Math.round((middle - band.y) * 10) / 10, tall: Math.round(tall), print: Math.round(band.h) });
    }
    check('the highlighter stays in the hand', await js("!!document.querySelector('[data-pdf-draw-surface=marker]')"));
    if (narrow) check('drawing folds the drawer in a narrow window', await js("!document.querySelector('[data-marker-drawer]')"));
    const free = bands[4];
    await drag({ x: box.x + box.w * .3, y: free.y }, { x: box.x + box.w * .6, y: free.y + 60 }, { shift: true });
    const slanted = (await rows('book-scan')).find(row => Math.abs(row.at.to.y - row.at.from.y) > 3);
    check('Shift draws at any angle', !!slanted, slanted?.at);
    const size = await js("JSON.parse(localStorage.getItem('baglib.reader.marker.v1') || '{}').fit !== false");
    await drag({ x: box.x + box.w * .3, y: bands[2].y }, { x: box.x + box.w * .6, y: bands[2].y }, { wheel: 3, hold: true });
    const chosen = await js("JSON.parse(localStorage.getItem('baglib.reader.marker.v1'))"), still = await pageBox(number);
    check('the wheel changes the thickness while drawing, and the page stays', size && chosen.fit === false && Math.abs(still.y - box.y) < 1, chosen);
    await send('mouseUp', box.x + box.w * .6, bands[2].y); await pause(600);
    const kept = await rows('book-scan'); check('five lines are kept', kept.length === 5, kept.length);
    if (await js("!document.querySelector('[data-marker-drawer]')")) await press('[data-dock-color]');
    await press('[data-marker-fit-choice]');
    check('Fit the print is switched on again', await js("JSON.parse(localStorage.getItem('baglib.reader.marker.v1')).fit"));
    await shot('scan');
    // A line is a mark like any other.
    await press('[data-dock-tool=select]'); check('the drawer goes with the tool', await js("!document.querySelector('[data-marker-drawer]') && !document.querySelector('[data-pdf-draw-surface]')"));
    const open = async () => { await click(box.x + box.w * .5, bands[1].y); return js("!!document.querySelector('[data-pdf-mark-popover=marker]')"); };
    check('a press on a line opens it', await open()); await shot('mark');
    const first = kept.find(row => row.at.color === 'amber').id;
    check('no thick frame round it', await js("getComputedStyle(document.activeElement.closest('[data-pdf-mark]') ?? document.querySelector('g[data-pdf-mark]')).outlineStyle") === 'none');
    await js("document.querySelector('[data-pdf-mark-popover] textarea').focus()"); await win.webContents.insertText(lang === 'ar' ? 'ملاحظة على السطر' : 'A note on the line');
    await js("[...document.querySelectorAll('[data-pdf-mark-popover] button')].find(b => b.dataset.markSave !== undefined || /^(Save|حفظ)/.test(b.textContent.trim()))?.click()"); await pause(700);
    check('it takes a note', !!(await rows('book-scan')).find(row => row.id === first)?.note);
    if (await js("!document.querySelector('[data-pdf-mark-popover]')")) await open();
    await js("document.querySelector('[data-pdf-mark-popover] [data-mark-color=violet]').click()"); await pause(600);
    check('its colour changes', (await rows('book-scan')).find(row => row.id === first)?.at.color === 'violet');
    if (await js("!document.querySelector('[data-pdf-mark-popover]')")) await open();
    await js("document.querySelector('[data-pdf-mark-popover] [data-mark-delete]').click()"); await pause(800);
    check('it can be removed', !(await rows('book-scan')).some(row => row.id === first) && await js(`!document.querySelector('[data-pdf-ink="${first}"]')`));
    await escape();
    // On a page with words the same button marks words.
    await openBook('text'); win.webContents.send('study:navigate', 'book:book-text#p=24'); await pause(2500);
    await press('[data-dock-tool=highlight]'); await pause(900);
    check('a page with words: no drawer and no drawing', await js("!document.querySelector('[data-marker-drawer]') && !document.querySelector('[data-pdf-draw-surface]')"));
    const line = await until("(() => { const s = [...document.querySelectorAll('.textLayer span:not(.markedContent)')].map(e => e.getBoundingClientRect()).find(r => r.width > 90 && r.height > 5 && r.top > 160 && r.bottom < innerHeight - 160 && r.left > 0 && r.right < innerWidth); return s && { x: s.x, y: s.y, w: s.width, h: s.height }; })()", 'words', 40);
    await drag({ x: line.x + 3, y: line.y + line.h / 2 }, { x: line.x + line.w - 3, y: line.y + line.h / 2 }); await pause(900);
    check('a page with words: the words are marked', (await rows('book-text')).some(row => row.type === 'highlight' && row.at.rects?.length), (await rows('book-text')).length);
    console.log(failures ? `FAIL ${failures} faults` : 'PASS all'); app.exit(failures ? 1 : 0);
  })().catch(async error => { console.log('FAIL', error.message); await shot('fault').catch(() => {}); app.exit(1); });
});
require(path.join(root, require(path.join(root, 'package.json')).main));
