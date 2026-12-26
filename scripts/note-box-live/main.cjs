// KEY-821 live check: the one note box on the Quran, a hadith, a poem and in a book: a word, its help line, colours, keeping, "/", Notes.
// Runs the built app off-screen on a profile of its own under .baglib-data (about 3 GB, deleted when the check ends). Exit code 0 = passed.
// Run: npx electron scripts/note-box-live/main.cjs en   (and ar; add "dark", "narrow"; after npm run build:renderer and build:main)
const { app } = require('electron');
const path = require('node:path'), fs = require('node:fs');
const root = path.resolve(__dirname, '../..'), args = process.argv;
const lang = args.includes('ar') ? 'ar' : 'en', theme = args.includes('dark') ? 'dark' : 'light', narrow = args.includes('narrow');
const profile = path.join(root, '.baglib-data', `note-box-live-${lang}`), evidence = path.join(root, '.baglib-data', 'note-box-evidence');
for (const folder of [profile, evidence]) fs.mkdirSync(folder, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);
app.setPath('userData', profile); app.setAppPath(root);
for (const name of ['use-fake-device-for-media-stream', 'use-fake-ui-for-media-stream']) app.commandLine.appendSwitch(name);
Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0' });
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 420_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)), failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang} ${theme}${narrow ? ' narrow' : ''}: ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failures.push(name); };
const MEANING = 'معنى الكلمة في المعجم';
/** A dictionary of one word, in the StarDict form, with the word of the poem that is opened. */
const dictionary = written => {
  const folder = path.join(profile, 'small'), word = Buffer.from(written.replace(/[^\p{L}]/gu, '')), text = Buffer.from(MEANING), place = Buffer.alloc(8); place.writeUInt32BE(0, 0); place.writeUInt32BE(text.length, 4);
  const index = Buffer.concat([word, Buffer.from([0]), place]); fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'small.idx'), index); fs.writeFileSync(path.join(folder, 'small.dict'), text);
  fs.writeFileSync(path.join(folder, 'small.ifo'), `StarDict's dict ifo file\nversion=2.4.2\nwordcount=1\nidxfilesize=${index.length}\nbookname=Small\nsametypesequence=m\n`);
};
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(async error => { console.log('FAIL', error.message); failures.push('error'); fs.writeFileSync(path.join(evidence, 'fault.png'), (await win.webContents.capturePage()).toPNG()); }).finally(() => app.exit(failures.length ? 1 : 0)));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 200)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code).catch(() => false)) return; await pause(100); } throw new Error(`timed out: ${label}`); };
  const shot = async name => { await pause(250); fs.writeFileSync(path.join(evidence, `${name}-${lang}-${theme}${narrow ? '-narrow' : ''}.png`), (await win.webContents.capturePage()).toPNG()); };
  const mouse = (x, y, button = 'left') => { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 }); };
  const press = async selector => { const at = await js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.checkVisibility() && e.getBoundingClientRect().width > 1); const r = e?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); if (!at) throw new Error('nothing to press: ' + selector); mouse(at.x, at.y); await pause(200); };
  const type = async text => { await win.webContents.insertText(text); await pause(150); };
  const key = async (keyCode, modifiers = []) => { for (const kind of ['keyDown', ...(keyCode === 'Return' && !modifiers.length ? ['char'] : []), 'keyUp']) win.webContents.sendInputEvent({ type: kind, keyCode, modifiers }); await pause(250); };
  const box = "document.querySelector('[data-note-side-panel]')";
  const opened = async () => { await until("document.activeElement?.matches('[data-note-side-panel] .cm-content')", 'the cursor in the note box'); await pause(700); };
  const kept = () => until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", 'the words are kept');
  const seen = () => js(`({ cite: ${box}.querySelector('h2').innerText, help: ${box}.querySelector('[data-note-help]')?.innerText ?? null, target: ${box}.dataset.noteTarget })`);
  const inside = () => js(`(r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight)(${box}.getBoundingClientRect())`);
  const free = async (point, name) => check(`${name}: the box is not on the pressed word`, await js(`!document.elementFromPoint(${Math.round(point.x)}, ${Math.round(point.y)})?.closest('[data-note-window]')`));
  const menu = async (point, action) => { mouse(point.x, point.y, 'right'); await until(`!!document.querySelector('[data-menu-action="${action}"]')`, `the menu with ${action}`, 6000); await pause(150); await press(`[data-menu-action="${action}"]`); };
  const go = async place => { await js("document.querySelector('[data-app-launcher]').click()"); await until(`!!document.querySelector('[data-app-launcher-panel=open] [data-nav-item="${place}"]')`, 'the places'); await js(`document.querySelector('[data-app-launcher-panel=open] [data-nav-item="${place}"]').click()`); await pause(1200); await js("document.querySelector('[data-tour-offer-no]')?.click()"); };
  const notes = () => js('window.electronAPI.studyNotes.list()');
  const words = lang === 'ar' ? { a: 'خاطرة أولى', b: 'خاطرة ثانية' } : { a: 'A first thought', b: 'A second thought' };
  win.setContentSize(narrow ? 820 : 1440, 900);
  await until('!!window.electronAPI?.settings', 'the app', 60_000);
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true, quran: true, bayan: true } })");
  await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}'); setTimeout(() => location.reload(), 30)`); await pause(1500);
  await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-launcher]')`, 'the language', 40_000);
  for (const note of await notes()) await js(`window.electronAPI.studyNotes.remove(${JSON.stringify(note.id)})`);

  // A new profile unpacks the Quran first; this waits for it once.
  await js("document.querySelector('[data-welcome-leave]')?.click()");
  await until("window.electronAPI.quran.readerCatalog().then(r => r.ok && ['mushaf-layout', 'tafsir', 'ayah-topics'].every(kind => r.data.sources.some(s => s.kind === kind)))", 'the Quran is unpacked', 150_000);

  // One word of the Quran.
  await go('quran');
  const aya = '[data-quran-mushaf=""] .mushaf-svg-surface [data-surah][data-aya]';
  await until(`document.querySelectorAll('${aya}').length > 5`, 'the mushaf', 30_000); await pause(800);
  await js("(() => { const e = document.querySelector('[data-quran-page-input]'); if (!e) return; e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '1'); e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await key('Return');
  await until(`[...document.querySelectorAll('${aya}')].some(e => +e.dataset.surah === 1 && +e.dataset.aya === 4)`, 'the first page', 10_000); await pause(900);
  const word = await js(`(() => { const e = [...document.querySelectorAll('${aya}')].find(e => +e.dataset.surah === 1 && +e.dataset.aya === 4); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await menu(word, 'note-word'); await opened();
  let now = await seen();
  check('quran: the word and its root', /^quran:hafs:1:4#w\d+$/u.test(now.target) && / · .*[\u0621-\u064a]/u.test(now.cite) && (now.help ?? '').includes(lang === 'ar' ? 'الجذر' : 'Root'), now);
  check('quran: the box is inside the window', await inside()); await free(word, 'quran');
  await type(words.a); await kept();
  check('quran: kept as a note on the word', (await notes()).some(note => note.content.includes(now.target) && note.content.includes(words.a)));
  await key('2', ['alt']); await pause(500);
  check('quran: Alt+2 colours the word', await js("document.querySelector('[data-note-tone=emerald]').getAttribute('aria-pressed') === 'true'"));
  await key('Return'); await type('/'); await until("document.querySelectorAll('.cm-tooltip [data-slash-quick]').length === 6", 'the short menu');
  check('"/": the short menu stays off the edges', await js("(r => r.left >= 8 && r.right <= innerWidth - 8)(document.querySelector('.cm-tooltip.cm-slash-search').getBoundingClientRect())"));
  await shot('quran-slash');
  await key('Backspace'); await pause(200); await shot('quran-word');
  await key('2', ['alt']); await pause(400);
  check('quran: the same colour again takes it off', await js("!document.querySelector('[data-note-tone][aria-pressed=true]')"));
  await key('Escape'); check('quran: Esc closes the box', await js(`!${box}`));
  await menu(word, 'note-word'); await opened();
  check('quran: the earlier note is under the new one', await js("document.querySelectorAll('[data-note-panel-note]').length") === 1);
  check('quran: it shows the words that were written, not the ayah again', (await js("document.querySelector('[data-note-panel-note] span').innerText")).trim() === words.a, await js("document.querySelector('[data-note-panel-note] span').innerText"));
  await shot('quran-earlier'); await press('[data-note-panel-note]'); await opened();
  check('quran: pressing it goes on writing in it', (await js(`${box}.querySelector('.cm-content').innerText`)).includes(words.a));
  await key('Escape');
  check('quran: an empty box leaves no note', (await notes()).length === 1);

  // The user's own comment on an ayah: the same box.
  await menu(word, 'comment'); await opened(); await type(words.b); await kept(); await pause(600); await shot('quran-comment');
  check('quran: the comment being written is not among the earlier ones', !(await js("[...document.querySelectorAll('[data-note-panel-note]')].map(e => e.innerText).join('|')")).includes(words.b));
  check('quran: a comment is kept with its kind', (await js("window.electronAPI.commentary.list('quran:1:4')")).some(entry => entry.text === words.b && entry.kind === 'reflection'));
  await press('[data-note-more]'); await press('[data-menu-action=note-delete]'); await pause(500);
  check('quran: deleting the comment removes it', !(await js("window.electronAPI.commentary.list('quran:1:4')")).some(entry => entry.text === words.b));

  await press('[data-toast-action], [role=status] button, [role=alert] button').catch(() => {}); await pause(700);
  check('quran: the deleted comment comes back with Undo', (await js("window.electronAPI.commentary.list('quran:1:4')")).some(entry => entry.text === words.b));
  for (const entry of await js("window.electronAPI.commentary.list('quran:1:4')")) await js(`window.electronAPI.commentary.remove(${JSON.stringify(entry.id)})`);

  // The buttons of the box: a card, a picture and the voice.
  await menu(word, 'note-word'); await opened(); await type(words.b); await kept();
  const cards = () => js("window.electronAPI.knowledgeCards.list().then(r => (Array.isArray(r) ? r : r?.data ?? r?.items ?? []).map(c => [c.front, c.back, c.id]))");
  const before = (await cards()).length; await press('[data-note-card]'); await pause(700); const made = await cards();
  check('tools: a card of the note', made.length === before + 1 && made.some(card => card[1].includes(words.b)), made.slice(0, 1));
  for (const card of made) await js(`window.electronAPI.knowledgeCards.remove?.(${JSON.stringify(card[2])})`);
  await js("(async () => { const canvas = document.createElement('canvas'); canvas.width = 120; canvas.height = 80; const pen = canvas.getContext('2d'); pen.fillStyle = '#7fd3a9'; pen.fillRect(0, 0, 120, 80); const blob = await new Promise(r => canvas.toBlob(r, 'image/png')); const files = new DataTransfer(); files.items.add(new File([blob], 'leaf.png', { type: 'image/png' })); const input = document.querySelector('[data-note-picture-input]'); input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await until(`!!${box}.querySelector('.cm-content img')`, 'the picture in the note', 10_000).catch(() => {}); await pause(900);
  check('tools: the picture is seen in the note', await js(`!!${box}.querySelector('.cm-content img')`));
  await press('[data-note-voice]'); await until("!!document.querySelector('[data-voice-stop-btn]')", 'one press records', 10_000); await pause(1200); await shot('tools');
  await press('[data-note-voice]'); await until("!document.querySelector('[data-voice-recorder]')", 'the recording ends', 15_000); await pause(1200); await shot('tools-kept');
  const said = async () => ((await notes()).find(note => note.content.includes(words.b))?.content.match(/!\[\[voice:/gu) ?? []).length;
  check('tools: the second press ends it, and it is in the note', await said() === 1, await said());
  check('tools: it can be played there', await js(`(sound => !!sound && sound.readyState > 0 && !sound.error)(${box}.querySelector('[data-note-voice-player] audio'))`));
  await press('[data-note-voice]'); await until("!!document.querySelector('[data-voice-stop-btn]')", 'recording again', 10_000); await pause(1000); await key('Escape'); await pause(4000);
  check('tools: closing the box while recording keeps what was said', !(await js(`!!${box}`)) && await said() === 2, await said());
  for (const note of (await notes()).filter(note => note.content.includes(words.b))) await js(`window.electronAPI.studyNotes.remove(${JSON.stringify(note.id)})`);

  // A hadith.
  await go('sunnah'); await until("!!document.querySelector('[data-hadith-id]')", 'the hadiths', 40_000); await pause(800);
  const hadith = await js("(() => { const r = document.querySelector('[data-hadith-id]').getBoundingClientRect(); return { x: r.x + r.width * 0.75, y: Math.min(r.bottom - 60, innerHeight - 200) }; })()");
  await menu(hadith, 'note'); await opened(); now = await seen();
  check('hadith: its book and number, and who tells it', now.target.startsWith('sunnah:Bukhari:') && (lang === 'ar' ? now.help === 'عن عمر بن الخطاب' : /Umar/u.test(now.help ?? '')), now);
  check('hadith: the box is not on the column that was pressed', narrow || await js(`(() => { const box = ${box}.getBoundingClientRect(), column = document.elementFromPoint(${Math.round(hadith.x)}, ${Math.round(hadith.y)}).closest('.sunnah-parallel > *')?.getBoundingClientRect(); return !!column && (box.right <= column.left || box.left >= column.right || box.top >= column.bottom || box.bottom <= column.top); })()`));
  await free(hadith, 'hadith'); await type(words.a); await kept(); await shot('hadith');
  await press('[data-note-side]'); mouse(hadith.x, hadith.y - 120); await pause(300);
  check('hadith: at the side the box stays while the text is pressed', await js(`!!${box}`) && await inside());
  await shot('hadith-side'); await press('[data-note-close]');

  // One word of a poem.
  await go('bayan'); await pause(800);
  if (await js("!document.querySelector('[data-bayan-poem]')")) { await js('window.electronAPI.poetry.importBundled().then(() => 0)'); await js('setTimeout(() => location.reload(), 30)'); await pause(1500); await until("!!document.querySelector('[data-app-launcher]')", 'the app', 40_000); await go('bayan'); await until("!!document.querySelector('[data-bayan-poem]')", 'the poems', 60_000); }
  await js("document.querySelector('[data-bayan-poem]').click()"); await until("document.querySelectorAll('[data-poetry-row]').length > 3", 'a poem', 30_000); await pause(800);
  const verse = await js("(() => { const half = [...document.querySelectorAll('[data-poetry-hemistich]')][1], text = document.createTreeWalker(half, 4).nextNode(), found = [...text.data.matchAll(/\\S+/gu)][1], range = document.createRange(); range.setStart(text, found.index); range.setEnd(text, found.index + found[0].length); const r = range.getBoundingClientRect(), first = document.querySelector('[data-poetry-hemistich]').textContent.trim().split(/\\s+/u).length; return { x: r.x + r.width / 2, y: r.y + r.height / 2, word: found[0], number: first + 2 }; })()");
  dictionary(verse.word); const added = await js(`window.electronAPI.dictionaryImport({ sourcePath: ${JSON.stringify(path.join(profile, 'small', 'small.ifo'))}, title: 'Small', sourceLang: 'ar', targetLang: 'ar' }).then(r => r && JSON.stringify(r).slice(0, 160))`);
  await menu(verse, 'note-word'); await opened(); now = await seen();
  check('poem: what a dictionary says of the word', now.help === MEANING, { help: now.help, added });
  check('poem: the word that was pressed', now.target.endsWith(`#w${verse.number}`) && now.cite.includes(verse.word.replace(/[^\p{L}\p{M}]/gu, '')), { ...now, ...verse });
  await free(verse, 'poem'); await type(words.a); await kept(); await press('[data-note-tone=sky]'); await pause(700);
  check('poem: only that word is coloured', (await js("[...document.querySelectorAll('span[data-poetry-mark]')].map(e => e.innerText)")).join('|') === verse.word); await shot('poem-word');
  await press('[data-note-tone=sky]'); await pause(400);

  // The full editor is only opened by "Open in Notes".
  check('the heavy editor was not loaded', await js("!document.querySelector('iframe')"));
  await key('Return', ['control']); await until("!!document.querySelector('[data-note-editor-pane]')", 'the Notes screen', 20_000); await pause(1500);
  check('notes: Ctrl+Enter opens this note, with the same words', await js(`[...document.querySelectorAll('[data-note-editor-pane] textarea, [data-note-editor-pane] input')].some(field => field.value === ${JSON.stringify(words.a)})`)); await shot('notes');
  check('nothing is wider than the window', await js('document.documentElement.scrollWidth <= innerWidth'));
}
require(path.join(root, require(path.join(root, 'package.json')).main));
