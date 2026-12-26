// Nothing written in a note is lost or changed by itself: only looking, typing and leaving at once, a change made in another
// window, and two changes that clash (the cases of KEY-505, on the build and with the editor started when it is needed).
// Run: npx electron scripts/notes-everywhere-live/loss.cjs en   (and ar; under a minute)
const { app } = require('electron');
require('./lib.cjs').start({ app, name: 'notes-loss', limit: 110_000, run: async w => {
  const { win, js, until, check, lang, look, notes, shot, mouse, key, pause, type } = w, ar = lang === 'ar';
  await w.ready();
  const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = n => `${run}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const A = 'أول الملاحظة أ\n\n[[quran:hafs:1:4|1:4]] و [موقع](https://example.org/a_b) و #وسم_مركب و ==معلّم== و <u>خط</u>\n\nآخرها[^1]\n\n[^1]: حاشية';
  const B = 'Note B first\n\n- one\n- two\n\n| x | y |\n| --- | --- |\n| 1 | 2 |', C = 'نص\n\n```voice-note\n{"x":1}\n```', D = `قبل ![[voice:${id(9)}|تسجيل]] بعد\n\n> سطر ^abc123`;
  const save = async (n, title, content) => { const now = (await notes()).find(note => note.id === id(n)); await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: id(n), title, content, aliases: [], tags: [], expectedRevision: now?.revision ?? 0 })})`); };
  const get = async n => (await notes()).find(note => note.id === id(n));
  const soon = async (read, good) => { for (let i = 0; i < 50; i++) { const value = await read(); if (good(value)) return value; await pause(150); } return read(); };
  for (const [n, title, content] of [[1, 'A', A], [2, 'B', B], [3, 'C', C], [4, 'D', D]]) await save(n, title, content);
  await js("dispatchEvent(new CustomEvent('baglib:notes-changed'))"); await w.go('notes'); await pause(700);
  const frame = "document.querySelector('[data-quicknote-frame]')";
  // At the end of the first line, as a person who goes on with it.
  const caret = async () => { const p = await js(`(() => { const f = ${frame}, r = f.getBoundingClientRect(), i = f.contentDocument.querySelector('affine-note .inline-editor').getBoundingClientRect(); return { x: r.x + i.x + i.width / 2, y: r.y + i.y + i.height / 2 }; })()`); win.webContents.focus(); mouse(p.x, p.y); await pause(250); await key('End'); };

  for (const n of [1, 2, 3, 4, 1, 2, 4]) await look(id(n), 700);
  await pause(1200); const seen = await Promise.all([1, 2, 3, 4].map(get)); check('only looking changes nothing', seen.every((note, i) => note.revision === 1 && note.content === [A, B, C, D][i]), seen.map(note => note.revision));

  await look(id(1)); await caret(); await type(' XYZ'); await js(`document.querySelector('[data-study-note="${id(2)}"]').click()`);
  const left = await soon(() => get(1), note => /XYZ/.test(note.content)); check('typed and left at once: kept, and only that was changed', left.content.replace(' XYZ', '') === A && left.revision === 2, left);
  check('the note opened after it is as it was', (await get(2)).content === B);

  await look(id(2)); await caret(); await type(' KEPT'); await pause(1800); await js('setTimeout(() => location.reload(), 10)'); await pause(1500); await until("!!document.querySelector('[data-app-launcher]')", 'the app again', 40_000);
  // The editor writes the rule of a table in its own way (| - |); all else is as it was.
  const kept = (await get(2)).content; check('BagLib is closed while a note is open: the words are there', kept.replace('| - | - |', '| --- | --- |') === B.replace('Note B first', 'Note B first KEPT'), kept);
  await w.go('notes'); await pause(700); const row = await js(`document.querySelector('[data-study-note="${id(2)}"]').innerText`); check('its table is read as words in the list', /x · y/.test(row) && !w.raw(row).length, row);

  await look(id(1)); const other = ar ? 'من نافذة أخرى' : 'From another window'; await save(1, 'A', other);
  check('changed in another window, untouched here: it follows', await until(`${frame}.contentDocument.body.innerText.includes(${JSON.stringify(other)})`, 'follows', 9000).catch(() => false)); await pause(500);
  await caret(); await type(' mine'); await save(1, 'A', 'third'); await js("dispatchEvent(new Event('blur'))");
  check('changed in both: it asks', await until("!!document.querySelector('[data-note-conflict]')", 'the question', 9000).catch(() => false)); await shot('conflict');
  check('changed in both: the other text is not written over', (await get(1)).content === 'third', (await get(1)).content);
  await js("document.querySelector('[data-note-conflict] button')?.click()"); const mine = await soon(() => get(1), note => /mine/.test(note.content)); check('changed in both: mine is kept when I say so', mine.content === `${other} mine`, mine.content);
  console.log('took', Math.round(process.uptime()), 's'); console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
