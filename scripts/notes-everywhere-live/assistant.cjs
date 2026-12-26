// The assistant beside an open note: it reads the note and what the note links to, works on the chosen words, and puts its answer
// into the note. A stand-in on this computer answers in place of an AI, so nothing is sent anywhere.
// Run: npx electron scripts/notes-everywhere-live/assistant.cjs en   (and ar; after both builds; under a minute)
const { app } = require('electron'), http = require('node:http');
require('./lib.cjs').start({ app, name: 'notes-assistant', limit: 110_000, run: async w => {
  const { js, until, check, lang, look, raw, notes, shot, mouse, press, type, key, pause } = w, ar = lang === 'ar', asked = [];
  const answer = ar ? 'الصبر عند الصدمة الأولى [1]' : 'Patience is at the first blow [1]';
  const server = http.createServer((request, response) => { let body = ''; request.on('data', part => { body += part; }); request.on('end', () => { response.setHeader('Content-Type', 'application/json'); if (request.method === 'POST') { asked.push(body); response.end(JSON.stringify({ message: { role: 'assistant', content: answer }, response: answer, done: true })); } else response.end(JSON.stringify({ models: [{ name: 'stand-in' }] })); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await w.ready();
  await js(`window.electronAPI.ai.saveSettings({ enabled: true, provider: 'ollama', ollamaEndpoint: 'http://127.0.0.1:${server.address().port}', ollamaModel: 'stand-in', learningModes: { notes: 'full', globalChat: 'full' } })`); await js("window.electronAPI.settings.set('ai.learningMode', 'full')");
  const run = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'), id = n => `${run}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const linked = ar ? 'نص الملاحظة المرتبطة عن الصبر' : 'Words of the linked note on patience', own = ar ? 'كلامي عن الصبر في هذه الملاحظة' : 'My words on patience in this note';
  for (const [n, title, content] of [[1, ar ? 'مرتبطة' : 'Linked', linked], [2, ar ? 'ملاحظة الصبر' : 'On patience', `${own}\n\n[[note:${id(1)}|${ar ? 'مرتبطة' : 'Linked'}]]`]]) await js(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: id(n), title, content, aliases: [], tags: [], expectedRevision: 0 })})`);
  await look(id(2), 1200);
  await press('[data-assistant-fab], [data-research-ai-fab]'); await until("!!document.querySelector('[data-research-ai-input]')", 'the assistant'); await pause(600); await shot('assistant');
  const context = await js("document.querySelector('[data-assistant-page-context]')?.innerText ?? ''"); check('The assistant says which note it sees', context.includes(ar ? 'ملاحظة الصبر' : 'On patience'), context);
  const tools = await js("[...document.querySelectorAll('[data-research-ai-action]')].map(e => e.dataset.researchAiAction)"); check('The tools for writing are there', ['rewrite', 'translate', 'outline', 'review'].every(name => tools.includes(name)), tools);
  await press('[data-research-ai-input]'); await type(ar ? 'ما خلاصة الملاحظة؟' : 'What does this note say?'); await key('Return');
  await until("!!document.querySelector('[data-research-ai-insert]')", 'its answer', 20_000); await pause(400); await shot('answer');
  const sent = JSON.stringify(asked.map(body => JSON.parse(body))); check('It reads the note', sent.includes(own), asked.length); check('It reads what the note links to', sent.includes(linked));
  await press('[data-research-ai-insert]'); await pause(1500);
  const now = await look(id(2), 1200); await shot('inserted');
  const words = answer.replace(' [1]', ''); check('The answer is put in the note, at its end', now.text.includes(words) && now.text.indexOf(words) > now.text.indexOf(own) && !raw(now.text).length, now.text.replace(/\n/g, ' / '));
  await until(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === '${id(2)}').content.includes(${JSON.stringify(words)}))`, 'the note is kept', 15_000).then(() => check('It is kept', true), () => check('It is kept', false));
  const content = (await notes()).find(n => n.id === id(2)).content; check('It is marked as made by AI, and names its source', /AI|الذكاء/.test(content) && content.includes(ar ? '(مرتبطة)' : '(Linked)'), content.replace(/\n/g, ' / '));
  void mouse; server.close(); console.log('page errors', JSON.stringify([...new Set(w.errors)].slice(0, 6)));
} });
