import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aroundWords, findWords, markWords, passageTarget, sameWords, sentenceAround, wholePassage, wordsAddress, wordsBetween, wordsOfTarget } from '../../src/shared/passage-words';
import { noteMedia } from '../../src/shared/note-media';
import { citation, commentSource, noteSource, ownHeading, pageCitation, quotation, quotedPassage, titleIsDerived } from '../../src/shared/note-source';
import { markerCounts, notesForTarget } from '../../src/shared/note-targets';
import { validCommentaryReference } from '../../src/shared/personal-commentary';
import { parsePoetryTarget, parseQuranTarget, parseSunnahTarget, validStudyTarget } from '../../src/shared/study-notes';

const AYAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
const HADITH = 'سَمِعْتُ رَسُولَ اللَّهِ يَقُولُ إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ';

test('KEY-838: words stand at the end of an address, and the passage is found without them', () => {
  for (const [target, words] of [['quran:hafs:1:4#w2', { from: 2, to: 2 }], ['quran:hafs:1:4#w2-3', { from: 2, to: 3 }], ['quran:hafs:1:2-3#w4-1', { from: 4, to: 1 }], ['poetry:ashaar:5:1:1#w3-5', { from: 3, to: 5 }]] as const) {
    assert.deepEqual(wordsOfTarget(target), words);
    assert.equal(passageTarget(target) + wordsAddress(words), target);
    assert.ok(validStudyTarget(target), target);
  }
  assert.deepEqual(wordsOfTarget('hadith:12#t3-5'), { from: 3, to: 5, translated: true });
  assert.equal(wordsOfTarget('quran:hafs:1:4'), null);
  assert.equal(wordsAddress(null), '');
  assert.equal(parseQuranTarget('quran:hafs:1:4#w2-3')?.lastWord, 3);
  assert.equal(parsePoetryTarget('poetry:ashaar:5:1:1#w3-5')?.lastWord, 5);
  assert.deepEqual(parseSunnahTarget('sunnah:Bukhari:1:12#w3-5')?.words, { from: 3, to: 5 });
});

test('KEY-838: a passage is parted at its words, and words are found whatever their vowels', () => {
  assert.deepEqual(markWords('one two three four', { from: 2, to: 3 }), { before: 'one ', marked: 'two three', after: ' four' });
  assert.equal(markWords('one two', { from: 1, to: 2 }).marked, '', 'all of the words are the passage itself');
  assert.equal(markWords('one two', { from: 7, to: 8 }).marked, '');
  assert.deepEqual(findWords(HADITH, 'رسول الله'), { from: 2, to: 3 });
  assert.equal(findWords(HADITH, 'ليس هنا'), null);
  assert.ok(sameWords(AYAH, 'بسم الله الرحمن الرحيم'));
  assert.deepEqual(wordsBetween('one two three', 5, 9), { from: 2, to: 3 });
  assert.equal(wordsBetween('one', 3, 3), null);
});

test('KEY-838: a long passage is cut away from the words it is about, which stay whole', () => {
  const long = markWords(Array.from({ length: 80 }, (_, at) => `word${at + 1}`).join(' '), { from: 40, to: 42 }), short = aroundWords(long, 90);
  assert.equal(short.marked, 'word40 word41 word42');
  assert.match(short.before, /^… word/u); assert.match(short.after, / …$/u);
  assert.ok(wholePassage(short).length < 110);
  assert.deepEqual(aroundWords(markWords('one two three', { from: 2, to: 2 }), 90), { before: 'one ', marked: 'two', after: ' three' });
});

test('KEY-838: the sentence around chosen words of a book ends where the sentence does', () => {
  assert.deepEqual(sentenceAround('An earlier one. This is ', ' said here. And more.'), { before: 'This is ', after: ' said here.' });
  assert.deepEqual(sentenceAround('مضى هذا. قال ', ' في كتابه؟ ثم مضى.'), { before: 'قال ', after: ' في كتابه؟' });
  const cut = sentenceAround('word '.repeat(100), ' word'.repeat(100));
  assert.ok(cut.before.startsWith('… ') && cut.after.endsWith(' …') && cut.before.length < 170 && cut.after.length < 170);
});

