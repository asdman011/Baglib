// KEY-823 live check of the lecture page and all lectures; see run.mjs.
const { app, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LECTURE_DIR), evidence = process.env.BAGLIB_LECTURE_EVIDENCE;
const { lang, dark, narrow } = JSON.parse(process.env.BAGLIB_LECTURE_ARGS), before = process.env.BAGLIB_LECTURE_BEFORE, ar = lang === 'ar';
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
const root = before ? path.resolve(before) : path.resolve(__dirname, '../..');
app.setPath('userData', directory); app.setAppPath(root);
for (const name of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) dialog[name] = async () => ({ canceled: true, filePaths: [], response: 1 });
const { folder, audio, names, said, many } = JSON.parse(fs.readFileSync(path.join(directory, 'files.json'), 'utf8')), name = `${lang}-${dark ? 'dark' : 'light'}${narrow ? '-narrow' : ''}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false, failures = 0;
app.on('browser-window-created', (_, win) => {
  if (started) return; started = true;
  const errors = [];
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message.slice(0, 200)); });
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label, tries = 80) => { for (let i = 0; i < tries; i++) { try { const value = typeof code === 'function' ? await code() : await js(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const check = (label, ok, more) => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, label, more === undefined ? '' : JSON.stringify(more)); };
  const soon = async (label, code, tries = 40) => { let value; try { value = await until(code, label, tries); } catch { value = false; } check(label, !!value); return value; };
  const shot = async label => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${before ? 'before-' : ''}${label}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const at = selector => until(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`, selector);
  const mouse = async (type, x, y, extra = {}) => { win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra }); await pause(30); };
  const press = async (selector, button = 'left') => { const r = await at(selector), x = r.x + r.w / 2, y = r.y + r.h / 2; await mouse('mouseMove', x, y, { button: undefined }); await mouse('mouseDown', x, y, { button }); await mouse('mouseUp', x, y, { button }); if (button === 'right') win.webContents.sendInputEvent({ type: 'contextMenu', x: Math.round(x), y: Math.round(y) }); await pause(350); };
  const key = async (keyCode, modifiers = []) => { for (const type of ['keyDown', 'char', 'keyUp']) if (type !== 'char' || keyCode === 'Enter') win.webContents.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : keyCode, modifiers }); await pause(250); };
  const film = expression => js(`(() => { const v = document.querySelector('[data-lecture-player]'); return ${expression}; })()`);
  const line = () => js("document.querySelector('[data-lecture-note-editor] .cm-content')?.innerText.replace(/\\u200b/g, '').trim() ?? ''");
  const notes = () => js("window.electronAPI.studyNotes.list().then(all => all.map(n => ({ id: n.id, content: n.content, tags: n.tags })))");
  win.webContents.on('did-finish-load', () => { js("window.electronAPI?.settings.set('onboarding.v1', { seen: true })").catch(() => {}); });
  const reload = async () => { await win.loadURL('app://-/'); await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'the app'); await pause(900); };
  const lectures = async () => { if (await js("!!document.querySelector('[data-nav-item=lectures]')")) await js("document.querySelector('[data-nav-item=lectures]').click()"); else win.webContents.send('study:navigate', 'media:' + ids[2] + ':0'); await pause(900); };
  let ids = [];
  (async () => {
    win.setContentSize(narrow ? 760 : 1440, 900); win.show();
    await until('!!window.electronAPI?.lectures && !!document.querySelector("[data-app-shell]")', 'start', 250);
    const added = await js(`window.electronAPI.lectures.addPaths(${JSON.stringify([folder])})`);
    ids = names.map(part => added.find(item => item.path.includes(part)).id);
    const [talk] = await js(`window.electronAPI.lectures.addPaths(${JSON.stringify([audio])})`);
    const first = ar ? 'سطر واحد بجانب الموضع، لا في دفتر آخر.' : 'One line beside the place, not in another notebook.', second = ar ? 'أجرّب هذا في كتابي القادم.' : 'Try this with my next book.';
    await js(`(async () => { const api = window.electronAPI, ids = ${JSON.stringify(ids)};
      await api.lectures.saveProgress(ids[0], { position: 60, rate: 1, completed: true }); await api.lectures.saveProgress(ids[1], { position: 60, rate: 1, completed: true });
      await api.lectures.update(ids[2], { sections: ${JSON.stringify(ar ? [['مقدمة', 0], ['القراءة الثانية', 20], ['الهامش', 45]] : [['Introduction', 0], ['The second reading', 20], ['The margin', 45]])}.map(([title, start]) => ({ title, start })) });
      for (const [at, text] of [[47, ${JSON.stringify(second)}], [25, ${JSON.stringify(first)}]]) await api.studyNotes.save({ title: text, content: '[[media:' + ids[2] + ':' + at + '|x · 0:' + at + ']]\\n\\n' + text, aliases: [], tags: [] });
      await api.lectures.saveProgress(ids[2], { position: 25, rate: 1, completed: false });
      await api.settings.set('shell.navPinned.v1', false); localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${dark ? 'dark' : 'light'}'); })()`);
    await reload(); await lectures();
    if (before) {
      await pause(1500); await shot('home');
      await js(`document.querySelector('[data-lecture-row="${ids[2]}"] [data-lecture-select]')?.click()`); await pause(2500);
      await film('(v.currentTime = 25, v.pause(), true)'); await pause(900); await shot('lecture');
      return app.exit(0);
    }

    // All lectures.
    await until("!!document.querySelector('[data-lecture-home]')", 'all lectures');
    await until("document.querySelectorAll('[data-lecture-length]').length >= 5", 'the lengths', 130).catch(() => {});
    check('every lecture says how long it is', await js("document.querySelectorAll('[data-lecture-length]').length") === 5, await js("[...document.querySelectorAll('[data-lecture-length]')].map(e => e.textContent)"));
    check('what was being heard stands first', await js(`document.querySelector('[data-lecture-go-on]')?.dataset.lectureGoOn`) === ids[2], await js("document.querySelector('[data-lecture-go-on]')?.innerText"));
    check('its last note is there', (await js("document.querySelector('[data-lecture-go-on]').innerText")).includes(first));
    check('heard and next', await js(`[...document.querySelectorAll('[data-lecture-state]')].map(e => e.dataset.lectureState).join()`) === 'heard,heard,noted,next', await js("[...document.querySelectorAll('[data-lecture-state]')].map(e => e.textContent)"));
    check('nothing is wider than the window', await js('document.documentElement.scrollWidth <= innerWidth'));
    await pause(1500); await shot('home');
    await js("document.querySelector('[data-lecture-search]').focus()"); await win.webContents.insertText(ar ? 'الهامش' : 'margin');
    await soon('what is said in them is found', `!!document.querySelector('[data-lecture-said-result="${ids[2]}"]')`);
    await shot('home-search');
    await press('[data-lecture-said-result]');
    await soon('a found sentence opens at its moment', "Math.abs(document.querySelector('[data-lecture-player]')?.currentTime - 45) < 6");
    await press('[data-lecture-back-to-list]'); await until("!!document.querySelector('[data-lecture-home]')", 'back');
    if (!narrow) {
      await js(`document.querySelector('[data-lecture-row="${talk.id}"] [data-lecture-card-more]').click()`); await pause(300);
      await press('[data-series-assign]'); await press('[data-series-pick]'); await pause(500);
      check('a lecture is put into a series', await js(`window.electronAPI.lectures.series.list().then(s => s[0].items.some(i => i.workId === '${talk.id}'))`));
      await js(`document.querySelector('[data-lecture-row="${talk.id}"] [data-lecture-card-more]').click()`); await pause(300);
      await press('[data-series-up]'); await pause(400);
      check('and moved up in it', await js(`window.electronAPI.lectures.series.list().then(s => s[0].items.findIndex(i => i.workId === '${talk.id}'))`) === 3);
      await press('[data-lecture-add]'); await press('[data-series-create-toggle]'); await win.webContents.insertText('X1'); await press('[data-series-save]');
      await soon('a new series is made', "[...document.querySelectorAll('[data-lecture-series] h2')].some(e => e.textContent.includes('X1'))");
    }
    await press('[data-lecture-go-on-play]');
    await soon('it goes on from where it stopped', "(() => { const v = document.querySelector('[data-lecture-player]'); return v && !v.paused && v.currentTime >= 44 && v.currentTime < 56; })()", 60);
    await film('(v.pause(), v.currentTime = 25, true)'); await pause(700);

    // One lecture.
    check('the sentence stands under the video', (await js("document.querySelector('[data-lecture-said]').textContent")).includes(said[5]), await js("document.querySelector('[data-lecture-said]').textContent"));
    const boxes = await js("(() => { const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; }; return { film: r('[data-lecture-controls]'), said: r('.lecture-said'), line: r('[data-lecture-note-line]'), side: r('[data-lecture-study-tools]'), win: { w: innerWidth, h: innerHeight } }; })()");
    if (narrow) check('narrow: the video, the line, then what is said', boxes.film.b <= boxes.line.t + 1 && boxes.line.b <= boxes.side.t + 1 && boxes.said.h === 0 && boxes.side.b <= boxes.win.h + 1 && boxes.side.h > 180, boxes);
    else { check('the picture keeps its shape', Math.abs(boxes.film.w / boxes.film.h - 16 / 9) < .02, boxes.film); check('all of it is in the window', boxes.line.b <= boxes.win.h && boxes.said.h >= 80 && boxes.side.b <= boxes.win.h + 1, boxes); check('the column is at the end', Math.round(boxes.side.w) === 420 && (ar ? boxes.side.r <= boxes.film.l : boxes.side.l >= boxes.film.r)); }
    check('only the sentence and the line are under the video', await js("document.querySelector('.lecture-left').children.length") === 3);
    check('the timeline is split into the sections', await js("document.querySelectorAll('[data-lecture-part]').length") === 3);
    check('the notes are on the timeline', await js("[...document.querySelectorAll('[data-lecture-pin]')].map(e => e.dataset.lecturePin).join()") === '25,47');
    check('a note stands after its sentence', await js("(() => { const row = document.querySelector('[data-lecture-note-item]').previousElementSibling; return row.dataset.transcriptCue; })()") === '5');
    check('no words over the picture until asked', await js("!document.querySelector('[data-lecture-subtitle]')"));
    await mouse('mouseMove', 5, 700, { button: undefined }); await shot('lecture');
    await press('[data-lecture-captions]'); check('CC puts them over it', (await js("document.querySelector('[data-lecture-subtitle]')?.textContent ?? ''")).includes(said[5])); await press('[data-lecture-captions]');
    await press('[data-lecture-pin="47"]'); await soon('a press on a note goes to its moment', "Math.abs(document.querySelector('[data-lecture-player]').currentTime - 47) < 3");
    await js("document.querySelector('[data-transcript-cue=\"2\"]').scrollIntoView()"); await press('[data-transcript-cue="2"]'); await soon('a press on a sentence goes to it', "Math.abs(document.querySelector('[data-lecture-player]').currentTime - 10) < 3");
    // Writing: the moment is taken at the first word, and the lecture plays on.
    await until("!!document.querySelector('[data-lecture-note-editor] .cm-content')", 'the line');
    await press('[data-lecture-write]');
    check('Note goes to the line', await js("!!document.activeElement.closest('[data-lecture-note-editor]')"));
    await film('(v.currentTime = 31, v.play(), true)'); await pause(500);
    const words = ar ? 'ملاحظة وأنا أستمع #قراءة' : 'A note while listening #reading';
    await win.webContents.insertText(words); await pause(2300);
    const taken = await js("({ text: document.querySelector('[data-lecture-note-time]').textContent, state: document.querySelector('[data-lecture-note-time]').dataset.lectureNoteTime, now: document.querySelector('[data-lecture-player]').currentTime, playing: !document.querySelector('[data-lecture-player]').paused })");
    check('the time stays with the first word while it plays on', taken.state === 'taken' && /0:3[12]/.test(taken.text) && taken.now > 32.5 && taken.playing, taken);
    await key('Enter');
    await soon('Enter keeps the note', `window.electronAPI.studyNotes.list().then(all => all.some(n => n.content.includes(${JSON.stringify(words)}) && /media:${ids[2]}:3[12]\\b/.test(n.content) && n.tags.length === 1))`);
    check('the line is free again', await line() !== words && await js("document.querySelector('[data-lecture-note-time]').dataset.lectureNoteTime") === 'now');
    await soon('it stands in the column', `[...document.querySelectorAll('[data-lecture-note-item]')].length === 3`);
    await film('(v.pause(), true)');
    // "/" works here as in every note.
    await win.webContents.insertText('/'); await soon('/ opens what can be put in', "!!document.querySelector('.cm-tooltip')"); await shot('slash'); await key('Escape'); await key('Backspace');
    // A picture of the moment stands in the line, then in the note.
    await press('[data-lecture-take-shot]'); await soon('the picture stands in the line', "!!document.querySelector('[data-lecture-line-shot] img')");
    await win.webContents.insertText(ar ? 'هذه اللوحة' : 'This board'); await pause(400); await shot('picture'); await key('Enter');
    await soon('and in the note', "!!document.querySelector('[data-lecture-note-item] [data-note-picture] img')?.naturalWidth", 60);
    // Changed where it stands.
    await press('[data-lecture-tab=notes]'); check('My notes alone', await js("!document.querySelector('[data-transcript-cue]') && document.querySelectorAll('[data-lecture-note-item]').length === 4"));
    await press('[data-lecture-note-item] [data-lecture-note-words]'); await until("!!document.querySelector('[data-lecture-note-editing] .cm-content')", 'editing'); await key('End', ['control']);
    await win.webContents.insertText(' Z9'); await key('Escape');
    await soon('a note is changed where it stands', "window.electronAPI.studyNotes.list().then(all => all.some(n => / Z9$/.test(n.content) && /media:/.test(n.content))) ");
    await shot('notes');
    const count = (await notes()).length;
    await js("document.querySelector('[data-lecture-note-item] [data-lecture-note-more]').click()"); await pause(300); await press('[data-lecture-note-delete]');
    await soon('a note is deleted', `window.electronAPI.studyNotes.list().then(all => all.length === ${count - 1})`);
    await press('[data-lecture-tab=said]');
    if (!narrow) {
      await js("document.querySelector('[data-transcript-search]').focus()"); await win.webContents.insertText(ar ? 'سطر' : 'line'); await pause(300);
      check('the search keeps what fits', await js("(() => { const n = document.querySelectorAll('[data-transcript-cue]').length; return n >= 2 && n <= 4; })()")); await shot('search');
      await win.webContents.insertText('qqq'); await pause(300); check('or says that nothing is found', await js("!!document.querySelector('[data-lecture-nothing]')"));
      await js("document.querySelector('[data-transcript-search]').focus()"); await key('a', ['control']); await key('Backspace');
    }
    await js("document.querySelector('[data-transcript-cue=\"3\"]').scrollIntoView({ block: 'center' })"); await press('[data-transcript-cue="3"]', 'right'); await press('[data-transcript-note]');
    check('a note on a sentence is of its moment', await js("document.querySelector('[data-lecture-note-time]').textContent") === '0:15' && await js("!!document.activeElement.closest('[data-lecture-note-editor]')"));
    await press('[data-lecture-more]'); await shot('more');
    await press('[data-lecture-sections-open]'); await until("!!document.querySelector('[data-lecture-section-input]')", 'sections'); await win.webContents.insertText('S9'); await press('[data-lecture-section-add]');
    await soon('a section is added', "document.querySelectorAll('[data-lecture-section-item]').length === 4"); await shot('sections'); await key('Escape');
    await press('[data-lecture-more]'); const from = await film('v.currentTime'); await press('[data-lecture-forward]'); await soon('ten seconds on', `Math.abs(document.querySelector('[data-lecture-player]').currentTime - ${from} - 10) < 3`);
    // Left while something is written: it is kept.
    await film('(v.currentTime = 40, v.pause(), true)'); await pause(400); await press('[data-lecture-write]'); await win.webContents.insertText('left Q7'); await pause(300);
    await press('[data-lecture-back-to-list]'); await soon('words left in the line become a note', "window.electronAPI.studyNotes.list().then(all => all.some(n => n.content.includes('left Q7')))");
    check('the place is kept', Math.abs(await js(`window.electronAPI.lectures.progress('${ids[2]}').then(p => p.position)`) - 40) < 3);
    // Without words, and with sound only.
    await until("!!document.querySelector('[data-lecture-home]')", 'back again'); await js(`document.querySelector('[data-lecture-row="${talk.id}"] [data-lecture-select]').click()`);
    await soon('a lecture without a transcript says how to make one', "!!document.querySelector('[data-lecture-no-transcript]')"); await pause(900);
    check('sound only: a low bar', await js("document.querySelector('[data-lecture-controls]').getBoundingClientRect().height") < 200); await shot('audio');
    // The picture is in the notes screen too.
    await js(`window.electronAPI.studyNotes.list().then(all => { const n = all.find(n => n.content.includes('baglib-image:')); window.__shot = n?.id; return true; })`);
    win.webContents.send('study:navigate', 'note:' + await js('window.__shot')); await soon('the picture is in the notes screen', async () => { for (const frame of win.webContents.mainFrame.framesInSubtree) if (frame !== win.webContents.mainFrame && await frame.executeJavaScript("(() => { const all = [], walk = n => { for (const e of n.querySelectorAll('*')) { if (e.tagName === 'IMG') all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document); return all.some(e => e.getClientRects().length && e.naturalWidth > 200); })()").catch(() => false)) return true; return false; }, 60); await pause(500); await shot('notes-log');
    // A long series: two rows, then all of it, then none (KEY-831).
    const long = await js(`window.electronAPI.lectures.addPaths(${JSON.stringify([many])}).then(all => all.filter(i => /\\.wav$/.test(i.path) && !/talk/.test(i.path)).length)`); check('thirty lectures are added', long === 30, long);
    await reload(); await lectures(); if (await js("!document.querySelector('[data-lecture-home]')")) await press('[data-lecture-back-to-list]');
    const all = await until("document.querySelector('[data-lecture-show-all]')?.dataset.lectureShowAll", 'a long series'), group = `[data-lecture-series="${all}"]`;
    const cards = () => js(`document.querySelectorAll('${group} [data-lecture-row]').length`), rowsOf = () => js(`new Set([...document.querySelectorAll('${group} [data-lecture-row]')].map(e => Math.round(e.getBoundingClientRect().top))).size`);
    await js(`document.querySelector('${group}').scrollIntoView({ block: 'start' })`); await pause(300);
    check('a long series shows two rows', narrow ? await cards() <= 6 : await rowsOf() === 2 && await cards() === 8, [await cards(), await rowsOf()]); await shot('long');
    await press('[data-lecture-show-all]'); await pause(300); check('Show more shows all of it', await cards() === 30);
    await js("document.querySelector('[data-lecture-show-less]').click()"); await pause(300); check('and Show less the two rows', await cards() < 12);
    await press(`[data-lecture-fold="${all}"]`); await pause(300); check('its title folds it', await cards() === 0 && await js(`!!document.querySelector('[data-lecture-fold="${all}"]')`)); await shot('folded');
    await reload(); await lectures(); if (await js("!document.querySelector('[data-lecture-home]')")) await press('[data-lecture-back-to-list]'); await pause(500); check('it stays folded', await cards() === 0);
    await js("document.querySelector('[data-lecture-search]').focus()"); await win.webContents.insertText('30'); await pause(600); check('a search looks into it', await cards() === 1);
    check('no errors in the page', errors.filter(text => !/ERR_|Failed to load resource/.test(text)).length === 0, errors.slice(0, 4));
    console.log(failures ? `FAIL ${failures} faults` : 'PASS all'); app.exit(failures ? 1 : 0);
  })().catch(async error => { console.log('FAIL', error.message); await shot('fault').catch(() => {}); app.exit(1); });
});
require(path.join(root, require(path.join(root, 'package.json')).main));
