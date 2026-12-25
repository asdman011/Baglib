import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citation, eachLine, editorLinkTarget, noteSource, plainLinks, readableNote, shortTitle, showLinks, withSource, writeLinks, type EditorDelta } from '../../src/shared/note-source';
import { noteHtmlDocument, withPassageHtml } from '../../src/shared/note-export-html';
import { lineSide } from '../../src/shared/line-side';
import { addNoteFolder, inPlace, NO_NOTE_FOLDERS, notesFiling, placeFolder, readNoteFolders, removeNoteFolder } from '../../src/shared/notes-filing';
import { childFolders, rootFolders } from '../../src/shared/notes-tree';

const BOOK = 'book:49733110-1bd9-4ede-9a55-f2530b7c640a@1099800c-bc72-4f45-b151-c93a9b757ca9#p=31';

test('KEY-819: a source is cited by its name, in both languages', () => {
  assert.equal(citation('quran:hafs:1:4', '1:4', 'en'), 'Al-Fatihah 1:4');
  assert.equal(citation('quran:hafs:1:4', '1:4', 'ar'), 'الفاتحة: ٤');
  assert.equal(citation('quran:hafs:2:255-257', '2:255', 'en'), 'Al-Baqarah 2:255–257');
  assert.equal(citation('poetry:ashaar:166996:2:2', 'وذات سوالف سلبت فؤادي', 'en', { author: 'المتنبي' }), 'المتنبي');
  assert.equal(citation('poetry:ashaar:166996:2:2', 'وذات سوالف سلبت فؤادي', 'en'), 'وذات سوالف سلبت فؤادي', 'a poem that is not installed keeps its label');
  assert.equal(citation('sunnah:Bukhari:1:Bukhari:1:1', 'x', 'ar', { collection: 'صحيح البخاري', number: '1' }), 'صحيح البخاري: ١');
  const book = { author: 'al-Faruqi', title: 'Al Tawhid: Its Implications for Thought and Life (Issues in Islamic Thought)' };
  assert.equal(citation(BOOK, 'long', 'en', book), 'al-Faruqi, Al Tawhid, p. 31');
  assert.equal(citation(BOOK, 'long', 'ar', book), 'al-Faruqi، Al Tawhid، ص ٣١');
  assert.equal(shortTitle('Q: A'), 'Q: A', 'a title that would be left with almost nothing stays whole');
});

test('KEY-819: a note is its source and the reader\'s own words, and goes back together unchanged', () => {
  const ayah = 'مَٰلِكِ يَوۡمِ ٱلدِّينِ';
  for (const content of [`[[quran:hafs:1:4|1:4]]\n\nMy words.\n\nMore.`, `[[quran:hafs:1:4|1:4]]\n\n${ayah}\n\nMy words.`, '[[quran:hafs:1:4|1:4]]']) {
    const source = noteSource(content, ayah)!;
    assert.equal(source.target, 'quran:hafs:1:4');
    assert.equal(withSource(source, source.body), content);
  }
  assert.equal(noteSource(`[[quran:hafs:1:4|1:4]]\n\n${ayah}\n\nMy words.`, ayah)!.body, 'My words.');
  assert.equal(noteSource('[[quran:hafs:1:4|1:4]]\n\nيَوۡمِ ٱلدِّينِ\n\nMine', ayah)!.passage, 'يَوۡمِ ٱلدِّينِ', 'the words that were chosen');
  assert.equal(noteSource(`[[quran:hafs:1:4|1:4]]\n\nكلامي أنا`, ayah)!.body, 'كلامي أنا', 'the reader\'s own Arabic is not taken for the ayah');
  for (const other of ['See [[quran:hafs:1:4|1:4]] here', '[[note:abc|Another note]]\n\nWords', '![[media:0e4f2f0c-7d7e-4d4a-9a55-111111111111:75|x]]', 'Plain words', '[[quran:hafs:200:1|x]]']) assert.equal(noteSource(other, ayah), null, other);
});

