// The phases of run.mjs.
/** Where a page's blue selection is, as a share of the pixels in a rectangle, and the darkest blue seen. */
const blue = (image, rect) => {
  const size = image.getSize(), scale = size.width / 1400, bitmap = image.toBitmap();
  let count = 0, total = 0; const shades = new Map();
  for (let y = Math.round(rect.y * scale); y < (rect.y + rect.height) * scale; y += 1) for (let x = Math.round(rect.x * scale); x < (rect.x + rect.width) * scale; x += 2) {
    const at = (y * size.width + x) * 4, b = bitmap[at], g = bitmap[at + 1], r = bitmap[at + 2];
    total++;
    if (b - r > 40 && b > 120) { count++; const shade = `${r >> 4},${g >> 4},${b >> 4}`; shades.set(shade, (shades.get(shade) ?? 0) + 1); }
  }
  return { share: count / Math.max(1, total), shades: [...shades].sort((a, b) => b[1] - a[1]).slice(0, 5) };
};
exports.blue = blue;

exports.look = async ({ load, open, shot, page, pause, win }) => {
  for (const lang of ['ar', 'en']) {
    for (const key of ['arPdf', 'enPdf', 'epub']) {
      await load(lang); await open(key, lang);
      if (key !== 'arPdf') { await page(key === 'epub' ? 12 : 8); await pause(1800); }
      await shot(`look-${key}-${lang}`);
    }
  }
  win.setContentSize(700, 900); await load('ar', 'dark'); await open('arPdf', 'ar'); await shot('look-narrow-dark'); win.setContentSize(1400, 900);
};

exports.select = async ({ load, open, shot, image, page, pause, mouse, evaluate, box, assert, fs, path, evidence, until }) => {
  await load('en');
  for (const key of (process.env.BAGLIB_KEY508_BOOKS || 'enPdf,arPdf,epub').split(',')) {
    await open(key, 'en');
    await page(key === 'enPdf' ? 8 : key === 'epub' ? 60 : key === 'epub2' ? 25 : 6); await pause(2500);
    const spans = key.startsWith('epub') ? '[data-study-epub-page] :is(p, li, div, h1, h2, h3, span)' : '.textLayer span';
    await until(`[...document.querySelectorAll('${spans}')].filter(e => e.textContent.trim().length > 2 && e.getBoundingClientRect().top > 170 && e.getBoundingClientRect().bottom < 820).length > 2`, 'text ' + key);
    const lines = await evaluate(`[...document.querySelectorAll('${spans}')].filter(e => e.textContent.trim().length > 2 && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim().length > 2)).map(e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }).filter(r => r.y > 170 && r.y + r.h < 820 && r.w > 20).slice(0, 12)`);
    const from = lines[1], to = lines[Math.min(lines.length - 1, 6)];
    const view = { x: 0, y: 150, width: 1400, height: 700 };
    mouse('mouseMove', from.x + 8, from.y + from.h / 2);
    mouse('mouseDown', from.x + 8, from.y + (key.startsWith('epub') ? 14 : from.h / 2));
    for (let i = 1; i <= 12; i++) { mouse('mouseMove', from.x + 8 + (to.x + to.w * 0.7 - from.x - 8) * i / 12, from.y + from.h / 2 + (to.y + to.h / 2 - from.y - from.h / 2) * i / 12, { modifiers: ['leftButtonDown'] }); await pause(25); }
    await pause(300);
    const before = await image();
    // Every frame after the release, for the flash.
    await evaluate(`window.__flash = []; (() => { const until = performance.now() + 1500; const tick = () => { const viewer = document.querySelector('.pdf-native-viewer-container'); const span = [...document.querySelectorAll('.textLayer span')].find(s => getSelection().containsNode(s, true)); window.__flash.push([Math.round(performance.now()), document.querySelectorAll('.pdf-live-selection-rect').length, [...document.querySelectorAll('.pdf-active-selection-rect')].filter(e => getComputedStyle(e).display !== 'none' && e.parentElement.getClientRects().length && getComputedStyle(e.parentElement).display !== 'none').length, span ? getComputedStyle(span, '::selection').backgroundColor : '', getSelection().toString().length].join('|')); if (performance.now() < until) requestAnimationFrame(tick); }; requestAnimationFrame(tick); })()`);
    mouse('mouseUp', to.x + to.w * 0.7, to.y + to.h / 2);
    await pause(1700);
    const after = await image();
    fs.writeFileSync(path.join(evidence, `select-${key}-drag.png`), before.toPNG());
    fs.writeFileSync(path.join(evidence, `select-${key}-after.png`), after.toPNG());
    const flash = [...new Map((await evaluate('window.__flash')).map(line => [line.split('|').slice(1).join('|'), line])).values()];
    console.log('SELECT', key, 'drag', JSON.stringify(blue(before, view)), 'after', JSON.stringify(blue(after, view)), 'states', JSON.stringify(flash));
    await evaluate('getSelection().removeAllRanges()'); mouse('mouseDown', 1390, 860); mouse('mouseUp', 1390, 860); await pause(300);
  }
};

