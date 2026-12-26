// All that the block editor can put into a note is still there when the note is opened again, and reads as text elsewhere.
// Run: npx electron scripts/notes-everywhere-live/rich.cjs en   (and ar; after both builds)
const { app } = require('electron');
require('./lib.cjs').start({ app, name: 'notes-forms', run: async w => {
  const { js, check, lang, raw, notes, shot, until, pause } = w, ar = lang === 'ar';
  await w.ready();
  const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = n => `${run}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const words = ar ? 'كلام أول' : 'First words';
  for (const [n, title, content] of [[1, 'Rich', words], [2, 'Plain', words], [3, 'Other', words]]) await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: id(n), title, content, aliases: [], tags: [], expectedRevision: 0 })})`);
  await js("dispatchEvent(new CustomEvent('baglib:notes-changed'))"); await w.go('notes'); await pause(800);
  await w.look(id(1));
  const editor = "document.querySelector('[data-quicknote-frame]').contentDocument.querySelector('affine-editor-container')";
  // Every line of the document: its kind, its settings and its text with formats, without ids.
  const read = () => js(`(() => { const out = []; const walk = m => { const p = {}; for (const key of Object.keys(m.props).sort()) { let v = m.props[key]; if (v === undefined || typeof v === 'function' || /^(index|xywh|lockedBySelf|rotate|scale|meta:.*|edgeless|displayMode|size|order)$|\\$$/.test(key)) continue; if (v && typeof v.toDelta === 'function') v = v.toDelta().map(op => op.attributes && !Object.keys(op.attributes).length ? { insert: op.insert } : op); try { p[key] = JSON.parse(JSON.stringify(v ?? null)); } catch { p[key] = String(v); } } if (!/^affine:(page|surface|note)$/.test(m.flavour)) out.push(m.flavour + ' ' + JSON.stringify(p)); m.children.forEach(walk); }; walk(${editor}.doc.root); return out; })()`);
  const text = (insert, attributes = {}) => ({ text: [{ insert, attributes }] });
  const passage = { url: 'quran:hafs:1:2', label: 'الفاتحة: ٢', text: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ', grade: '', collection: '', verses: [] };
  const items = [
    ['underline', 'affine:paragraph', { type: 'text', ...text('underlined', { underline: true }) }],
    ['text colour', 'affine:paragraph', { type: 'text', ...text('coloured', { color: 'var(--affine-text-highlight-foreground-red)' }) }],
    ['highlight', 'affine:paragraph', { type: 'text', ...text('highlighted', { background: 'var(--affine-text-highlight-yellow)' }) }],
    ['bold, struck, code', 'affine:paragraph', { type: 'text', text: [{ insert: 'bold', attributes: { bold: true } }, { insert: ' ' }, { insert: 'struck', attributes: { strike: true } }, { insert: ' ' }, { insert: 'code', attributes: { code: true } }] }],
    ['centred line', 'affine:paragraph', { type: 'text', textAlign: 'center', ...text('centred') }],
    ['heading', 'affine:paragraph', { type: 'h2', ...text(ar ? 'باب أول' : 'A chapter') }],
    ['citation', 'affine:paragraph', { type: 'text', text: [{ insert: ar ? 'قول موثّق' : 'A cited claim' }, { insert: ' ', attributes: { footnote: { label: 'baglib-11111111-1111-4111-8111-111111111111', reference: { type: 'url', url: passage.url, title: passage.label, description: passage.text } } } }] }],
    ['contents list', 'baglib:contents', { kind: 'contents' }],
    ['bibliography', 'baglib:bibliography', { kind: 'bibliography' }],
    ['ayah card', 'baglib:ayah', passage],
    ['verse card', 'baglib:verse', { ...passage, url: 'poetry:x', label: 'المتنبي', text: 'a\nb', verses: [{ sadr: 'على قدر أهل العزم', ajuz: 'تأتي العزائم' }] }],
    ['live note', 'baglib:note-embed', { url: 'note:' + id(2), noteId: id(2), title: 'Plain' }],
    ['to-do done', 'affine:list', { type: 'todo', checked: true, ...text('done') }],
    ['code with language', 'affine:code', { language: 'python', ...text('print(1)') }],
    ['formula', 'affine:latex', { latex: 'a^2' }],
    ['film', 'affine:embed-youtube', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', videoId: 'dQw4w9WgXcQ' }],
    ['web card', 'affine:bookmark', { url: 'https://example.org/', title: 'Example', style: 'horizontal' }],
  ];
  // The blocks are made of the frame's own arrays and objects: its editor does not know those of the window around it.
  const put = await js(`(() => { const doc = ${editor}.doc, note = doc.root.children.find(c => c.flavour === 'affine:note'), Text = note.children[0].props.text.constructor; const W = document.querySelector('[data-quicknote-frame]').contentWindow, out = [];
    for (const [name, flavour, props] of W.JSON.parse(${JSON.stringify(JSON.stringify(items))})) { try { const p = { ...props }; if (W.Array.isArray(p.text)) p.text = new Text(p.text); doc.addBlock(flavour, p, note); out.push([name, true]); } catch (e) { out.push([name, String(e)]); } } return out; })()`);
  for (const [name, ok] of put) if (ok !== true) check('put in: ' + name, false, ok);
  await pause(2500);
  const before = await read(); await shot('rich-before');
  check('the check itself put words into the note', before.some(line => line.includes('underlined')) && before.some(line => line.includes('A cited claim') || line.includes('قول موثّق')), before.slice(0, 3));
  await w.look(id(2)); await w.look(id(1), 2500);
  const after = await read(), left = [...after]; await shot('rich-after');
  for (const line of before) { const at = left.indexOf(line); if (at >= 0) left.splice(at, 1); else check('kept: ' + line.slice(0, 150), false); }
  check('nothing new appeared', !left.length, left.map(line => line.slice(0, 160)));
  const saved = (await notes()).find(note => note.id === id(1)); const seen = await w.look(id(1), 300);
  console.log('stored', JSON.stringify(saved.content).slice(0, 1500)); console.log('row', seen.row);
  check('its row in the list reads as text', !raw(seen.row).length && !/\[\^|baglib-/.test(seen.row ?? ''), seen.row);
  // The lists that make themselves.
  const lists = await js(`(() => { const d = document.querySelector('[data-quicknote-frame]').contentDocument; return { blocks: [...d.querySelectorAll('baglib-generated-block')].map(e => ((e.shadowRoot ?? e).textContent ?? '').replace(/\\s+/g, ' ').trim()), cite: [...d.querySelectorAll('baglib-citation')].map(e => e.innerText.trim()), foot: d.querySelector('baglib-footnote-list')?.shadowRoot?.textContent.replace(/\\s+/g, ' ').trim() ?? '' }; })()`);
  check('the contents list has the heading', lists.blocks[0]?.includes(ar ? 'باب أول' : 'A chapter'), lists.blocks[0]);
  check('the bibliography has the ayah', lists.blocks[1]?.includes('الفاتحة'), lists.blocks[1]);
  check('the citation has its number and its line below', /\S/u.test(lists.cite[0] ?? '') && lists.foot.includes('الفاتحة'), lists);
  // Text changed from another place (a side note) must not take the rest away.
  const again = (await notes()).find(note => note.id === id(1));
  await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ ...again, content: again.content.replace(words, words + ' plus'), expectedRevision: again.revision })})`);
  await js("dispatchEvent(new CustomEvent('baglib:notes-changed'))"); await w.look(id(2)); await w.look(id(1), 2000);
  const later = await read(); const lost = before.filter(line => !later.includes(line) && !line.includes(words));
  check('a change made elsewhere is there', later.some(line => line.includes(words + ' plus')));
  check('and the rest is as it was', !lost.length, { lost: lost.map(line => line.slice(0, 400)), new: later.filter(line => !before.includes(line)).map(line => line.slice(0, 400)) });
  console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