test('KEY-838: a quotation under its source is the source’s words, and the title is not made of it', () => {
  const lead = `[[quran:hafs:1:4#w2-3|الفاتحة ٤]]\n\n${quotation('يوم الدين')}`, content = `${lead}\n\nmy own thought\nmore`;
  const source = noteSource(content)!;
  assert.equal(source.passage, 'يوم الدين'); assert.equal(source.body, 'my own thought\nmore'); assert.equal(source.lead, lead);
  assert.equal(ownHeading(content), 'my own thought');
  assert.ok(titleIsDerived('my own thought', content)); assert.ok(!titleIsDerived('A title I gave', content));
  assert.equal(quotation('two\nlines'), '> two\n> lines'); assert.equal(quotation(''), '');
  // A quotation the reader wrote under a whole passage stays the reader's.
  assert.equal(noteSource('[[quran:hafs:1:4|x]]\n\n> someone else said')?.passage, '');
  // An older note kept the words as a plain paragraph.
  assert.equal(noteSource('[[quran:hafs:1:1|x]]\n\nبسم الله\n\nmine', AYAH)?.body, 'mine');
});

test('KEY-838: the words are marked in their passage; what is known of the source decides', () => {
  const facts = { passage: HADITH, words: { from: 2, to: 3 } };
  assert.equal(quotedPassage({ target: 'hadith:1#w2-3', passage: '' }, facts).marked, 'رَسُولَ اللَّهِ');
  assert.equal(quotedPassage({ target: 'hadith:1#w9', passage: 'الأعمال بالنيات' }, { passage: HADITH, words: { from: 1, to: 1 } }).marked, 'الأَعْمَالُ بِالنِّيَّاتِ', 'the kept words win over a number that moved');
  assert.deepEqual(quotedPassage({ target: 'book:b#p=5', passage: 'said', around: { before: 'he ', after: ' so.' } }), { before: 'he ', marked: 'said', after: ' so.' });
  assert.deepEqual(quotedPassage({ target: 'book:b#p=5', passage: 'said' }), { before: 'said', marked: '', after: '' });
});

test('KEY-838: a comment on a page says the page and the book, and nothing else', () => {
  const facts = { title: 'Al Tawhid: Its Implications for Thought and Life', author: 'Ismail al-Faruqi' };
  const comment = (location: object) => commentSource({ content: 'mine', workId: 'b1', sourceRef: JSON.stringify(location) })!;
  assert.equal(comment({ page: 5 }).pageOnly, true);
  assert.equal(pageCitation('book:b1#p=5', 'en', facts), 'Page 5 · Al Tawhid');
  assert.equal(pageCitation('book:b1#p=5', 'ar', facts), 'صفحة ٥ · Al Tawhid');
  const words = comment({ page: 5, text: 'said', before: 'he ', after: ' so.', color: 'yellow' });
  assert.ok(!words.pageOnly); assert.deepEqual(words.around, { before: 'he ', after: ' so.' }); assert.equal(words.color, 'yellow');
  assert.equal(citation('book:b1#p=5', 'book:b1#p=5', 'en', facts), 'Ismail al-Faruqi, Al Tawhid, p. 5');
});

test('KEY-838: comments on words count for their ayah, hadith and verse', () => {
  const notes = [
    { id: 'a', content: '', sourceRef: 'commentary:quran:1:4#w2-3:reflection' },
    { id: 'b', content: '[[quran:hafs:1:4|x]]' },
    { id: 'c', content: '', sourceRef: 'poetry:ashaar:5:2:2#w1-2' },
    { id: 'd', content: '', sourceRef: 'commentary:hadith:12#w3-5:reflection' },
  ];
  assert.equal(markerCounts(notes).get('quran:1:4'), 2);
  assert.deepEqual(notesForTarget(notes, 'quran:hafs:1:4').map(note => note.id), ['a', 'b']);
  assert.deepEqual(notesForTarget(notes, 'poetry:ashaar:5:1:3').map(note => note.id), ['c']);
  for (const reference of ['quran:1:4', 'quran:1:4#w2', 'quran:1:2-3#w2-4', 'hadith:12', 'hadith:12#w3-5', 'hadith:12#t3-5']) assert.ok(validCommentaryReference(reference), reference);
  for (const reference of ['quran:1:4#w0', 'hadith:12#x3', 'quran:1:4#w2-3#w4']) assert.ok(!validCommentaryReference(reference), reference);
});

test('KEY-838: recordings and pictures of a note are counted apart from its words', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(noteMedia(`before ![[voice:${id}|Voice recording]]\nafter`), { words: 'before \nafter', recordings: 1, pictures: 0 });
  assert.equal(noteMedia('only words').recordings, 0);
});