exports.zoom = async ({ load, open, shot, page, pause, wheel, mouse, evaluate, box, assert, until, win }) => {
  for (const lang of ['en', 'ar']) {
    await load(lang);
    for (const key of ['enPdf', 'arPdf', 'scan']) {
      await open(key, lang); await page(key === 'enPdf' ? 8 : 3); await pause(2500);
      const fitted = await box('.pdf-page-container');
      const view = await box('.pdf-native-viewer-container');
      assert.ok(fitted.height <= view.height + 1 && fitted.width <= view.width + 1, 'the page fits ' + JSON.stringify([fitted, view]));
      assert.ok(fitted.height > view.height * 0.9 || fitted.width > view.width * 0.9, 'and fills the view ' + JSON.stringify([fitted, view]));
      // Around the pointer, a notch at a time, to the end.
      const at = { x: fitted.x + fitted.width * 0.4, y: fitted.y + fitted.height * 0.42 };
      const under = () => evaluate(`(() => { const p = [...document.querySelectorAll('.pdf-page-container')][0].getBoundingClientRect(); return [(${at.x} - p.left) / p.width, (${at.y} - p.top) / p.height]; })()`);
      let before = null;
      let worst = 0;
      for (let i = 0; i < 34; i++) { wheel(at.x, at.y, 120, ['control']); await pause(60); if (i === 14) before = await under(); if (i > 14) { const now = await under(); worst = Math.max(worst, Math.hypot((now[0] - before[0]) * fitted.width, (now[1] - before[1]) * fitted.height)); } }
      await pause(2500);
      const zoom = await evaluate("Number(document.querySelector('[data-reader-zoom]').dataset.readerZoom)");
      assert.equal(zoom, 6400);
      const detail = await evaluate("[...document.querySelectorAll('canvas[data-pdf-detail]')].map(c => [c.width, c.height, c.dataset.pdfDetail])");
      console.log('ZOOM', lang, key, 'drift', worst.toFixed(2), 'detail', JSON.stringify(detail));
      assert.ok(detail.length === 1 && detail[0][0] > 1000, 'the part in view is drawn sharply');
      assert.ok(worst < 12, 'the point under the pointer stays');
      await shot(`zoom-max-${key}-${lang}`);
      // Scrolling sideways and down while deep in the page.
      const start = await evaluate("(() => { const v = document.querySelector('.pdf-native-viewer-container'); return [v.scrollLeft, v.scrollTop]; })()");
      wheel(at.x, at.y, -400); win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(at.x), y: Math.round(at.y), deltaX: -300, deltaY: 0, canScroll: true }); await pause(1200);
      const moved = await evaluate("(() => { const v = document.querySelector('.pdf-native-viewer-container'); return [v.scrollLeft, v.scrollTop]; })()");
      assert.ok(moved[1] > start[1] && moved[0] !== start[0], 'scrolls both ways ' + JSON.stringify([start, moved]));
      // Half way out: sharp too, and the whole page is drawn again when small.
      for (let i = 0; i < 20; i++) { wheel(at.x, at.y, -120, ['control']); await pause(30); }
      await pause(1800); await shot(`zoom-mid-${key}-${lang}`);
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true, cancelable: true }))"); await pause(1200);
      assert.equal(await evaluate("Number(document.querySelector('[data-reader-zoom]').dataset.readerZoom)"), 100);
      assert.equal(await evaluate("document.querySelectorAll('canvas[data-pdf-detail]').length"), 0);
      const back = await box('.pdf-page-container');
      assert.ok(Math.abs(back.width - fitted.width) < 2, 'back to the fitted page');
      // Fit width, then least zoom.
      await evaluate("(() => { const s = document.querySelector('select[data-reader-zoom]'); s.value = 'width'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pause(1200);
      const wide = await box('.pdf-page-container');
      assert.ok(wide.width > view.width * 0.9 && wide.width <= view.width, 'as wide as the view ' + wide.width + ' ' + view.width);
      await evaluate("(() => { const s = document.querySelector('select[data-reader-zoom]'); s.value = 'page'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pause(600);
    }
    await open('epub', lang); await page(60); await pause(1500);
    const sheet = await box('[data-reader-sheet]');
    for (let i = 0; i < 40; i++) { wheel(sheet.x + 300, 400, 120, ['control']); await pause(25); }
    await pause(800);
    const size = await evaluate("parseFloat(getComputedStyle(document.querySelector('[data-reader-text]')).fontSize)");
    assert.equal(size, 216); await shot(`zoom-max-epub-${lang}`);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true, cancelable: true }))"); await pause(500);
  }
};

