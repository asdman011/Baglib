import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteHashtags } from '../../src/renderer/components/notes/study-note-live-preview';

// KEY-467: hashtags in a quick note become its tags (and file it in a list with the same name).

test('hashtags are found in Arabic and English, in order, once each', () => {
  assert.deepEqual(noteHashtags('فوائد من باب بدء الوحي\nالنية أساس العمل #فوائد #حديث\nand #benefits, again #فوائد'), ['فوائد', 'حديث', 'benefits']);
  assert.deepEqual(noteHashtags('Mixed #Case and #case'), ['Case'], 'case-insensitive duplicates collapse to the first');
});

test('headings, mid-word hashes and anchors are not tags', () => {
  assert.deepEqual(noteHashtags('# A heading\n## Another heading\ntext'), []);
  assert.deepEqual(noteHashtags('a#b c#d'), []);
  assert.deepEqual(noteHashtags('see [[note:1#^p2]]'), []);
  assert.deepEqual(noteHashtags('(#قراءة) ،#مراجعة'), ['قراءة', 'مراجعة']);
});
