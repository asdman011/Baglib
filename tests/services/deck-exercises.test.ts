import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEEDED, ROUND, available, exerciseItems, makeMatch, makeRound, shuffled, seeded } from '../../src/shared/deck-exercises';

const cards = Array.from({ length: 12 }, (_, i) => ({ id: 'c' + i, front: `<b>سؤال ${i}</b>`, back: `<div>answer number${i} alpha${i} beta&amp;${i}</div>` }));

test('KEY-535: cards as items: plain text, one right answer each', () => {
  const items = exerciseItems([...cards, { id: 'same', front: 'other', back: 'answer number0 alpha0 beta&0' }, { id: 'empty', front: '<img src=x>', back: 'x' }, { id: 'cloze', front: '{{c1::a}} b', back: 'c' }, { id: 'long', front: 'l', back: 'x'.repeat(300) }, { id: 'echo', front: 'Echo', back: 'echo' }, { id: 'reverse', front: 'answer number3 alpha3 beta&3', back: 'سؤال 3' }]);
  assert.equal(items.length, 12);
  assert.deepEqual(exerciseItems([{ id: 'a', front: 'الصبر', back: 'الصبر\n\n<hr id=answer>\n\n<div class="lexicon-definition">حبس النفس</div><div class="lexicon-source" dir="auto">المصدر: x</div>[sound:a.mp3]' }, { id: 'b', front: '<div class="lexicon-definition">حبس النفس</div><div class="lexicon-source">المصدر: x</div>', back: 'حبس النفس<hr id="answer">الصبر' }]), [{ id: 'a', front: 'الصبر', back: 'حبس النفس' }], 'a note and its reverse are one');
  assert.deepEqual(items[0], { id: 'c0', front: 'سؤال 0', back: 'answer number0 alpha0 beta&0' });
});

test('KEY-535: every round has one right answer, and the same seed the same round', () => {
  const items = exerciseItems(cards);
  for (const kind of ['choose', 'truth', 'gap'] as const) for (let seed = 0; seed < 30; seed++) {
    const round = makeRound(kind, items, seed);
    assert.equal(round.length, ROUND);
    assert.deepEqual(round, makeRound(kind, items, seed));
    for (const question of round) {
      assert.equal(new Set(question.options).size, question.options.length);
      const answer = question.options[question.answer];
      if (kind === 'choose') { assert.equal(answer, question.item.back); assert.equal(question.options.length, 4); }
      if (kind === 'truth') assert.equal(question.prompt === `${question.item.front}\n${question.item.back}`, answer === 'true');
      if (kind === 'gap') { assert.equal(question.prompt.replace('____', answer), question.item.back); assert.ok(question.options.every((option, i) => i === question.answer || !question.item.back.split(' ').includes(option))); }
    }
  }
  const { pairs, backs } = makeMatch(items, 3);
  assert.equal(pairs.length, 5); assert.deepEqual([...pairs].sort((a, b) => a.id.localeCompare(b.id)), [...backs].sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual([...shuffled([1, 2, 3], seeded(1))].sort(), [1, 2, 3]);
});

test('KEY-535: what is not possible is known', () => {
  const few = exerciseItems([{ id: 'a', front: 'x', back: 'short' }, { id: 'b', front: 'y', back: 'قال النبي إنما الأعمال بالنيات' }]);
  assert.deepEqual(available(few), { match: 2, choose: 2, truth: 2, gap: 1 });
  assert.ok(available(few).gap < NEEDED.gap && available(few).truth >= NEEDED.truth);
  assert.deepEqual(makeRound('gap', [], 1), []);
});
