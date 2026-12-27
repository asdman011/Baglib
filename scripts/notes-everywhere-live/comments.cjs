// Comments of every kind, made with the mouse and the keyboard, and how each reads in Notes afterwards: which words it is
// about must be marked in their own ayah, hadith, verse or sentence, where they are from must be said, and the reader's own
// words must stand apart from them.
// Run: npx electron scripts/notes-everywhere-live/comments.cjs en text [dark]   (Quran, Sunnah, poetry)
//      npx electron scripts/notes-everywhere-live/comments.cjs en media [dark]  (books)
const { app } = require('electron'), fs = require('node:fs'), path = require('node:path');
const media = process.argv.includes('media');
const files = process.env.BAGLIB_REAL_FILES || path.resolve(__dirname, '../../tests/real-files');
const find = (folder, end) => path.join(files, folder, fs.readdirSync(path.join(files, folder)).filter(name => name.endsWith(end)).sort((a, b) => fs.statSync(path.join(files, folder, a)).size - fs.statSync(path.join(files, folder, b)).size)[0]);
require('./lib.cjs').start({ app, name: media ? 'notes-media' : 'notes-forms', limit: 240_000, run: async w => {
  const { win, js, until, check, lang, look, raw, everything, shot, mouse, press, key, type, drag, go, pause } = w, ar = lang === 'ar';
  let turn = 0; const words = () => ar ? `هذا رأيي في الموضع رقم ${++turn}` : `This is what I think of place ${++turn}`;
  const flat = text => `${text ?? ''}`.replace(/[\p{M}ـ\u200b-\u200f\u2066-\u2069]/gu, '').replace(/[أإآٱ]/gu, 'ا').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const opened = async () => { await until("document.activeElement?.matches('[data-note-side-panel] .cm-content, [data-comment-window] .cm-content')", 'the cursor in the box'); await pause(400); };
  const kept = () => until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", 'the words are kept');
  const menu = async (point, action) => { mouse(point.x, point.y, 'right'); await until("!!document.querySelector('[data-menu-action]')", 'the menu', 6000); await pause(200);
    for (const more of ['more-actions', 'more']) if (await js(`!document.querySelector('[data-menu-action="${action}"]') && !!document.querySelector('[data-menu-action="${more}"]')`)) { await press(`[data-menu-action="${more}"]`); await pause(350); }
    await until(`!!document.querySelector('[data-menu-action="${action}"]')`, `the menu with ${action}`, 5000).catch(async error => { throw new Error(`${error.message} ${JSON.stringify(await js("[...document.querySelectorAll('[data-menu-action]')].map(e => e.dataset.menuAction)"))}`); }); await pause(120); await press(`[data-menu-action="${action}"]`); };
  const shut = async () => { for (let i = 0; i < 3 && await js("!!document.querySelector('[data-note-side-panel], [data-comment-window], [role=dialog], [role=menu]')"); i++) { await key('Escape'); await pause(300); } };
  const record = async () => { await press('[data-note-voice]'); await until("!!document.querySelector('[data-voice-stop-btn]')", 'recording', 10_000); await pause(1300); if (await js("document.querySelector('[data-voice-transcribe]')?.getAttribute('aria-pressed')") !== 'false') throw new Error('transcription is not off'); await press('[data-note-voice]'); await until("!document.querySelector('[data-voice-recorder]')", 'the recording ends', 15_000); await pause(700); await kept(); };
  const made = [];
  /** `act` gives what must be marked: the words, or nothing for a whole passage. */
  const only = process.argv.find(arg => arg.startsWith('only='))?.slice(5), wanted = name => !only || new RegExp(only, 'iu').test(name);
  const place = async (name, wants, act) => {
    if (!wanted(name)) return;
    const before = new Map((await everything()).map(note => [note.id, note.content]));
    try {
      const own = wants.voice ? '' : words(), said = await act(own); await pause(700);
      const note = (await everything()).find(item => before.get(item.id) !== item.content);
      check(`${name}: kept`, !!note, note ? '' : 'no note'); if (note) made.push({ name, own, wants: { ...wants, said }, id: note.id });
    } catch (error) { check(`${name}: kept`, false, error.message); await shot('fault-' + name.replace(/\W+/g, '-')); }
    await shut();
  };
  await w.ready();
  if (!media) {
    await w.quran();
    const aya = '[data-quran-mushaf=""] .mushaf-svg-surface [data-surah][data-aya]';
    if (wanted('Quran, words several one an ayah two')) { await go('quran'); await until(`document.querySelectorAll('${aya}').length > 5`, 'the mushaf', 30_000); await pause(700);
    await js("(() => { const e = document.querySelector('[data-quran-page-input]'); if (!e) return; e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '1'); e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await key('Return');
    await until(`[...document.querySelectorAll('${aya}')].some(e => +e.dataset.surah === 1 && +e.dataset.aya === 7)`, 'the first page', 10_000); await pause(800); }
    const word = (ayah, index) => js(`(() => { const e = [...document.querySelectorAll('${aya}')].find(e => +e.dataset.surah === 1 && +e.dataset.aya === ${ayah} && +e.getAttribute('data-word-index-in-ayah') === ${index}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: e.getAttribute('data-canonical') || e.getAttribute('data-hafs') || '' }; })()`);
    await place('Quran, an ayah, a comment', { from: /1:4|٤/u }, async own => { await menu(await word(4, 1), 'comment'); await opened(); await type(own); await kept(); });
    await place('Quran, one word', { from: /1:2|٢/u }, async own => { const at = await word(2, 3); await menu(at, 'note-word'); await opened(); await type(own); await kept(); return at.text; });
    await place('Quran, several words, a comment', { from: /1:7|٧/u }, async own => { const a = await word(7, 3), b = await word(7, 4); await drag(a, b); await menu(a, 'comment'); await opened(); await type(own); await kept(); return `${a.text} ${b.text}`; });
    await key('Escape'); await place('Quran, words over two ayahs, a note', { from: /1:5|٥/u }, async own => { const a = await word(5, 3), b = await word(6, 2); await drag(a, b); await menu(b, 'note'); await opened(); await type(own); await kept(); return a.text; });
    if (wanted('Sunnah, a word in the chain text sentence some words voice hadith')) { await go('sunnah'); await until("!!document.querySelector('[data-hadith-id] [data-hadith-words]')", 'the hadiths', 60_000); await pause(700); }
    // Words of a part of the first hadith that is on the screen, by their numbers in that part.
    const part = (selector, from, to) => js(`(() => { const root = [...document.querySelectorAll('[data-hadith-words]')].find(e => e.querySelector('${selector}')?.textContent.trim().split(/\\s+/).length > ${to}); const box = root.querySelector('${selector}'); root.scrollIntoView({ block: 'start' }); document.scrollingElement; const walker = document.createTreeWalker(box, 4), found = []; let n = walker.nextNode(); for (; n; n = walker.nextNode()) for (const m of n.data.matchAll(/\\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); found.push({ text: m[0], r }); } const at = i => { const r = found[i].r.getClientRects()[0]; return { l: r.left, r: r.right, x: r.left + r.width / 2, y: r.top + r.height / 2 }; }; return { first: at(${from}), last: at(${to}), text: found.slice(${from}, ${to} + 1).map(f => f.text).join(' '), id: root.closest('[data-hadith-id]').dataset.hadithId }; })()`);
    const choose = async (selector, from, to) => { await part(selector, from, to); await pause(300); const at = await part(selector, from, to), rtl = lang === 'ar' || await js(`getComputedStyle(document.querySelector('[data-hadith-words]')).direction === 'rtl'`);
      await drag({ x: rtl ? at.first.r - 1 : at.first.l + 1, y: at.first.y }, { x: rtl ? at.last.l + 1 : at.last.r - 1, y: at.last.y }); await pause(200); return at; };
    await place('Sunnah, a hadith, a comment', { hadith: true }, async own => { const at = await part('[data-matn], [data-isnad]', 1, 2); await pause(300); await menu((await part('[data-matn], [data-isnad]', 1, 2)).first ?? at.first, 'comment'); await opened(); await type(own); await kept(); });
    await place('Sunnah, a word in the chain', { hadith: true }, async own => { await part('[data-isnad]', 1, 1); await pause(300); const at = await part('[data-isnad]', 1, 1); await menu(at.first, 'note-word'); await opened(); await type(own); await kept(); return at.text; });
    await place('Sunnah, a word in the text', { hadith: true }, async own => { await part('[data-matn]', 2, 2); await pause(300); const at = await part('[data-matn]', 2, 2); await menu(at.first, 'note-word'); await opened(); await type(own); await kept(); return at.text; });
    await place('Sunnah, some words, a comment', { hadith: true }, async own => { const at = await choose('[data-matn]', 1, 4); await menu(at.first, 'comment'); await opened(); await type(own); await kept(); return at.text; });
    await js('getSelection().removeAllRanges()');
    await place('Sunnah, a sentence, a note', { hadith: true }, async own => { const at = await choose('[data-matn]', 0, 9); await menu(at.first, 'note'); await opened(); await type(own); await kept(); return at.text; });
    await js('getSelection().removeAllRanges()');
    await place('Sunnah, only a voice', { hadith: true, voice: true }, async () => { const at = await part('[data-isnad]', 2, 2); await menu(at.first, 'comment'); await opened(); await record(); });
    if (wanted('Poetry, a word some words two verses')) { await go('bayan'); await pause(700);
    if (await js("!document.querySelector('[data-bayan-poem]')")) { await js('window.electronAPI.poetry.importBundled().then(() => 0)'); await js('setTimeout(() => location.reload(), 30)'); await pause(1500); await until("!!document.querySelector('[data-app-launcher]')", 'the app', 40_000); await go('bayan'); }
    await until("!!document.querySelector('[data-bayan-poem]')", 'the poems', 60_000); await js("document.querySelector('[data-bayan-poem]').click()"); await until("document.querySelectorAll('[data-poetry-row]').length > 3", 'a poem', 30_000); await pause(700); }
    const verse = (row, half, index) => js(`(() => { const e = document.querySelectorAll('[data-poetry-row]')[${row}].querySelectorAll('[data-poetry-hemistich]')[${half}], walker = document.createTreeWalker(e, 4), found = []; for (let n = walker.nextNode(); n; n = walker.nextNode()) for (const m of n.data.matchAll(/\\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); found.push({ text: m[0], b: r.getBoundingClientRect() }); } const f = found[${index}]; return { x: f.b.x + f.b.width / 2, y: f.b.y + f.b.height / 2, l: f.b.left, r: f.b.right, text: f.text }; })()`);
    await place('Poetry, a word', {}, async own => { const at = await verse(0, 1, 1); await menu(at, 'note-word'); await opened(); await type(own); await kept(); return at.text; });
    await place('Poetry, some words', {}, async own => { const a = await verse(1, 0, 0), b = await verse(1, 0, 1); await drag({ x: a.r - 1, y: a.y }, { x: b.l + 1, y: b.y }); await menu(b, 'note'); await opened(); await type(own); await kept(); return `${a.text} ${b.text}`; });
    await js('getSelection().removeAllRanges()');
    await place('Poetry, two verses', { whole: true }, async own => { const a = await verse(2, 0, 1), b = await verse(3, 0, 1); await drag(a, b); await pause(300); await menu(b, 'note'); await opened(); await type(own); await kept(); });
  } else {
    const pdf = find(`pdf/${lang}/text-layer`, '.pdf'), other = find('pdf/en/text-layer', '.pdf'), epub = find('epub/en', '.epub');
    const title = ar ? 'الرسالة: في أصول الفقه' : 'Al Tawhid: Its Implications for Thought and Life';
    for (const [id, file, name] of [['pdf', pdf, title], ['latin', other, 'Al Tawhid: Its Implications for Thought and Life'], ['epub', epub, 'Nineteen Eighty-Four']]) await js(`window.electronAPI.addBook(${JSON.stringify({ id: `book-${id}`, title: name, author: id === 'pdf' && ar ? 'محمد بن إدريس الشافعي' : 'Ismail al-Faruqi', workType: 'book', bookType: 'digital', digitalFormat: id === 'epub' ? 'EPUB' : 'PDF', filePath: file })})`).catch(() => {});
    await js('setTimeout(() => location.reload(), 30)'); await pause(1500); await until("!!document.querySelector('[data-app-launcher]')", 'the app', 40_000);
    const comment = async own => { await press('[data-selection-comment]'); await until("!!document.querySelector('[data-comment-window] .cm-content')", 'the comment', 8000); await pause(400); if (own) { await type(own); await pause(1300); } };
    // A line is all the pieces standing at one height: some Arabic books keep their text in pieces of one or two letters.
    const pick = async () => { const line = await js(`(() => { const lines = new Map(); for (const s of document.querySelectorAll('.pdf-page-container .textLayer span:not(.markedContent)')) { const r = s.getBoundingClientRect(); if (!s.textContent.trim() || r.top < 160 || r.bottom > innerHeight - 160) continue; const key = Math.round((r.top + r.height / 2) / 6), of = lines.get(key) ?? { text: '', l: Infinity, r: -Infinity, y: r.top + r.height / 2 }; of.text += s.textContent; of.l = Math.min(of.l, r.left); of.r = Math.max(of.r, r.right); lines.set(key, of); } const long = [...lines.values()].filter(line => line.text.length > 25 && line.r - line.l > 120); const line = long[Math.floor(long.length / 2)]; return line ? { x: line.l, y: line.y, w: line.r - line.l } : null; })()`); if (!line) throw new Error('no line of the page is seen');
      await drag({ x: line.x + line.w * (ar ? 0.65 : 0.35), y: line.y }, { x: line.x + line.w * (ar ? 0.35 : 0.65), y: line.y }); await until("!!document.querySelector('[data-selection-comment]')", 'the bar of the selection', 8000); return js("getSelection().toString()"); };
    win.webContents.send('study:navigate', 'book:book-latin#p=5'); await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 5", 'the page of the PDF', 40_000); await pause(1300);
    await place('PDF, some words of a sentence', { book: 'Al Tawhid' }, async own => { const said = await pick(); await comment(own); return said; });
    await place('PDF, only a voice on some words', { book: 'Al Tawhid', voice: true }, async () => { const said = await pick(); await comment(''); await record(); return said; });
    await place('PDF, a comment on the page', { exactly: ar ? 'صفحة ٥ · Al Tawhid' : 'Page 5 · Al Tawhid' }, async own => { const r = await js("(() => { const r = document.querySelector('.pdf-page-container').getBoundingClientRect(); return { x: r.x + 14, y: Math.max(r.y, 0) + 260 }; })()"); await menu(r, 'page-comment'); await until("!!document.querySelector('[data-comment-window] .cm-content')", 'the comment', 8000); await pause(400); await type(own); await pause(1300); });
    if (ar) { win.webContents.send('study:navigate', 'book:book-pdf#p=5'); await pause(2500); await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 5", 'the page of the Arabic PDF', 40_000); await pause(1300);
      await place('Arabic PDF, a comment on the page', { exactly: 'صفحة ٥ · الرسالة' }, async own => { const r = await js("(() => { const r = document.querySelector('.pdf-page-container').getBoundingClientRect(); return { x: r.x + 14, y: Math.max(r.y, 0) + 260 }; })()"); await menu(r, 'page-comment'); await until("!!document.querySelector('[data-comment-window] .cm-content')", 'the comment', 8000); await pause(400); await type(own); await pause(1300); });
      await place('Arabic PDF, some words', { book: 'الرسالة', loose: true, around: 'فتوى محققة منقحة' }, async own => { const said = await pick(); await comment(own); return said; }); }
    win.webContents.send('study:navigate', 'book:book-epub'); await pause(4500);
    await place('EPUB, some words of a sentence', { book: 'Nineteen Eighty-Four' }, async own => {
      const seen = "(() => { const roots = [{ root: document.body, x: 0, y: 0 }]; for (const at of roots) for (const e of at.root.querySelectorAll('*')) { if (e.shadowRoot) roots.push({ root: e.shadowRoot, x: at.x, y: at.y }); if (e.tagName === 'IFRAME' && e.contentDocument?.body) { const r = e.getBoundingClientRect(); roots.push({ root: e.contentDocument.body, x: at.x + r.x, y: at.y + r.y }); } } for (const at of roots.reverse()) { const walker = document.createTreeWalker(at.root, 4); for (let n = walker.nextNode(); n; n = walker.nextNode()) { if (n.data.trim().length < 60 || /^(STYLE|SCRIPT)$/.test(n.parentElement?.tagName)) continue; const words = [...n.data.matchAll(/\\S+/g)]; const range = n.ownerDocument.createRange(); range.setStart(n, words[3].index); range.setEnd(n, words[5].index + words[5][0].length); const r = range.getClientRects()[0]; if (r && r.width > 40 && range.getClientRects().length === 1 && r.top + at.y > 140 && r.bottom + at.y < innerHeight - 160 && r.left + at.x > 40 && r.right + at.x < innerWidth - 60) return { x: r.x + at.x, y: r.y + at.y, w: r.width, h: r.height, text: range.toString() }; } } return null; })()";
      let line = await js(seen); for (let i = 0; !line && i < 16; i++) { await key('PageDown'); await pause(500); line = await js(seen); }
      if (!line) throw new Error('no line of the book is seen');
      await drag({ x: line.x + 1, y: line.y + line.h / 2 }, { x: line.x + line.w - 1, y: line.y + line.h / 2 }); await until("!!document.querySelector('[data-selection-comment]')", 'the bar of the selection', 8000); await comment(own); return line.text; });
  }

  await go('notes'); await pause(1000);
  for (const [index, { name, own, wants, id }] of made.entries()) {
    const now = await look(id, 600).catch(error => ({ error: error.message, count: {}, marks: [] })), bad = [], said = flat(wants.said).slice(0, 60);
    if (now.error) bad.push(now.error);
    else {
      if (own && !`${now.text}`.includes(own)) bad.push('own words are missing in the note');
      if (own && !`${now.row}`.includes(own.slice(0, 20))) bad.push('own words are missing in the list');
      if (own && now.title) bad.push(`the first line stands twice: ${now.title}`);
      if (!now.mine) bad.push('nothing says which words are the reader’s');
      if (wants.around && (!`${now.quote}`.includes(wants.around) || !now.marks[0] || !`${now.quote}`.includes(now.marks[0].trim()))) bad.push(`the sentence is not readable: ${now.quote} (${now.marks[0]})`);
      if (said && !wants.loose && (!flat(now.marks[0]).startsWith(said.slice(0, 30)) || !flat(now.marks[1]))) bad.push(`marked ${JSON.stringify(now.marks)} and not ${said}`);
      if (said && !wants.loose && flat(now.quote).length <= said.length) bad.push('the words stand without what is around them');
      if (!said && now.marks[0]) bad.push(`marked ${now.marks[0]} in a whole passage`);
      if (wants.exactly && (flat(now.from) !== flat(wants.exactly) || flat(now.reference) !== flat(wants.exactly) || now.quote)) bad.push(`says ${now.from} / ${now.reference}`);
      if (wants.from && !wants.from.test(now.from)) bad.push(`from ${now.from}`);
      if (wants.hadith && !/[0-9٠-٩]/u.test(now.from)) bad.push(`does not say which hadith: ${now.from}`);
      if (wants.book && !now.from.includes(wants.book)) bad.push(`does not say which book: ${now.from}`);
      if (wants.voice && (!now.count['baglib-voice-note'] || !now.has.includes('recording'))) bad.push('the recording is not shown');
      for (const [part, where] of [['editor', now.text], ['list', now.row], ['head', now.head]]) for (const sign of raw(where)) bad.push(`${part}: ${sign}`);
    }
    await shot(`c-${media ? 'm' : 't'}${String(index + 1).padStart(2, '0')}`);
    check(`${name}: read in Notes`, !bad.length, { ...(bad.length ? { bad } : {}), marks: now.marks, from: now.from, row: now.row, quote: `${now.quote}`.slice(0, 160), color: now.color });
  }
  check('Something was commented on', made.length > 0, only ?? '');
  console.log('took', Math.round(process.uptime()), 's'); console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
