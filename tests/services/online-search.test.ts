import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OnlineSearch } from '../../src/main/services/add-material/online-search';
import { createTestDatabase } from '../helpers/test-db';

const BOOKS = [{ id: 7, title: 'المستصفى', author: 'الغزالي', pages: 100 }, { id: 8, title: 'الورقات', author: 'الجويني', pages: 0 }];
function fixture(answers: Record<string, () => Response>) {
  const db = createTestDatabase(), asked: { url: string; body?: string; headers?: Record<string, string> }[] = [], saved: unknown[][] = [];
  const note = (name: string, result: unknown = { workId: 'w', title: name, fresh: true }) => async (...args: unknown[]) => { saved.push([name, ...args]); return result; };
  const search = new OnlineSearch({
    ask: async (url, init) => { asked.push({ url, body: init?.body, headers: init?.headers }); const key = Object.keys(answers).find(part => url.includes(part)); if (!key) throw new Error('offline'); return answers[key](); },
    db: () => db, folder: () => 'C:/own', surah: number => number === 2 ? 'البقرة' : String(number),
    web: () => ({ saveText: note('text'), saveFile: note('file'), look: note('look', { pdfUrl: null }) }) as never,
    shamela: { books: () => BOOKS as never, download: async id => { saved.push(['shamela', id]); return { success: true, filePath: 'C:/own/7.epub' } as never; } },
    bring: note('bring') as never,
  });
  return { db, asked, saved, search };
}
const tool = (value: unknown, streamed = false) => () => { const body = JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(value) }] } }); return new Response(streamed ? `event: message\ndata: ${body}\n\n` : body); };

test('KEY-852: Shamela is searched by title here and by its text there; its silence hides nothing found here', async () => {
  const { search, saved } = fixture({ 'mcp.shamela.ws': tool({ layers: [{ results: [{ book_id: 8, preview: '<b>النية</b> شرط' }, { book_id: 999 }] }] }) });
  const hits = await search.ask('shamela', 'المستصفي');
  assert.deepEqual(hits.map(hit => [hit.id, hit.act, hit.excerpt]), [['shamela:7', 'add', undefined], ['shamela:8', 'open', 'النية شرط']]);
  await search.add('shamela:7'); assert.deepEqual(saved.map(call => call[0]), ['shamela', 'bring']);
  const alone = fixture({}).search; assert.equal((await alone.ask('shamela', 'المستصفى')).length, 1); await assert.rejects(alone.ask('shamela', 'شيء آخر'), /place-silent/u);
});

test('KEY-852: only what was shown can be added, and what is here already is not added again', async () => {
  const { search, db, saved } = fixture({ 'en.wikisource.org': () => Response.json({ query: { search: [{ title: 'Emma/Chapter 1', snippet: 'A <span>handsome</span> &amp; clever' }] } }) });
  await assert.rejects(search.add('wikisource:en:Emma/Chapter 1'), /invalid-request/u);
  const [hit] = await search.ask('wikisource', 'emma'); assert.equal(hit.title, 'Emma, Chapter 1'); assert.equal(hit.excerpt, 'A handsome & clever'); assert.equal(hit.known, null);
  await search.add(hit.id); assert.equal(saved.length, 1);
  db.prepare("INSERT INTO work(id,title,metadata_json) VALUES ('here','Emma',?)").run(JSON.stringify({ sourceUrl: hit.page }));
  assert.equal((await search.ask('wikisource', 'emma'))[0].known, 'here'); assert.deepEqual(await search.add(hit.id), { workId: 'here', title: 'Emma, Chapter 1', fresh: false }); assert.equal(saved.length, 1);
});

test('KEY-852: a hadith is kept with its grade, its source and its explanation, and markup in it stays text', async () => {
  const { search, saved } = fixture({
    'hadeethenc.com/mcp': tool([{ id: '3', title: 'إنما الأعمال بالنيات' }], true),
    'api/v1/hadeeths/one': () => Response.json({ hadeeth: 'إنما الأعمال <script>x</script>', grade: 'صحيح', attribution: 'متفق عليه', explanation: 'شرح', hints: ['فائدة'], words_meanings: [{ word: 'النية', meaning: 'القصد' }] }),
  });
  const [hit] = await search.ask('hadeethenc', 'النية'); assert.equal(hit.act, 'save'); await search.add(hit.id);
  const page = String(saved[0][2]); for (const part of ['صحيح، متفق عليه', 'شرح', 'فائدة', 'النية', 'HadeethEnc.com', 'dir="rtl"']) assert.ok(page.includes(part), part); assert.ok(!page.includes('<script>'));
});

test('KEY-852: a tafsir is kept whole, and half of one is not kept', async () => {
  let part = 0, broken = false;
  const { search, saved } = fixture({ 'mcp.tafsir.net': () => tool(part === 0 ? { surah: 2, ayah: 255, tafsir_excerpt_clean: 'الكرسي', source_attribution: 'تفسير السعدي' } : { tafsirs: [part === 1 ? { text: 'أول', has_more: true } : broken ? {} : { text: 'آخر', has_more: false }] })() });
  const hits = await search.ask('tafsir', 'الكرسي'); assert.equal(hits.length, 3); assert.equal(hits[0].title, 'سورة البقرة، الآية ٢٥٥');
  const next = search as unknown as { parts: { ask: (...args: unknown[]) => unknown } }, ask = next.parts.ask; next.parts.ask = (...args) => { part++; return ask(...args); };
  await search.add(hits[0].id); assert.match(String(saved[0][2]), /أول<\/p><p>آخر/u);
  part = 0; broken = true; await assert.rejects(search.add(hits[1].id), /web-unreachable/u); assert.equal(saved.length, 1);
});

test('KEY-852: words cannot become a query of their own, and an answer that is no answer counts as silence', async () => {
  const { search, asked } = fixture({ 'archive.org/advancedsearch': () => Response.json({ response: { docs: [{ identifier: 'x', title: ['A', 'B'], creator: 'C' }, { title: 'no id' }] } }), 'gutendex.com': () => new Response('<html>'), 'doaj.org': () => new Response('', { status: 500 }) });
  const [hit] = await search.ask('archive', 'fiqh) OR mediatype:(movies'); assert.equal(hit.title, 'A، B');
  assert.ok(new URL(asked[0].url).searchParams.get('q')!.startsWith('(title:(fiqh OR mediatype movies)'));
  await assert.rejects(search.ask('gutenberg', 'emma'), /place-silent/u); await assert.rejects(search.ask('journals', 'emma'), /place-silent/u);
  assert.deepEqual(await search.ask('gutenberg', 'الفقه'), []); assert.deepEqual(await search.ask('tafsir', 'light'), []); assert.deepEqual(await search.ask('archive', '؟!'), []);
});
