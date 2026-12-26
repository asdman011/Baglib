// A passage dragged by its handle from the Quran, the Sunnah and a poem into a note: into the small box beside the page, and
// into a note that is open in Notes. Its words and its source must be there, and still be there when the note is opened again.
// Run: npx electron scripts/notes-everywhere-live/drag.cjs en   (and ar; the first run unpacks the Quran and the poems)
const { app } = require('electron');
require('./lib.cjs').start({ app, name: 'notes-forms', limit: 280_000, run: async w => {
  const { win, js, until, check, lang, look, raw, everything, shot, mouse, press, key, type, go, pause } = w, ar = lang === 'ar';
  await w.ready(); await w.quran();
  const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = `${run}-0000-4000-8000-000000000001`, taken = {};
  // Picks a passage up by its handle, as the page itself fills the drag.
  const pick = async kind => { const data = await js(`(() => { const e = [...document.querySelectorAll('[data-source-drag-handle="${kind}"]')].find(e => e.getBoundingClientRect().width > 0) ?? document.querySelector('[data-source-drag-handle="${kind}"]'); if (!e) return null; const data = new DataTransfer(); e.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data })); return Object.fromEntries([...data.types].map(type => [type, data.getData(type)])); })()`); const own = data?.['application/x-baglib-source']; check(`${kind}: its handle gives the passage`, !!own, data ?? 'no handle'); if (own) taken[kind] = { data, ...JSON.parse(own) }; return taken[kind]; };
  const drop = (target, data) => js(`(() => { const e = ${target}, own = e.ownerDocument.defaultView, data = new own.DataTransfer(); for (const [type, value] of Object.entries(${JSON.stringify(data)})) data.setData(type, value); const r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, dataTransfer: data, clientX: r.x + 30, clientY: r.y + Math.min(12, r.height / 2) }; e.dispatchEvent(new own.DragEvent('dragover', at)); e.dispatchEvent(new own.DragEvent('drop', at)); })()`);
  const box = "document.querySelector('[data-note-side-panel] .cm-content')", mine = ar ? 'كلامي أنا' : 'My own words';
  const beside = async (kind, open) => {
    const before = new Set((await everything()).map(note => note.id));
    await open(); await until("document.activeElement?.matches('[data-note-side-panel] .cm-content')", 'the note box', 8000); await pause(400); await type(mine);
    const passage = await pick(kind); if (!passage) return;
    await drop(box, passage.data); await pause(300); await until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", 'kept'); await pause(500); await shot('drag-box-' + kind);
    for (let i = 0; i < 3 && await js("!!document.querySelector('[data-note-side-panel]')"); i++) { await key('Escape'); await pause(350); }
    const note = (await everything()).find(item => !before.has(item.id) && item.content.includes(mine));
    check(`${kind}, into the box beside it: my words, the passage and its source are kept`, !!note && note.content.includes(`[[${passage.props.url}|`), note?.content ?? 'no note');
    return note;
  };
  const middle = (selector, at = 0.5) => js(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x + r.width * ${at}, y: Math.min(r.y + r.height / 2, innerHeight - 200) }; })()`);
  const menu = async (point, action) => { mouse(point.x, point.y, 'right'); await until("!!document.querySelector('[data-menu-action]')", 'the menu', 6000); await pause(250); if (await js(`!document.querySelector('[data-menu-action="${action}"]')`)) { await press('[data-menu-action="more-actions"], [data-menu-action="more"]'); await pause(400); } await press(`[data-menu-action="${action}"]`); };

  await go('sunnah'); await until("!!document.querySelector('[data-hadith-id]')", 'the hadiths', 60_000); await pause(800);
  const boxes = [await beside('hadith', async () => menu(await middle('[data-hadith-id]', 0.75), 'note'))];
  await go('bayan'); await pause(800); if (await js("!document.querySelector('[data-bayan-poem]')")) { await js('window.electronAPI.poetry.importBundled().then(() => 0)'); await js('setTimeout(() => location.reload(), 30)'); await pause(1500); await until("!!document.querySelector('[data-app-launcher]')", 'the app', 40_000); await go('bayan'); }
  await until("!!document.querySelector('[data-bayan-poem]')", 'the poems', 60_000); await js("document.querySelector('[data-bayan-poem]').click()"); await until("document.querySelectorAll('[data-poetry-row]').length > 3", 'a poem', 30_000); await pause(800);
  boxes.push(await beside('verse', async () => menu(await middle('[data-poetry-hemistich]'), 'note-word')));
  await go('quran'); const aya = '[data-quran-mushaf=""] .mushaf-svg-surface [data-surah][data-aya]'; await until(`document.querySelectorAll('${aya}').length > 5`, 'the mushaf', 30_000); await pause(900);
  // The ayah's handle is in its own window.
  await menu(await middle(aya), 'verse-more'); await until("!!document.querySelector('[data-source-drag-handle=ayah]')", 'the window of the ayah', 10_000); await pause(900);
  await pick('ayah');

  // Into a note that is open in Notes.
  await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id, title: 'D', content: mine, aliases: [], tags: [], expectedRevision: 0 })})`);
  await js("dispatchEvent(new CustomEvent('baglib:notes-changed'))"); await go('notes'); await pause(600); await look(id);
  for (const passage of Object.values(taken)) { await drop("document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('affine-note .inline-editor')", passage.data); await pause(500); }
  // An open note is written after a pause of eight seconds.
  await pause(1000); await until("document.querySelector('[data-note-save-state]')?.dataset.noteSaveState === 'saved'", 'the note is kept', 14_000); await pause(500); await shot('drag-notes');
  for (const time of ['at once', 'opened again']) {
    if (time !== 'at once') { await go('sunnah'); await pause(700); await go('notes'); await pause(600); }
    const seen = await look(id, 1200);
    for (const [kind, passage] of Object.entries(taken)) check(`${kind}, into a note in Notes, ${time}: a card with its words`, (seen.count['baglib-' + kind] ?? 0) === 1 && seen.text.includes(String(passage.props.text || passage.props.verses?.[0]?.sadr).trim().slice(0, 12)), seen.count);
    const text = (await everything()).find(note => note.id === id).content; check(`the search finds them, ${time}`, Object.values(taken).every(passage => text.includes(passage.props.url)), text);
    check(`nothing is read as code, ${time}`, !raw(seen.text).length && !raw(seen.row).length, [...raw(seen.text), ...raw(seen.row), seen.row]);
  }
  for (const note of boxes.filter(Boolean)) { const seen = await look(note.id, 900); check('the note of the box, read in Notes: nothing as code', seen.text.includes(mine) && !raw(seen.text).length && !raw(seen.row).length, seen.text.slice(0, 200)); }
  await shot('drag-box-in-notes'); console.log('took', Math.round(process.uptime()), 's'); console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
