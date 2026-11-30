import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstLetter, hiddenWords, memoriseLevels, memoriseWords, type MemoriseLine } from '../../src/shared/memorise';

const poem: MemoriseLine[] = [
  { halves: ['قِفا نَبكِ مِن ذِكرى حَبيبٍ وَمَنزِلِ', 'بِسِقطِ اللِوى بَينَ الدَخولِ فَحَومَلِ'] },
  { halves: ['فَتوضِحَ فَالمِقراةِ لَم يَعفُ رَسمُها', 'لِما نَسَجَتها مِن جَنوبٍ وَشَمأَلِ'] },
];

test('KEY-521: the words are those of the text, in order, and marks alone are never hidden', () => {
  const words = memoriseWords([{ number: 2, halves: ['ذَٰلِكَ ٱلْكِتَـٰبُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى لِّلْمُتَّقِينَ ٢'] }])[0];
  assert.equal(words.map(word => word.text).join(' '), 'ذَٰلِكَ ٱلْكِتَـٰبُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى لِّلْمُتَّقِينَ ٢');
  assert.deepEqual(words.filter(word => !word.hideable).map(word => word.text), ['ۛ', 'ۛ', '٢']);
  assert.equal(hiddenWords([words], 'all').size, 7);
});

test('KEY-521: each level hides what the one before hid; the second half of a verse is a level of its own', () => {
  const lines = memoriseWords(poem);
  const few = hiddenWords(lines, 'few'), half = hiddenWords(lines, 'half'), all = hiddenWords(lines, 'all');
  assert.equal(few.size, Math.round(lines.flat().length * 0.2));
  assert.ok([...few].every(index => half.has(index)) && [...half].every(index => all.has(index)));
  assert.equal(all.size, lines.flat().length);
  assert.deepEqual([...hiddenWords(lines, 'second')], lines.flat().filter(word => word.half === 1).map(word => word.index));
  assert.notDeepEqual([...hiddenWords(lines, 'few', 1)].sort(), [...few].sort());
  assert.equal(hiddenWords(lines, 'none').size, 0);
  assert.equal(hiddenWords(memoriseWords([{ halves: ['واحد'] }]), 'few').size, 1);
  assert.equal(hiddenWords(memoriseWords([]), 'all').size, 0);
});

test('KEY-521: first letters keep their marks, and the levels suit the text', () => {
  assert.equal(firstLetter('قِفا'), 'قِ');
  assert.equal(firstLetter('«Word»'), 'W');
  assert.equal(firstLetter('—'), '');
  assert.ok(memoriseLevels(poem).includes('second'));
  assert.ok(!memoriseLevels([{ halves: ['one line', ''] }]).includes('second'));
});
