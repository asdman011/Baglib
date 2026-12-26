import test from 'node:test';
import assert from 'node:assert/strict';
import { fromEditorMarkdown, keptByEditor, toEditorMarkdown } from '../../src/shared/note-editor-markdown';
import { showMarks, writeMarks, HIGHLIGHT } from '../../src/shared/note-marks';
import { hasDrawing, markdownHolds, snapshotHasDrawing, type NoteBlock } from '../../src/shared/note-rich';
import { mergeParts } from '../../src/shared/note-merge';
import { showLinks, writeLinks } from '../../src/shared/note-source';
import { studyNoteExcerpt } from '../../src/shared/study-notes';
import { commentSource } from '../../src/shared/note-source';
import { payloadNoteText } from '../../src/shared/manuscript-transfer';

const id = '066e65ed-31ee-465a-8ab9-4de4efaffcce', voice = `![[voice:${id}|تسجيل]]`, picture = '![](baglib-image:abc_123=)';
const lines = (markdown: string) => toEditorMarkdown(markdown).split('\n').filter(Boolean);

test('KEY-836: a recording or a picture in a sentence, a list or a quote gets a line of its own', () => {
  assert.deepEqual(lines(`قبل ${voice} بعد`), ['قبل', voice, 'بعد']);
  assert.deepEqual(lines(`- one\n- ${voice}\n- two`), ['- one', voice, '- two']);
  assert.deepEqual(lines(`> ${voice}`), [voice]);
  assert.deepEqual(lines(`> a ${picture} b`), ['> a', picture, '> b']);
  assert.deepEqual(lines(`1. [ ] a ${picture}`), ['1. [ ] a', picture]);
  assert.deepEqual(lines(`| ${picture} | b |`), [`| ${picture} | b |`], 'a table keeps its cells');
  assert.deepEqual(lines('```\n' + `a ${voice}` + '\n```'), ['```', `a ${voice}`, '```'], 'code stays as it is');
  assert.deepEqual(lines(`a \`${voice}\` b`), [`a \`${voice}\` b`]);
  const shot = `![[media:${id}:83:${id}|محاضرة]]`;
  assert.deepEqual(lines(`قبل ${shot}`), ['قبل', shot]);
  assert.ok(keptByEditor(`- one\n- ${voice}\n\nقبل ${picture} بعد`, `- one\n\n${voice}\n\nقبل\n\n${picture}\n\nبعد`), 'the note is the same note');
  assert.ok(!keptByEditor(`قبل ${voice} بعد`, 'قبل بعد'), 'a lost recording is noticed');
});

test('KEY-836: the line under a quoted course passage belongs to the quote', () => {
  const note = '> العصبية رابطة\n— [العمران](https://www.coursera.org/learn/a)\n\nكلامي';
  assert.equal(toEditorMarkdown(note), '> العصبية رابطة\n> — [العمران](https://www.coursera.org/learn/a)\n\nكلامي');
  assert.ok(keptByEditor(note, '> العصبية رابطة\n> — [العمران](https://www.coursera.org/learn/a)\n\nكلامي'));
  assert.equal(toEditorMarkdown('> a\n- b'), '> a\n- b');
  assert.equal(toEditorMarkdown('> a\n\nb'), '> a\n\nb');
  assert.ok(keptByEditor('> a\n>\n> b', '> a\n> b'), 'an empty quoted line says nothing');
});

test('KEY-836: underline and highlight are formats in the editor and signs in the note', () => {
  const shown = showMarks([{ insert: 'a <u>b ' }, { insert: 'c', attributes: { bold: true } }, { insert: '</u> ==d== e' }]);
  assert.deepEqual(shown, [{ insert: 'a ' }, { insert: 'b ', attributes: { underline: true } }, { insert: 'c', attributes: { bold: true, underline: true } }, { insert: ' ' }, { insert: 'd', attributes: { background: HIGHLIGHT } }, { insert: ' e' }]);
  assert.equal(writeMarks(shown).map(part => part.insert).join(''), 'a <u>b c</u> ==d== e');
  for (const text of ['a == b == c', 'x === y === z', '<u></u>', 'a <u>b']) assert.deepEqual(showMarks([{ insert: text }]), [{ insert: text }]);
  assert.deepEqual(showMarks([{ insert: '==a==', attributes: { code: true } }]), [{ insert: '==a==', attributes: { code: true } }]);
  assert.deepEqual(writeMarks([{ insert: ' a ', attributes: { background: HIGHLIGHT } }]), [{ insert: ' a ', attributes: {} }], 'Markdown has no highlight with spaces at its ends');
  assert.equal(fromEditorMarkdown('a \\<u>b\\</u>'), 'a <u>b</u>');
});

