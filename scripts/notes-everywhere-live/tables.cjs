// A table of a note begins on the side of its words, has rows of a normal height, and its columns can be widened and moved by
// the mouse on both sides. Run: npx electron scripts/notes-everywhere-live/tables.cjs ar   (and en; half a minute)
const { app } = require('electron');
require('./lib.cjs').start({ app, name: 'notes-forms', limit: 60_000, run: async w => {
  await w.ready(); const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = `${run}-0000-4000-8000-000000000001`;
  await w.js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id, title: 'T', content: 'قبل\n\n| السؤال | الملاحظات |\n| --- | --- |\n| واحد | FSRS اثنان |\n|  |  |\n\nA B\n\n| One | Two |\n| --- | --- |\n| x | y |\n\nبعد', aliases: [], tags: [], expectedRevision: 0 })})`);
  await w.look(id, 1200); await w.shot('table');
  await w.until("document.querySelector('[data-quicknote-frame]').contentDocument.querySelectorAll('affine-table').length === 2", 'two tables');
  const seen = await w.look(id, 300); w.check('the rows are of a normal height, and the list reads their words', seen.tall > 20 && seen.tall < 60 && !w.raw(seen.row).length, { tall: seen.tall, row: seen.row });
  // The first column is made wider, then moved after the second, by the mouse.
  const f = "document.querySelector('[data-quicknote-frame]')", at = n => w.js(`(() => { const f = ${f}.getBoundingClientRect(), t = ${f}.contentDocument.querySelectorAll('affine-table')[${n}]; return { side: ${f}.contentWindow.getComputedStyle(t.querySelector('table')).direction, cells: [...t.querySelectorAll('tr')[0].querySelectorAll('td')].map(td => { const r = td.getBoundingClientRect(); return { text: td.textContent.replace(/[^\\p{L}]/gu, ''), x: Math.round(r.x + f.x), y: Math.round(r.y + f.y), w: Math.round(r.width) }; }) }; })()`);
  for (const n of [0, 1]) {
    let now = await at(n); w.check(`table ${n + 1} begins on the side of its words`, now.side === (n ? 'ltr' : 'rtl') && Math.sign(now.cells[1].x - now.cells[0].x) === (n ? 1 : -1), now.cells); const [a] = now.cells, rtl = now.side === 'rtl', y = a.y + 20;
    const edge = rtl ? a.x : a.x + a.w; await w.drag({ x: edge, y }, { x: edge + (rtl ? -60 : 60), y }); await w.pause(500); now = await at(n); w.check(`${now.side}: the first column is made wider by its far edge`, now.cells[0].w >= a.w + 50 && now.cells[0].w <= a.w + 70, now.cells[0].w - a.w);
    const c = now.cells[0], grip = { x: c.x + c.w / 2, y: c.y }; const names = now.cells.map(cell => cell.text);
    w.win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(grip.x), y: Math.round(grip.y + 12) }); await w.pause(300); const send = (type, x) => w.win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(grip.y), button: 'left', ...(type === 'mouseMove' ? { modifiers: ['leftButtonDown'] } : { clickCount: 1 }) });
    console.log('GRIP', await w.js(`(() => { const f = ${f}, r = f.getBoundingClientRect(), e = f.contentDocument.elementFromPoint(${grip.x} - r.x, ${grip.y} - r.y); return e?.closest('[data-drag-column-id]') ? 'handle' : e?.outerHTML.slice(0, 160); })()`));
    send('mouseDown', grip.x); for (let i = 1; i <= 10; i++) { send('mouseMove', grip.x + (rtl ? -19 : 19) * i); await w.pause(40); } send('mouseUp', grip.x + (rtl ? -190 : 190)); await w.pause(600); now = await at(n); w.check(`${now.side}: the first column is moved after the second by its handle`, JSON.stringify(now.cells.map(cell => cell.text)) === JSON.stringify([...names].reverse()), now.cells.map(cell => cell.text));
  }
  await w.shot('table-after');
} });
