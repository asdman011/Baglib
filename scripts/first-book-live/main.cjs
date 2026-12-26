// KEY-794 / KEY-798 live check: a new user reads "Your first book" from the welcome to the last page, with a real mouse and
// a real keyboard. Runs the built app off-screen on a throwaway profile. Exit code 0 = passed; pictures are in .baglib-data/first-book-evidence; the profile is deleted at the end (unless it is the demo).
// Run: npx electron scripts/first-book-live/main.cjs en   (and ar; after npm run build). Add "dark" for the dark theme,
// "small" for a small window. "rest" checks everything around the book instead: skipping the welcome, the offers, the short
// tours, leaving and going on, and a book without a file.
const { app, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const has = word => process.argv.includes(word);
const lang = has('ar') ? 'ar' : 'en', dark = has('dark');
const profile = path.join(root, '.baglib-data', `first-book-live-${lang}${dark ? '-dark' : ''}${has('small') ? '-small' : ''}-${process.pid}`);
const evidence = has('demo') ? profile : path.join(root, '.baglib-data', 'first-book-evidence', path.basename(profile).replace(/-\d+$/u, ''));
for (const folder of [profile, evidence]) fs.mkdirSync(folder, { recursive: true });
if (!has('demo')) require('../lib/live-cleanup.cjs')(profile);
app.setPath('userData', profile);
app.setAppPath(root);
process.env.BAGLIB_RENDERER = 'export';
process.env.BAGLIB_REGISTER_PROTOCOL = '0';
process.env.BAGLIB_LIVE_GUIDES = '1';
process.env.BAGLIB_LIVE_DIR = profile;
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, process.argv.some(word => word.startsWith('guides=')) ? 290_000 : 150_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${name} ${ok ? '' : detail}`); if (!ok) failures.push(name); };
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.on('console-message', event => { if (event.level === 'error') console.log('PAGE ERROR', String(event.message).slice(0, 300)); });
  win.webContents.once('did-finish-load', () => run(win).catch(async error => {
    console.log('FAIL', error.message); failures.push('error');
    fs.writeFileSync(path.join(evidence, 'zz-error.png'), (await win.webContents.capturePage()).toPNG());
  }).finally(() => { console.log(failures.length ? `FAILED ${failures.length}` : 'ALL PASSED', evidence); app.exit(failures.length ? 1 : 0); }));
});

async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 160)}`); });
  const until = async (code, label, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code).catch(() => false)) return; await pause(120); } throw new Error(`timed out: ${label}`); };
  let shots = 0;
  const shot = async name => { await pause(350); fs.writeFileSync(path.join(evidence, `${String(++shots).padStart(2, '0')}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const input = (type, x, y, more = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...more });
  const seen = `(selector => [...document.querySelectorAll(selector)].map(e => ({ e, r: e.getBoundingClientRect() })).find(({ e, r }) => r.width > 1 && r.height > 1 && !e.closest('[hidden],[inert]') && e.checkVisibility({ visibilityProperty: true })))`;
  const box = selector => js(`(() => { const f = ${seen}(${JSON.stringify(selector)}); return f ? { x: f.r.x, y: f.r.y, w: f.r.width, h: f.r.height } : null; })()`);
  const click = async selector => {
    const at = await box(selector); if (!at) throw new Error(`nothing to press: ${selector}`);
    const x = at.x + at.w / 2, y = at.y + at.h / 2;
    const top = await js(`(() => { const e = document.elementFromPoint(${x}, ${y}); return !!e?.closest(${JSON.stringify(selector)}) || (e?.outerHTML ?? '').slice(0, 160); })()`);
    if (top !== true) check(`${selector} can be pressed`, false, `covered by ${top}`);
    input('mouseMove', x, y); input('mouseDown', x, y); input('mouseUp', x, y);
  };
  const type = async text => { for (const character of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: character }); await pause(15); } };
  // The person's drag over the framed line: from its first letter to its last, in the direction of the language.
  const dragLine = async () => {
    const ring = await box('[data-tour-ring]'), y = ring.y + ring.h / 2, from = lang === 'ar' ? ring.x + ring.w - 14 : ring.x + 14, to = lang === 'ar' ? ring.x + 14 : ring.x + ring.w - 14;
    const drag = { modifiers: ['leftButtonDown'] };
    input('mouseMove', from, y); input('mouseDown', from, y);
    for (let i = 1; i <= 10; i++) { input('mouseMove', from + (to - from) * i / 10, y, drag); await pause(20); }
    input('mouseUp', to, y);
  };
  /** Waits for a step, and checks that its card is whole, in the window, and not over what it points at. */
  const step = async (id, over = []) => {
    await until(`document.querySelector('[data-tour-card]')?.dataset.tourCard === '${id}' && !document.querySelector('[data-tour-lost]')`, `step "${id}" (now ${await js("document.querySelector('[data-tour-card]')?.dataset.tourCard ?? 'none'")})`);
    await pause(550);
    const now = await js(`(() => { const r = e => { const b = document.querySelector(e)?.getBoundingClientRect(); return b && { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      return { card: r('[data-tour-card]'), ring: r('[data-tour-ring]'), w: innerWidth, h: innerHeight, now: document.querySelector('[data-tour-card]')?.dataset.tourCard, over: ${JSON.stringify(over)}.map(e => [e, r(e)]) }; })()`);
    const { card, ring } = now, cut = (a, b) => a && b ? Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t)) : 0;
    check(`"${id}" has a card and a frame`, Boolean(card && ring) && now.now === id, JSON.stringify(now));
    if (card && ring) {
      check(`"${id}" card is inside the window`, card.l >= 0 && card.t >= 0 && card.r <= now.w && card.b <= now.h, JSON.stringify(now));
      check(`"${id}" card does not cover what it points at`, cut(card, ring) < 60, JSON.stringify(now));
      // In a small window there is no room beside the search window; the card then stands under what it points at.
      for (const [name, place] of now.over) if (!has('small') || !name.includes('search')) check(`"${id}" card does not cover ${name}`, cut(card, place) < 60, JSON.stringify(now));
    }
    await shot(id);
  };

  win.setContentSize(has('small') ? 1100 : 1440, has('small') ? 700 : 900);
  await until('!!window.electronAPI?.settings', 'api');
  await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${dark ? 'dark' : 'light'}'); setTimeout(() => location.reload(), 50)`);
  await pause(1500);
  await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-welcome]')`, 'welcome', 30_000);
  check('a new library is empty', (await js('window.electronAPI.getAllBooks()')).length === 0);
  await pause(600); await shot('welcome');

  if (has('demo')) { await require('./demo.cjs')({ js, until, shot, click, box, input, type, win, check, lang, pause, profile }); return; }
  if (process.argv.some(word => word.startsWith('guides='))) { await require('./guides.cjs')({ js, until, shot, click, box, input, type, step, win, check, lang, pause }); return; }
  if (has('rest')) { await rest({ js, until, shot, click, step, box, dragLine, win }); return; }
  await click('[data-welcome-start]');
  await step('turn'); await click('[data-reader-next-page]');
  await step('mark'); await dragLine();
  const line = await js('getSelection().toString().trim()');
  check('the drag took the whole line, though it stopped a letter short', line === (lang === 'ar' ? 'العلم صيد والكتابة قيده' : 'Knowledge is a catch, and writing is its rope.'), JSON.stringify(line)); console.log('  chosen:', line);
  await step('colour', ['[data-selection-menu-anchored]']); await click('[data-selection-colours] button');
  await step('marked', ['[data-pdf-mark-popover]']);
  check('the line is marked', await js("document.querySelectorAll('.pdf-page-container [data-mark-id]').length > 0"));
  await click('[data-tour-next]');

  await step('card'); await dragLine();
  await step('cardButton', ['[data-selection-menu-anchored]']); await click('[data-selection-make-card]');
  await step('question', ['[data-highlight-to-card-popover]']);
  await js("document.querySelector('[data-htc-front]').focus()"); await type('?? 1');
  await step('cardSave', ['[data-htc-front]']); await click('[data-htc-save]');
  await step('places'); await click('[data-app-launcher]');
  await step('review'); await click('[data-app-launcher-panel="open"] [data-nav-item="notes-cards"]');
  await step('decks'); await click('[data-tour-next]');
  await step('recall'); await click('[data-srs-reveal]');
  await step('rate'); await click('[data-srs-rating]:last-of-type');
  await step('reviewed'); await click('[data-tour-next]');

  await step('write'); await dragLine();
  await step('comment', ['[data-selection-menu-anchored]']); await click('[data-selection-comment]');
  await step('answer', ['[data-comment-window]']); await click('[data-tour-fill]');
  await step('post', ['[data-comment-window] [data-note-words]']);
  check('the example answer is written', (await js("document.querySelector('[data-comment-window] .cm-content')?.innerText ?? ''")).length > 3);
  await click('[data-comment-window] [data-note-close]');
  await step('tools'); await click('[data-tour-next]');

  await step('find');
  for (const key of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type: key, keyCode: 'K', modifiers: ['control'] });
  await step('type', ['[data-global-search-modal]']); await click('[data-tour-fill]');
  await step('choose', ['[data-global-search-modal]']); await click('[data-global-search-modal] [data-global-search-result]');
  await step('found'); await click('[data-tour-next]');
  await step('own');
  const saved = await js("window.electronAPI.settings.get('onboarding.v1')");
  check('four parts are ticked', ['mark', 'remember', 'write', 'find'].every(part => saved?.tours?.chapters?.[part]), JSON.stringify(saved));
  const cards = await js("window.electronAPI.srs?.getStats?.().catch(() => null)");
  console.log('  review:', JSON.stringify(cards)?.slice(0, 200));
  await click('[data-tour-next]');
  await until("!document.querySelector('[data-tour-card]')", 'the guide ends');

  // Home shows the first steps, with only the person's own books left to do.
  await js("window.dispatchEvent(new CustomEvent('baglib:open-app-launcher'))");
  await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=dashboard]')", 'places');
  await click('[data-app-launcher-panel="open"] [data-nav-item="dashboard"]');
  await until("!!document.querySelector('[data-first-steps]')", 'first steps');
  check('four first steps are ticked on Home', await js("document.querySelectorAll('[data-first-step][data-done]').length") === 4);
  await pause(1200); await shot('home');
  await js("document.querySelector('[data-first-steps]').scrollIntoView({ block: 'center' })"); await shot('home-steps');
}
/** Everything around the book. */
async function rest({ js, until, shot, click, step, dragLine, win }) {
  const place = async view => {
    await until("!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places closed');
    await click('[data-app-launcher]');
    await until("!!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places');
    await pause(300); await click(`[data-app-launcher-panel="open"] [data-nav-item="${view}"]`);
  };
  await click('[data-welcome-leave]');
  await until("!!document.querySelector('[data-first-steps]') && !document.querySelector('[data-welcome]')", 'first steps after skipping');
  check('no first step is ticked', await js("document.querySelectorAll('[data-first-step][data-done]').length") === 0);
  await pause(1500); await shot('home-new');
  for (const [view, tour, steps] of [['library', 'library', ['add', 'search', 'book']], ['notes', 'notes', ['new', 'find', 'marks']], ['quran', 'quran', ['where', 'modes', 'verse']]]) {
    await place(view);
    await until(`!!document.querySelector('[data-tour-offer="${tour}"]')`, `offer of ${tour}`, 25_000).catch(async error => { await shot(`no-offer-${tour}`); check(error.message, false); });
    if (!await js("!!document.querySelector('[data-tour-offer]')")) { await place('dashboard'); await pause(500); continue; }
    await shot(`${tour}-offer`);
    await click('[data-tour-offer-yes]');
    for (const id of steps) { await step(id).catch(async error => { await shot(`no-${tour}-${id}`); check(error.message, false); }); await click('[data-tour-next], [data-tour-skip]'); }
    await until("!document.querySelector('[data-tour-card]')", `${tour} tour ends`, 5000).catch(error => check(error.message, false));
    await place('dashboard'); await pause(500); await place(view); await pause(2500);
    check(`the ${tour} tour is offered once`, !await js("!!document.querySelector('[data-tour-offer]')"));
    await place('dashboard'); await pause(500);
  }
  // The empty library also opens the book. Then leaving in the middle, and going on from Home.
  await place('library'); await until("!!document.querySelector('[data-library-first-book]')", 'the first book in the empty library'); await pause(600); await shot('library-empty');
  await click('[data-library-first-book]');
  await step('turn'); await click('[data-reader-next-page]'); await step('mark'); await dragLine(); await step('colour');
  await js("document.querySelector('[data-tour-close]').focus()");
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' });
  await until("!document.querySelector('[data-tour-card]')", 'Escape leaves the guide', 5000);
  await place('dashboard'); await until("!!document.querySelector('[data-first-steps]')", 'first steps again');
  await click('[data-first-step="write"]'); await step('write');
  check('a first step opens its own page', await js("document.querySelector('[data-reader-page]')?.dataset.readerPage") === '4');
  // The selection is lost: the guide goes back to marking the line.
  await dragLine(); await step('comment');
  await js("getSelection().removeAllRanges()"); for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' });
  await step('write');
  // The page is turned away: the guide offers the way back.
  await click('[data-reader-next-page]'); await until("!!document.querySelector('[data-tour-lost]')", 'the guide notices', 6000); await shot('lost');
  await click('[data-tour-find]'); await step('write'); await click('[data-tour-close]');
  // A paper book has no file; it can be given one.
  const folder = path.join(root, 'tests/real-files/pdf', lang, 'text-layer'), copy = path.join(profile, 'real.pdf');
  fs.copyFileSync(path.join(folder, fs.readdirSync(folder).find(name => name.endsWith('.pdf'))), copy);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [copy] });
  const title = lang === 'ar' ? 'كتاب ورقي' : 'A paper book';
  await js(`window.electronAPI.addBook({ id: 'paper', title: '${title}', author: 'x', bookType: 'physical' })`);
  await js("location.reload()"); await pause(2500);
  await until("!!document.querySelector('[data-app-launcher]') && !document.querySelector('[data-splash-brand]')", 'reloaded', 30_000);
  await place('library'); await until("!!document.querySelector('[data-library-book-card]')", 'books'); await pause(900); await shot('library-books');
  check('the welcome does not come back', !await js("!!document.querySelector('[data-welcome]')"));
  await js(`[...document.querySelectorAll('[data-library-book-card]')].find(e => e.textContent.includes('${title}')).querySelector('[data-library-read], [data-book-read], button')?.scrollIntoView()`);
  await js("window.electronAPI.getAllBooks().then(all => { window.paper = all.find(b => b.id === 'paper'); })");
  await openPaper({ js, until, shot, click, title });
}
async function openPaper({ js, until, shot, click, title }) {
  const pressed = await js(`(() => { const card = [...document.querySelectorAll('[data-library-book-card]')].find(e => e.textContent.includes('${title}')); const b = [...card.querySelectorAll('button')].find(e => /^(Read|Open|اقرأ|قراءة|فتح)/.test((e.getAttribute('aria-label') || e.textContent).trim())); if (b) b.click(); else card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return b ? (b.getAttribute('aria-label') || b.textContent) : 'double click'; })()`);
  console.log('  opened with:', pressed);
  await until("!!document.querySelector('[data-book-file-missing]')", 'a book without a file asks for it'); await shot('no-file');
  await click('[data-missing-file-locate]');
  await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 5", 'the added file opens', 25_000); await pause(800); await shot('file-added');
  check('the paper book has its file', Boolean(await js("window.electronAPI.getAllBooks().then(all => all.find(b => b.id === 'paper')?.filePath)")));
}
require('../../dist/main/index.js');
