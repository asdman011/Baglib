import { test } from 'node:test';
import assert from 'node:assert/strict';
import { livedTogether, narratorPath, narratorRelation, type Neighbours } from '../../src/shared/narrator-path';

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
