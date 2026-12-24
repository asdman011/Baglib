import test from 'node:test';
import assert from 'node:assert/strict';
import { HAFS_SURAH_AYAH_COUNTS } from '../../src/shared/quran-wird';
import { juzOf, moveRecited, nextRecited, orderedRange, parseReciteHabits, reciteRange, stepAyah, type RecitePlace, type RecitePlan } from '../../src/shared/quran-recite';

const counts = HAFS_SURAH_AYAH_COUNTS.map((count, index) => ({ number: index + 1, count }));
const play = (plan: RecitePlan, from: RecitePlace, most = 40) => { const heard = [`${from.surah}:${from.ayah}`]; let at: RecitePlace | null = from; while (heard.length < most && (at = nextRecited(plan, at, counts))) heard.push(`${at.surah}:${at.ayah}`); return heard; };

test('KEY-817: what can be recited: an ayah, a surah, a juz, and it stops at the end', () => {
  assert.deepEqual(reciteRange('ayah', { surah: 3, ayah: 52 }, counts), { from: { surah: 3, ayah: 52 }, to: { surah: 3, ayah: 52 } });
  assert.deepEqual(reciteRange('surah', { surah: 3, ayah: 52 }, counts).to, { surah: 3, ayah: 200 });
  assert.deepEqual(reciteRange('juz', { surah: 3, ayah: 52 }, counts), { from: { surah: 2, ayah: 253 }, to: { surah: 3, ayah: 92 } });
  assert.deepEqual(reciteRange('juz', { surah: 112, ayah: 1 }, counts), { from: { surah: 78, ayah: 1 }, to: { surah: 114, ayah: 6 } });
  assert.equal(juzOf({ surah: 1, ayah: 1 }), 1);
  const across: RecitePlan = { kind: 'range', ...orderedRange({ surah: 114, ayah: 2 }, { surah: 112, ayah: 3 }, counts), each: 'range', times: 1 };
  assert.deepEqual(play(across, { ...across.from, round: 1 }), ['112:3', '112:4', '113:1', '113:2', '113:3', '113:4', '113:5', '114:1', '114:2']);
});

test('KEY-817: each ayah or the whole range is repeated, once, twice, three times or forever', () => {
  const range = { kind: 'range' as const, from: { surah: 113, ayah: 5 }, to: { surah: 114, ayah: 1 } };
  assert.deepEqual(play({ ...range, each: 'ayah', times: 2 }, { surah: 113, ayah: 5, round: 1 }), ['113:5', '113:5', '114:1', '114:1']);
  assert.deepEqual(play({ ...range, each: 'range', times: 3 }, { surah: 113, ayah: 5, round: 1 }), ['113:5', '114:1', '113:5', '114:1', '113:5', '114:1']);
  assert.equal(play({ ...range, each: 'ayah', times: 0 }, { surah: 113, ayah: 5, round: 1 }).length, 40);
  assert.deepEqual(new Set(play({ ...range, each: 'range', times: 0 }, { surah: 113, ayah: 5, round: 1 })), new Set(['113:5', '114:1']));
  // Started in the middle of a surah that is repeated: the next round is the whole surah.
  assert.deepEqual(play({ kind: 'surah', from: { surah: 112, ayah: 1 }, to: { surah: 112, ayah: 4 }, each: 'range', times: 2 }, { surah: 112, ayah: 3, round: 1 }), ['112:3', '112:4', '112:1', '112:2', '112:3', '112:4']);
  assert.deepEqual(nextRecited({ ...range, each: 'ayah', times: 3 }, { surah: 113, ayah: 5, round: 2 }, counts), { surah: 113, ayah: 5, round: 3 });
});

test('KEY-817: moving by hand keeps to a chosen range and moves the rest along', () => {
  const surah: RecitePlan = { kind: 'surah', ...reciteRange('surah', { surah: 112, ayah: 4 }, counts), each: 'range', times: 1 };
  const moved = moveRecited(surah, { surah: 112, ayah: 4, round: 1 }, 1, counts)!;
  assert.deepEqual([moved.at, moved.plan.to], [{ surah: 113, ayah: 1, round: 1 }, { surah: 113, ayah: 5 }]);
  assert.equal(moveRecited({ ...surah, kind: 'range' }, { surah: 112, ayah: 4, round: 1 }, 1, counts), null);
  assert.equal(stepAyah({ surah: 114, ayah: 6 }, 1, counts), null);
  assert.equal(stepAyah({ surah: 1, ayah: 1 }, -1, counts), null);
  assert.deepEqual(parseReciteHabits({ kind: 'page', times: 7, speed: 1.25 }), { kind: 'surah', each: 'ayah', times: 1, speed: 1.25, gap: 0 });
});
