// What only the Editor could do, done in Notes: contents of a long note, a source and a live note on the canvas, documents of
// the Editor brought over, templates, the notes that need a hand, and a copy that keeps its drawing.
// Run: npx electron scripts/notes-everywhere-live/features.cjs en   (and ar; after both builds; about a minute)
const { app } = require('electron');
require('./lib.cjs').start({ app, name: 'notes-forms', limit: 170_000, run: async w => {
  const { win, js, until, check, lang, look, raw, notes, shot, mouse, press, key, type, go, pause } = w, ar = lang === 'ar';
  await w.ready();
  const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = n => `${run}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const long = Array.from({ length: 6 }, (_, i) => ar ? `فقرة رقم ${i + 1} من كلام طويل يملأ الصفحة حتى يحتاج القارئ إلى التنقل بين الأبواب.` : `Paragraph ${i + 1} of a long text that fills the page, so the reader has to move between its parts.`).join('\n\n');
  const chapters = ar ? ['الباب الأول', 'الباب الثاني', 'الباب الثالث'] : ['First chapter', 'Second chapter', 'Third chapter'];
  const put = [[1, ar ? 'ملاحظة طويلة' : 'A long note', chapters.map(name => `## ${name}\n\n${long}`).join('\n\n')], [2, ar ? 'ملاحظة أخرى' : 'Another note', ar ? 'كلام الملاحظة الأخرى' : 'Words of the other note'], [3, 'Broken', `[[note:${id(99)}|gone]]`], [4, 'Bare', 'Bare']];
  for (const [n, title, content] of put) await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: id(n), title, content, aliases: [], tags: n === 2 ? ['x'] : [], expectedRevision: 0 })})`);
  const frame = "document.querySelector('[data-quicknote-frame]').contentDocument", step = async (name, act) => { try { await act(); } catch (error) { check(name, false, error.message); await shot('fault-' + name.replace(/\W+/g, '-')); } };

  // A document written in the real Editor: words and an ayah on the page, a shape on the canvas; a second chapter left empty.
  await step('The Editor', async () => {
    const made = await js(`(async () => { for (const old of await window.electronAPI.manuscripts.list()) await window.electronAPI.manuscripts.trash(old.id); const m = await window.electronAPI.manuscripts.create('${ar ? 'كتابي' : 'My book'}', 'book'); if (!(await window.electronAPI.manuscripts.documents(m.id)).length) await window.electronAPI.manuscripts.createDocument(m.id, '1'); await window.electronAPI.manuscripts.createDocument(m.id, '${ar ? 'فصل فارغ' : 'Empty chapter'}'); await window.electronAPI.manuscripts.createDocument(m.id, '${ar ? 'فصل ثالث' : 'Third'}'); return { id: m.id, documents: (await window.electronAPI.manuscripts.documents(m.id)).map(d => ({ id: d.id, title: d.title })) }; })()`);
    await go('notes-editor'); const editor = "document.querySelector('.research-editor-frame').contentDocument";
    const folder = `[...document.querySelectorAll('.research-editor-frame, aside *, nav *, button, span')].filter(e => e.children.length === 0 && e.textContent.trim() === '${ar ? 'كتابي' : 'My book'}')[0]`;
    await until(`!!${folder}`, 'the document in the list'); await js(`${folder}.click()`); await until("document.querySelectorAll('.research-sidebar-tree-row').length > 0", 'its chapters', 8000); await js("document.querySelector('.research-sidebar-tree-row').click()");
    await until(`!!${editor}?.querySelector('affine-editor-container')?.doc?.root`, 'the Editor opens', 40_000); await pause(1500); await shot('editor');
    const fill = words => js(`(() => { const w = document.querySelector('.research-editor-frame').contentWindow, doc = ${editor}.querySelector('affine-editor-container').doc, note = doc.root.children.find(c => c.flavour === 'affine:note'), surface = doc.root.children.find(c => c.flavour === 'affine:surface'), first = note.children.find(c => c.flavour === 'affine:paragraph'); first.props.text.insert(${JSON.stringify(words)}, 0); doc.addBlock('baglib:ayah', w.JSON.parse(${JSON.stringify(JSON.stringify({ url: 'quran:hafs:1:2', label: 'الفاتحة: ٢', text: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ', grade: '', collection: '', verses: [] }))}), note); surface.addElement({ type: 'shape', shapeType: 'ellipse', xywh: '[900,100,120,80]' }); return doc.id; })()`);
    const kept = []; for (const words of ar ? ['كلام كُتب في المحرر'] : ['Words written in the Editor']) { await fill(words); await pause(600); kept.push(words); }
    await until(`Promise.all(${JSON.stringify(made.documents)}.map(d => window.electronAPI.manuscripts.document(d.id))).then(all => all.some(d => d.snapshot.includes('ellipse') && d.snapshot.includes(${JSON.stringify(kept[0])})))`, 'the Editor keeps it', 15_000);
    await go('notes'); await pause(900); await press('[data-screen-more-menu="notes"]'); await press('[data-menu-action="bring-in"]'); await until(`!!document.querySelector('[data-editor-document="${made.id}"]')`, 'the documents of the Editor'); await pause(400); await shot('bring-in');
    check('Bring in: the empty chapters are said to be left out', /2|٢/.test(await js(`document.querySelector('[data-editor-document="${made.id}"]').innerText`)), await js(`document.querySelector('[data-editor-document="${made.id}"]').innerText`));
    await press('[data-editor-bring-in-start]'); await until("document.querySelector('[data-editor-brought]')?.dataset.editorBrought === '1'", 'one is brought in', 15_000); await key('Escape'); await pause(500);
    const brought = (await notes()).find(note => made.documents.some(d => d.id === note.id)); const now = await look(brought.id, 1500); await shot('brought');
    check('Bring in: the words and the ayah are there', now.text.includes(kept[0]) && (now.count['baglib-ayah'] ?? 0) + (now.count['baglib-source-card'] ?? 0) + (/ٱلْحَمْدُ/.test(now.text) ? 1 : 0) > 0 && !raw(now.text).length, now.text.slice(0, 160));
    await press('[data-note-mode=edgeless]'); await pause(1800); await shot('brought-canvas');
    check('Bring in: the drawing is on its canvas', await js(`(() => { const s = ${frame}.querySelector('affine-editor-container').doc.root.children.find(c => c.flavour === 'affine:surface'); return s.elementModels.some(e => e.type === 'shape'); })()`));
    check('Bring in: the Editor still has it', await js(`window.electronAPI.manuscripts.document('${made.documents[0].id}').then(d => !d.deleted_at)`));
    // A copy of it keeps the drawing too.
    await press('[data-note-mode=page]'); await pause(700); await press('[data-note-menu]'); await pause(300); if (await js("!document.querySelector('[data-menu-action=duplicate]')")) { await press('[data-menu-action="more-actions"]'); await pause(300); } const had = new Set((await notes()).map(note => note.id)); await press('[data-menu-action=duplicate]'); await pause(1500);
    const copy = (await notes()).find(note => !had.has(note.id)); check('A copy of a note keeps its drawing', !!copy && await js(`window.electronAPI.studyNotes.canvas.get('${copy?.id}').then(c => !!c?.snapshot.includes('ellipse'))`));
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