test('KEY-836: a source put in whole shows its words, a paragraph name a small sign, and both go back as they were', () => {
  const cite = () => 'الفاتحة: ٧', passage = () => 'صراط الذين';
  const embed = '![[quran:hafs:1:7|الفاتحة ٧]]', shown = showLinks([{ insert: embed }], cite, passage);
  assert.equal(shown[0].insert, 'صراط الذين\n— الفاتحة: ٧');
  assert.deepEqual(writeLinks(shown), [{ insert: embed }]);
  assert.deepEqual(writeLinks([{ ...shown[0], insert: 'صراط' }]), [{ insert: embed }], 'its words are the source\'s own');
  assert.equal(showLinks([{ insert: `نص ${embed}` }], cite, passage)[1].insert, 'الفاتحة: ٧');
  const named = showLinks([{ insert: 'كلام ^abc123' }], cite);
  assert.equal(named.map(part => part.insert).join(''), 'كلام ¶');
  assert.equal(writeLinks(named).map(part => part.insert).join(''), 'كلام ^abc123');
  assert.deepEqual(showLinks([{ insert: 'x ^2' }], cite), [{ insert: 'x ^2' }]);
  const bold = showLinks([{ insert: '[[quran:hafs:1:7|الفاتحة ٧]]', attributes: { bold: true } }], cite);
  assert.deepEqual(writeLinks(bold), [{ insert: '[[quran:hafs:1:7|الفاتحة ٧]]', attributes: { bold: true } }], 'a bold link stays bold');
});

const text = (insert: string, attributes?: Record<string, unknown>) => ({ '$blocksuite:internal:text$': true, delta: [{ insert, ...(attributes ? { attributes } : {}) }] });
const doc = (...children: NoteBlock[]): NoteBlock => ({ flavour: 'affine:page', props: {}, children: [{ flavour: 'affine:surface', props: { elements: {} }, children: [] }, { flavour: 'affine:note', props: { displayMode: 'both' }, children }] });

test('KEY-836: what Markdown cannot hold is noticed', () => {
  assert.ok(markdownHolds(doc({ flavour: 'affine:paragraph', props: { type: 'h2', collapsed: false, text: text('a', { bold: true, underline: true, link: 'https://x' }) } }, { flavour: 'affine:list', props: { type: 'todo', checked: true, text: text('a') }, children: [{ flavour: 'affine:list', props: { type: 'bulleted', text: text('b') } }] }, { flavour: 'baglib:voice-note', props: { voiceId: id } })));
  for (const block of [
    { flavour: 'baglib:ayah', props: {} }, { flavour: 'baglib:contents', props: {} }, { flavour: 'affine:bookmark', props: {} }, { flavour: 'affine:database', props: {} },
    { flavour: 'affine:paragraph', props: { type: 'text', text: text('a', { color: 'red' }) } }, { flavour: 'affine:paragraph', props: { type: 'text', text: text(' ', { footnote: { label: 'x' } }) } },
    { flavour: 'affine:paragraph', props: { type: 'text', textAlign: 'center', text: text('a') } }, { flavour: 'affine:paragraph', props: { type: 'text', text: text('a') }, children: [{ flavour: 'affine:paragraph', props: { text: text('b') } }] },
  ] satisfies NoteBlock[]) assert.ok(!markdownHolds(doc(block)), JSON.stringify(block));
  assert.ok(!hasDrawing(doc({ flavour: 'baglib:ayah', props: {} })), 'a card is no drawing');
  const drawn = doc(); drawn.children![0].props = { elements: { a: { type: 'shape' } } };
  assert.ok(hasDrawing(drawn) && !markdownHolds(drawn));
  assert.ok(snapshotHasDrawing('{}') && snapshotHasDrawing('x') && !snapshotHasDrawing(JSON.stringify({ blocks: doc() })));
});

test('KEY-836: a text changed in another place keeps every part that still says the same', () => {
  const kept = [{ block: 'P1', lines: ['a'] }, { block: 'CARD', lines: ['> x', '> y'] }, { block: 'SPACE', lines: [], silent: true }, { block: 'LIST', lines: ['## Contents', 'one', 'two'] }, { block: 'GONE', lines: ['z'] }];
  const fresh = [{ block: 'p1', lines: ['a changed'] }, { block: 'q', lines: ['> x', '> y'] }, { block: 'new', lines: ['new'] }, { block: 'h', lines: ['## Contents'] }, { block: 'l1', lines: ['one'] }, { block: 'l2', lines: ['two'] }];
  assert.deepEqual(mergeParts(kept, fresh), ['p1', 'CARD', 'SPACE', 'new', 'LIST']);
  assert.deepEqual(mergeParts([], [{ block: 'a', lines: ['a'] }]), ['a']);
  assert.deepEqual(mergeParts([{ block: 'A', lines: ['a', 'b'] }], [{ block: 'a', lines: ['a', 'b', 'c'] }]), ['a'], 'half a part is not the part');
});

