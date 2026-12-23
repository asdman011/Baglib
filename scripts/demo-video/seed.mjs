// Fills a throwaway demo library through the app's own API. Usage: node scripts/demo-video/seed.mjs [exe] [port]
import fs from 'node:fs';
import path from 'node:path';
import { connect, launch, pause } from './lib.mjs';

const exe = path.resolve(process.argv[2] || 'release/key707/win-unpacked/Baglib.exe');
const port = Number(process.argv[3] || 9391);
const profile = path.resolve('.baglib-data/demo-video/profile');
const media = path.resolve('.baglib-data/demo-video/media');
const real = p => path.resolve('tests/real-files', p);
if (fs.existsSync(profile)) throw new Error(`${profile} already exists; remove it first`);
// The media are copied, because saving marks can write into a book's file.
fs.mkdirSync(media, { recursive: true });
const copy = (from, name) => { const to = path.join(media, name); if (!fs.existsSync(to)) fs.copyFileSync(real(from), to); return to; };
const files = {
  lyrics: copy('pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf', 'Why Lyrics Last.pdf'),
  discourse: copy('pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf', 'مآلات الخطاب المدني.pdf'),
  scan: copy('pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf', 'تهافت الفلاسفة.pdf'),
  epub: copy('epub/en/Fundamentals of Cost Accounting - Lanen, William;Anderson, Shanno.epub', 'Fundamentals of Cost Accounting.epub'),
  video: copy('video/en/10.A Plea for Balance.mp4', 'A Plea for Balance.mp4'),
};
const child = launch(exe, profile, port); child.unref();
const page = await connect(port);
await page.until('!!window.electronAPI?.settings', 60000);
const api = (code, label = code.slice(0, 60)) => page.evaluate(`(async()=>window.electronAPI.${code})()`).catch(error => { console.log('seed problem:', label, String(error.message).slice(0, 200)); return null; });
const j = JSON.stringify;
await page.evaluate("localStorage.setItem('baglib-lang','en')");
await api("feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: 'en' })");
const books = [
  { id: 'demo-lyrics', title: 'Why Lyrics Last', author: 'Brian Boyd', language: 'en', bookType: 'digital', digitalFormat: 'PDF', filePath: files.lyrics, readingStatus: 'reading', readingProgress: 24, lastReadLocation: '20' },
  { id: 'demo-discourse', title: 'مآلات الخطاب المدني', author: 'إبراهيم السكران', language: 'ar', bookType: 'digital', digitalFormat: 'PDF', filePath: files.discourse, readingStatus: 'reading', readingProgress: 12, lastReadLocation: '14' },
  { id: 'demo-cost', title: 'Fundamentals of Cost Accounting', author: 'William Lanen', language: 'en', bookType: 'digital', digitalFormat: 'EPUB', filePath: files.epub, readingStatus: 'reading', readingProgress: 8 },
  { id: 'demo-scan', title: 'تهافت الفلاسفة', author: 'أبو حامد الغزالي', language: 'ar', bookType: 'digital', digitalFormat: 'PDF', filePath: files.scan, readingStatus: 'unread' },
  { id: 'demo-paper', title: 'الرسالة', author: 'محمد بن إدريس الشافعي', language: 'ar', bookType: 'physical', readingStatus: 'completed', readingProgress: 100 },
];
for (const book of books) await api(`addBook(${j(book)})`, book.id);
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const civil = n => { const d = day(n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
for (let n = 1; n <= 27; n++) if (n % 6) {
  const start = day(-n); start.setHours(19, 10, 0, 0);
  const minutes = 14 + (n * 17) % 41;
  await api(`reader.recordSession(${j({ workId: ['demo-lyrics', 'demo-discourse', 'demo-cost'][n % 3], startedAt: start.toISOString(), endedAt: new Date(+start + minutes * 60000).toISOString(), pagesRead: 4 + (n * 7) % 15 })})`, 'session');
}
for (const [front, back, sourceLabel, workId] of [
  ['What does Boyd say makes lyric poetry last?', 'Patterns that keep rewarding attention, reading after reading.', 'Why Lyrics Last', 'demo-lyrics'],
  ['What is a cost driver?', 'A factor that causes, or drives, costs.', 'Fundamentals of Cost Accounting', 'demo-cost'],
  ['من مؤلف كتاب «الرسالة»؟', 'الإمام محمد بن إدريس الشافعي.', 'الرسالة', 'demo-paper'],
  ['What is the difference between a fixed and a variable cost?', 'A fixed cost stays the same as volume changes; a variable cost changes in proportion to volume.', 'Fundamentals of Cost Accounting', 'demo-cost'],
]) {
  const id = await api(`knowledgeCards.save(${j({ front, back, sourceKind: 'book', workId, sourceLabel, language: /[؀-ۿ]/.test(front) ? 'ar' : 'en' })}).then(v => v?.id || v?.card?.id || null)`, 'card');
  if (id) await api(`knowledgeCards.setMemorizing(${j(id)}, true)`);
}
for (const note of [
  { title: 'Patterns in the sonnets', content: '# Patterns in the sonnets\n\nBoyd argues that **verse** holds attention because it plays with *pattern*.\n\n- Line length\n- Rhyme\n- Repeated words\n\nSee also [[Reading plan]].', aliases: [], tags: ['poetry', 'reading'] },
  { title: 'Reading plan', content: '## This month\n\n- [x] Finish the first chapter\n- [ ] Review the cards\n- [ ] Write a summary\n\n> Read a little every day.', aliases: ['Plan'], tags: ['planning'] },
  { title: 'فوائد من القراءة', content: 'العلم **صيد** والكتابة قيده.\n\n- قيّد الفائدة ساعة قراءتها\n- راجعها بعد يوم', aliases: [], tags: ['فوائد'] },
]) await api(`studyNotes.save(${j(note)})`, note.title);
const task = (title, more = {}) => api(`planner.save(${j({ title, description: '', status: 'open', startDate: null, dueDate: civil(0), priority: 0, sortOrder: 0, references: [], listId: 'tasks', subject: '', myDay: civil(0), ...more })})`, title);
await task('Read ten pages of Why Lyrics Last', { important: true, steps: [] });
await task('Review today’s cards');
await task('Prepare questions for the study group', { dueDate: civil(2), myDay: null });
await task('Summarise chapter 2 of Cost Accounting', { dueDate: civil(4), myDay: null });
const grammar = await api(`pathways.save(${j({ name: 'Foundations of Arabic grammar', kind: 'curriculum', description: 'A short course, one stage at a time.', outline: '# Words\n- The three kinds of word\n- Signs of the noun\n# Sentences\n- The nominal sentence\n- The verbal sentence\n# Practice\n- Parse ten short sentences\n- Test yourself without your notes' })})`, 'curriculum');
if (grammar?.id) { const detail = await api(`pathways.get(${j(grammar.id)})`); for (const item of detail.items.filter(i => i.kind === 'step').slice(0, 2)) await api(`pathways.setDone(${j(item.id)}, true)`); }
await api(`pathways.save(${j({ name: 'Why does poetry last?', kind: 'research', description: 'Sources and notes for a short essay.', outline: '' })})`, 'research');
await api(`lectures.addPaths(${j([files.video])})`, 'lecture');
await api("settings.set('onboarding.v1', { seen: false })");
console.log('poetry', j(await api('poetry.importBundled()', 'poetry'))?.slice(0, 200));
for (let i = 0; i < 100; i++) { const s = await api('poetry.status()'); if (i % 10 === 0) console.log(j(s)?.slice(0, 160)); if (['ready', 'error'].includes(s?.data?.phase)) break; await pause(3000); }
console.log('books', await api('getBooks ? window.electronAPI.getBooks().then(b => b.length) : 0', 'count'));
page.close();
console.log('ready on port', port);
