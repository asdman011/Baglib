// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY505_DIR);
const evidence = process.env.BAGLIB_KEY505_EVIDENCE;
const phase = process.env.BAGLIB_KEY505_PHASE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const bridge = {};
const loaded = {}; new Function('module', require('esbuild').buildSync({ entryPoints: [path.resolve('src/shared/note-editor-markdown.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text + ';')(loaded); Object.assign(bridge, loaded.exports);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const SAMPLES = {
  plain: 'عنوان\n\nفقرة أولى مع English words.\n\nفقرة ثانية',
  marks: 'نص **عريض** و*مائل* و~~مشطوب~~ و`رمز` و<u>تحته خط</u>',
  headings: '# أول\n\n## ثانٍ\n\n### ثالث\n\nنص',
  lists: '- أ\n- ب\n  - ب1\n- ج\n\n1. واحد\n2. اثنان\n\n- [ ] مهمة\n- [x] تمت',
  quote: '> اقتباس أول\n> سطر ثانٍ\n\n— المصدر',
  link: 'انظر [صحيح البخاري](hadith:bukhari:1) و[كتاب](book:abc#p=12) و[ملاحظة](note:n1) و[آية](quran:2:255) و[موقع](https://example.org/a_b?c=1&d=2)',
  anchor: 'فقرة لها مرساة ^abc123\n\nفقرة أخرى',
  table: '| اسم | قيمة |\n| --- | --- |\n| أ | 1 |\n| ب | 2 |',
  callout: '> [!note]\n> تنبيه مهم',
  callout2: '> [!tip] عنوان\n> نص',
  footnote: 'نص[^1] آخر\n\n[^1]: حاشية',
  code: '```js\nconst a = 1 < 2;\n```\n\nنص',
  math: 'المعادلة $a^2+b^2$ هنا\n\n$$\nx = 1\n$$',
  tags: 'ملاحظة #وسم و #tag_two نهاية',
  wiki: 'رابط [[ملاحظة أخرى]] و![[مضمنة]]',
  image: '![صورة](https://example.org/a.png)\n\nنص',
  divider: 'قبل\n\n---\n\nبعد',
  html: 'نص <sup>2</sup> و<kbd>Ctrl</kbd>',
  single: 'سطر أول\nسطر ثان\nسطر ثالث',
  signs: 'a_b_c * نجمة * و 2 < 3 و [قوس] و \\ مائل و 1. ليس قائمة و # ليس عنوانًا',
  poetry: 'قفا نبك من ذكرى حبيب ومنزل ... بسقط اللوى بين الدخول فحومل',
  source: 'العنوان\n📎 [المصدر](book:abc#p=3)\n\nنص',
  voice: 'نص\n\n```voice-note\n{"id":"0b7f4f9e-0b7f-4f9e-8b7f-0b7f4f9e0b7f","title":"تسجيل","transcript":"كلام"}\n```\n',
  empty2: 'أول\n\n\n\nثان',
  quran: '﴿ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ ٱلْحَىُّ ٱلْقَيُّومُ﴾ [البقرة: 255]',
};
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(100); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-400)')); };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  // The editor's own session, to load and read text as the note panes do.
  win.webContents.on('dom-ready', () => { evaluate(`(() => { const wait = setInterval(() => { const b = window.__baglibQuickNoteBridge; if (!b || b.__seen) return; b.__seen = true; const connect = b.connect; b.connect = s => { window.__session = s; return connect(s); }; clearInterval(wait); }, 5); })()`).catch(() => {}); });
  const load = async lang => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
    await until('!!window.__session', 'editor session', 300);
    await pause(1200);
  };
  const report = {};
  (async () => {
    win.setContentSize(1400, 900);
    win.show();
    await until('!!window.electronAPI?.studyNotes && !!document.querySelector("[data-app-shell]")');
    await load('ar');
    if (phase === 'trip') {
      const trip = async text => bridge.fromEditorMarkdown(await evaluate(`(async () => { const s = window.__session; await s.loadMarkdown(${JSON.stringify(bridge.toEditorMarkdown(text))}); await new Promise(r => setTimeout(r, 60)); return s.getMarkdown(); })()`));
      report.samples = {};
      for (const [name, text] of Object.entries(SAMPLES)) { const out = await trip(text); if (!bridge.keptByEditor(text, out)) { report.samples[name] = out; console.log('CHANGED', name, JSON.stringify(text), '=>', JSON.stringify(out)); } }
      const notes = await evaluate('window.electronAPI.studyNotes.list()');
      let changed = 0, letters = 0; const kinds = {};
      for (const note of notes) {
        const out = await trip(note.content);
        if (bridge.keptByEditor(note.content, out)) continue;
        changed++; console.log('NOTE', note.id, JSON.stringify(note.content.slice(0, 160)), '=>', JSON.stringify(out.slice(0, 160)));
        const plain = value => value.replace(/[^\p{L}\p{N}]/gu, '');
        if (plain(out) !== plain(note.content)) { letters++; console.log('LETTERS', note.id, note.content.length, out.length); }
        for (const [kind, re] of Object.entries({ studyLink: /\]\((?:book|note|quran|hadith|poem|lecture|person|word)[:][^)]*\)/gu, webLink: /\]\(https?:[^)]*\)/gu, anchor: /\^[\w-]{4,}\s*$/gmu, hashtag: /(?:^|\s)#\p{L}[\p{L}\p{N}_]*/gu, html: /<\/?[a-z]+[^>]*>/gu, image: /!\[/gu, table: /^\|/gmu })) if ((note.content.match(re)?.length ?? 0) !== (out.match(re)?.length ?? 0)) kinds[kind] = (kinds[kind] ?? 0) + 1;
      }
      report.notes = { total: notes.length, changed, letters, kinds };
      console.log('NOTES', JSON.stringify(report.notes));
    }
    const A = 'أول الملاحظة أ\n\n[[quran:hafs:1:4|1:4]] و [موقع](https://example.org/a_b) و #وسم_مركب\n\n![صورة](https://example.org/a_b.png)\n\nآخرها[^1]\n\n[^1]: حاشية';
    const B = 'Note B first\n\n- one\n- two\n\n| x | y |\n| --- | --- |\n| 1 | 2 |';
    const get = id => evaluate(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === '${id}'))`);
    const type = async text => { for (const ch of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await pause(12); } };
    const frameReady = () => until(`(() => { const f = document.querySelector('[data-quicknote-frame]'); return getComputedStyle(f).visibility === 'visible' && f.contentDocument?.querySelector('.inline-editor'); })()`, 'editor in place', 150);
    const click = async (x, y) => { win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await pause(150); };
    const caret = async () => { win.webContents.focus(); const p = await evaluate(`(() => { const f = document.querySelector('[data-quicknote-frame]'); const r = f.getBoundingClientRect(); const line = f.contentDocument.querySelector('.inline-editor').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 30) }; })()`); await click(p.x, p.y); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'End' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'End' }); await pause(100); };
    const openNotes = async () => { await evaluate("document.querySelector('[data-nav-item=notes]').click()"); await until("!!document.querySelector('[data-study-note]')", 'notes list'); };
    const openNote = async id => { await evaluate(`document.querySelector('[data-study-note="${id}"]').click()`); await until(`document.querySelector('[data-note-editor-title]')?.value === ${JSON.stringify(id === 'a' ? 'أ' : id === 'b' ? 'B' : id)}`, 'note ' + id); await pause(900); };
    const saveState = () => evaluate("document.querySelector('[data-note-save-state]')?.dataset.noteSaveState");
    const until2 = async (read, good, label) => { for (let i = 0; i < 60; i++) { const value = await read(); if (good(value)) return value; await pause(150); } throw Error('Timeout: ' + label + ' ' + JSON.stringify(await read())); };
    if (phase === 'edit') {
      for (const lang of ['ar', 'en']) {
        for (const [id, title, content] of [['a', 'أ', A], ['b', 'B', B], ['odd', 'odd', 'نص\n\n```voice-note\n{"x":1}\n```']]) { const now = await get(id); await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id, title, content, aliases: [], tags: [], expectedRevision: now?.revision ?? 0 })})`); }
        await load(lang); await openNotes();
        const first = { a: await get('a'), b: await get('b') };
        // Only looking changes nothing.
        for (const id of ['a', 'b', 'odd', 'a', 'b']) { await openNote(id); if (id !== 'odd') await frameReady(); }
        assert.equal(await evaluate("!!document.querySelector('[data-note-editor-kind=affine]')"), true);
        await openNote('odd');
        assert.equal(await evaluate("!!document.querySelector('[data-note-editor-kind=affine]')"), false, 'a note the block editor cannot keep is edited as Markdown');
        assert.deepEqual([(await get('a')).revision, (await get('b')).revision], [first.a.revision, first.b.revision], 'looking writes nothing');
        // Typed and left at once.
        await openNote('a'); await frameReady(); await shot(`a-${lang}`); await caret(); await type(' XYZ'); if (process.env.DBG) { await pause(500); console.log('DBG', await evaluate("document.activeElement?.tagName + ' | ' + document.querySelector('[data-quicknote-frame]').contentDocument.body.innerText.slice(0,120) + ' | ' + document.querySelector('[data-note-save-state]')?.dataset.noteSaveState"), JSON.stringify(await saveState())); await shot('dbg'); }
        await evaluate(`document.querySelector('[data-study-note="b"]').click()`);
        const a1 = await until2(() => get('a'), note => /XYZ/u.test(note.content), 'left at once');
        console.log(lang, 'left', JSON.stringify(a1.content));
        assert.equal(a1.content.replace(' XYZ', ''), A, 'only what was typed changed');
        assert.equal((await get('b')).content, B);
        assert.equal(a1.revision, first.a.revision + 1, 'one version, not one for every letter');
        // Another window saves the note that is open: untouched, it follows; touched, it asks.
        await openNote('a'); await frameReady();
        let now = await get('a');
        await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: 'a', title: 'أ', content: 'من نافذة أخرى', aliases: [], tags: [] })}.constructor ? ${JSON.stringify({ id: 'a', title: 'أ', content: 'من نافذة أخرى', aliases: [], tags: [], expectedRevision: now.revision })} : null)`);
        await until("document.querySelector('[data-quicknote-frame]').contentDocument.body.innerText.includes('من نافذة أخرى')", 'follows', 60);
        await pause(500); await caret(); await type(' mine');
        now = await get('a');
        await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: 'a', title: 'أ', content: 'نص ثالث', aliases: [], tags: [], expectedRevision: now.revision })})`);
        await evaluate("dispatchEvent(new Event('blur'))");
        await until("!!document.querySelector('[data-note-conflict]')", 'conflict', 60);
        await shot(`conflict-${lang}`);
        assert.equal((await get('a')).content, 'نص ثالث', 'the other text is not written over');
        await evaluate("document.querySelector('[data-note-conflict] button').click()");
        const a2 = await until2(() => get('a'), note => /mine/u.test(note.content), 'kept mine');
        console.log(lang, 'mine', JSON.stringify(a2.content));
        // The same editor in the side pane of another view: each note keeps its own text.
        await evaluate(`localStorage.setItem('baglib.companion.v1', JSON.stringify({ open: true, noteId: 'b', stamp: false }))`);
        await load(lang); await openNotes(); await openNote('a'); await frameReady(); await caret(); await type(' inA');
        await evaluate("document.querySelector('[data-nav-item=quran]').click()");
        await until("!!document.querySelector('[data-companion-pane] [data-quicknote-editor-slot]')", 'side pane'); await pause(2500); await frameReady();
        await shot(`side-${lang}`);
        await caret(); await type(' inB');
        await openNotes(); await pause(1500); await frameReady();
        const both = await until2(async () => ({ a: (await get('a')).content, b: (await get('b')).content }), v => /inA/u.test(v.a) && /inB/u.test(v.b), 'both');
        console.log(lang, 'both', JSON.stringify(both));
        assert.ok(bridge.keptByEditor(B, both.b.replace(' inB', '')), 'only what was typed');
        assert.ok(!/inB/u.test(both.a) && !/inA/u.test(both.b));
        await evaluate("localStorage.removeItem('baglib.companion.v1')");
      }
      // Killed while writing.
      await load('ar'); await openNotes(); await openNote('b'); await frameReady(); await caret(); await type(' KILLED'); await pause(900);
      fs.writeFileSync(path.join(directory, 'killed.json'), '{}');
      console.log('errors', JSON.stringify(errors));
      process.kill(process.pid, 'SIGKILL');
    }
    if (phase === 'picture') {
      // KEY-506: pictures pasted, dropped, chosen, shown, exported and imported again.
      const { dialog } = require('electron');
      const real = fs.readdirSync(path.join(directory, 'pictures')).map(name => path.join(directory, 'pictures', name));
      assert.ok(real.length >= 2, 'an Arabic and an English picture');
      const blobs = () => evaluate('window.electronAPI.researchEditor.blobs.list()');
      const inFrame = code => evaluate(`(async () => { const f = document.querySelector('[data-quicknote-frame]'); const w = f.contentWindow; const d = f.contentDocument; const wait = ms => new Promise(r => setTimeout(r, ms)); ${code} })()`);
      const fileOf = file => `new w.File([Uint8Array.from(atob('${fs.readFileSync(file).toString('base64')}'), c => c.charCodeAt(0))], '${path.basename(file)}', { type: 'image/png' })`;
      const images = () => inFrame(`for (const e of d.querySelectorAll('affine-image')) { if (!(e.querySelector('img')?.naturalWidth > 0)) { e.scrollIntoView(); await wait(250); } } const place = d.querySelector('.inline-editor'); place?.scrollIntoView({ block: 'center' }); return [...d.querySelectorAll('affine-image')].map(e => { const i = e.querySelector('img'); return i ? i.naturalWidth : 0; });`);
      for (const lang of ['ar', 'en']) {
        const id = 'pic-' + lang;
        await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id, title: id, content: 'قبل الصورة\n\nafter', aliases: [], tags: [] })})`);
        await load(lang); await openNotes(); await openNote(id); await frameReady(); await caret();
        // Pasted, as a screenshot is; then as a browser copies a picture (with its web address beside it).
        await inFrame(`const data = new w.DataTransfer(); data.items.add(${fileOf(real[0])}); (d.activeElement || d.body).dispatchEvent(new w.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));`);
        await until2(images, list => list.length === 1 && list[0] > 0, 'pasted');
        await inFrame(`const data = new w.DataTransfer(); data.items.add(${fileOf(real[1])}); data.setData('text/html', '<img src="https://example.org/none.png">'); (d.activeElement || d.body).dispatchEvent(new w.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));`);
        await until2(images, list => list.length === 2 && list.every(width => width > 0), 'copied from a page');
        await shot(`picture-edit-${lang}`);
        // Another kind of file is refused before it is shown, and text copied with a picture of itself is text.
        await inFrame(`const data = new w.DataTransfer(); data.items.add(new w.File(['x'], 'a.zip', { type: 'application/zip' })); (d.activeElement || d.body).dispatchEvent(new w.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));`);
        await until(lang === 'ar' ? "document.body.innerText.includes('تحفظ الصور فقط')" : "document.body.innerText.includes('keeps pictures only')", 'refused');
        assert.equal((await images()).length, 2);
        // Chosen with the button.
        assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-note-add-picture]')).display !== 'none'"), true);
        await inFrame(`const c = document.createElement('canvas'); c.width = 60; c.height = 30; const g = c.getContext('2d'); g.fillStyle = '${lang === 'ar' ? 'teal' : 'maroon'}'; g.fillRect(0, 0, 60, 30); const blob = await new Promise(r => c.toBlob(r, 'image/png')); const data = new DataTransfer(); data.items.add(new File([blob], 'c.png', { type: 'image/png' })); const input = document.querySelector('[data-note-picture-input]'); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true }));`);
        await until2(images, list => list.length === 3 && list.every(width => width > 0), 'chosen');
        // Dropped.
        fs.mkdirSync(path.join(directory, 'drop'), { recursive: true });
        const dropFile = path.join(directory, 'drop', 'd.png');
        fs.writeFileSync(dropFile, require('electron').nativeImage.createFromPath(real[0]).resize({ width: lang === 'ar' ? 40 : 41 }).toPNG());
        const at = await evaluate(`(() => { const f = document.querySelector('[data-quicknote-frame]'); const r = f.getBoundingClientRect(); const line = f.contentDocument.querySelector('.inline-editor').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 40), line: [line.left, line.top, line.width, line.height] }; })()`);
        await inFrame(`w.__seen = []; for (const k of ['dragenter', 'dragover', 'drop']) w.addEventListener(k, e => w.__seen.push([k, e.target.tagName, e.dataTransfer.files.length, e.dataTransfer.effectAllowed, e.clientX, e.clientY].join(' ')), true);`);
        win.webContents.debugger.attach('1.3');
        for (const kind of ['dragEnter', 'dragOver', 'dragOver', 'drop']) { await win.webContents.debugger.sendCommand('Input.dispatchDragEvent', { type: kind, x: at.x, y: at.y, data: { items: [], files: [dropFile], dragOperationsMask: 1 } }); await pause(200); }
        win.webContents.debugger.detach();
        const dropped = await until2(images, list => list.length === 4, 'dropped').catch(async error => { console.log('DROP', String(error), JSON.stringify(at), await inFrame('return w.__seen')); return null; });
        assert.ok(dropped, 'dropped');
        await evaluate("document.querySelector('[data-study-note=\"b\"]')?.click(); dispatchEvent(new Event('blur'))");
        const saved = await until2(() => get(id), note => (note.content.match(/baglib-image:/gu) ?? []).length === 4, 'four saved');
        console.log(lang, 'saved', JSON.stringify(saved.content));
        assert.ok(saved.content.includes('قبل الصورة') && saved.content.includes('after') && !/blob:|assets\//u.test(saved.content));
        const before = await blobs();
        // Opened again after a restart of the page: shown, and looking writes nothing.
        await load(lang); await openNotes(); await openNote(id); await frameReady();
        await until2(images, list => list.length === 4 && list.every(width => width > 0), 'shown again');
        await pause(1500);
        assert.equal((await get(id)).revision, saved.revision, 'looking writes nothing');
        // Read.
        await evaluate("document.querySelector('[data-note-preview-toggle]').click()");
        await until("[...document.querySelectorAll('[data-note-preview] [data-note-picture] img')].filter(i => i.naturalWidth > 0).length === 4", 'read');
        await shot(`picture-read-${lang}`);
        assert.equal(await evaluate("document.querySelector('[data-note-preview]').scrollWidth <= document.querySelector('[data-note-preview]').clientWidth + 1"), true, 'no picture is wider than the note');
        await evaluate("document.querySelector('[data-note-preview-toggle]').click()"); await frameReady();
        // Edited below the pictures: they stay.
        await pause(800); await caret(); await type(' typed'); await pause(1000);
        await evaluate("dispatchEvent(new Event('blur'))");
        const typed = await until2(() => get(id), note => /typed/u.test(note.content), 'typed');
        assert.equal(typed.content.replace(' typed', ''), saved.content, 'only what was typed changed');
        assert.deepEqual(await blobs(), before);
        // A note edited as Markdown.
        await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: 'md-' + lang, title: 'md-' + lang, content: 'نص\n\n```voice-note\n{"x":1}\n```', aliases: [], tags: [] })})`);
        await pause(500); await openNote('md-' + lang); await until("!!document.querySelector('.cm-content')", 'Markdown editor');
        await evaluate(`(async () => { const c = document.createElement('canvas'); c.width = 50; c.height = 20; c.getContext('2d').fillRect(0, 0, 50, 20); const blob = await new Promise(r => c.toBlob(r, 'image/png')); const data = new DataTransfer(); data.items.add(new File([blob], 'm.png', { type: 'image/png' })); document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
        await until("/!\\[\\|50x20\\]\\(baglib-image:/.test(document.querySelector('.cm-content').closest('[class]') ? document.querySelector('.cm-content').innerText : '')", 'pasted in Markdown');
        await evaluate("dispatchEvent(new Event('blur'))");
        await until2(() => get('md-' + lang), note => /50x20\]\(baglib-image:/u.test(note.content), 'Markdown saved');
        // Out and in again.
        const out = path.join(directory, 'out-' + lang); fs.mkdirSync(out);
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [out] });
        const exported = await evaluate(`window.electronAPI.studyNotes.exportMarkdown(['${id}'])`);
        const folder = exported.folder;
        assert.equal(fs.readdirSync(path.join(folder, 'images')).length, 4);
        const md = fs.readdirSync(folder).find(name => name.endsWith('.md'));
        fs.writeFileSync(path.join(folder, md), fs.readFileSync(path.join(folder, md), 'utf8').replace(/^---[\s\S]*?\n---\n/u, ''));
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
        const prepared = await evaluate("window.electronAPI.studyNotes.importPrepare('folder')");
        await evaluate(`window.electronAPI.studyNotes.importCommit('${prepared.token}')`);
        const copy = (await evaluate('window.electronAPI.studyNotes.list()')).find(note => note.id !== id && note.content.includes('typed') && !note.title.startsWith('x'));
        assert.deepEqual([...copy.content.matchAll(/baglib-image:[^)]*/gu)].map(m => m[0]), [...typed.content.matchAll(/baglib-image:[^)]*/gu)].map(m => m[0]), 'the same pictures');
        await evaluate(`window.electronAPI.studyNotes.remove('${copy.id}')`);
        // A picture that is not on this device keeps its place.
        const gone = `![غائبة|10x10](baglib-image:${'A'.repeat(43)}=)`;
        await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: 'gone-' + lang, title: 'gone-' + lang, content: 'قبل\n\n' + gone + '\n\nبعد', aliases: [], tags: [] })})`);
        await pause(500); await openNote('gone-' + lang); await frameReady(); await caret(); await type(' x'); await pause(1000); await evaluate("dispatchEvent(new Event('blur'))");
        const kept = await until2(() => get('gone-' + lang), note => / x/u.test(note.content), 'gone');
        assert.ok(kept.content.includes(gone), kept.content);
        await evaluate("document.querySelector('[data-note-preview-toggle]').click()"); await until("!!document.querySelector('[data-note-picture-missing]')", 'missing is said'); await shot(`picture-missing-${lang}`);
        await evaluate("document.querySelector('[data-note-preview-toggle]').click()");
        // The list shows words, not names of pictures.
        assert.equal(await evaluate("[...document.querySelectorAll('[data-study-note]')].some(e => e.innerText.includes('baglib-image'))"), false);
      }
    }
    if (phase === 'after') {
      assert.ok(!/KILLED/u.test((await get('b')).content));
      await openNotes(); await openNote('b');
      await until("!!document.querySelector('[data-note-draft]')", 'the draft is offered', 60);
      await shot('draft');
      await evaluate("document.querySelector('[data-note-draft] button').click()");
      await until("document.querySelector('[data-quicknote-frame]').contentDocument.body.innerText.includes('KILLED')", 'restored', 60);
      await evaluate(`document.querySelector('[data-study-note="a"]').click()`);
      const b = await until2(() => get('b'), note => /KILLED/u.test(note.content), 'saved');
      console.log('after', JSON.stringify(b.content), await saveState());
      // A new note that was being written is there again too.
      report.after = b.content;
    }
    fs.writeFileSync(path.join(evidence, `result-${phase}.json`), JSON.stringify(report, null, 1));
    console.log('errors', JSON.stringify(errors));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure-' + phase); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
