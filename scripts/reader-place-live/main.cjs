// KEY-884..889 and KEY-905..908 live check: auto-scroll and reading aloud keep the reading place, the two pages of an Arabic book stand in order,
// and the words of Arabic PDFs are selected, found and shown with their letters in order. Off-screen, a profile of its own that is
// deleted at the end. Run after build:main and build:renderer:   npx electron scripts/reader-place-live/main.cjs en   (and ar)
// The real files are read from tests/real-files, or from the folder in BAGLIB_REAL_FILES; the check works on copies.
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path'), fs = require('node:fs');
const root = path.resolve(__dirname, '../..'), lang = process.argv.includes('ar') ? 'ar' : 'en';
const profile = path.join(root, '.baglib-data', `reader-place-live-${lang}-${process.pid}`), evidence = path.join(root, '.baglib-data', 'reader-place-evidence');
for (const folder of [profile, evidence]) fs.mkdirSync(folder, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);
app.setPath('userData', profile); app.setAppPath(root);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DATA_DIR: profile });
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 300_000).unref();
const opened = []; shell.openExternal = async address => { opened.push(address); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)), failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failures.push(name); };
const real = process.env.BAGLIB_REAL_FILES || path.join(root, 'tests/real-files');
const find = (folder, part) => path.join(real, folder, fs.readdirSync(path.join(real, folder)).find(name => name.includes(part)));
/** The entry of the menu that turns the way a book is read, as it stands while that is from the left. */
const TURN = { en: 'Direction: English (LTR)', ar: 'اتجاه القراءة: إنجليزي (من اليسار لليمين)' };
const PLAIN = 'باب القياس. هذا كتاب القارئ يقرأ السطور في الصفحة كما هي في الأصل. رب العالمين وغيرهما من الكتب، لما جاء في السطور الأولى ثم على شيء من العلم.';
const VOWELLED = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ. الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى نَبِيِّنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ. إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى.';
/** An Arabic PDF as Chromium saves it, in a font that draws the last letters a little lower, or in one that slopes. */
const savedPdf = async (name = 'chromium', font = 'Sakkal Majalla', TEXT = PLAIN) => {
  const page = path.join(profile, name + '.html'), file = path.join(profile, name + '.pdf'), win = new BrowserWindow({ show: false });
  fs.writeFileSync(page, `<html lang=ar dir=rtl><meta charset=utf-8><body style="font:20px '${font}';line-height:1.8">${[1, 2, 3].map(n => `<section style="page-break-after:always"><h1>باب القياس ${n}</h1><p>${TEXT}</p></section>`).join('')}</body></html>`);
  await win.loadFile(page); fs.writeFileSync(file, await win.webContents.printToPDF({})); win.destroy();
  return file;
};
const arabicEpub = () => {
  const { zipSync, strToU8 } = require('fflate'), file = path.join(profile, 'arabic.epub'), chapters = [1, 2, 3, 4];
  const item = n => `<item id="c${n}" href="c${n}.xhtml" media-type="application/xhtml+xml"/>`;
  fs.writeFileSync(file, zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="b.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'b.opf': strToU8(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">reader-place</dc:identifier><dc:title>كتاب</dc:title><dc:language>ar</dc:language></metadata><manifest>${chapters.map(item).join('')}</manifest><spine page-progression-direction="rtl">${chapters.map(n => `<itemref idref="c${n}"/>`).join('')}</spine></package>`),
    ...Object.fromEntries(chapters.map(n => [`c${n}.xhtml`, strToU8(`<html xmlns="http://www.w3.org/1999/xhtml" lang="ar" dir="rtl"><head><title>الباب ${n}</title></head><body><h1>الباب ${n}</h1>${`<p>${PLAIN}</p>`.repeat(12)}</body></html>`)])),
  }));
  return file;
};
/** A comic of four pages, each of one colour. */
const comic = () => {
  const { nativeImage } = require('electron'), { zipSync } = require('fflate'), file = path.join(profile, 'comic.cbz'), [width, height] = [300, 450];
  const picture = colour => nativeImage.createFromBitmap(Buffer.alloc(width * height * 4, Buffer.from([...colour, 255])), { width, height }).toPNG();
  fs.writeFileSync(file, zipSync(Object.fromEntries([[40, 40, 220], [40, 170, 40], [220, 90, 40], [30, 190, 220]].map((colour, at) => [`page-${at + 1}.png`, picture(colour)]))));
  return file;
};
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.setAudioMuted(true);
  win.webContents.once('did-finish-load', () => run(win).catch(async error => { console.log('FAIL', lang, error.message); failures.push('error'); fs.writeFileSync(path.join(evidence, `fault-${lang}.png`), (await win.webContents.capturePage()).toPNG()); }).finally(() => { console.log(failures.length ? `FAILED ${lang}: ${failures.join('; ')}` : `ALL PASSED ${lang}`); app.exit(failures.length ? 1 : 0); }));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 200)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await js(code).catch(() => false); if (value) return value; await pause(100); } throw new Error(`timed out: ${label}`); };
  const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const L = lang === 'ar' ? { read: 'قراءة', mode: 'نمط العرض', scroll: 'بدء القراءة التلقائية', aloud: 'القراءة بصوت عالٍ', settings: 'فتح إعدادات النطق', turn: TURN.ar } : { read: 'Read', mode: 'View mode', scroll: 'Start Auto-Scroll', aloud: 'Read aloud', settings: 'Open speech settings', turn: TURN.en };
  const page = () => js("Number(document.querySelector('[data-reader-page]').dataset.readerPage)");
  const VIEW = "document.querySelector('.pdf-native-viewer-container')";
  const drag = async (from, to) => {
    const send = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
    send('mouseMove', from.x, from.y); send('mouseDown', from.x, from.y); await pause(60);
    for (let step = 1; step <= 24; step++) { send('mouseMove', from.x + (to.x - from.x) * step / 24, from.y + (to.y - from.y) * step / 24, { modifiers: ['leftButtonDown'] }); await pause(25); if (process.env.BAGLIB_READER_PLACE_TRACE) console.log(step, Math.round(from.x + (to.x - from.x) * step / 24), JSON.stringify(await js('String(getSelection())'))); }
    send('mouseUp', to.x, to.y); await pause(700);
  };
  const goTo = async number => {
    await js(`(() => { const e = document.querySelector('[data-reader-shared-header] input'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${number}'); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    win.webContents.focus();
    for (const [type, keyCode] of [['keyDown', 'Enter'], ['char', '\r'], ['keyUp', 'Enter']]) win.webContents.sendInputEvent({ type, keyCode });
    await until(`Number(document.querySelector('[data-reader-page]').dataset.readerPage) === ${number}`, 'page ' + number); await pause(1200);
  };
  const open = async id => {
    await win.loadURL('app://-/');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`, 'the app'); await pause(800);
    await js("document.querySelector('[data-nav-item=library]').click()");
    await until(`(() => { let e = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === 'Book ${id}'); while (e) { const b = [...e.querySelectorAll('button')].find(b => b.title === '${L.read}' || b.textContent.trim() === '${L.read}'); if (b) { b.click(); return true; } e = e.parentElement; } })()`, 'the book ' + id);
    await until("!!document.querySelector('[data-reader-shared-header]')", 'the reader'); await pause(2500);
  };
  /** Presses an entry of the "⋯" menu of the reader, in whichever part of it that entry stands. */
  const menu = async label => {
    await js("(document.querySelector('[data-pdf-header-more]') ?? document.querySelector('[data-reader-more]')).click()"); await pause(400);
    const press = `(() => { const b = [...document.querySelectorAll('[role^=menuitem], [role=menu] button')].find(b => b.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b; })()`;
    for (let part = 0; part < 14; part++) {
      if (await js(press)) return pause(300);
      const at = await js(`(() => { const e = [...document.querySelectorAll('[role=menu]')][0]?.querySelectorAll('[aria-haspopup]')[${part}]; const r = e?.getBoundingClientRect(); if (!r) return null; e.click(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (!at) break;
      win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(at.x), y: Math.round(at.y) }); await pause(450);
    }
    throw new Error('not in the menu: ' + label + ' | ' + await js("[...document.querySelectorAll('[role^=menuitem]')].map(b => b.textContent.trim()).join(' · ')"));
  };
  const mode = value => js(`(() => { const e = document.querySelector('[data-reader-shared-header] select[aria-label="${L.mode}"]'); if (${JSON.stringify(value)} === null) return e.value; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()`);
  /** The line of the page on screen that has these letters, whatever their shape or order: where it is drawn. */
  const line = words => js(`(() => { const plain = t => [...t.normalize('NFKC').replace(/[^\\p{L}]/gu, '')].sort().join(''), want = ${JSON.stringify(words)}.normalize('NFKC').replace(/[^\\p{L}]/gu, '');
    const view = ${VIEW}.getBoundingClientRect(), spans = [...document.querySelectorAll('.pdf-page-container .textLayer span:not(.markedContent)')].filter(s => s.textContent.trim()).map(s => ({ r: s.getBoundingClientRect(), t: s.textContent })).filter(s => s.r.top > view.top && s.r.bottom < view.bottom);
    const rows = []; for (const s of spans.sort((a, b) => a.r.top - b.r.top)) { const mid = s.r.top + s.r.height / 2, row = rows.find(o => Math.abs(o.y - mid) < 7); if (row) row.all.push(s); else rows.push({ y: mid, all: [s] }); }
    for (const row of rows) { const right = [...row.all].sort((a, b) => b.r.right - a.r.right), text = right.map(s => s.t).join('').normalize('NFKC').replace(/[^\\p{L}]/gu, ''); for (let i = 0; i + want.length <= text.length; i++) if (plain(text.slice(i, i + want.length)) === plain(want)) return { y: row.y, left: Math.min(...row.all.map(s => s.r.left)), right: Math.max(...row.all.map(s => s.r.right)) }; }
    return null; })()`);
  const kept = async id => (await js(`window.electronAPI.knowledge.getByWork('book-${id}')`)).filter(row => (row.knowledgeType || row.type) === 'highlight');

  win.setContentSize(1500, 950); win.show();
  await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'the app');
  const files = { arabic: find('pdf/ar/text-layer', 'الدفاع'), english: find('pdf/en/text-layer', 'lyrics'), epub: find('epub/en', 'Feminists') };
  for (const [id, file] of Object.entries(files)) { files[id] = path.join(profile, id + path.extname(file)); fs.copyFileSync(file, files[id]); }
  files.saved = await savedPdf(); files.savedsloping = await savedPdf('sloping', 'Urdu Typesetting'); files.savedvowels = await savedPdf('vowels', 'Aldhabi', VOWELLED); files.comic = comic(); files.arabicepub = arabicEpub();
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true })"); await js("window.electronAPI.settings.set('shell.navPinned.v1', true)");
  for (const [id, file] of Object.entries(files)) await js(`window.electronAPI.addBook(${JSON.stringify({ id: 'book-' + id, title: 'Book ' + id, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: path.extname(file).slice(1).toUpperCase(), filePath: file, language: /arabic|saved/.test(id) ? 'ar' : 'en' })})`);
  await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', 'light')`);
  const parts = {
    // KEY-886
    scroll: async () => {
      for (const id of ['english', 'arabic']) {
        await open(id); await goTo(4);
        const from = await page(); await menu(L.scroll);
        await until(`${VIEW}.scrollHeight > ${VIEW}.clientHeight * 3`, 'one page under another'); await pause(1000);
        const seen = []; for (let i = 0; i < 9; i++) { seen.push(await js(`[Math.round(${VIEW}.scrollTop), Number(document.querySelector('[data-reader-page]').dataset.readerPage)]`)); await pause(1000); }
        const steps = seen.slice(1).map((at, i) => at[0] - seen[i][0]);
        check(`auto-scroll ${id}: the page moves slowly and evenly`, steps.every(step => step > 15 && step < 90), steps);
        check(`auto-scroll ${id}: it is still at the page it began on, or the next`, seen.every(([, at]) => at >= from && at <= from + 1), seen.map(at => at[1]));
        check(`auto-scroll ${id}: the view is the scrolling one`, /scroll/.test(await mode(null)), await mode(null));
        await shot('auto-scroll-' + id);
      }
    },
    // KEY-889: this computer has no Arabic voice, and in a hidden window Windows speaks for no voice at all.
    aloud: async () => {
      await open('arabic'); await goTo(6);
      await menu(L.aloud);
      await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === ${JSON.stringify(L.settings)})`, 'the message about the voice', 30_000);
      await shot('no-voice'); await pause(6000);
      check('reading aloud without a voice: the page stays', await page() === 6, await page());
      await js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(L.settings)})?.click()`); await pause(500);
      check('reading aloud without a voice: the button opens the speech settings of Windows', opened.includes('ms-settings:speech'), opened);
    },
    // KEY-888
    spread: async () => {
      for (const id of ['arabicepub', 'epub']) {
        await open(id); if (id === 'epub') await goTo(6);
        await mode('two-column'); await until("document.querySelectorAll('[data-study-epub-page]').length === 2", 'two pages'); await pause(600);
        const two = await js("[...document.querySelectorAll('[data-study-epub-page]')].map(e => ({ page: Number(e.dataset.studyEpubPage), x: e.getBoundingClientRect().left, border: [getComputedStyle(e).borderLeftWidth, getComputedStyle(e).borderRightWidth] })).sort((a, b) => a.page - b.page)");
        const rtl = await js("getComputedStyle(document.querySelector('[data-reflowable-spread]')).direction === 'rtl'");
        check(`two pages ${id}: the first page is where reading begins`, rtl ? two[0].x > two[1].x : two[0].x < two[1].x, { rtl, two });
        if (id === 'arabicepub') check('two pages: an Arabic book is read from the right', rtl);
        await shot('two-pages-' + id);
      }
    },
    // KEY-885
    words: async () => {
      await open('arabic'); await goTo(6);
      for (const words of ['الحمد لله رب العالمين', 'وغيرهما']) {
        let at = await line(words.replace('الحمد لله ', ''));
        for (let turn = 0; turn < 12 && !at; turn++) { await js(`${VIEW}.scrollBy(0, 250)`); await pause(500); at = await line(words.replace('الحمد لله ', '')); }
        if (!at) { check(`selected words: «${words}» is on the page`, false); continue; }
        const before = (await kept('arabic')).length;
        await drag({ x: at.right - 2, y: at.y }, { x: at.left + 9, y: at.y });
        await until("!!document.querySelector('[data-selection-menu-anchored]')", 'the bar of the selection');
        await js("document.querySelector('[data-selection-menu-anchored] button[style*=\"rgb(16, 185, 129)\"], [data-selection-menu-anchored] button[style*=\"10b981\"]').click()"); await pause(1200);
        const rows = await kept('arabic'), text = rows.map(row => row.quotedText).join('\n');
        check(`selected words: «${words}» is kept with its letters in order`, rows.length === before + 1 && text.includes(words), text.slice(-160));
      }
      await shot('selected-words');
      // A highlight made before, with the words as they were read then, stands at the same place.
      const [old] = await kept('arabic'), place = JSON.parse(old.location), was = await js(`(() => { const p = document.querySelector('.pdf-highlight-rect[data-mark-id="${old.id}"]'), r = p.getBoundingClientRect(), c = p.closest('.pdf-page-container').getBoundingClientRect(); return [r.left - c.left, r.top - c.top, r.width].map(Math.round); })()`);
      await js(`window.electronAPI.knowledge.save(${JSON.stringify({ id: old.id, workId: old.workId, knowledgeType: 'highlight', color: old.color, quotedText: 'رب العاملني', location: JSON.stringify({ ...place, text: 'رب العاملني' }) })})`);
      await open('arabic'); await goTo(6);
      const now = await until(`(() => { const p = document.querySelector('.pdf-highlight-rect[data-mark-id="${old.id}"]'); if (!p) return null; const r = p.getBoundingClientRect(), c = p.closest('.pdf-page-container').getBoundingClientRect(); return [r.left - c.left, r.top - c.top, r.width].map(Math.round); })()`, 'the old highlight');
      check('an old highlight with the old words is at its place', now.every((value, i) => Math.abs(value - was[i]) <= 3), { was, now });
      await shot('old-highlight');
    },
    // KEY-884
    search: async () => {
      for (const [id, words] of [['saved', ['القارئ', 'السطور', 'القياس']], ['savedsloping', ['القارئ', 'الصفحة']], ['savedvowels', ['العالمين', 'بالنيات']]]) {
      await open(id); const opened0 = Date.now();
      await js("document.querySelector('[data-reader-search]').click()"); await until("!!document.querySelector('[data-reader-search-drawer] input')", 'the search');
      for (const word of words) {
        await js("(() => { const e = document.querySelector('[data-reader-search-drawer] input'); e.focus(); e.select(); })()"); await win.webContents.insertText(word);
        const found = await until(`(() => { const t = document.querySelector('[data-reader-search-drawer]').innerText; return document.querySelector('[data-reader-search-drawer] input').value === ${JSON.stringify(word)} && t.replace(/\\p{M}/gu, '').split(${JSON.stringify(word)}).length - 1; })()`, 'found ' + word, 15_000).catch(() => 0);
        check(`search ${id}: «${word}» is found`, found >= 3, { found, after: Date.now() - opened0 });
      }
      await shot('search-' + id);
      }
    },
    // KEY-906
    comic: async () => {
      await open('comic'); await mode('two-column'); await until("document.querySelectorAll('[data-comic-spread] img').length === 2", 'two pages'); await pause(600);
      const first = () => js("(() => { const [a, b] = [...document.querySelectorAll('[data-comic-spread] img')].map(e => ({ x: e.getBoundingClientRect().left, page: Number(/\\d+/.exec(e.alt)[0]) })); return { pages: [a.page, b.page], right: a.x > b.x }; })()");
      const left = await first(); check('comic read from the left: page 1 is on the left', left.pages.join() === '1,2' && !left.right, left); await shot('comic-from-left');
      await menu(L.turn); await pause(500);
      const right = await first(); check('comic read from the right: page 1 is on the right', right.pages.join() === '1,2' && right.right, right); await shot('comic-from-right');
    },
    // KEY-915: Alt + click on every fifth word of the page (every one of a short page) shows that word.
    lookup: async () => {
      for (const [id, number] of [['arabic', 6], ['english', 24], ['savedsloping', 1], ['savedvowels', 1]]) {
        await open(id); if (number > 1) await goTo(number);
        const plain = text => text.replace(/[\p{M}\u0640]/gu, ''), text = await js(`window.electronAPI.extractPdfText(${JSON.stringify(files[id])}).then(r => r.text.split('---PAGE_SPLIT_MARKER---'))`), laid = await js("document.querySelector('.pdf-page-container .textLayer').textContent"), truth = new Set([...text.slice(Math.max(0, number - 1), number + 1), laid.normalize('NFKC')].join('\n').match(/[\p{L}\p{M}'’-]+/gu).map(plain));
        const at = await js(`(() => { const view = ${VIEW}.getBoundingClientRect(); return [...document.querySelectorAll('.pdf-page-container .textLayer span:not(.markedContent)')].filter(s => !s.childElementCount && /\\p{L}/u.test(s.textContent)).map(s => s.getBoundingClientRect()).filter(r => r.width > 3 && r.top > view.top + 70 && r.bottom < view.bottom - 70).map(r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })); })()`);
        const step = Math.max(1, Math.floor(at.length / 16)), got = [];
        for (let index = 0; index < at.length; index += step) {
          const { x, y } = at[index];
          for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: ['alt'] });
          await pause(120); const word = await js("document.querySelector('[data-word-lookup-card]')?.dataset.wordLookupCard ?? ''"); if (word) got.push(word);
          if (index === 0) await shot('lookup-' + id);
          win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await pause(60);
        }
        // Compared with the text BagLib keeps for the search, which knows a gap without a space, and with that of the page, which does not cut «diff erent».
        const wrong = got.filter(word => !truth.has(plain(word)) && plain(word) !== 'الله');
        check(`word lookup ${id}: the word clicked is the word shown`, got.length >= 8 && !wrong.length, { wrong, got });
      }
    },
    // KEY-907
    beside: async () => {
      for (const [id, number] of [['arabic', 6], ['english', 24], ['savedvowels', 1]]) {
        await open(id); if (number > 1) await goTo(number);
        const rows = await js(`(() => { const view = ${VIEW}.getBoundingClientRect(), page = document.querySelector('.pdf-page-container').getBoundingClientRect(), rows = [];
          for (const s of document.querySelectorAll('.pdf-page-container .textLayer span:not(.markedContent)')) { if (!s.textContent.trim()) continue; const r = s.getBoundingClientRect(), mid = r.top + r.height / 2; if (r.top < view.top + 60 || r.bottom > view.bottom - 60) continue; const row = rows.find(o => Math.abs(o.y - mid) < ${id === 'savedvowels' ? 16 : 7}); if (row) { row.left = Math.min(row.left, r.left); row.right = Math.max(row.right, r.right); } else rows.push({ y: mid, left: r.left, right: r.right }); }
          return rows.sort((a, b) => a.y - b.y).filter(r => r.right - r.left > page.width * 0.4).map(r => ({ ...r, edge: [page.left, page.right] })); })()`);
        // Three full lines, one under another.
        const at = rows.findIndex((row, i) => rows[i + 2] && rows[i + 2].y - row.y < 130 && [1, 2].every(n => Math.abs(rows[i + n].left - row.left) < 60)), [one, , three] = rows.slice(at < 0 ? 0 : at), rtl = id !== 'english', middle = (one.left + one.right) / 2;
        const chosen = () => js(`(() => { const all = [...getSelection().getRangeAt(0).getClientRects()].filter(r => r.width > 1 && r.height > 3), of = y => { const on = all.filter(r => r.top <= y && r.bottom >= y); return on.length ? [Math.min(...on.map(r => r.left)), Math.max(...on.map(r => r.right))].map(Math.round) : null; }; return { one: of(${one.y}), three: of(${three?.y ?? 0}), text: String(getSelection()).length }; })()`);
        const near = (a, b, by = 14) => Math.abs(a - b) <= by, clear = async () => { await js("getSelection().removeAllRanges()"); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await pause(300); };
        const out = { left: Math.max(one.edge[0] + 6, one.left - 45), right: Math.min(one.edge[1] - 6, one.right + 45) };
        await drag({ x: middle, y: one.y }, { x: out.left, y: one.y }); let got = await chosen();
        check(`beside ${id}: past the left end, the line is chosen up to it`, near(got.one[0], one.left) && near(got.one[1], middle, 25), { got, one, middle }); if (rtl) await shot('beside-left-' + id); await clear();
        await drag({ x: middle, y: one.y }, { x: out.right, y: one.y }); got = await chosen();
        check(`beside ${id}: past the right end, the line is chosen up to it`, near(got.one[1], one.right) && near(got.one[0], middle, 25), { got, one, middle }); await clear();
        if (!three || at < 0) { check(`beside ${id}: three lines are on the page`, id === 'savedvowels', rows.length); continue; }
        // To the end of the third line, where its reading ends.
        await drag({ x: middle, y: one.y }, { x: rtl ? out.left : out.right, y: three.y }); got = await chosen();
        check(`beside ${id}: over three lines, from the word to the end of the third`, near(got.one[rtl ? 0 : 1], rtl ? one.left : one.right) && near(got.one[rtl ? 1 : 0], middle, 25) && near(got.three[0], three.left) && near(got.three[1], three.right), { got, one, three, middle }); await shot('beside-lines-' + id); await clear();
        // A drag that ends on a word of the third line, not beside it.
        const to = (three.left + three.right) / 2; await drag({ x: middle, y: one.y }, { x: to, y: three.y }); got = await chosen();
        check(`beside ${id}: over three lines, to a word of the third`, near(got.one[rtl ? 0 : 1], rtl ? one.left : one.right) && near(got.three[rtl ? 1 : 0], rtl ? three.right : three.left) && near(got.three[rtl ? 0 : 1], to, 45), { got, three, to }); await clear();
      }
    },
    // KEY-887
    easy: async () => {
      for (const [id, number, words] of [['arabic', 6, ['الحمد لله رب العالمين', 'وغيرهما']], ['arabic', 2, []], ['saved', 1, ['رب العالمين', 'القارئ يقرأ السطور', 'كما هي في']], ['english', 24, ['the ']], ['savedsloping', 1, ['رب العالمين', 'القارئ يقرأ السطور', 'كما هي في']], ['savedvowels', 1, ['الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ', 'إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ']]]) {
        await open(id); if (number > 1) await goTo(number);
        await mode('reflow'); await until("!!document.querySelector('[data-reflow-paragraph]')", 'the easy reading view'); await pause(800);
        const text = await js("document.querySelector('[data-reflow-content]').innerText"), notice = await js("!!document.querySelector('[data-reflow-unmapped-notice]')");
        check(`easy reading ${id} ${number}: words, not scattered letters`, words.every(w => text.includes(w)) && text.split(/\s+/).filter(w => w.length > 2).length > text.split(/\s+/).length * 0.5, words.filter(w => !text.includes(w)));
        if (id.startsWith('saved') || number === 2) check(`easy reading ${id} ${number}: no message about lost letters`, !notice);
        const dir = await js("document.querySelector('[data-reflow-paragraph]').getAttribute('dir')"); check(`easy reading ${id} ${number}: its direction`, dir === (id === 'english' ? 'ltr' : 'rtl'), dir);
        await shot(`easy-reading-${id}-${number}`);
      }
    },
  };
  const only = (process.env.BAGLIB_READER_PLACE_ONLY || Object.keys(parts).join(',')).split(',');
  for (const name of only) await parts[name]().catch(async error => { check(name, false, error.message); await shot('fault-' + name); });
}
require(path.join(root, require(path.join(root, 'package.json')).main));
