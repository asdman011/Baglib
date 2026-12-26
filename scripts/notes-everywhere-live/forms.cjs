// Every form a note can take in BagLib, opened in the Notes screen: nothing may be read there as code, and looking at a note
// must not change it. Run: npx electron scripts/notes-everywhere-live/forms.cjs en   (and ar; after both builds)
const { app } = require('electron'), fs = require('node:fs'), path = require('node:path');
require('./lib.cjs').start({ app, name: 'notes-forms', run: async w => {
  const { js, check, lang, look, raw, notes, shot } = w, ar = lang === 'ar';
  await w.ready(); await w.quran();
  await js('window.electronAPI.poetry.importBundled().then(() => 0)').catch(() => {});
  const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = n => `${run}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const voice = await js(`(async () => { const id = crypto.randomUUID(), rate = 8000, n = 16000, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / rate * 880 * Math.PI) * 8000), true); let bin = ''; for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
    const saved = await window.electronAPI.voiceNotes.saveAudio({ voiceId: id, audioBase64: btoa(bin), mimeType: 'audio/wav', durationSeconds: 2 }), cues = [{ id: 'c0', start: 0, end: 2, text: 'transcript words' }];
    await window.electronAPI.voiceNotes.save({ id, audioFile: saved.audioFile, mimeType: 'audio/wav', durationSeconds: 2, language: 'en', model: 'check', cues, rawCues: cues }); return id; })()`);
  const picture = await js(`(async () => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const p = c.getContext('2d'); p.fillStyle = '#7fd3a9'; p.fillRect(0, 0, 160, 90); const b = await new Promise(r => c.toBlob(r, 'image/png')); const bytes = new Uint8Array(await b.arrayBuffer()); const h = await crypto.subtle.digest('SHA-256', bytes); const id = btoa(String.fromCharCode(...new Uint8Array(h))).replace(/\\+/g, '-').replace(/\\//g, '_'); await window.electronAPI.researchEditor.blobs.set(id, { type: 'image/png', bytes }); return id; })()`);
  const hadith = await js("window.electronAPI.sunnah.chapter('Bukhari', 1).then(r => r.ok ? 'sunnah:Bukhari:1:' + r.data.hadiths[0].id : JSON.stringify(r).slice(0, 200)).catch(e => 'error ' + e.message)");
  check('a hadith to write about', String(hadith).startsWith('sunnah:Bukhari:1:'), hadith);
  const poem = await js("(async () => { const r = await window.electronAPI.poetry.search?.({ query: '', limit: 1 }).catch(() => null); return r ? JSON.stringify(r).slice(0, 400) : null; })()").catch(() => null);
  console.log('poem sample', poem);
  const my = ar ? 'هذا كلامي أنا' : 'These are my own words', film = '11111111-2222-4333-8444-555555555555', shotId = '99999999-2222-4333-8444-555555555555';
  const aya = 'صِرَٰطَ ٱلَّذِينَ أَنْعَمْتَ عَلَيْهِمْ', v = `![[voice:${voice}|${ar ? 'تسجيل' : 'Recording'}]]`, p = `![](baglib-image:${picture})`;
  // A lecture's picture as it was kept before: a file of its own.
  const shots = await js('window.electronAPI.lectures.shotsDirectory()'); fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(path.join(shots, `${shotId}.png`), (await w.win.webContents.capturePage({ x: 0, y: 0, width: 320, height: 180 })).toPNG());
  const forms = [
    ['ayah link, then words', `[[quran:hafs:1:7|${ar ? 'الفاتحة ٧' : 'Al-Fatihah 7'}]]\n\n${aya}\n\n${my}`],
    ['one word of an ayah', `[[quran:hafs:1:4#w1|${ar ? 'الفاتحة ٤ · مالك' : 'Al-Fatihah 4 · مالك'}]]\n\n${my}`],
    ['ayah put in whole (embed)', `${my}\n\n![[quran:hafs:1:7|${ar ? 'الفاتحة ٧' : 'Al-Fatihah 7'}]]\n\n${my} 2`],
    ['hadith link', `[[${hadith}|${ar ? 'البخاري ١' : 'Bukhari 1'}]]\n\n${my}`],
    ['hadith put in whole (embed)', `![[${hadith}|${ar ? 'البخاري ١' : 'Bukhari 1'}]]\n\n${my}`],
    ['book page link', `[[book:gone-book#p=12|${ar ? 'كتاب، ص ١٢' : 'A book, p. 12'}]]\n\n> ${ar ? 'كلام المؤلف' : 'The words of the author'}\n\n${my}`],
    ['lecture moment', `[[media:${film}:83|${ar ? 'محاضرة · 1:23' : 'A lecture · 1:23'}]]\n\n${my}`],
    ['lecture picture, the old way (embed)', `![[media:${film}:83:${shotId}|${ar ? 'محاضرة · 1:23' : 'A lecture · 1:23'}]]\n\n${my}`],
    ['lecture picture, the new way', `[[media:${film}:83|${ar ? 'محاضرة · 1:23' : 'A lecture · 1:23'}]]\n\n${p}\n\n${my}`],
    ['course page with its words', `> ${ar ? 'العصبية رابطة تجمع أهل البلد' : 'Words of the course page'}\n— [${ar ? 'العمران' : 'Week one'}](https://www.coursera.org/learn/a)\n\n${my}`],
    ['course page with a picture', `[${ar ? 'العمران' : 'Week one'}](https://www.coursera.org/learn/a)\n\n${p}\n${my}`],
    ['voice with words right under it', `${my}\n${v}\n${my} 2`],
    ['voice inside a list and a quote', `- ${my}\n- ${v}\n\n> ${v}\n\n${my} 2`],
    ['voice inside a sentence', `${my} ${v} ${my} 2`],
    ['picture with a caption and size', `${my}\n\n![${ar ? 'لوحة' : 'The board'}|160x90](baglib-image:${picture})\n\n${my} 2`],
    ['picture in a list and a sentence', `- ${p}\n- ${my}\n\n${my} ${p} ${my} 2`],
    ['link to a note, named and with a kind', `${my} [[note:${id(1)}|${ar ? 'ملاحظة أخرى' : 'Another note'}]] ${ar ? 'و' : 'and'} [[supports::note:${id(1)}|${ar ? 'ثالثة' : 'A third'}]]`],
    ['a note put in whole (embed)', `${my}\n\n![[note:${id(1)}|${ar ? 'ملاحظة أخرى' : 'Another note'}]]\n\n${my} 2`],
    ['a paragraph with a name', `${my} ^abc123\n\n${my} 2`],
    ['scratchpad source', `${my}\n📎 [[quran:hafs:1:7|${ar ? 'الفاتحة ٧' : 'Al-Fatihah 7'}]]\n#${ar ? 'وسم' : 'tag'}`],
    ['headings, lists, tasks, a table', `## ${my}\n\n- **${ar ? 'غامق' : 'bold'}** ${ar ? 'و' : 'and'} *${ar ? 'مائل' : 'italic'}*\n  - ${my}\n1. ${my}\n- [ ] ${my}\n- [x] ${my}\n\n| ${ar ? 'أ' : 'A'} | ${ar ? 'ب' : 'B'} |\n| --- | --- |\n| 1 | 2 |\n\n---\n\n\`\`\`js\nlet a = 1;\n\`\`\``],
    ['a callout', `> [!note] ${ar ? 'تنبيه' : 'Mind this'}\n> ${my}`],
    ['formulas', `${my} $a^2 + b^2 = c^2$\n\n$$\nE = mc^2\n$$\n\n${my} 2`],
    ['a footnote', `${my}[^1]\n\n[^1]: ${ar ? 'حاشية' : 'The footnote'}`],
    ['marked, struck and underlined', `==${ar ? 'معلّم' : 'marked'}== ~~${ar ? 'مشطوب' : 'struck'}~~ <u>${ar ? 'تحته خط' : 'underlined'}</u> ${my}`],
    ['a web address and a film', `${my}\n\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n\n[${ar ? 'موقع' : 'A site'}](https://example.org/a_b)`],
    ['a card in the text', `${ar ? 'ما العلم؟' : 'What is it?'} :: ${my}\n\n${my} 2`],
    ['a board', `[[board:${id(5)}|${ar ? 'لوح' : 'A board'}]]\n\n${my}`],
  ];
  const only = process.argv.find(word => word.startsWith('only='))?.slice(5).split(',').map(Number);
  let n = 0; const made = [];
  for (const [name, content] of forms) { n++; if (only && !only.includes(n)) continue; const noteId = id(n + 100); await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: noteId, title: `${String(n).padStart(2, '0')} ${name}`, content, aliases: [], tags: [], expectedRevision: 0 })})`); made.push({ n, noteId, name, content }); }
  await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: id(1), title: ar ? 'ملاحظة أخرى' : 'Another note', content: ar ? 'نص الملاحظة الأخرى' : 'The text of the other note', aliases: [], tags: [], expectedRevision: 0 })})`);
  await js("dispatchEvent(new CustomEvent('baglib:notes-changed'))"); await w.go('notes'); await w.pause(1500);
  for (const { n: at, noteId, name, content } of made) {
    const now = await look(noteId).catch(error => ({ text: '', error: error.message, count: {} }));
    const signs = raw(now.text), rowSigns = raw(now.row), headSigns = raw(now.head);
    const own = now.text.includes(my) || (now.plain ?? '').includes(my);
    const voices = (content.match(/!\[\[voice:/gu) ?? []).length, pictures = (content.match(/baglib-image:|!\[\[media:/gu) ?? []).length;
    const bad = [...signs.map(s => 'editor: ' + s), ...rowSigns.map(s => 'list: ' + s), ...headSigns.map(s => 'head: ' + s), ...(now.plain !== null && !now.text ? ['opened as plain Markdown'] : []), ...(own ? [] : ['own words missing']),
      ...(now.tall > 90 ? [`a row of the table is ${Math.round(now.tall)} high`] : []), ...((now.count['baglib-voice-note'] ?? 0) < voices ? [`players ${now.count['baglib-voice-note'] ?? 0} of ${voices}`] : []), ...(now.pictures < pictures ? [`pictures ${now.pictures} of ${pictures}, broken ${now.broken}`] : [])];
    await shot(`form-${String(at).padStart(2, '0')}`);
    const after = (await notes()).find(note => note.id === noteId)?.content;
    if (after !== content) bad.push('changed by looking at it: ' + JSON.stringify(after));
    check(`${at} ${name}`, !bad.length, bad.length ? { bad, text: now.text.slice(0, 260), plain: now.plain?.slice(0, 160), row: now.row, head: now.head, count: now.count, error: now.error } : '');
  }
  console.log('took', Math.round(process.uptime()), 's');
  console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
