import test from 'node:test';
import assert from 'node:assert/strict';
import { childFolders, folderCounts, isSavedAyahNote, sectionListsPath, withSectionLists } from '../../src/shared/notes-tree';
import { PERSONAL_LIST_KINDS, type PersonalListItemKind } from '../../src/shared/personal-lists';
import { parseQuranTarget, savedAyahNote, studyLinks, validStudyTarget } from '../../src/shared/study-notes';
import { markerKeys } from '../../src/shared/note-targets';

const list = (id: string, held: Partial<Record<PersonalListItemKind, number>>) => ({ id, kind: 'custom' as const, counts: Object.fromEntries(PERSONAL_LIST_KINDS.map(kind => [kind, held[kind] ?? 0])) as Record<PersonalListItemKind, number> });

test('KEY-817: every section has the same Lists folder, first in it, with its own items', () => {
  const notes = [{ id: 'n', content: '[[quran:hafs:18:10|x]] a' }, { id: 'm', content: '[[quran:hafs:2:5|x]] b' }, { id: 'h', content: '[[sunnah:Bukhari:1:1|x]] c' }];
  const counts = withSectionLists(folderCounts(notes), [list('starred', { ayah: 2, hadith: 1 }), list('b', { ayah: 1, book: 1, page: 2 }), list('c', { poem: 4 }), list('d', {})]);
  assert.deepEqual(childFolders(counts, 'quran'), ['quran/lists', 'quran/2', 'quran/18']);
  assert.deepEqual(childFolders(counts, 'quran/lists'), ['quran/lists/starred', 'quran/lists/b']);
  assert.deepEqual([counts.get('quran/lists'), counts.get('sunnah/lists'), counts.get('library/lists/b'), counts.get('poetry/lists'), counts.has('lectures/lists')], [3, 1, 3, 4, false]);
  // The notes of the section are counted as before.
  assert.equal(counts.get('quran'), 2);
  assert.deepEqual(sectionListsPath('quran/lists/b'), { root: 'quran', list: 'b' });
  assert.deepEqual(sectionListsPath('sunnah/lists'), { root: 'sunnah', list: null });
  for (const other of [null, 'quran/2', 'my/lists', 'quran/lists/b/c']) assert.equal(sectionListsPath(other), null);
});

test('KEY-817: a note can be on one word, and stays a note on its ayah for everything else', () => {
  assert.deepEqual(parseQuranTarget('quran:hafs:3:52#w4'), { profile: 'hafs', surah: 3, from: 52, to: 52, word: 4 });
  assert.deepEqual(parseQuranTarget('quran:hafs:3:52'), { profile: 'hafs', surah: 3, from: 52, to: 52 });
  for (const wrong of ['quran:hafs:3:52-54#w4', 'quran:hafs:3:52#w0', 'quran:hafs:3:52#x']) assert.equal(validStudyTarget(wrong), false);
  assert.equal(studyLinks('[[quran:hafs:3:52#w4|x]] note')[0].target, 'quran:hafs:3:52#w4');
  assert.deepEqual(markerKeys('quran:hafs:3:52#w4'), ['quran:3:52']);
  assert.equal(savedAyahNote(' [[quran:hafs:3:47|آل عمران ⁦47⁩]] '), 'quran:hafs:3:47');
  assert.equal(savedAyahNote('[[quran:hafs:3:47|x]] mine'), null);
  assert.equal(isSavedAyahNote({ content: '[[quran:hafs:3:47|x]]', tags: ['bookmark'] }), true);
  assert.equal(isSavedAyahNote({ content: '[[quran:hafs:3:47|x]]', tags: [] }), false);
});