test('KEY-836: the list of notes shows words, never signs', () => {
  assert.equal(studyNoteExcerpt('==معلّم== ~~مشطوب~~ <u>تحته خط</u> [الفاتحة: ٢](quran:hafs:1:2)\n\n##\n\n- [x] تم\n-'), 'معلّم مشطوب تحته خط الفاتحة: ٢ تم');
  assert.equal(studyNoteExcerpt('a == b'), 'a == b');
  // The signs of a table, of a line across and of code are not words (KEY-836).
  assert.equal(studyNoteExcerpt('قبل\n\n| أ | ب |\n| :--- | ---: |\n| [[quran:hafs:1:2|الفاتحة: ٢]] | x \\| y |\n|  |  |\n\n---\n\n```js\nlet a = 1;\n```\nبعد'), 'قبل أ · ب الفاتحة: ٢ · x | y let a = 1; بعد');
  assert.equal(studyNoteExcerpt('$a^2$ و $$\n$$\nE\n$$\nfrom $5 to $6'), 'a^2 و $$ E from $5 to $6');
  assert.equal(studyNoteExcerpt('| x | y |\n| - | :-: |\n| 1 | -2 |'), 'x · y 1 · -2'); // as the block editor writes it back
  assert.equal(studyNoteExcerpt('a | b\n--'), 'a | b --');
});

test('a comment says which ayah, or which words of a book, it is on (KEY-836)', () => {
  const about = (sourceRef?: string, workId?: string) => { const found = commentSource({ content: 'كلامي', sourceRef, workId }); return found && [found.target, found.passage, found.body]; };
  assert.deepEqual(about('commentary:quran:1:4:reflection'), ['quran:hafs:1:4', '', 'كلامي']);
  assert.deepEqual(about('commentary:quran:warsh:1:4:question'), ['quran:warsh:1:4', '', 'كلامي']);
  assert.deepEqual(about(JSON.stringify({ page: 5, text: 'words\n of a  page' }), 'b1'), ['book:b1#p=5', 'words of a page', 'كلامي']);
  assert.deepEqual(about(JSON.stringify({ page: 5, shape: 'pin' }), 'b1'), ['book:b1#p=5', '', 'كلامي']);
  const cfi = 'epubcfi(/6/18[OPS/09_Int.xhtml]!/4/2,/1:0,/1:24)';
  assert.deepEqual(about(JSON.stringify({ cfi, text: 'x' }), 'b1'), [`book:b1#cfi=${encodeURIComponent(cfi)}`, 'x', 'كلامي']);
  // Signs that only the file's own font can draw are not quoted; a place that is not known leaves the book.
  assert.deepEqual(about(JSON.stringify({ cfi: 'x', text: '\uf2d4\uf2cc' }), 'b1'), ['book:b1', '', 'كلامي']);
  for (const [sourceRef, workId] of [[undefined, 'b1'], ['note:x', 'b1'], ['{', 'b1'], [JSON.stringify({ page: 5 }), undefined]] as const) assert.equal(about(sourceRef, workId), null);
});

test('a passage added to a note is quoted, with where it is from under it (KEY-836)', () => {
  const props = { url: 'quran:hafs:1:2', label: 'الفاتحة: ٢', text: 'ٱلْحَمْدُ لِلَّهِ', grade: '', collection: '', verses: [] };
  assert.equal(payloadNoteText({ kind: 'ayah', props } as Parameters<typeof payloadNoteText>[0]), '> ﴿ٱلْحَمْدُ لِلَّهِ﴾\n>\n> — [[quran:hafs:1:2|الفاتحة: ٢]]');
  assert.equal(payloadNoteText({ kind: 'verse', props: { ...props, url: 'poetry:ashaar:1:0:0', label: 'المتنبي', verses: [{ sadr: 'أ', ajuz: 'ب' }] } } as Parameters<typeof payloadNoteText>[0]), '> أ … ب\n>\n> — [[poetry:ashaar:1:0:0|المتنبي]]');
  assert.equal(payloadNoteText({ kind: 'hadith', props: { ...props, url: 'sunnah:Bukhari:1:1', label: 'a [b] | c', text: 'x\ny', grade: 'صحيح' } } as Parameters<typeof payloadNoteText>[0]), '> x\n>\n> y\n>\n> — [[sunnah:Bukhari:1:1|a b c]] · صحيح');
  assert.equal(payloadNoteText({ kind: 'note-embed', props: { url: 'note:n1', noteId: 'n1', title: 'ملاحظة' } } as Parameters<typeof payloadNoteText>[0]), '![[note:n1|ملاحظة]]');
});
