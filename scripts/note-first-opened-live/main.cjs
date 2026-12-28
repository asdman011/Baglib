// KEY-913 live check: a note on a book that is the first one opened keeps its own title and tags, and so does what is written
// while the notes are still being read. Off-screen, a profile of its own that is deleted at the end.
// Run after build:main and build:renderer:   npx electron scripts/note-first-opened-live/main.cjs en   (and ar)
const { app, ipcMain } = require('electron');
const path = require('node:path'), fs = require('node:fs');
const root = path.resolve(__dirname, '../..'), lang = process.argv.includes('ar') ? 'ar' : 'en';
const profile = path.join(root, '.baglib-data', `note-first-opened-live-${lang}-${process.pid}`), evidence = path.join(root, '.baglib-data', 'note-first-opened-evidence');
for (const folder of [profile, evidence]) fs.mkdirSync(folder, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);
app.setPath('userData', profile); app.setAppPath(root);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DATA_DIR: profile });
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 150_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)), failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failures.push(name); };
// A large library reads its notes slowly: here for as long as the check needs to look at that moment.
let slow = 0;
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => handle(channel, ['study-notes:list', 'knowledge:get-all'].includes(channel) ? async (...args) => { const value = await listener(...args); if (slow) await pause(slow); return value; } : listener);
const TEXT = {
  ar: { title: 'عنواني أنا', content: 'أول كلمات الملاحظة.', keep: 'يبقى', added: 'جديد', words: ' وزيادة', fresh: 'ملاحظة جديدة', newNote: 'ملاحظة جديدة', file: ['pdf/ar/text-layer', 'الدفاع'] },
  en: { title: 'My own title', content: 'First words of the note.', keep: 'keep-me', added: 'new', words: ' and more', fresh: 'A fresh note', newNote: 'New note', file: ['pdf/en/text-layer', 'lyrics'] },
}[lang];
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(async error => { console.log('FAIL', lang, error.message); failures.push('error'); fs.writeFileSync(path.join(evidence, `fault-${lang}.png`), (await win.webContents.capturePage()).toPNG()); }).finally(() => { console.log(failures.length ? `FAILED ${lang}: ${failures.join('; ')}` : `ALL PASSED ${lang}`); app.exit(failures.length ? 1 : 0); }));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 200)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await js(code).catch(() => false); if (value) return value; await pause(60); } throw new Error(`timed out: ${label}`); };
  const shot = async name => { win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const type = async text => { for (const keyCode of text) { win.webContents.sendInputEvent({ type: 'char', keyCode }); await pause(15); } };
  const press = keyCode => { for (const kind of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type: kind, keyCode }); };
  /** Read in the store itself, without the wait that is put on the readings. */
  const stored = async id => { const before = slow; slow = 0; try { return (await js('window.electronAPI.studyNotes.list()')).find(note => note.id === id); } finally { slow = before; } };
  const storedWhen = async (id, good, label) => { for (let i = 0; i < 100; i++) { const note = await stored(id); if (note && good(note)) return note; await pause(150); } throw new Error(`timed out: ${label} ${JSON.stringify(await stored(id))}`); };
  const facts = note => [note.title, note.tags, note.content, note.workId, note.revision];
  const put = note => js(`window.electronAPI.studyNotes.save(${JSON.stringify(note)})`);
  const start = async wait => {
    slow = 0; await win.loadURL('app://-/');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=notes]')`, 'the app'); await pause(1500);
    slow = wait; await js("document.querySelector('[data-nav-item=notes]').click()");
  };
  const open = () => js("(() => ({ title: document.querySelector('[data-note-editor-title]')?.value ?? null, tags: [...document.querySelectorAll('[data-note-tags] bdi')].map(e => e.textContent) }))()");
  const addTag = async name => {
    await js("document.querySelector('[data-note-tag-add]').click()"); await until("!!document.querySelector('[data-note-tags] input')", 'the box for a tag');
    await js("document.querySelector('[data-note-tags] input').focus()"); await type(name); press('Enter'); await pause(300);
  };
  const leaveWindow = () => js("dispatchEvent(new Event('blur'))");

  win.setContentSize(1400, 900); win.show(); win.webContents.focus();
  await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'the app');
  const folder = path.join(process.env.BAGLIB_REAL_FILES || path.join(root, 'tests/real-files'), TEXT.file[0]), file = path.join(profile, 'book.pdf');
  fs.copyFileSync(path.join(folder, fs.readdirSync(folder).find(name => name.includes(TEXT.file[1]))), file);
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true })"); await js("window.electronAPI.settings.set('shell.navPinned.v1', true)");
  await js(`window.electronAPI.addBook(${JSON.stringify({ id: 'book-1', title: 'Book 1', author: 'x', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', filePath: file, language: lang })})`);
  await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', 'light')`);

  // The steps of KEY-913, three notes, each the newest one; the last with notes that are read slowly.
  for (const [at, wait] of [0, 0, 2500].entries()) {
    const id = 'first-' + at, name = `note ${at + 1}${wait ? ', read slowly' : ''}: `;
    await put({ id, title: TEXT.title, content: TEXT.content, aliases: ['alias'], tags: [TEXT.keep], workId: 'book-1' });
    await start(wait);
    if (wait) {
      await until("!!document.querySelector('[data-note-waiting]')", 'the place of the note'); await shot('waiting');
      check(name + 'nothing can be written before it is read', await js("!document.querySelector('[data-note-editor-pane]') && !document.querySelector('[data-study-note]')"));
    }
    await until("!!document.querySelector('[data-note-editor-title]')", 'the note'); slow = 0; await pause(600);
    const shown = await open();
    check(name + 'its own title and tag are shown', shown.title === TEXT.title && shown.tags.join() === '#' + TEXT.keep, shown);
    check(name + 'looking writes nothing', (await stored(id)).revision === 1);
    await addTag(TEXT.added); await leaveWindow();
    const kept = await storedWhen(id, note => note.revision > 1, 'the tag');
    check(name + 'a tag is added and nothing is lost', kept.title === TEXT.title && [...kept.tags].sort().join() === [TEXT.keep, TEXT.added].sort().join() && kept.content === TEXT.content && kept.workId === 'book-1' && kept.revision === 2, facts(kept));
    if (at === 0) await shot('kept');
  }

  // Words written in the editor itself.
  win.webContents.focus();
  await until("(() => { const f = document.querySelector('[data-quicknote-frame]'); return f && getComputedStyle(f).visibility === 'visible' && !!f.contentDocument?.querySelector('.inline-editor'); })()", 'the editor');
  const caret = await js("(() => { const f = document.querySelector('[data-quicknote-frame]').getBoundingClientRect(); return { x: Math.round(f.left + f.width / 2), y: Math.round(f.top + 30) }; })()"); await pause(500);
  for (const kind of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type: kind, x: caret.x, y: caret.y, button: 'left', clickCount: 1 });
  await pause(200); press('End'); await pause(100); await type(TEXT.words); await pause(700); await leaveWindow();
  const written = await storedWhen('first-2', note => note.revision > 2, 'the words');
  check('words are written, title and tags stay', written.title === TEXT.title && written.tags.length === 2 && written.content.includes(TEXT.words.trim()) && written.content.includes(TEXT.content.slice(0, 8)), facts(written));

  // A new note, begun while the notes are being read.
  await start(4000);
  await until("!!document.querySelector('[data-note-waiting]')", 'the place of the note');
  await js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(TEXT.newNote)} || b.getAttribute('aria-label') === ${JSON.stringify(TEXT.newNote)}).click()`);
  await until("!!document.querySelector('[data-note-editor-title]')", 'the new note'); await js("document.querySelector('[data-note-editor-title]').focus()"); await type(TEXT.fresh); await pause(200); await leaveWindow(); await pause(300);
  const early = await js("document.querySelectorAll('[data-study-note]').length");
  await until("document.querySelectorAll('[data-study-note]').length === 4", 'all the notes'); await pause(500); slow = 0;
  check('a new note written while the notes are read stays open and in the list', (await open()).title === TEXT.fresh, { before: early, title: (await open()).title });

  // The box beside a passage writes to the same notes.
  await put({ id: 'ayah', title: TEXT.title, content: `[[quran:hafs:2:255|2:255]]\n\n${TEXT.content}`, aliases: [], tags: [TEXT.keep], workId: 'book-1' });
  await start(0); await until("!!document.querySelector('[data-note-editor-title]')", 'Notes'); await js("document.querySelector('[data-nav-item=library]').click()"); await pause(500);
  slow = 2000;
  await js("dispatchEvent(new CustomEvent('baglib:note-panel', { detail: { target: 'quran:hafs:2:255', label: '2:255', reading: true } }))"); await pause(600);
  check('passage: no box before the notes are read', await js("!document.querySelector('[data-note-window]')"));
  await until("!!document.querySelector('[data-note-window] .cm-content')", 'the box'); slow = 0; await pause(400);
  const now = await stored('ayah');
  await put({ id: 'ayah', title: now.title, content: now.content, aliases: [], tags: [TEXT.keep, TEXT.added], workId: 'book-1', expectedRevision: now.revision }); await pause(400);
  await js("document.querySelector('[data-note-window] .cm-content').focus()"); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'End', modifiers: ['control'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'End', modifiers: ['control'] });
  await type(TEXT.words); await shot('passage');
  const beside = await storedWhen('ayah', note => note.revision > 2, 'the words of the box');
  check('passage: the title and both tags stay, also the one given meanwhile', beside.title === TEXT.title && beside.tags.length === 2 && beside.content.includes(TEXT.words.trim()), facts(beside));
}
require(path.join(root, 'dist/main/index.js'));
