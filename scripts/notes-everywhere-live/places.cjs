// Makes a note in every place of BagLib where one can be made, by the mouse and the keyboard, and then opens each in the
// Notes screen: its words, its source, its recording and its pictures must be there, and nothing may be read as code.
// Run: npx electron scripts/notes-everywhere-live/places.cjs en text   (Quran, Sunnah, poetry; about a minute)
//      npx electron scripts/notes-everywhere-live/places.cjs en media  (books, lectures, a course, Today, Notes)
// Real files are read from tests/real-files (BAGLIB_REAL_FILES when they are elsewhere).
const { app, webContents } = require('electron'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const media = process.argv.includes('media');
const files = process.env.BAGLIB_REAL_FILES || path.resolve(__dirname, '../../tests/real-files');
const find = (folder, end) => path.join(files, folder, fs.readdirSync(path.join(files, folder)).filter(name => name.endsWith(end)).sort((a, b) => fs.statSync(path.join(files, folder, a)).size - fs.statSync(path.join(files, folder, b)).size)[0]);
require('./lib.cjs').start({ app, name: media ? 'notes-media' : 'notes-forms', limit: 280_000, run: async w => {
  const { win, js, until, check, lang, look, raw, everything: notes, shot, mouse, press, key, type, drag, go, pause } = w, ar = lang === 'ar';
  let turn = 0; const words = () => `${ar ? 'كلامي أنا رقم' : 'My own words number'} ${++turn}`;
  const box = "document.querySelector('[data-note-side-panel]')";
  const opened = async () => { await until("document.activeElement?.matches('[data-note-side-panel] .cm-content')", 'the cursor in the note box'); await pause(500); };
  const kept = () => until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", 'the words are kept');
  const menu = async (point, action) => { mouse(point.x, point.y, 'right'); await until("!!document.querySelector('[data-menu-action]')", 'the menu', 6000); await pause(250);
    for (const more of ['more-actions', 'more']) if (await js(`!document.querySelector('[data-menu-action="${action}"]') && !!document.querySelector('[data-menu-action="${more}"]')`)) { await press(`[data-menu-action="${more}"]`); await pause(400); }
    await until(`!!document.querySelector('[data-menu-action="${action}"]')`, `the menu with ${action}`, 6000).catch(async error => { throw new Error(`${error.message} ${JSON.stringify(await js("[...document.querySelectorAll('[data-menu-action]')].map(e => e.dataset.menuAction)"))}`); }); await pause(150); await press(`[data-menu-action="${action}"]`); };
  const shut = async () => { for (let i = 0; i < 3 && await js("!!document.querySelector('[data-note-side-panel], [data-comment-window], [role=dialog], [role=menu]')"); i++) { await key('Escape'); await pause(350); } };
  // Every note that appeared while something was done, with what it must have.
  const made = []; let marked = '';
  const place = async (name, wants, act) => {
    marked = '';
    const before = new Map((await notes()).map(note => [note.id, note.content]));
    try {
      const own = words(); await act(own); await pause(900);
      const after = (await notes()).filter(note => !before.has(note.id) || before.get(note.id) !== note.content);
      const note = after.find(item => item.content.includes(own)) ?? after[0];
      check(`${name}: a note was made`, !!note && (wants.own === false || note.content.includes(own)), note?.content ?? 'no note');
      if (note) made.push({ name, own, wants: { ...wants, marked }, id: note.id });
    } catch (error) { check(`${name}: a note was made`, false, error.message); await shot('fault-' + name.replace(/\W+/g, '-')); }
    await shut();
  };
  const picture = async target => js(`(async () => { const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90; const pen = canvas.getContext('2d'); pen.fillStyle = '#7fd3a9'; pen.fillRect(0, 0, 160, 90); const blob = await new Promise(r => canvas.toBlob(r, 'image/png')); const files = new DataTransfer(); files.items.add(new File([blob], 'board.png', { type: 'image/png' })); const e = ${target}; e.focus(); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true })); return true; })()`);
  await w.ready();

  if (!media) {
    await w.quran(); await go('quran');
    const aya = '[data-quran-mushaf=""] .mushaf-svg-surface [data-surah][data-aya]';
    await until(`document.querySelectorAll('${aya}').length > 5`, 'the mushaf', 30_000); await pause(800);
    await js("(() => { const e = document.querySelector('[data-quran-page-input]'); if (!e) return; e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '1'); e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await key('Return');
    await until(`[...document.querySelectorAll('${aya}')].some(e => +e.dataset.surah === 1 && +e.dataset.aya === 4)`, 'the first page', 10_000); await pause(900);
    const at = await js(`(() => { const e = [...document.querySelectorAll('${aya}')].find(e => +e.dataset.surah === 1 && +e.dataset.aya === 4); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    mouse(at.x, at.y, 'right'); await pause(500); console.log('ayah menu', JSON.stringify(await js("[...document.querySelectorAll('[data-menu-action]')].map(e => e.dataset.menuAction)"))); await key('Escape'); await pause(300);
    await place('Quran, one word, with a picture and a recording', { source: true, picture: 1, voice: 1 }, async own => {
      await menu(at, 'note-word'); await opened(); await type(own); await kept();
      await picture(`${box}.querySelector('.cm-content')`); await until(`!!${box}.querySelector('.cm-content img')`, 'the picture', 10_000); await kept();
      await press('[data-note-voice]'); await until("!!document.querySelector('[data-voice-stop-btn]')", 'recording', 10_000); await pause(1500); await press('[data-note-voice]'); await until("!document.querySelector('[data-voice-recorder]')", 'the recording ends', 15_000); await pause(900); await kept();
    });
    await place('Quran, a comment on an ayah', { source: true }, async own => { await menu(at, 'comment'); await opened(); await type(own); await kept(); });
    await go('sunnah'); await until("!!document.querySelector('[data-hadith-id]')", 'the hadiths', 60_000); await pause(800);
    await place('Sunnah, a hadith, with a recording', { source: true, voice: 1 }, async own => {
      const hadith = await js("(() => { const r = document.querySelector('[data-hadith-id]').getBoundingClientRect(); return { x: r.x + r.width * 0.75, y: Math.min(r.bottom - 60, innerHeight - 200) }; })()");
      await menu(hadith, 'note'); await opened(); await type(own); await kept();
      await press('[data-note-voice]'); await until("!!document.querySelector('[data-voice-stop-btn]')", 'recording', 10_000); await pause(1500); await press('[data-note-voice]'); await until("!document.querySelector('[data-voice-recorder]')", 'the recording ends', 15_000); await pause(900); await kept();
    });
    await place('Sunnah, a hadith sent to a new note', { source: true, own: false }, async () => {
      const hadith = await js("(() => { const r = document.querySelector('[data-hadith-id]').getBoundingClientRect(); return { x: r.x + r.width * 0.75, y: Math.min(r.bottom - 60, innerHeight - 200) }; })()");
      await menu(hadith, 'manuscript'); await until("!!document.querySelector('[data-send-to-new-note]')", 'the notes to choose from', 8000); await pause(500); await shot('send-to'); await press('[data-send-to-new-note]'); await until("!!document.querySelector('[data-note-sent]')", 'it says so', 8000);
    });
    await go('bayan'); await pause(800);
    if (await js("!document.querySelector('[data-bayan-poem]')")) { await js('window.electronAPI.poetry.importBundled().then(() => 0)'); await js('setTimeout(() => location.reload(), 30)'); await pause(1500); await until("!!document.querySelector('[data-app-launcher]')", 'the app', 40_000); await go('bayan'); }
    await until("!!document.querySelector('[data-bayan-poem]')", 'the poems', 60_000); await js("document.querySelector('[data-bayan-poem]').click()"); await until("document.querySelectorAll('[data-poetry-row]').length > 3", 'a poem', 30_000); await pause(800);
    const verse = await js("(() => { const half = [...document.querySelectorAll('[data-poetry-hemistich]')][1], r = half.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    await place('Poetry, a word of a verse', { source: true }, async own => { await menu(verse, 'note-word'); await opened(); await type(own); await kept(); });
    await place('Poetry, a verse sent to the same note', { source: true, own: false }, async () => { await menu(verse, 'manuscript'); await until("document.querySelectorAll('[data-send-to-note-id]').length > 0", 'the notes to choose from', 8000); await pause(400); await press('[data-send-to-note-id]'); await until("!!document.querySelector('[data-note-sent]')", 'it says so', 8000); });
  } else {
    // Books: a PDF with a text layer and an EPUB, in the language of the run.
    const pdf = find(`pdf/${lang}/text-layer`, '.pdf'), epub = find('epub/en', '.epub'), film = find(`video/${lang}`, '.mp4');
    for (const [id, file] of [['pdf', pdf], ['epub', epub]]) await js(`window.electronAPI.addBook(${JSON.stringify({ id: `book-${id}`, title: ar ? `كتاب ${id}` : `Book ${id}`, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: id.toUpperCase(), filePath: file })})`).catch(() => {});
    await js('setTimeout(() => location.reload(), 30)'); await pause(1500); await until("!!document.querySelector('[data-app-launcher]')", 'the app', 40_000);
    win.webContents.send('study:navigate', 'book:book-pdf#p=5'); await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 5", 'the page of the PDF', 40_000); await pause(1500);
    await place('PDF, words of a page, with a comment', { source: true }, async own => {
      const line = await js("(() => { const spans = [...document.querySelectorAll('.pdf-page-container .textLayer span:not(.markedContent)')].filter(s => s.textContent.trim().length > 2).map(s => s.getBoundingClientRect()).filter(r => r.width > 24 && r.top > 160 && r.bottom < innerHeight - 100).sort((a, b) => a.width - b.width).slice(-9); const r = spans[Math.floor(spans.length / 2)]; return { x: r.x, y: r.y, w: r.width, h: r.height }; })()");
      await drag({ x: line.x + 4, y: line.y + line.h / 2 }, { x: line.x + line.w - 4, y: line.y + line.h / 2 }); await until("!!document.querySelector('[data-selection-comment]')", 'the bar of the selection', 8000);
      await press('[data-selection-comment]'); await until("!!document.querySelector('[data-comment-window] .cm-content')", 'the comment', 8000); await pause(500); await type(own); await pause(1500); marked = await js("window.electronAPI.knowledge.getAll().then(all => all.map(i => { try { return JSON.parse(i.location).text; } catch { return ''; } }).find(Boolean) ?? 'nothing')"); if (/\p{Co}/u.test(marked)) marked = '';
    });
    await place('PDF, a comment on the page', { source: true }, async own => { const r = await js("(() => { const r = document.querySelector('.pdf-page-container').getBoundingClientRect(); return { x: r.x + 14, y: Math.max(r.y, 0) + 260 }; })()"); await menu(r, 'page-comment'); await until("!!document.querySelector('[data-comment-window] .cm-content')", 'the comment', 8000); await pause(500); await type(own); await pause(1500); });
    win.webContents.send('study:navigate', 'book:book-epub'); await pause(5000); for (let i = 0; i < 4; i++) { await key('PageDown'); await pause(500); } await pause(800); await shot('epub');
    await place('EPUB, words of a chapter, with a comment', { source: true }, async own => {
      const line = await js("(() => { const roots = [{ root: document.body, x: 0, y: 0 }]; for (const at of roots) for (const e of at.root.querySelectorAll('*')) { if (e.shadowRoot) roots.push({ root: e.shadowRoot, x: at.x, y: at.y }); if (e.tagName === 'IFRAME' && e.contentDocument?.body) { const r = e.getBoundingClientRect(); roots.push({ root: e.contentDocument.body, x: at.x + r.x, y: at.y + r.y }); } } for (const at of roots.reverse()) { const walker = document.createTreeWalker(at.root, 4); for (let n = walker.nextNode(); n; n = walker.nextNode()) { if (n.data.trim().length < 45 || /^(STYLE|SCRIPT)$/.test(n.parentElement?.tagName)) continue; const range = n.ownerDocument.createRange(), from = n.data.search(/\\S/); range.setStart(n, from); range.setEnd(n, from + 24); const r = range.getClientRects()[0]; if (r && r.width > 60 && r.top + at.y > 140 && r.bottom + at.y < innerHeight - 160 && r.left + at.x > 40 && r.right + at.x < innerWidth - 60) return { x: r.x + at.x, y: r.y + at.y, w: r.width, h: r.height, text: n.data.slice(0, 40) }; } } return null; })()");
      if (!line) throw new Error('no line of the book is seen'); console.log('epub line', JSON.stringify(line));
      await drag({ x: line.x + 2, y: line.y + line.h / 2 }, { x: line.x + line.w - 4, y: line.y + line.h / 2 }); await until("!!document.querySelector('[data-selection-comment]')", 'the bar of the selection', 8000);
      await press('[data-selection-comment]'); await until("!!document.querySelector('[data-comment-window] .cm-content')", 'the comment', 8000); await pause(500); await type(own); await pause(1500);
    });
    await place('A quick note while a book is read', { source: false, book: 'book-epub' }, async own => {
      await js("window.dispatchEvent(new CustomEvent('baglib:quick-note-open'))"); await until("!!document.querySelector('[data-quick-note-body]')", 'the quick note', 8000); await pause(500); await shot('quick-note');
      await js("document.querySelector('[data-quick-note-body]').focus()"); await type(own); await press('[data-quick-note-save]'); await pause(600);
    });
    // A lecture.
    const [talk] = await js(`window.electronAPI.lectures.addPaths(${JSON.stringify([film])}).then(async made => made?.length ? made : window.electronAPI.lectures.list())`);
    win.webContents.send('study:navigate', `media:${talk.id}:3`); await until("!!document.querySelector('[data-lecture-write]')", 'the lecture', 30_000); await pause(2500);
    await place('A lecture, a line with its moment and a picture', { source: true, picture: 1 }, async own => {
      await press('[data-lecture-write]'); await press('[data-lecture-take-shot]'); await until("!!document.querySelector('[data-lecture-line-shot] img')", 'the picture in the line', 10_000); await js("document.querySelector('[data-lecture-note-editor] .cm-content').focus()"); await type(own); await shot('lecture'); await key('Return'); await pause(900);
    });
    // A course page of our own.
    const lesson = ar ? 'العصبية رابطة تجمع أهل البلد الواحد.' : 'A bond holds the people of one town together.';
    const server = http.createServer((request, response) => { if (request.url.startsWith('/api')) { response.writeHead(403); response.end('{}'); return; } response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end(`<!doctype html><meta charset="utf-8"><title>${ar ? 'العمران' : 'Week one'} | Coursera</title><body style="font:19px sans-serif;margin:40px"><p id="lesson">${lesson}</p>`); });
    await new Promise(done => server.listen(0, '127.0.0.1', done)); const origin = `http://127.0.0.1:${server.address().port}`; process.env.BAGLIB_COURSERA_WEB = origin;
    await place('A course page, with its words', { source: true, quote: lesson }, async own => {
      await go('pathways'); await until("(() => { const e = [...document.querySelectorAll('[data-pathways-tab=coursera]')].find(e => e.getClientRects().length); e?.click(); return !!e; })()", 'Coursera'); await pause(1200);
      await js(`window.electronAPI.courses.viewOpen('${origin}/learn/a').then(() => true)`); let page; for (let i = 0; i < 80 && !page; i++) { await pause(150); page = webContents.getAllWebContents().find(item => !item.isDestroyed() && item.getURL().startsWith(`${origin}/learn/a`) && !item.isLoading()); }
      await page.executeJavaScript("(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('lesson')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; })()");
      await press('[data-coursera-note]'); await until("!!document.querySelector('[data-course-note-box] .cm-content')", 'the box'); await pause(800); await type(own); await pause(1500); await js("document.querySelector('[data-course-note-box] [data-note-close]').click()");
    });
    server.close();
    // Today's notepad.
    await go('dashboard'); const pad = '[data-dashboard-module="quick-note-scratchpad"]';
    await place('The notepad of Today', {}, async own => {
      await until(`!!document.querySelector('${pad}')`, 'the notepad', 15_000); await js(`document.querySelector('${pad}').scrollIntoView({ block: 'center' })`); await pause(600);
      await press(`${pad} [data-quicknote-placeholder], ${pad} [data-quicknote-editor-slot]`); await until("(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!f && getComputedStyle(f).visibility === 'visible' && !!f.contentDocument.querySelector('.inline-editor'); })()", 'its editor', 20_000); await pause(1200);
      const at = await js("(() => { const f = document.querySelector('[data-quicknote-frame]'), r = f.getBoundingClientRect(), i = f.contentDocument.querySelector('affine-note .inline-editor').getBoundingClientRect(); return { x: r.x + i.x + 20, y: r.y + i.y + i.height / 2 }; })()"); mouse(at.x, at.y); await pause(400); await type(own); await pause(900); await shot('today'); await js(`document.querySelector('${pad} [data-scratchpad-save]')?.click()`); await pause(900);
    });
    // The Notes screen itself: words, a recording and a picture.
    await go('notes'); await until("!!document.querySelector('[data-new-note-button]')", 'Notes'); await pause(600);
    await place('A new note in Notes, with a recording and a picture', { picture: 1, voice: 1 }, async own => {
      await press('[data-new-note-button]'); await until("(() => { const f = document.querySelector('[data-quicknote-frame]'); return !!document.querySelector('[data-note-editor-pane]') && !!f && getComputedStyle(f).visibility === 'visible' && !!f.contentDocument.querySelector('affine-note .inline-editor'); })()", 'its editor', 20_000); await pause(1200);
      const at = await js("(() => { const f = document.querySelector('[data-quicknote-frame]'), r = f.getBoundingClientRect(), i = f.contentDocument.querySelector('affine-note .inline-editor').getBoundingClientRect(); return { x: r.x + i.x + 20, y: r.y + i.y + i.height / 2 }; })()"); mouse(at.x, at.y); await pause(400); await type(own); await pause(700);
      await picture("document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('affine-page-root')").catch(() => {}); await pause(1200);
      if (!await js("!!document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('affine-image img')")) { const id = 'x'; void id; await js(`(async () => { const input = document.querySelector('[data-note-editor-pane] input[type=file][accept*=image]'); const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90; const pen = canvas.getContext('2d'); pen.fillStyle = '#7fd3a9'; pen.fillRect(0, 0, 160, 90); const blob = await new Promise(r => canvas.toBlob(r, 'image/png')); const files = new DataTransfer(); files.items.add(new File([blob], 'board.png', { type: 'image/png' })); input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`); await pause(1500); }
      await press('[data-note-menu]'); await pause(400); if (await js("!document.querySelector('[data-menu-action=record]')")) { await press('[data-menu-action="more-actions"]'); await pause(400); } await press('[data-menu-action=record]');
      await until("!!document.querySelector('[data-voice-record-btn], [data-voice-stop-btn]')", 'the recorder', 10_000); await shot('notes-voice'); if (await js("!document.querySelector('[data-voice-stop-btn]')")) await press('[data-voice-record-btn]'); await until("!!document.querySelector('[data-voice-stop-btn]')", 'recording', 10_000); await pause(1500); await press('[data-voice-stop-btn]');
      await until("!!document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('baglib-voice-note')", 'the player in the note', 15_000); await pause(1500);
    });
  }

  // Each of them in the Notes screen.
  await go('notes'); await pause(1200);
  const all = await notes();
  for (const [index, { name, own, wants, id }] of made.entries()) {
    const note = all.find(item => item.id === id); if (!note) { check(`${name}: it is in Notes`, false); continue; }
    const now = await look(id).catch(error => ({ error: error.message, text: '', count: {} })), text = now.text || now.plain || '', bad = [];
    if (now.error) bad.push(now.error);
    if (now.plain !== null && !now.text) bad.push('opened as plain Markdown');
    if (!now.row) bad.push('not in the list'); if (wants.source && wants.own !== false && !/—/u.test(`${now.row}`)) bad.push('the list does not say what it is about');
    // A passage sent to a note is quoted in it, with where it is from under the words.
    if (wants.own === false && !/—/u.test(text)) bad.push('the quotation does not say where it is from');
    if (wants.own !== false && !text.includes(own)) bad.push('own words missing');
    for (const [part, where] of [['editor', text], ['list', now.row], ['head', now.head]]) for (const sign of raw(where)) bad.push(`${part}: ${sign}`);
    if (wants.voice && (now.count['baglib-voice-note'] ?? 0) < wants.voice) bad.push(`players ${now.count['baglib-voice-note'] ?? 0} of ${wants.voice}`);
    if (wants.picture && now.pictures < wants.picture) bad.push(`pictures ${now.pictures} of ${wants.picture}, broken ${now.broken}`);
    if (wants.marked && !`${now.row}`.includes(wants.marked.replace(/\s+/gu, ' ').trim().slice(0, 20))) bad.push('the list does not show the words of the book');
    if (wants.marked && !`${now.head}`.includes(wants.marked.replace(/\s+/gu, ' ').trim().slice(0, 20))) bad.push('the note does not show the words of the book');
    if (wants.quote && !text.includes(wants.quote)) bad.push('the quoted words are missing');
    if (wants.book && note.workId !== wants.book) bad.push(`not on its book: ${note.workId}`);
    await shot(`place-${media ? 'm' : 't'}${index + 1}`);
    check(`${name}: read in Notes`, !bad.length, { ...(bad.length ? { bad } : {}), row: now.row, head: now.head, text: text.replace(/\s+/gu, ' ').slice(0, 260), stored: note.content.slice(0, 220), ref: note.sourceRef });
  }
  console.log('took', Math.round(process.uptime()), 's'); console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