test('KEY-819: in the editor a link is its citation, and is saved exactly as it was written', () => {
  const cite = (target: string, label: string) => citation(target, label, 'en');
  const line = (text: string): EditorDelta[] => [{ insert: text }];
  const back = (delta: EditorDelta[]) => writeLinks(delta).map(part => part.insert).join('');
  const alone = showLinks(line('[[quran:hafs:1:4|1:4]]'), cite);
  assert.equal(alone[0].insert, '— Al-Fatihah 1:4');
  assert.equal(editorLinkTarget(String(alone[0].attributes!.link)), 'quran:hafs:1:4');
  const inside = 'See [[quran:hafs:1:4|1:4]] and [[note:abc|Another]] and [[supports::quran:hafs:2:153|x]].';
  assert.equal(showLinks(line(inside), cite).map(part => part.insert).join(''), 'See Al-Fatihah 1:4 and Another and Al-Baqarah 2:153.');
  for (const text of ['[[quran:hafs:1:4|1:4]]', inside, `[[${BOOK}|A title (31)]]`, 'No links [[at all]]', '![[voice:0e4f2f0c-7d7e-4d4a-9a55-111111111111|Voice]]']) assert.equal(back(showLinks(line(text), cite)), text);
  // Words the reader changes become the label; a link taken away is gone.
  assert.equal(back([{ ...alone[0], insert: '— My favourite ayah' }]), '[[quran:hafs:1:4|My favourite ayah]]');
  assert.equal(back([{ ...alone[0], insert: '— ' }]), '');
  // Formatted in part, it is one link still.
  assert.equal(back([{ insert: '— Al-Fatihah', attributes: { ...alone[0].attributes, bold: true } }, { insert: ' 1:4', attributes: alone[0].attributes }]), '[[quran:hafs:1:4|1:4]]');
  // A canvas kept in one language is told again in the other.
  assert.equal(showLinks(alone, (target, label) => citation(target, label, 'ar'))[0].insert, '— الفاتحة: ٤');
  // Code is an example, and other links are left alone.
  assert.deepEqual(showLinks([{ insert: '[[quran:hafs:1:4|1:4]]', attributes: { code: true } }], cite), [{ insert: '[[quran:hafs:1:4|1:4]]', attributes: { code: true } }]);
  assert.equal(plainLinks(alone)[0].attributes!.link, undefined);
  const page = { flavour: 'affine:page', children: [{ flavour: 'affine:code', props: { text: { delta: line('[[quran:hafs:1:4|1:4]]') } } }, { flavour: 'affine:table', props: { cells: { a: { text: { delta: line('[[quran:hafs:1:4|1:4]]') } } } } }] };
  eachLine(page, delta => showLinks(delta, cite), value => value.flavour === 'affine:code');
  assert.match(JSON.stringify(page.children[0]), /\[\[quran/u);
  assert.match(JSON.stringify(page.children[1]), /Al-Fatihah/u);
});

test('KEY-819: a note copied elsewhere has its sources in words', () => {
  assert.equal(readableNote('[[quran:hafs:1:4|1:4]]\n\nSee [[quran:hafs:1:5|1:5]].', (target, label) => citation(target, label, 'en')), '— Al-Fatihah 1:4\n\nSee Al-Fatihah 1:5.');
});

test('KEY-819: most of a line\'s words decide its side, not its first letter', () => {
  assert.equal(lineSide('FSRS تؤخر البطاقة التي أحفظها جيدًا.'), 'rtl');
  assert.equal(lineSide('تجويد lessons are on Sunday and Tuesday.'), 'ltr');
  assert.equal(lineSide('Tajweed: المد في «مالك» مد طبيعي.'), 'rtl');
  assert.equal(lineSide('كلمة word'), 'rtl');
  assert.equal(lineSide('word كلمة'), 'ltr');
  assert.equal(lineSide('انظر https://example.com/a/b/c'), 'rtl');
  assert.equal(lineSide('12:30 — 5'), 'auto');
  assert.equal(lineSide(''), 'auto');
});

test('KEY-819: folders keep the places the reader gives them', () => {
  assert.deepEqual(inPlace(['a', 'b', 'c'], undefined), ['a', 'b', 'c']);
  assert.deepEqual(inPlace(['a', 'b', 'c', 'd'], ['d', 'a']), ['d', 'a', 'b', 'c'], 'a folder that was never placed comes after the one before it');
  assert.deepEqual(inPlace(['a', 'b'], ['gone', 'b', 'a']), ['b', 'a']);
  let state = addNoteFolder(addNoteFolder(NO_NOTE_FOLDERS, 'one', 'One', null), 'two', 'Two', null);
  state = placeFolder(state, 'my', ['my/one', 'my/two'], 'my/two', 'my/one');
  state = placeFolder(state, '', ['my', 'quran', 'poetry'], 'my', null);
  assert.equal(placeFolder(state, '', ['quran'], 'my', null), state, 'a folder that is not there is not moved');
  state = readNoteFolders(JSON.parse(JSON.stringify(state)));
  const filing = notesFiling([], state, null), counts = new Map([['my', 0], ['my/one', 0], ['my/two', 0], ['quran/2', 1], ['quran/1', 1]]);
  assert.deepEqual(childFolders(counts, 'my', filing), ['my/two', 'my/one']);
  assert.deepEqual(childFolders(counts, 'quran', filing), ['quran/1', 'quran/2'], 'the others keep their own order');
  const roots = rootFolders(filing);
  assert.ok(roots.indexOf('my') > roots.indexOf('poetry'));
  assert.equal(roots.length, 8, 'no section is lost');
  assert.deepEqual(removeNoteFolder(state, 'one').order?.my, ['my/two', 'my/one']);
  assert.deepEqual(readNoteFolders({ folders: [], notes: {}, order: { my: 'x', '': [1, 'quran'] } }).order, { '': ['quran'] });
});

test('KEY-819: a web page or a PDF of a note begins with its passage and where it is from', () => {
  const page = noteHtmlDocument('One word', withPassageHtml('<html><body class="x"><p>Mine</p></body></html>', 'مَٰلِكِ <b>', 'Al-Fatihah 1:4'), 'en');
  assert.match(page, /<h1>One word<\/h1>\s*<section class="note-source"><p class="note-passage" dir="rtl">مَٰلِكِ &lt;b&gt;<\/p><p class="note-from">— Al-Fatihah 1:4<\/p><\/section><p>Mine<\/p>/u);
});