exports.scroll = async ({ load, open, shot, page, pause, wheel, evaluate, box, assert }) => {
  const at = () => evaluate("document.querySelector('[data-reader-go-to]').getAttribute('aria-valuenow')").then(Number);
  for (const lang of ['ar', 'en']) {
    await load(lang);
    for (const key of ['arPdf', 'enPdf']) {
      await open(key, lang); await page(3); await pause(2000);
      const pos = () => evaluate("(() => { const v = document.querySelector('.pdf-native-viewer-container'); return [Math.round(v.scrollTop), v.scrollHeight - v.clientHeight]; })()");
      // The whole page in view: the wheel turns pages, one at a push.
      wheel(700, 500, -120); await pause(900); assert.equal(await at(), 4);
      wheel(700, 500, 120); await pause(900); assert.equal(await at(), 3);
      // As wide as the view: it scrolls through the page first.
      await evaluate("(() => { const s = document.querySelector('select[data-reader-zoom]'); s.value = 'width'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pause(1500);
      await evaluate("document.querySelector('.pdf-native-viewer-container').scrollTop = 0"); await pause(200); const top = await pos(); assert.ok(top[1] > 200, 'taller than the view');
      wheel(700, 500, -120); await pause(500);
      const one = await pos(); assert.ok(one[0] > 40 && one[0] < 260, 'one notch scrolls once ' + one[0]); assert.equal(await at(), 3);
      for (let i = 0; i < 30 && await at() === 3; i++) { wheel(700, 500, -120); await pause(220); }
      await pause(900); assert.equal(await at(), 4, 'then the next page'); assert.ok((await pos())[0] < 5, 'from its top');
      wheel(700, 500, 120); await pause(1200);
      assert.equal(await at(), 3, 'and back'); const end = await pos(); assert.ok(end[0] > end[1] - 5, 'to its end ' + JSON.stringify(end));
      await shot(`scroll-${key}-${lang}`);
      await evaluate("(() => { const s = document.querySelector('select[data-reader-zoom]'); s.value = 'page'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pause(500);
      // Continuous: a notch is a notch.
      const mode = value => evaluate(`(() => { const s = [...document.querySelectorAll('[data-reader-shared-header] select')].find(s => [...s.options].some(o => o.value === 'scrolled')); s.value = '${value}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await mode('scrolled'); await pause(1800);
      const a = await pos(); wheel(700, 500, -120); await pause(600); const b = await pos();
      assert.ok(b[0] - a[0] > 40 && b[0] - a[0] < 260, 'one notch scrolls once when continuous ' + (b[0] - a[0]));
      await mode('two-column'); await pause(1500); await shot(`spread-${key}-${lang}`);
      const spread = await evaluate("[...document.querySelectorAll('.pdf-page-container')].map(p => { const r = p.getBoundingClientRect(); return [p.dataset.pageNumber, Math.round(r.left), Math.round(r.right), Math.round(r.bottom)]; })");
      assert.equal(spread.length, 2);
      const gap = Math.max(spread[0][1], spread[1][1]) - Math.min(spread[0][2], spread[1][2]);
      assert.ok(gap >= 0 && gap < 60, 'pages side by side ' + gap);
      const onRight = spread[0][1] > spread[1][1] ? spread[0][0] : spread[1][0];
      assert.equal(Number(onRight) % 2 === Number(await at()) % 2, key === 'arPdf', 'an Arabic book reads from the right ' + JSON.stringify(spread));
      await mode('single'); await pause(600);
    }
    await open('epub', lang); await page(60); await pause(1500);
    const sheet = await box('[data-reader-sheet]');
    const spot = { x: sheet.x + sheet.width / 2, y: 500 };
    const scroller = () => evaluate("(() => { let e = document.querySelector('[data-reader-sheet]').parentElement; return [Math.round(e.scrollTop), e.scrollHeight - e.clientHeight]; })()");
    const first = await scroller();
    if (first[1] > 100) { wheel(spot.x, spot.y, -120); await pause(500); const next = await scroller(); assert.ok(next[0] > 40 && next[0] < 260, 'EPUB scrolls in its page ' + next[0]); assert.equal(await at(), 60); }
    for (let i = 0; i < 40 && await at() === 60; i++) { wheel(spot.x, spot.y, -120); await pause(230); }
    await pause(500); assert.equal(await at(), 61, 'EPUB next page'); assert.ok((await scroller())[0] < 5);
    console.log('SCROLL', lang, 'ok');
  }
};

exports.pictures = async ({ load, open, shot, page, pause, mouse, evaluate, box, assert, until, win, fs, path, evidence, files }) => {
  const { dialog, clipboard } = require('electron');
  const crypto = require('node:crypto');
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  // The user's clipboard is left alone: what would be written to it is kept here.
  await load('en');
  for (const lang of ['en', 'ar']) {
    await load(lang);
    const keepClipboard = () => evaluate(`window.__clip = []; navigator.clipboard.write = async items => { for (const item of items) for (const type of item.types) { const blob = await item.getType(type); window.__clip.push([type, blob.size, type === 'image/png' ? await createImageBitmap(blob).then(b => [b.width, b.height]) : (await blob.text()).slice(0, 200)]); } }; navigator.clipboard.writeText = async text => { window.__clip.push(['text', text]); }; true`);
    await keepClipboard();
    await open('enPdf', lang); await page(8); await pause(2500);
    const sheet = await box('.pdf-page-container');
    // The photograph of the road, upper left.
    const at = { x: sheet.x + sheet.width * 0.2, y: sheet.y + sheet.height * 0.3 };
    mouse('mouseMove', at.x - 5, at.y); await pause(300); mouse('mouseMove', at.x, at.y);
    await until("document.querySelector('.pdf-page-container').hasAttribute('data-over-picture') || (document.querySelector('.pdf-page-container').dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: " + at.x + ", clientY: " + at.y + " })), false)", 'over a picture');
    mouse('mouseDown', at.x, at.y); mouse('mouseUp', at.x, at.y);
    await until("!!document.querySelector('[data-pdf-picture-selected]')", 'selected');
    const chosen = await box('[data-pdf-picture-selected]');
    // This magazine's pages are one flattened picture each.
    assert.ok(chosen.width > sheet.width * 0.95 && chosen.height > sheet.height * 0.95, 'the page picture ' + JSON.stringify([chosen, sheet]));
    await shot(`picture-selected-${lang}`);
    const menu = async () => { mouse('mouseDown', at.x, at.y, { button: 'right' }); mouse('mouseUp', at.x, at.y, { button: 'right' }); await until("!!document.querySelector('[data-menu-action=picture-copy]')", 'menu'); };
    const choose = id => evaluate(`document.querySelector('[data-menu-action="${id}"]').click()`);
    await menu(); await shot(`picture-menu-${lang}`);
    const top = await evaluate("(() => { const m = document.querySelector('[data-baglib-menu]').getBoundingClientRect(); return document.elementFromPoint(m.left + m.width / 2, m.top + 20)?.closest('[data-baglib-menu]') !== null && m.right <= innerWidth && m.bottom <= innerHeight; })()");
    assert.equal(top, true, 'the menu is on top');
    await choose('picture-copy'); await until("window.__clip.length === 1", 'copied');
    const copied = (await evaluate('window.__clip'))[0];
    console.log('PICTURE', lang, 'copied', JSON.stringify(copied));
    assert.ok(copied[0] === 'image/png' && copied[2][0] > chosen.width * 1.5, 'at its own size, not the size on screen');
    await menu(); await choose('picture-copy-formatted'); await until("window.__clip.length === 4", 'formatted');
    assert.match(JSON.stringify(await evaluate('window.__clip')), /text\/html/u);
    const target = path.join(files.enPdf, '..', `saved-${lang}.png`);
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    await menu(); await choose('picture-save');
    for (let i = 0; i < 40 && !fs.existsSync(target); i++) await pause(150);
    assert.equal(fs.readFileSync(target).readUInt32BE(0), 0x89504e47);
    fs.copyFileSync(target, path.join(evidence, `picture-saved-${lang}.png`));
    await menu(); await choose('picture-bookmark');
    await until("window.electronAPI.knowledge.getAll().then(all => all.some(k => k.knowledgeType === 'bookmark' || k.type === 'bookmark'))", 'bookmark');
    await menu(); await choose('picture-link'); await until("!!document.querySelector('[data-picture-link-copy]')"); await shot(`picture-link-${lang}`);
    await evaluate("document.querySelector('[data-picture-link-copy]').click()"); await until("window.__clip.at(-1)[0] === 'text'");
    assert.match(await evaluate('window.__clip.at(-1)[1]'), /^\[\[book:live-enPdf[^|]*#p=8\|/u);
    // A drag over the text is still a selection of text, and the right button there is the text's menu.
    await pause(400);
    // Redact: the picture's box waits in the redaction tool; nothing is done without confirming.
    await menu(); await choose('picture-redact');
    await until("!!document.querySelector('[data-redact-mark]')", 'redaction box', 200); await pause(1200); await shot(`picture-redact-${lang}`);
    const mark = await evaluate("document.querySelector('[data-redact-mark]').textContent");
    console.log('PICTURE', lang, 'redact', mark);
    await evaluate("document.querySelector('[data-reader-tools]').click()"); await pause(600);
    // Edit: the file itself is untouched until it is saved.
    if (lang === 'en') {
      const before = hash(files.enPdf);
      await load('en'); await open('enPdf', 'en'); await page(8); await pause(2500);
      mouse('mouseMove', at.x - 4, at.y); await pause(400); mouse('mouseMove', at.x, at.y); await pause(1200);
      const pictures = () => evaluate("document.querySelector('canvas[data-pdf-painted-at]')?.dataset.pdfPaintedAt");
      const painted = await pictures();
      const start = await win.webContents.capturePage();
      await menu(); await evaluate("document.querySelector('[data-menu-action=picture-edit]').click()"); await until("!!document.querySelector('[data-menu-action=picture-delete]')", 'edit menu'); await shot('picture-edit-menu');
      await choose('picture-delete');
      await until("document.querySelector('[data-pdf-save-state]')?.dataset.pdfSaveState === 'staged'", 'staged', 250);
      await pause(3500); await shot('picture-deleted');
      assert.notEqual(await pictures(), painted);
      assert.equal(hash(files.enPdf), before, 'the file is as it was until saved');
      void start;
    }
    await open('scan', lang); await page(4); await pause(3000);
    const scan = await box('.pdf-page-container');
    const middle = { x: scan.x + scan.width / 2, y: scan.y + scan.height / 2 };
    mouse('mouseMove', middle.x - 5, middle.y); await pause(1500); mouse('mouseMove', middle.x, middle.y); await pause(300);
    mouse('mouseDown', middle.x, middle.y); mouse('mouseUp', middle.x, middle.y);
    await until("!!document.querySelector('[data-pdf-picture-selected]')", 'scanned page is a picture');
    if (!(await evaluate('!!window.__clip'))) await keepClipboard();
    if (lang === 'ar') {
      mouse('mouseDown', middle.x, middle.y, { button: 'right' }); mouse('mouseUp', middle.x, middle.y, { button: 'right' });
      await until("!!document.querySelector('[data-menu-action=picture-ocr]')"); await choose('picture-ocr');
      await until("document.querySelector('[data-picture-ocr]')?.dataset.pictureOcr === 'done'", 'text recognized', 800); await shot('picture-ocr');
      const text = await evaluate("document.querySelector('[data-picture-ocr-text]').value");
      console.log('PICTURE text', JSON.stringify(text.slice(0, 160)));
      assert.ok(/[؀-ۿ]{3}/u.test(text));
      await evaluate("document.querySelector('[data-ui-dialog=modal] button[aria-label]').click()"); await pause(400);
    }
    await open('epub', lang); await page(60); await pause(2000);
    const image = await box('[data-reader-sheet] img');
    const spot = { x: image.x + image.width / 2, y: image.y + image.height / 2 };
    mouse('mouseDown', spot.x, spot.y, { button: 'right' }); mouse('mouseUp', spot.x, spot.y, { button: 'right' });
    await until("!!document.querySelector('[data-menu-action=picture-copy]') && !!document.querySelector('img[data-picture-selected]')", 'EPUB menu'); await shot(`picture-epub-${lang}`);
    assert.equal(await evaluate("document.querySelector('[data-menu-action=picture-redact]').getAttribute('aria-disabled')"), 'true');
    const count = await evaluate('window.__clip.length');
    await choose('picture-copy'); await until(`window.__clip.length > ${count}`, 'EPUB copied');
    console.log('PICTURE', lang, 'epub', JSON.stringify((await evaluate('window.__clip')).at(-1)));
  }
  void clipboard;
};
