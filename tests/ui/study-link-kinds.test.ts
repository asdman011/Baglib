import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consumePendingPage, consumeStudyNote, consumeSunnahReference, navigateStudyReference, reportMissingLink, STUDY_LINK_MISSING } from '../../src/renderer/utils/study-navigation';
import { consumeQuranAyah } from '../../src/renderer/utils/quran-navigation';
import { consumePoetryReference } from '../../src/renderer/utils/poetry-navigation';
import { consumeLecture } from '../../src/renderer/utils/lecture-navigation';
import { studyLinkWords } from '../../src/renderer/utils/study-link-words';
import { openStudyNote } from '../../src/renderer/utils/study-navigation';

// KEY-842: one test for each kind of link: it opens the exact place it names, and says so when that is gone.
const LECTURE = '11111111-2222-4333-8444-555555555555', GONE = '99999999-2222-4333-8444-555555555555';
const books = [{ id: 'b1', title: 'Riyad' }, { id: LECTURE, title: 'Talk', workType: 'lecture', filePath: 'x.mp4', digitalFormat: 'mp4' }] as never[];
const sent: { type: string; detail: { remove?: () => unknown; tabId?: string } }[] = [];
const electronAPI = {
  getAllBooks: async () => books,
  quran: { readerCatalog: async () => ({ ok: true, data: { sources: [{ id: 'hafs', kind: 'script', profile: 'hafs' }] } }) },
  sunnah: { chapter: async () => ({ ok: true, data: { hadiths: [{ id: 'Bukhari:1:1' }] } }) },
  poetry: { detail: async (id: number) => ({ ok: true, data: id === 7 ? { id } : null }) },
  studyNotes: { list: async () => [{ id: 'n1' }] },
  knowledge: { getAll: async () => [{ id: 'k1', knowledgeType: 'note' }, { id: 'c1', knowledgeType: 'flashcard' }] },
};
Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent: (event: never) => { sent.push(event); return true; }, electronAPI } });
Object.defineProperty(globalThis, 'CustomEvent', { configurable: true, value: class { detail: unknown; constructor(public type: string, options?: { detail?: unknown }) { this.detail = options?.detail; } } });

let opened: { id: string } | null = null;
const go = (target: string, tabId?: string) => { opened = null; return navigateStudyReference(target, books, book => { opened = book; }, (id, anchor) => openStudyNote({ id, anchor }), tabId); };
const gone = (target: string) => assert.rejects(() => go(target), /^Error: missing-/u);

test('an ayah', async () => { await go('quran:hafs:60:7'); assert.deepEqual(consumeQuranAyah(), { script: 'hafs', surah: 60, ayah: 7 }); });
test('a range of ayat opens at its first', async () => { await go('quran:hafs:2:255-257'); assert.deepEqual(consumeQuranAyah(), { script: 'hafs', surah: 2, ayah: 255 }); });
test('a hadith', async () => {
  await go('sunnah:Bukhari:1:Bukhari:1:1'); assert.deepEqual(consumeSunnahReference(), { collection: 'Bukhari', chapter: 1, hadith: 'Bukhari:1:1' });
  await gone('sunnah:Bukhari:1:Bukhari:1:99');
});
test('lines of a poem', async () => { await go('poetry:ashaar:7:2:3'); assert.deepEqual(consumePoetryReference(), { poemId: 7, from: 2, to: 3 }); await gone('poetry:ashaar:8:0:0'); assert.equal(consumePoetryReference(), null); });
test('a book', async () => { await go('book:b1'); assert.equal(opened!.id, 'b1'); assert.equal(consumePendingPage('b1'), null); await gone('book:nowhere'); });
test('a page of a book', async () => { await go('book:b1#p=42'); assert.equal(opened!.id, 'b1'); assert.equal(consumePendingPage('b1'), 42); });
test('a moment of a lecture', async () => { await go(`media:${LECTURE}:95`); assert.deepEqual(consumeLecture(), { id: LECTURE, seconds: 95 }); await gone(`media:${GONE}:95`); assert.equal(consumeLecture(), null); });
test('a lecture in a tab of its own', async () => { await go(`book:${LECTURE}`, 't2'); assert.deepEqual(consumeLecture({ id: 't2', isFocused: true }), { id: LECTURE, seconds: null, tabId: 't2' }); });
test('a note, and a paragraph of it', async () => {
  await go('note:n1'); assert.equal(consumeStudyNote()!.id, 'n1'); await go('note:n1#^abc'); assert.deepEqual(consumeStudyNote(), { id: 'n1', anchor: 'abc' });
  await go('note:k1'); assert.equal(consumeStudyNote()!.id, 'k1'); await gone('note:n2'); await gone('note:c1'); assert.equal(consumeStudyNote(), null);
});

test('a target that is gone is told once, with the way to take the link away', () => {
  sent.length = 0; let removed = 0;
  assert.equal(reportMissingLink(new Error('missing-note'), () => { removed++; }), true);
  assert.equal(sent.length, 1); assert.equal(sent[0].type, STUDY_LINK_MISSING); sent[0].detail.remove!(); assert.equal(removed, 1);
  assert.equal(reportMissingLink(new Error('disk')), false); assert.equal(sent.length, 1);
});

test('a link to an ayah is shown by its surah, whatever words were kept with it', () => {
  const plain = (target: string, label: string, lang: string) => studyLinkWords(target, label, lang).replace(/[\u2066-\u2069]/gu, '');
  assert.equal(plain('quran:hafs:60:7', '60:7 · KFGQPC Hafs script · عَسَى ٱللَّهُ', 'en'), 'Al-Mumtahanah 7 · عَسَى ٱللَّهُ');
  assert.equal(plain('quran:hafs:60:7', '60:7 · رسم حفص لمجمع الملك فهد — كلمة كلمة · عَسَى ٱللَّهُ', 'ar'), 'الممتحنة 7 · عَسَى ٱللَّهُ');
  assert.equal(plain('quran:hafs:60:7', studyLinkWords('quran:hafs:60:7', '60:7 · عَسَى', 'en'), 'ar'), 'الممتحنة 7 · عَسَى');
  assert.equal(plain('quran:hafs:2:255-257', '2:255-257', 'en'), 'Al-Baqarah 255–257');
  assert.equal(plain('quran:hafs:2:255', 'quran:hafs:2:255', 'en'), 'Al-Baqarah 255');
  // The reader's own words, and links to other things, stay.
  assert.equal(studyLinkWords('quran:hafs:2:255', 'The Throne verse · mine', 'en'), 'The Throne verse · mine');
  assert.equal(studyLinkWords('book:b1', '60:7 · x · y', 'en'), '60:7 · x · y');
});
