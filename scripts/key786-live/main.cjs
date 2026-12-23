// KEY-786 live check: marking a line on a zoomed, scrolled PDF page leaves the page where it was.
// Runs the built app off-screen on a throwaway profile, with a copy of the real Arabic or English PDF. Exit code 0 = passed.
// Run: npx electron scripts/key786-live/main.cjs en   (and ar; after npm run build).
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const lang = process.argv.includes('ar') ? 'ar' : 'en';
const profile = path.join(root, '.baglib-data', `key786-live-${lang}-${process.pid}`);
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(root);
process.env.BAGLIB_RENDERER = 'export';
process.env.BAGLIB_REGISTER_PROTOCOL = '0';
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 85_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${name} ${detail}`); if (!ok) failures.push(name); };
const folder = path.join(root, 'tests/real-files/pdf', lang, 'text-layer');
const source = path.join(folder, fs.readdirSync(folder).filter(name => name.endsWith('.pdf')).find(name => lang === 'ar' ? name.includes('الخطاب المدني') : name.startsWith('Why lyrics last')));
const book = path.join(profile, 'book.pdf');
fs.copyFileSync(source, book);
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(error => { console.log('FAIL', error); failures.push('error'); }).finally(() => app.exit(failures.length ? 1 : 0)));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 160)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code).catch(() => false)) return; await pause(150); } throw new Error(`timed out: ${label}`); };
  const shot = async name => fs.writeFileSync(path.join(profile, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] });
  win.setContentSize(1500, 900);
  await until('!!window.electronAPI?.settings', 'api');
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
  await js(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' }).catch(() => undefined)`);
  await js(`window.electronAPI.addBook(${JSON.stringify({ id: 'key786', title: 'KEY-786', author: 'x', language: lang, bookType: 'digital', digitalFormat: 'PDF', filePath: book, readingStatus: 'reading', readingProgress: 10, lastReadLocation: '24' })})`);
  await js("window.electronAPI.reader.updateLastLocation('key786', '24')");
  await js(`localStorage.setItem('baglib-lang', '${lang}'); setTimeout(() => location.reload(), 50)`);
  await pause(1500);
  await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-today-book-open="key786"]')`, 'today');
  await js(`document.querySelector('[data-today-book-open="key786"]').click()`);
  await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 10", 'page text');
  await pause(1500);
  for (let i = 0; i < 4; i++) { await js("document.querySelector('[data-reader-zoom-in]').click()"); await pause(700); }
  await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 10", 'page text after zoom');
  await pause(1500);
  // The box that scrolls the page, and the drawing of the page under its middle.
  await js(`(() => {
    window.box = () => { let e = document.querySelector('.pdf-page-container'); while (e && !(e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e; };
    window.drawing = () => { const v = box()?.getBoundingClientRect(); return v && document.elementsFromPoint(v.x + v.width / 2, v.y + v.height / 2).map(e => e.closest('.pdf-page-container')).find(Boolean)?.querySelector('.pdf-canvas'); };
    window.lines = () => { const v = box().getBoundingClientRect(); return [...document.querySelectorAll('.pdf-page-container .textLayer span')].filter(s => !s.children.length && s.textContent.trim().length > 6).map(s => s.getBoundingClientRect()).filter(r => r.top > v.top + 100 && r.bottom < v.bottom - 100 && r.width > 60 && r.left > v.left && r.right < v.right).sort((a, b) => a.y - b.y); };
    window.place = () => { const e = box(); return { top: Math.round(e.scrollTop), left: Math.round(e.scrollLeft), page: Math.round(drawing()?.closest('.pdf-page-container').getBoundingClientRect().top ?? -1) }; };
  })()`);
  const select = async at => {
    const line = await js(`(() => { const all = lines(); const r = all[Math.floor(all.length * ${at})]; return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; })()`);
    if (!line) throw new Error('no line of words in view');
    const y = line.y + line.h / 2;
    mouse('mouseMove', line.x + 3, y); mouse('mouseDown', line.x + 3, y);
    for (let i = 1; i <= 8; i++) { mouse('mouseMove', line.x + 3 + (line.w - 6) * i / 8, y); await pause(20); }
    mouse('mouseUp', line.x + line.w - 3, y);
    await until("!!document.querySelector('[data-selection-comment]') && getSelection().toString().trim().length > 3", 'selection bar');
  };
  const scrollBy = async distance => { await js(`box().scrollTop += ${distance}`); await pause(1200); await until('lines().length > 3', 'words in view'); };
  // Marks a line, selects the next one before the mark is saved into the file, and waits for the refreshed file to be drawn.
  const markAndWait = async (name, kind) => {
    await select(0.35); await pause(300);
    const before = await js('place()'), marks = await js("document.querySelectorAll('[data-mark-id]').length");
    await js(`window.old = drawing(); window.gone = 0; window.far = 0; window.watching = true; (() => { const start = place(); const step = () => { if (!watching) return; if (!drawing()) gone++; else far = Math.max(far, Math.abs(place().page - start.page), Math.abs(place().left - start.left)); requestAnimationFrame(step); }; step(); })()`);
    await js(`document.querySelector('[data-dock-tool=${kind}]').click()`);
    await until(`document.querySelectorAll('[data-mark-id]').length > ${marks}`, `${name} saved`, 8000);
    await select(0.7);
    const chosen = await js('getSelection().toString()');
    await until('drawing() && drawing() !== old', `${name}: the file was refreshed`, 15_000);
    await pause(1200);
    const after = await js('watching = false; ({ ...place(), gone, far })');
    check(`${name}: the page stays where it was`, after.far < 2 && Math.abs(after.page - before.page) < 2, JSON.stringify({ before, after }));
    check(`${name}: the page never disappears`, after.gone === 0, `${after.gone} frames`);
    check(`${name}: the next selection is kept`, await js('getSelection().toString()') === chosen && await js("!!document.querySelector('[data-selection-comment]')"), JSON.stringify(chosen.slice(0, 40)));
    check(`${name}: the words are still there`, await js('lines().length > 3'));
    await shot(name.replaceAll(' ', '-'));
    await js("getSelection().removeAllRanges(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(500);
  };
  await scrollBy(260); await markAndWait('one page highlight', 'highlight');
  await scrollBy(120); await markAndWait('one page underline', 'underline');
  for (const mode of ['two-column', 'scrolled']) {
    await js(`(() => { const s = [...document.querySelectorAll('select')].find(x => [...x.options].some(o => o.value === '${mode}')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${mode}'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await pause(2500);
    if (await js('!box()')) await js("document.querySelector('[data-reader-zoom-in]').click()");
    await pause(800); await scrollBy(200); await markAndWait(`${mode} highlight`, 'highlight');
  }
  console.log('pictures in', profile);
}
require(path.join(root, 'dist/main/index.js'));
