import { test } from 'node:test';
import assert from 'node:assert/strict';
import { livedTogether, narratorPath, narratorRelation, plausibleEdge, plausibleTeacher, tabaqahClass, type Neighbours } from '../../src/shared/narrator-path';

const graph: Record<string, Neighbours> = {
  a: { teachers: ['b', 'x'], students: [] }, b: { teachers: ['c'], students: ['a'] }, c: { teachers: [], students: ['b', 'd'] },
  d: { teachers: ['c'], students: [] }, x: { teachers: ['y'], students: ['a'] }, y: { teachers: ['z'], students: ['x'] }, z: { teachers: ['d'], students: [] }, alone: { teachers: [], students: [] },
  oneSided: { teachers: ['d'], students: [] },
};
const read = (id: string): Neighbours => graph[id] ?? { teachers: [], students: [] };

test('KEY-536: the shortest way, from either end', () => {
  assert.deepEqual(narratorPath('a', 'd', read).ids, ['a', 'b', 'c', 'd']);
  assert.deepEqual(narratorPath('d', 'a', read).ids, ['d', 'c', 'b', 'a']);
  assert.deepEqual(narratorPath('a', 'b', read).ids, ['a', 'b']);
  assert.deepEqual(narratorPath('a', 'a', read).ids, ['a']);
  assert.deepEqual(narratorPath('a', 'alone', read), { ids: [], partial: false });
  assert.deepEqual(narratorPath('a', 'd', read, 3), { ids: [], partial: true }, 'it gives up and says so');
  for (const [from, to] of [['a', 'z'], ['y', 'c'], ['oneSided', 'a']]) {
    const { ids } = narratorPath(from, to, read);
    assert.equal(ids[0], from); assert.equal(ids.at(-1), to); assert.equal(new Set(ids).size, ids.length);
    ids.slice(1).forEach((id, i) => assert.ok([...read(ids[i]).teachers, ...read(ids[i]).students].includes(id) || [...read(id).teachers, ...read(id).students].includes(ids[i])));
  }
});

test('KEY-536: what each is to the one before, and whether they could have met', () => {
  assert.equal(narratorRelation('a', 'b', read), 'teacher');
  assert.equal(narratorRelation('c', 'd', read), 'student');
  assert.equal(narratorRelation('d', 'oneSided', read), 'student');
  assert.equal(livedTogether(50, 120), true); assert.equal(livedTogether(50, 200), false); assert.equal(livedTogether(null, 200), null);
});

test('KEY-536: tabaqahClass reads all 12 classes, phrases, and rejects unknown/ambiguous', () => {
  const cases: Array<[string | null | undefined, number | null]> = [
    ['صحابي', 1], ['الصحابة', 1], ['صحابية', 1], ['الأولى', 1],
    ['الثانية', 2], ['الثالثة', 3], ['الرابعة', 4], ['الخامسة', 5], ['السادسة', 6],
    ['السابعة', 7], ['الثامنة', 8], ['التاسعة', 9], ['العاشرة', 10],
    ['الحادية عشرة', 11], ['إحدى عشرة', 11], ['الثانية عشرة', 12],
    ['رأس الطبقة العاشرة', 10], ['من كبار العاشرة', 10], ['من صغار الثانية عشرة', 12],
    ['', null], [null, null], [undefined, null], ['مجهول', null],
    ['الثالثة أو الرابعة', null], ['الثالثة عشرة', null],
  ];
  for (const [input, expected] of cases) assert.equal(tabaqahClass(input), expected, String(input));
});

test('KEY-536: plausibleTeacher and plausibleEdge enforce each rule', () => {
  // Rule (b): class ordering & Companion -> class >= 6
  assert.equal(plausibleTeacher({ tabaqah: 'الرابعة' }, { tabaqah: 'الثالثة' }), true); // 1 class later allowed
  assert.equal(plausibleTeacher({ tabaqah: 'الخامسة' }, { tabaqah: 'الثالثة' }), false); // >1 class later rejected
  assert.equal(plausibleTeacher({ tabaqah: 'الثانية' }, { tabaqah: 'السابعة' }), true); // +5 allowed
  assert.equal(plausibleTeacher({ tabaqah: 'الثانية' }, { tabaqah: 'الثامنة' }), false); // >5 later rejected
  assert.equal(plausibleTeacher({ tabaqah: 'صحابي' }, { tabaqah: 'السادسة' }), false); // Companion -> class 6 rejected
  assert.equal(plausibleTeacher({ tabaqah: 'صحابي' }, { tabaqah: 'الخامسة' }), true); // Companion -> class 5 allowed
  // Rule (c): death years
  assert.equal(plausibleTeacher({ deathYear: 100 }, { deathYear: 190 }), true);
  assert.equal(plausibleTeacher({ deathYear: 100 }, { deathYear: 191 }), false); // T died >90y before S
  assert.equal(plausibleTeacher({ deathYear: 160 }, { deathYear: 100 }), true);
  assert.equal(plausibleTeacher({ deathYear: 161 }, { deathYear: 100 }), false); // T died >60y after S
  // Unknowns do not reject
  assert.equal(plausibleTeacher({ tabaqah: null, deathYear: null }, { tabaqah: 'العاشرة', deathYear: 250 }), true);
  // Rule (a): bidirectional pairs rejected
  const a: Neighbours = { teachers: ['b'], students: ['b'], tabaqah: 'الثالثة' };
  const b: Neighbours = { teachers: [], students: [], tabaqah: 'الثانية' };
  assert.equal(plausibleEdge('a', a, 'b', b), null);
  const c: Neighbours = { teachers: ['d'], students: [], tabaqah: 'الثالثة' };
  const d: Neighbours = { teachers: ['c'], students: [], tabaqah: 'الثانية' };
  assert.equal(plausibleEdge('c', c, 'd', d), null);
});

test('KEY-536: path goes the long way round a rejected link, or returns none', () => {
  const g: Record<string, Neighbours> = {
    s: { teachers: ['bad', 'm1'], students: [], tabaqah: 'السابعة', deathYear: 179 },
    bad: { teachers: [], students: ['t'], tabaqah: 'صحابي', deathYear: 50 }, // rejected: Companion -> class 7 & >90y before s
    m1: { teachers: ['m2'], students: ['s'], tabaqah: 'الخامسة', deathYear: 130 },
    m2: { teachers: ['t'], students: ['m1'], tabaqah: 'الثالثة', deathYear: 95 },
    t: { teachers: [], students: ['m2'], tabaqah: 'صحابي', deathYear: 58 },
    isolated: { teachers: ['bad'], students: [], tabaqah: 'الثانية عشرة', deathYear: 300 },
  };
  const r = (id: string): Neighbours => g[id] ?? { teachers: [], students: [] };
  assert.deepEqual(narratorPath('s', 't', r).ids, ['s', 'm1', 'm2', 't']);
  assert.deepEqual(narratorPath('t', 's', r).ids, ['t', 'm2', 'm1', 's']);
  assert.deepEqual(narratorPath('isolated', 't', r), { ids: [], partial: false });
});
