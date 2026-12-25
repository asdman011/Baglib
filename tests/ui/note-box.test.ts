import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WordsKeeper, type WordsState } from '../../src/renderer/libs/words-keeper';
import { around, beside } from '../../src/shared/beside';
import { noteTargets, poetryRowCount, targetMatches } from '../../src/shared/note-targets';
import { parsePoetryTarget, validStudyTarget } from '../../src/shared/study-notes';
import { citation } from '../../src/shared/note-source';
import { commentPlace } from '../../src/shared/reader-comments';
import { poetryWords } from '../../src/shared/poetry';
import { firstMeaning, hadithTeller } from '../../src/renderer/libs/note-help';
import { mediaInLine } from '../../src/renderer/components/notes/note-media-preview';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('The note box keeps the words while they are written (KEY-821)', () => {
  it('saves once after a pause, with the last words', async () => {
    const saved: string[] = [], states: WordsState[] = [];
    const keeper = new WordsKeeper(async words => { saved.push(words); }, state => states.push(state), 20);
    keeper.change('a'); keeper.change('ab'); keeper.change('abc');
    assert.deepEqual(saved, []);
    await wait(60);
    assert.deepEqual(saved, ['abc']);
    assert.deepEqual(states, ['writing', 'saved']);
    assert.equal(keeper.kept, true);
  });

  it('saves at once when it closes, and never lets a slow save come after newer words', async () => {
    const saved: string[] = [];
    let release = () => {};
    const keeper = new WordsKeeper(async words => { if (words === 'old') await new Promise<void>(resolve => { release = resolve; }); saved.push(words); }, undefined, 10_000);
    keeper.change('old');
    const first = keeper.flush();
    keeper.change('new');
    const second = keeper.flush();
    release();
    await Promise.all([first, second]);
    assert.deepEqual(saved, ['old', 'new']);
  });

  it('says when it could not save, keeps the words, and tries them again', async () => {
    let broken = true;
    const saved: string[] = [], states: WordsState[] = [];
    const keeper = new WordsKeeper(async words => { if (broken) throw new Error('full'); saved.push(words); }, state => states.push(state), 10_000);
    keeper.change('kept');
    assert.equal(await keeper.flush(), false);
    broken = false;
    assert.equal(await keeper.flush(), true);
    assert.deepEqual(saved, ['kept']);
    assert.deepEqual(states, ['writing', 'failed', 'saved']);
  });

  it('does not save an emptied box over the words that were kept', async () => {
    const saved: string[] = [];
    const keeper = new WordsKeeper(async words => { saved.push(words); }, undefined, 10_000);
    keeper.change('x'); keeper.change('  ');
    assert.equal(await keeper.flush(), true);
    assert.deepEqual(saved, []);
    assert.equal(keeper.kept, false);
  });
});

describe('The note box opens beside the words, not on them', () => {
  const view = { width: 1440, height: 900 }, size = { width: 320, height: 160 };
  it('takes the free margin of the page: after it in English, before it in Arabic', () => {
    const page = { left: 460, right: 980, top: 100, bottom: 880 }, words = { left: 520, right: 740, top: 670, bottom: 690 };
    assert.deepEqual(beside(words, page, size, view), { x: 992, y: 662 });
    assert.deepEqual(beside(words, page, size, view, true), { x: 128, y: 662 });
  });
  it('goes under the words when the page fills the window, and over them at the bottom', () => {
    const page = { left: 0, right: 1440, top: 0, bottom: 900 };
    assert.deepEqual(beside({ left: 600, right: 700, top: 300, bottom: 330 }, page, size, view), { x: 600, y: 342 });
    assert.deepEqual(beside({ left: 600, right: 700, top: 800, bottom: 830 }, page, size, view), { x: 600, y: 628, up: true });
  });
  it('never leaves the window', () => {
    for (const words of [{ left: -50, right: 10, top: -20, bottom: 5 }, { left: 1400, right: 1500, top: 890, bottom: 950 }]) {
      const place = beside(words, null, size, view);
      assert.ok(place.x >= 8 && place.x + 320 <= 1432 && place.y >= 8 && place.y + 160 <= 892, JSON.stringify(place));
    }
  });
  it('measures rectangles of the browser, whose sides are not their own properties', () => {
    class Rect { constructor(private box: number[]) {} get left() { return this.box[0]; } get top() { return this.box[1]; } get right() { return this.box[2]; } get bottom() { return this.box[3]; } }
    assert.deepEqual(around([new Rect([10, 20, 30, 40]), new Rect([5, 25, 28, 60])]), { left: 5, top: 20, right: 30, bottom: 60 });
    assert.equal(around([]), null);
  });
});

