// What only the Editor could do, done in Notes: contents of a long note, a source and a live note on the canvas, older boards
// and documents of the Editor brought over, a file attached, templates, the notes that need a hand, and a copy that keeps its drawing.
// Run: npx electron scripts/notes-everywhere-live/features.cjs en   (and ar; after both builds; about a minute)
const { app } = require('electron');
require('./lib.cjs').start({ app, name: 'notes-forms', limit: 170_000, run: async w => {
  const { seedManuscript, paragraph } = require('../lib/old-writing.cjs');
  const { win, js, until, check, lang, look, raw, notes, shot, mouse, press, key, type, go, pause } = w, ar = lang === 'ar';
  await w.ready();
  const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = n => `${run}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const long = Array.from({ length: 6 }, (_, i) => ar ? `فقرة رقم ${i + 1} من كلام طويل يملأ الصفحة حتى يحتاج القارئ إلى التنقل بين الأبواب.` : `Paragraph ${i + 1} of a long text that fills the page, so the reader has to move between its parts.`).join('\n\n');
  const chapters = ar ? ['الباب الأول', 'الباب الثاني', 'الباب الثالث'] : ['First chapter', 'Second chapter', 'Third chapter'];
  const put = [[1, ar ? 'ملاحظة طويلة' : 'A long note', chapters.map(name => `## ${name}\n\n${long}`).join('\n\n')], [2, ar ? 'ملاحظة أخرى' : 'Another note', ar ? 'كلام الملاحظة الأخرى' : 'Words of the other note'], [3, 'Broken', `[[note:${id(99)}|gone]]`], [4, 'Bare', 'Bare']];
  for (const [n, title, content] of put) await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: id(n), title, content, aliases: [], tags: n === 2 ? ['x'] : [], expectedRevision: 0 })})`);
  const frame = "document.querySelector('[data-quicknote-frame]').contentDocument", step = async (name, act) => { try { await act(); } catch (error) { check(name, false, error.message); await shot('fault-' + name.replace(/\W+/g, '-')); } };

  // What an older BagLib left: a board, and a document of the Editor with words, an ayah and a drawing, and two chapters left empty.
  await step('Older boards and documents', async () => {
    const kept = [ar ? 'كلام كُتب في المحرر' : 'Words written in the Editor'], made = { id: id(20), documents: [{ id: id(21), title: ar ? 'الفصل الأول' : 'Chapter one' }, { id: id(22), title: ar ? 'فصل فارغ' : 'Empty chapter' }, { id: id(23), title: ar ? 'فصل ثالث' : 'Third' }] };
    const ayah = { type: 'block', id: 'old-ayah', flavour: 'baglib:ayah', version: 1, props: { url: 'quran:hafs:1:2', label: ar ? 'الفاتحة: ٢' : 'Al-Fatihah 2', text: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ', grade: '', collection: '', verses: [] }, children: [] };
    const drawing = { shape1: { id: 'shape1', type: 'shape', index: 'a5', seed: 7, shapeType: 'ellipse', filled: true, fillColor: '#ffe8b3', strokeColor: '#8a6d1a', strokeWidth: 2, strokeStyle: 'solid', xywh: '[900,100,120,80]', rotate: 0 } };
    seedManuscript(app.getPath('userData'), { id: made.id, title: ar ? 'كتابي' : 'My book', kind: 'book', documents: [{ ...made.documents[0], blocks: [paragraph('old-words', kept[0]), ayah], elements: drawing }, ...made.documents.slice(1)] });
    const card = (n, text, x) => ({ id: `card${n}`, kind: 'card', x, y: 40, w: 220, h: 100, text, color: 'amber' }), board = await js(`window.electronAPI.boards.save(${JSON.stringify({ id: id(30), expectedRevision: 0, title: ar ? 'لوح قديم' : 'Old board', preset: 'blank', items: [card(1, ar ? 'السبب' : 'The cause', 0), card(2, ar ? 'النتيجة' : 'The result', 400)], edges: [{ id: 'e1', from: 'card1', to: 'card2', label: '' }] })})`);
    await go('notes'); await pause(900); await press('[data-screen-more-menu="notes"]'); await press('[data-menu-action="bring-in"]'); await until(`!!document.querySelector('[data-editor-document="${made.id}"]')`, 'the older documents'); await pause(400); await shot('bring-in');
    check('Bring in: the old board is offered', await js(`!!document.querySelector('[data-editor-document="${board.id}"] input:checked')`));
    check('Bring in: the empty chapters are said to be left out', /2|٢/.test(await js(`document.querySelector('[data-editor-document="${made.id}"]').innerText`)), await js(`document.querySelector('[data-editor-document="${made.id}"]').innerText`));
    await press('[data-editor-bring-in-start]'); await until("document.querySelector('[data-editor-brought]')?.dataset.editorBrought === '2'", 'both are brought in', 15_000); await key('Escape'); await pause(500);
    const brought = (await notes()).find(note => made.documents.some(d => d.id === note.id)); const now = await look(brought.id, 1500); await shot('brought');
    check('Bring in: the words and the ayah are there', now.text.includes(kept[0]) && (now.count['baglib-ayah'] ?? 0) + (now.count['baglib-source-card'] ?? 0) + (/ٱلْحَمْدُ/.test(now.text) ? 1 : 0) > 0 && !raw(now.text).length, now.text.slice(0, 160));
    await press('[data-note-mode=edgeless]'); await pause(1800); await shot('brought-canvas');
    check('Bring in: the drawing is on its canvas', await js(`(() => { const s = ${frame}.querySelector('affine-editor-container').doc.root.children.find(c => c.flavour === 'affine:surface'); return s.elementModels.some(e => e.type === 'shape'); })()`));
    check('Bring in: the older document is still there', await js(`window.electronAPI.manuscripts.documents('${made.id}').then(all => all.length === 3)`));
    // A copy of it keeps the drawing too.
    await press('[data-note-mode=page]'); await pause(700); await press('[data-note-menu]'); await pause(300); if (await js("!document.querySelector('[data-menu-action=duplicate]')")) { await press('[data-menu-action="more-actions"]'); await pause(300); } const had = new Set((await notes()).map(note => note.id)); await press('[data-menu-action=duplicate]'); await pause(1500);
    const copy = (await notes()).find(note => !had.has(note.id)); check('A copy of a note keeps its drawing', !!copy && await js(`window.electronAPI.studyNotes.canvas.get('${copy?.id}').then(c => !!c?.snapshot.includes('ellipse'))`));
  });

  await step('The old board', async () => {
    const board = (await js('window.electronAPI.boards.list()'))[0], note = (await notes()).find(item => item.id === board.id);
    await look(board.id, 2500); await shot('brought-board');
    const drawn = await js(`(() => { const s = ${frame}.querySelector('affine-editor-container').doc.root.children.find(c => c.flavour === 'affine:surface'); return s.elementModels.map(e => e.type + ':' + (e.text?.toString?.() ?? '')); })()`);
    check('Bring in: a board is a note with its cards and its line on the canvas', !!note && drawn.some(e => e.includes(ar ? 'السبب' : 'The cause')) && drawn.some(e => e.startsWith('connector')), drawn);
    win.webContents.send('study:navigate', 'board:' + board.id); await until(`document.querySelector('[data-note-editor-title]')?.value === ${JSON.stringify(note?.title ?? '')}`, 'the note of the board', 8000).catch(() => {}); check('A link to the old board opens that note', await js(`document.querySelector('[data-note-editor-title]')?.value`) === note?.title);
    await press('[data-screen-more-menu="notes"]'); await pause(300); check('Bring in: it is not offered when nothing is left', await js("!document.querySelector('[data-menu-action=\"bring-in\"]')")); await key('Escape'); await pause(300);
    check('The Editor has no place of its own any more', await js("!document.querySelector('[data-nav-item=notes-editor]')"));
  });

  // A real PDF put into a note, as a person drops or pastes a file: it stays, and is there when the note is opened again.
  await step('A file in a note', async () => {
    const pdf = w.realFile('pdf/en/text-layer', 'Why lyrics last_ evolution, cognition, and Shakesp.pdf');
    await look(id(2), 1200); const at = await js(`(() => { const f = document.querySelector('[data-quicknote-frame]').getBoundingClientRect(), lines = [...${frame}.querySelectorAll('affine-note .inline-editor')], r = lines.pop().getBoundingClientRect(); return { x: f.x + r.x + 30, y: f.y + r.y + r.height / 2 }; })()`); mouse(at.x, at.y); await pause(500);
    await js(`(() => { const files = new DataTransfer(); files.items.add(${w.fileOf(pdf)}); const e = ${frame}.activeElement ?? ${frame}.querySelector('affine-page-root'); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true })); })()`);
    await until(`!!${frame}.querySelector('affine-attachment')`, 'the file in the note', 10_000); await pause(1200); await shot('file');
    await until(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === '${id(2)}').content.includes('Why lyrics last'))`, 'the note is kept', 15_000);
    await look(id(1), 600); const now = await look(id(2), 1800); await shot('file-again');
    check('A file: it is there when the note is opened again', now.count['affine-attachment'] === 1 && now.text.includes('Why lyrics last') && now.text.includes(put[1][2]), now.text);
    const bytes = await js(`(async () => { const d = ${frame}.querySelector('affine-editor-container').doc, find = b => b.flavour === 'affine:attachment' ? b : b.children.map(find).find(Boolean), m = find(d.root); const blob = await d.blobSync.get(m.props.sourceId); return blob?.size ?? 0; })()`);
    check('A file: all of it is kept', bytes === Buffer.from(pdf.data, 'base64').length, bytes);
    check('A file: the list names it', /Why lyrics last/.test(now.row ?? ''), now.row);
  });

  await step('Contents of a long note', async () => {
    await look(id(1)); await until("!!document.querySelector('[data-note-outline-marks]')", 'the marks at the side'); await press('[data-note-outline-marks]'); await until("document.querySelectorAll('[data-note-outline-item]').length === 3", 'three parts'); await pause(300); await shot('outline');
    check('Contents: the parts are named', JSON.stringify(await js("[...document.querySelectorAll('[data-note-outline-item]')].map(e => e.innerText.trim())")) === JSON.stringify(chapters));
    await js("[...document.querySelectorAll('[data-note-outline-item]')][2].click()"); await pause(1100);
    const top = await js(`(() => { const f = document.querySelector('[data-quicknote-frame]').getBoundingClientRect(); const h = [...${frame}.querySelectorAll('affine-paragraph')].find(p => p.textContent.includes(${JSON.stringify(chapters[2])})); return f.y + h.getBoundingClientRect().y; })()`); check('Contents: a part comes into view when pressed', top > 40 && top < 760, top);
  });

  await step('Only the note', async () => {
    const seen = () => js("['[data-notes-tree-pane]', '[data-notes-list-pane]'].map(s => !!document.querySelector(s)?.checkVisibility()).join()"), wide = () => js("Math.round(document.querySelector('[data-note-editor-pane]').getBoundingClientRect().width)");
    const before = await wide(); await press('[data-note-alone]'); await pause(900); await shot('alone');
    check('Only the note: the folders and the list step aside', await seen() === 'false,false' && await wide() > before + 500, [before, await wide()]);
    await press('[data-note-alone]'); await pause(600); check('Only the note: they come back', await seen() === 'true,true' && await wide() === before);
  });

  await step('The canvas', async () => {
    await press('[data-note-mode=edgeless]'); await until("!!document.querySelector('[data-note-canvas-tool=link]')", 'the tools of the canvas'); await pause(1500);
    await press('[data-note-canvas-tool=link]'); await until("!!document.querySelector('[data-canvas-link-picker]')", 'the picker'); await pause(300); await shot('picker'); await press(`[data-canvas-link="note:${id(2)}"]`); await pause(1500);
    check('Canvas: another note stands on it, live', await until(`(() => { const deep = r => [...r.querySelectorAll('*')].flatMap(e => [e, ...(e.shadowRoot ? deep(e.shadowRoot) : [])]); return deep(${frame}).some(e => e.tagName === 'BAGLIB-NOTE-EMBED' && (e.textContent + (e.shadowRoot?.textContent ?? '')).includes(${JSON.stringify(put[1][2])})); })()`, 'the live note', 8000).catch(() => false)); await shot('canvas');
    if (await js("window.electronAPI.quran.readerCatalog().then(r => r.ok && r.data.sources.length > 0)")) {
      await press('[data-note-canvas-tool=link]'); await until("!!document.querySelector('[data-canvas-link-tab=sources]')", 'the picker'); await press('[data-canvas-link-tab=sources]'); await press('[data-canvas-link-picker] input'); await type('الحمد لله رب العالمين'); await until("document.querySelectorAll('[data-canvas-link^=\"quran:\"]').length > 0", 'ayahs are found', 15_000); await pause(400); await shot('picker-sources'); await press('[data-canvas-link^="quran:"]'); await pause(1500);
      await pause(700); await shot('canvas-ayah');
      const at = await js(`(() => { const f = document.querySelector('[data-quicknote-frame]').getBoundingClientRect(), last = [...${frame}.querySelectorAll('affine-edgeless-note affine-paragraph .inline-editor')].pop(), r = last.getBoundingClientRect(); return { y: r.y + f.y, text: last.textContent.replace(/[\\u200b\\ufeff]/g, '').trim() }; })()`);
      check('Canvas: an ayah stands on it by its name, and is in view', at.y > 90 && at.y < 860 && /\d+:\d+|: [٠-٩]+/.test(at.text) && !raw(at.text).length, at);
    }
    await press('[data-note-mode=page]'); await pause(900);
    const kept = await until(`window.electronAPI.studyNotes.canvas.get('${id(1)}').then(c => !!c && c.snapshot.includes('${id(2)}'))`, 'the canvas is kept', 8000).catch(() => false); check('Canvas: what was put on it is kept', kept);
  });

  await step('Templates', async () => {
    const had = new Set((await notes()).map(note => note.id)); await press('[data-new-note-button]'); await until(`(document.querySelector('[data-note-editor-title]')?.value ?? 'x') === '' && !!${frame}.querySelector('affine-note .inline-editor')`, 'a new note'); await pause(1000);
    await press('[data-note-menu]'); await pause(300); if (await js("!document.querySelector('[data-menu-action=templates]')")) { await press('[data-menu-action="more-actions"]'); await pause(300); } await press('[data-menu-action=templates]'); await until("!!document.querySelector('[data-note-template=cornell]')", 'the templates'); await shot('templates'); await press('[data-note-template=cornell]'); await pause(2500); await shot('cornell');
    const made = (await notes()).find(note => !had.has(note.id)); check('Templates: a Cornell note has its table and its summary', !!made && /\|/.test(made.content) && await js(`${frame}.querySelectorAll('affine-table').length`) === 1, made?.content.slice(0, 120) ?? 'none');
  });

  await step('Notes that need a hand', async () => {
    const wanted = { broken: [id(3)], empty: [id(4)], loose: null };
    const all = await notes(); wanted.loose = all.filter(note => note.id !== id(3) && !note.tags.length && !/\[\[/.test(note.content) && note.id !== id(2)).map(note => note.id);
    for (const [mode, ids] of Object.entries(wanted)) {
      await press('[data-notes-filter-open]'); await until("!!document.querySelector('[data-notes-filter=show]')", 'the filters'); if (mode === 'broken') await shot('filter');
      await js(`(() => { const e = document.querySelector('[data-notes-filter=show]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, '${mode}'); e.dispatchEvent(new Event('change', { bubbles: true })); })()`); await pause(500); await key('Escape'); await pause(300);
      const shown = await js("[...document.querySelectorAll('[data-study-note]')].map(e => e.dataset.studyNote)"); check(`Notes that need a hand: ${mode}`, JSON.stringify([...shown].sort()) === JSON.stringify([...ids].sort()), `${shown.length} of ${ids.length}`);
    }
  });
  console.log('took', Math.round(process.uptime()), 's'); console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
