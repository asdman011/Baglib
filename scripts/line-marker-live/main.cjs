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
    // KEY-828: the toolbar stands at the window's far edge; it can be left beside the page, which it then follows, or over it.
    if (!before) {
      const rtl = lang === 'ar';
      const dock = () => js(`(() => { const e = document.querySelector('[data-reader-tool-dock]'), r = e.getBoundingClientRect(), a = e.offsetParent.getBoundingClientRect(), g = e.querySelector('[data-dock-grip]').getBoundingClientRect(), p = document.querySelector('.pdf-page-container[data-page-number="41"]').getBoundingClientRect(); return { placed: e.dataset.dockPlaced, edge: Math.round(${rtl} ? a.right - r.right : r.left - a.left), gap: Math.round(${rtl} ? r.left - p.right : p.left - r.right), x: g.x + g.width / 2, y: g.y + g.height / 2, l: r.left, t: r.top, page: [p.left, p.right] }; })()`);
      const pull = async dx => { const at = await dock(); await drag({ x: at.x, y: at.y }, { x: at.x + dx, y: at.y }); await pause(1100); return dock(); };
      const first = await dock(); check('the toolbar stands at the far edge', first.placed === 'default' && first.edge === 12, first); await shot('toolbar');
      const way = rtl ? -1 : 1;
      if (!narrow) {
        const near = await pull(way * (first.gap - 24)); check('left beside the page, it sticks to it', near.placed === 'page' && Math.abs(near.gap - 16) <= 3, near); await shot('toolbar-page');
        const middle = { x: (near.page[0] + near.page[1]) / 2, y: 400 };
        const zoom = async deltaY => { win.webContents.sendInputEvent({ type: 'mouseWheel', ...middle, x: Math.round(middle.x), deltaX: 0, deltaY, modifiers: ['control'] }); await pause(1800); };
        await zoom(-120); const out = await dock(); check('it follows the page when it is zoomed', out.placed === 'page' && Math.abs(out.page[0] - near.page[0]) > 5 && Math.abs(out.gap - 16) <= 4, out);
        await zoom(120); const over = await pull(way * 300); check('it can stand over the page', over.placed === 'moved' && over.gap < -100, over); await shot('toolbar-over');
      }
      await press('[data-dock-options]'); await js("document.querySelector('[data-menu-action=dock-reset-position]')?.click()"); await pause(600);
      const back = await dock(); check('Reset position puts it back at the edge', back.placed === 'default' && back.edge === 12 && Math.abs(back.t - first.t) < 2, back);
      await press('[data-reader-tool-dock] [data-dock-tool=select]');
    }
    await press('[data-dock-tool=highlight]'); await pause(500);
    if (before) { const box = await pageBox(number); await drag({ x: box.x + box.w * .8, y: 420 }, { x: box.x + box.w * .3, y: 424 }); await shot('scan'); return app.exit(0); }
    check('the highlighter draws, and no menu comes by itself', await until("!!document.querySelector('[data-pdf-draw-surface=marker]')", 'the drawing surface', 40) && await js("!document.querySelector('[data-dock-color-panel]')"));
    const panel = async () => { if (await js("!document.querySelector('[data-dock-color-panel]')")) await press('[data-dock-color]'); };
    const fill = (selector, value) => js(`(() => { const e = document.querySelector('${selector}'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${value}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await panel();
    const drawer = await js("(() => { const p = document.querySelector('[data-dock-color-panel]'), r = p.getBoundingClientRect(), b = document.querySelector('[data-dock-color]').getBoundingClientRect(), d = document.querySelector('[data-reader-tool-dock]').getBoundingClientRect(); return { inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top > 60, beside: r.left >= d.right || r.right <= d.left, level: b.top < r.bottom && b.bottom > r.top, colours: p.querySelectorAll('[data-markup-color]').length, opacity: !!p.querySelector('[data-ink-opacity]'), thickness: !!p.querySelector('[data-ink-thickness]') }; })()");
    check('the colour button has colour, opacity and thickness, beside it', drawer.inside && drawer.beside && drawer.level && drawer.colours === 5 && drawer.opacity && drawer.thickness, drawer);
    await shot('drawer');
    const box = await pageBox(number), bands = await print(number);
    check('lines of print on screen', bands.length >= 5, bands.length);
    const colors = ['amber', 'emerald', 'rose'], ends = lang === 'ar' ? [.78, .3] : [.3, .78];
    for (const [index, color] of colors.entries()) {
      const band = bands[1 + index * 2];
      await panel(); await press(`[data-markup-color=${color}]`);
      await drag({ x: box.x + box.w * ends[0], y: band.y + 4 }, { x: box.x + box.w * ends[1], y: band.y + 7 });
      const mark = (await rows('book-scan')).find(row => row.at.color === color)?.at;
      const middle = mark && box.y + (mark.from.y + mark.to.y) / 200 * box.h, tall = mark && mark.thickness / 100 * box.w;
      check(`${color}: on its line of print and as tall`, !!mark && Math.abs(middle - band.y) < band.h * .3 && tall > band.h * .6 && tall < band.h * 1.7, mark && { off: Math.round((middle - band.y) * 10) / 10, tall: Math.round(tall), print: Math.round(band.h) });
    }
    check('the highlighter stays in the hand', await js("!!document.querySelector('[data-pdf-draw-surface=marker]')"));
    check('drawing folds the colours', await js("!document.querySelector('[data-dock-color-panel]')"));
    // The file is saved a moment after a line, which refreshes the page: the highlighter must not drop from the hand.
    await js("window.__gone = 0; window.__watch = setInterval(() => { if (!document.querySelector('.pdf-page-container[data-page-number=\"41\"] [data-pdf-draw-surface=marker]')) window.__gone++; }, 15); 0");
    const holds = await until("window.electronAPI.materialSave.status('book-scan').then(s => s.ok && !s.data.pending && !!s.data.lastSavedAt)", 'the file is saved', 60); await pause(2500);
    check('it stays there while the file is saved', holds && await js('clearInterval(window.__watch); window.__gone') === 0, await js('window.__gone'));
    const free = bands[4];
    await panel(); await fill('[data-ink-opacity]', .6); await drag({ x: box.x + box.w * .3, y: free.y }, { x: box.x + box.w * .6, y: free.y + 60 });
    const slanted = (await rows('book-scan')).find(row => Math.abs(row.at.to.y - row.at.from.y) > 3);
    check('a slanted stroke becomes a free line, without a key', !!slanted && slanted.at.to.y > slanted.at.from.y && slanted.at.opacity === .6, slanted?.at); await shot('slanted');
    await panel(); await fill('[data-ink-opacity]', 1);
    const size = await js("JSON.parse(localStorage.getItem('baglib.reader.marker.v1') || '{}').fit !== false");
    await drag({ x: box.x + box.w * .3, y: bands[2].y }, { x: box.x + box.w * .6, y: bands[2].y }, { wheel: 3, hold: true });
    const chosen = await js("JSON.parse(localStorage.getItem('baglib.reader.marker.v1'))"), still = await pageBox(number);
    check('the wheel changes the thickness while drawing, and the page stays', size && chosen.fit === false && Math.abs(still.y - box.y) < 1, chosen);
    await send('mouseUp', box.x + box.w * .6, bands[2].y); await pause(600);
    const kept = await rows('book-scan'); check('five lines are kept', kept.length === 5, kept.length);
    await panel(); await press('[data-marker-fit-choice]');
    check('Fit the print is switched on again', await js("JSON.parse(localStorage.getItem('baglib.reader.marker.v1')).fit"));
    await shot('scan');
    // A line is a mark like any other.
    // With the highlighter in the hand a press on a line opens it, and draws nothing.
    await escape();
    await click(box.x + box.w * .5, bands[1].y); check('with the highlighter in the hand a press on a line opens its bar', await js("!!document.querySelector('[data-highlight-bar]') && !!document.querySelector('[data-pdf-draw-surface=marker]')")); await shot('mark-inking');
    await click(slanted ? box.x + (slanted.at.from.x + slanted.at.to.x) / 200 * box.w : 0, slanted ? box.y + (slanted.at.from.y + slanted.at.to.y) / 200 * box.h : 0);
    check('also on a slanted one', await js("document.querySelectorAll('[data-highlight-bar]').length === 1") && (await rows('book-scan')).length === 5);
    await click(box.x + box.w * .1, bands[1].y); check('a press beside it puts the bar away', await js("!document.querySelector('[data-highlight-bar]')") && (await rows('book-scan')).length === 5);
    await press('[data-dock-tool=select]'); check('the drawing ends with the tool', await js("!document.querySelector('[data-pdf-draw-surface]')"));
    const open = async () => { await click(box.x + box.w * .5, bands[1].y); return js("!!document.querySelector('[data-pdf-mark-popover=marker]')"); };
    const bar = "document.querySelector('[data-highlight-bar]')", closed = async why => { await pause(500); check(`the small bar stays away: ${why}`, await js(`!${bar} && !document.querySelector('[data-pdf-mark-popover]')`)); };
    await closed('after drawing');
    await send('mouseMove', box.x + box.w * .5, bands[1].y, { button: undefined }); await closed('the mouse over a line');
    await click(box.x + box.w * .1, bands[1].y); await closed('a click beside it');
    check('a press on a line opens the small bar', await open() && await js(`${bar}?.querySelectorAll('button').length === 3`)); await shot('mark');
    const spot = await js(`(() => { const b = ${bar}.getBoundingClientRect(), m = document.querySelector('g[data-mark-id="' + ${JSON.stringify('ID')} + '"]')?.getBoundingClientRect(); return { b: b.top, m: m?.bottom, middle: b.x + b.width / 2 - (m ? m.x + m.width / 2 : 0), inside: b.left >= 0 && b.right <= innerWidth }; })()`.replace('ID', kept.find(row => row.at.color === 'amber').id));
    check('right under the line, in its middle', spot.b >= spot.m && spot.b - spot.m < 14 && Math.abs(spot.middle) < 3 && spot.inside, spot);
    const first = kept.find(row => row.at.color === 'amber').id;
    check('no blue frame round it', await js(`getComputedStyle(document.querySelector('g[data-mark-id="${first}"]')).outlineStyle`) === 'none');
    const row = async id => (await rows('book-scan')).find(entry => entry.id === id)?.at;
    const slide = (name, value) => js(`(() => { const e = document.querySelector('[data-mark-${name}]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${value}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await press('[data-mark-colors]'); await shot('mark-colours');
    check('the colours fit in the window', await js("(() => { const r = document.querySelector('[data-mark-ink]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()"));
    const was = await row(first), barTop = await js(`${bar}.getBoundingClientRect().top`); await slide('opacity', .4); await slide('thickness', 6); await pause(150);
    check('strength and thickness are seen at once, and the bar stays still', await js(`document.querySelector('[data-pdf-ink="${first}"] polygon').getAttribute('opacity')`) === '0.4' && await js(`${bar}.getBoundingClientRect().top`) === barTop);
    await pause(800); const now = await row(first); check('and kept', now.opacity === .4 && now.thickness === 6 && now.box.height > was.box.height, { opacity: now.opacity, thickness: now.thickness });
    await shot('mark-changed');
    await press('[data-mark-ink] [data-mark-color=violet]'); await pause(500); check('its colour changes, the rest stays', await row(first).then(at => at.color === 'violet' && at.opacity === .4 && at.thickness === 6));
    await press('[data-pdf-mark-popover] [data-mark-comment]'); check('the first button opens the box every comment has, ready to write', await until(`!!document.querySelector('[data-comment-window="${first}"]') && !document.querySelector('[data-mark-tab]') && !!document.activeElement.closest('[data-note-window]')`, 'the comment box', 20));
    await win.webContents.insertText(lang === 'ar' ? 'ملاحظة على السطر' : 'A note on the line'); await pause(1500); await shot('mark-comment');
    check('its words are kept with the line', !!(await rows('book-scan')).find(row => row.id === first)?.note);
    await press(`[data-comment-window="${first}"] [data-note-close]`); await pause(300);
    await press(`[data-comment-icon="${first}"]`); check('the line has a sign that opens it again', await until(`(document.querySelector('[data-comment-window="${first}"] .cm-content, [data-comment-window="${first}"] textarea')?.innerText || document.querySelector('[data-comment-window="${first}"] textarea')?.value || '').length > 5`, 'the comment', 20));
    await press(`[data-comment-window="${first}"] [data-note-close]`); await pause(300); await shot('mark-sign');
    // The lines are in the file, as another PDF program sees it.
    await escape(); const wrote = await js("window.electronAPI.materialSave.save('book-scan').catch(error => String(error))"); await pause(500);
    const seen = JSON.parse(require('node:child_process').execFileSync(path.resolve('.baglib-data/pdf-engine/venv/Scripts/python.exe'), ['-I', path.join(__dirname, 'render.py'), files.scan, '41', path.join(evidence, `in-the-pdf-${name}.png`)], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }));
    check('the PDF itself holds the five lines', seen.filter(mark => mark.type === 'Highlight' && mark.by === 'BagLib' && mark.corners === 4).length === 5 && seen.some(mark => mark.opacity === .4), { wrote, seen });
    await pause(1500); check('and the page still shows each once', await js("document.querySelectorAll('[data-pdf-ink]').length === 5 && !document.querySelector('[data-pdf-embedded-mark]')"));
    await escape(); if (await js(`!${bar}`)) await open();
    await press('[data-highlight-bar] [data-mark-delete]'); await pause(800);
    check('it can be removed', !(await rows('book-scan')).some(row => row.id === first) && await js(`!document.querySelector('[data-pdf-ink="${first}"]')`));
    await escape();
    // On a page with words the same button marks words.
    await openBook('text'); win.webContents.send('study:navigate', 'book:book-text#p=24'); await pause(2500);
    await press('[data-dock-tool=highlight]'); await pause(900);
    check('a page with words: no menu and no drawing', await js("!document.querySelector('[data-dock-color-panel]') && !document.querySelector('[data-pdf-draw-surface]')"));
    await panel(); await fill('[data-ink-opacity]', .7); await fill('[data-ink-thickness]', 80); await shot('words-ink');
    const line = await until("(() => { const s = [...document.querySelectorAll('.textLayer span:not(.markedContent)')].map(e => e.getBoundingClientRect()).find(r => r.width > 90 && r.height > 5 && r.top > 160 && r.bottom < innerHeight - 160 && r.left > 0 && r.right < innerWidth); return s && { x: s.x, y: s.y, w: s.width, h: s.height }; })()", 'words', 40);
    await drag({ x: line.x + 3, y: line.y + line.h / 2 }, { x: line.x + line.w - 3, y: line.y + line.h / 2 }); await pause(900);
    check('a page with words: the words are marked', (await rows('book-text')).some(row => row.type === 'highlight' && row.at.rects?.length), (await rows('book-text')).length);
    check('the words take the chosen opacity and thickness', await rows('book-text').then(all => { const at = all.find(row => row.type === 'highlight')?.at; return at?.opacity === .7 && at.thickness === 80; }));
    await closed('after highlighting words');
    if (await js("document.querySelector('[data-dock-tool=highlight]').getAttribute('aria-pressed') !== 'true'")) await press('[data-dock-tool=highlight]');
    await click(line.x + line.w / 2, line.y + line.h / 2); check('with the highlighter in the hand a press on marked words opens the bar', await js(`!!${bar}`)); await escape(); await closed('after Escape');
    if (await js("document.querySelector('[data-dock-tool=highlight]').getAttribute('aria-pressed') === 'true'")) await press('[data-dock-tool=select]');
    const words = (await rows('book-text')).find(row => row.type === 'highlight'), at = await js(`(() => { const r = document.querySelector('.pdf-highlight-rect[data-mark-id="${words.id}"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await click(line.x + line.w / 2, line.y + line.h * 3.2); await closed('a click elsewhere on the page');
    await click(at.x, at.y); check('a press on marked words opens the small bar', await js(`${bar}?.querySelectorAll('button').length === 3`));
    check('no blue frame round the words', await js(`getComputedStyle(document.querySelector('.pdf-highlight-rect[data-mark-id="${words.id}"]')).outlineStyle`) === 'none'); await shot('words');
    await press('[data-mark-colors]'); await slide('opacity', .8); await slide('thickness', 60); await pause(900); await shot('words-colours');
    const changed = (await rows('book-text')).find(row => row.id === words.id).at; check('words: strength and thickness are kept', changed.opacity === .8 && changed.thickness === 60, { opacity: changed.opacity, thickness: changed.thickness });
    await press('[data-highlight-bar] [data-mark-comment]'); await pause(700); check('words: the first button begins a comment', await js(`!${bar} && !!document.activeElement?.matches('textarea, [contenteditable=true]')`)); await shot('words-comment');
    console.log(failures ? `FAIL ${failures} faults` : 'PASS all'); app.exit(failures ? 1 : 0);
  })().catch(async error => { console.log('FAIL', error.message); await shot('fault').catch(() => {}); app.exit(1); });
});
require(path.join(root, require(path.join(root, 'package.json')).main));