describe('A note on one word of a poem', () => {
  const word = 'poetry:ashaar:12:0:1#w4', line = 'poetry:ashaar:12:0:1';
  it('is a place of its own that belongs to its line', () => {
    assert.deepEqual(parsePoetryTarget(word), { poem: 12, from: 0, to: 1, word: 4 });
    assert.deepEqual(parsePoetryTarget(line), { poem: 12, from: 0, to: 1 });
    for (const bad of ['poetry:ashaar:12:0:1#w0', 'poetry:ashaar:12:2:1', 'poetry:ashaar:0:0:1', 'poetry:ashaar:12:0:1#w']) assert.equal(validStudyTarget(bad), false, bad);
    assert.equal(validStudyTarget(word), true);
    assert.equal(targetMatches(word, line), true);
    assert.equal(poetryRowCount(new Map([[word, 1]]), 12, 0, 1), 1);
    assert.deepEqual(noteTargets({ content: `[[${word}|امرؤ القيس · اللوى]]\n\nرمل يلتوي` } as never), [word]);
  });
  it('is counted over both halves of the line', () => {
    assert.equal(poetryWords('قِفَا نَبْكِ مِنْ ذِكْرَى  حَبِيبٍ ')[3], 'ذِكْرَى');
  });
  it('is named in its citation, as a word of the Quran is', () => {
    const facts = { author: 'امرؤ القيس' } as never;
    assert.equal(citation(word, 'قفا نبك · اللوى', 'ar', facts), 'امرؤ القيس · اللوى');
    assert.equal(citation(line, 'قفا نبك', 'ar', facts), 'امرؤ القيس');
  });
});

describe('The one line that helps', () => {
  const text = (isnad: string, matn: string) => ({ ar: { full: isnad + matn, isnad, matn }, en: { full: 'Narrated Umar bin Al-Khattab: I heard', isnad: '', matn: '' } });
  it('names who tells a hadith, in either language', () => {
    assert.equal(hadithTeller(text('حَدَّثَنَا الْحُمَيْدِيُّ، عَنْ أَبِي هُرَيْرَةَ، ', 'قال'), 'ar'), 'عن أبي هريرة');
    assert.equal(hadithTeller(text('يَقُولُ سَمِعْتُ عُمَرَ بْنَ الْخَطَّابِ ـ رضى الله عنه ـ عَلَى الْمِنْبَرِ قَالَ ', 'سَمِعْتُ'), 'ar'), 'عن عمر بن الخطاب');
    assert.equal(hadithTeller(text('أَنَّهُ سَمِعَ أَبَا هُرَيْرَةَ، ', 'قال'), 'ar'), 'عن أبي هريرة');
    assert.equal(hadithTeller(text('', ''), 'en'), 'Narrated Umar bin Al-Khattab');
  });
  it('says nothing rather than half a name', () => {
    assert.equal(hadithTeller(text('حَدَّثَنَا سُفْيَانُ، عَنْ أَبِيهِ، ', 'قال'), 'ar'), '');
    assert.equal(hadithTeller(text('', 'متن'), 'ar'), '');
  });
  it('gives the beginning of a long meaning', () => {
    assert.equal(firstMeaning('رمل يلتوي'), 'رمل يلتوي');
    assert.ok(firstMeaning('كلمة '.repeat(60)).length <= 90);
  });
});

it('a comment that was edited in the Notes screen is still a comment on its page', () => {
  const location = JSON.stringify({ comment: true, text: 'word', color: 'sky', page: 3, rects: [{ x: 1, y: 1, width: 5, height: 2 }] });
  const place = (type: string) => commentPlace({ type, location } as never);
  assert.equal(place('note')?.color, 'sky');
  assert.deepEqual(place('study_note'), place('note'));
  assert.equal(place('highlight'), null);
});

it('a picture and a recording in a note are found where they stand', () => {
  const id = '0a172857-ce35-425e-9aa3-9e093c7d629d';
  const line = `see ![a leaf|120x80](baglib-image:Yrn_b0-x=) and ![[voice:${id}|Voice recording]] end`;
  const found = mediaInLine(line);
  assert.deepEqual(found.map(piece => line.slice(piece.from, piece.to)), ['![a leaf|120x80](baglib-image:Yrn_b0-x=)', `![[voice:${id}|Voice recording]]`]);
  assert.deepEqual(found[0].picture, { id: 'Yrn_b0-x=', caption: 'a leaf', width: 120, height: 80 });
  assert.deepEqual(found[1].voice, { id, name: 'Voice recording' });
  assert.deepEqual(mediaInLine('![web](https://example.org/a.png) [[quran:hafs:1:4]]'), []);
});
