import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { PathwayService } from '../../src/main/services/pathways';
import { DURATIONS_KEY } from '../../src/main/services/lectures/lecture-library';
import { SqliteSettingsRepository } from '../../src/main/database/repositories/settings.repository';
import { clock, isWholeLecture, mendLectures, partFraction, partLeft, partPercent, placeInPart, readClock, sourceOfReference, validateParts, type StepPartInput } from '../../src/shared/step-parts';

const pages = (over = {}) => ({ unit: 'pages' as const, start: 24, end: 31, reached: null as number | null, done: false, ...over });

test('progress is measured on the part, as drawn', () => {
  assert.equal(partPercent(pages({ reached: 28 })), 50); assert.equal(partLeft(pages({ reached: 28 })), 4);
  assert.equal(partPercent(pages({ reached: 31 })), 100); assert.equal(partLeft(pages({ reached: 31 })), 0);
  assert.equal(partFraction(pages()), 0); assert.equal(partLeft(pages()), 8);
  const lesson = { unit: 'seconds' as const, start: 760, end: 1500, reached: 1040, done: false };
  assert.equal(partPercent(lesson), 38); assert.equal(Math.ceil(partLeft(lesson)! / 60), 8);
  assert.equal(partPercent({ unit: 'cards', start: null, end: 12, reached: 4, done: false }), 33);
  assert.equal(partPercent({ unit: 'parts', start: null, end: 5, reached: 3, done: false }), 60);
});

test('a place outside the part says nothing about it', () => {
  assert.equal(placeInPart(pages(), 12), null); assert.equal(placeInPart(pages(), 200), null); assert.equal(placeInPart(pages(), 24), 24);
  assert.equal(placeInPart({ unit: 'seconds', start: 760, end: 1500 }, 1508.4), 1500); assert.equal(placeInPart({ unit: 'seconds', start: 760, end: 1500 }, 3000), null);
});

test('times are read as people write them', () => {
  assert.equal(readClock('12:40'), 760); assert.equal(readClock('١٢:٤٠'), 760); assert.equal(readClock('1:02:05'), 3725); assert.equal(readClock('8'), 480);
  assert.equal(readClock('12:75'), null); assert.equal(readClock('soon'), null); assert.equal(clock(760), '12:40'); assert.equal(clock(3725), '1:02:05');
});

test('what a page is asked to store is checked', () => {
  assert.throws(() => validateParts([{ reference: 'file:///c', title: 'x', unit: 'pages', start: 1, end: 2 }]));
  assert.throws(() => validateParts([{ reference: 'book:a', title: 'x', unit: 'pages', start: 5, end: 2 }]));
  assert.throws(() => validateParts([{ reference: 'book:a', title: ' ', unit: 'pages', start: 1, end: 2 }]));
  assert.equal(validateParts([{ reference: 'deck:d-1', title: 'Fiqh', unit: 'cards', start: null, end: 12 }]).length, 1);
  assert.equal(sourceOfReference('book:w@s#p=4'), 'book:w'); assert.equal(sourceOfReference('media:0a:12'), 'book:0a');
});

function fixture() {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db, migrations);
  const works = new SqliteWorkRepository(db), book = (title: string) => works.addBook({ title, author: 'A', format: 'physical' } as never).id;
  const service = new PathwayService(db);
  const pathway = service.save({ name: 'أصول الفقه', description: '', kind: 'curriculum', outline: '# الأدلة\nالإجماع والقياس\nاستمع إلى الدرس\nراجع\n# الاجتهاد\nشروط المجتهد' });
  const steps = () => service.get(pathway.id).items.filter(item => item.kind === 'step');
  return { db, book, service, pathway, steps };
}
const part = (reference: string, start: number | null, end: number | null, unit: StepPartInput['unit'] = 'pages'): StepPartInput => ({ reference, title: reference, unit, start, end });

test('a step holds pages, counts them, and is done at the last one', () => {
  const { db, book, service, pathway, steps } = fixture();
  try {
    const waraqat = book('الورقات'), [first, second] = steps();
    service.setParts(first.id, [part(`book:${waraqat}`, 24, 31)]);
    service.setParts(second.id, [part(`book:${waraqat}`, 40, 45)]);
    // It is one of the pathway's sources, once, in the stage it is read in.
    const sources = service.get(pathway.id).items.filter(item => item.kind === 'resource');
    assert.deepEqual(sources.map(item => [item.reference, item.section]), [[`book:${waraqat}`, 'الأدلة']]);
    const states = service.stepsOf(`book:${waraqat}@x#p=3`);
    assert.deepEqual(states.map(state => state.step.title), ['الإجماع والقياس', 'استمع إلى الدرس']);
    assert.equal(states[0].next!.title, 'استمع إلى الدرس'); assert.equal(states[0].pathwayName, 'أصول الفقه');
    const id = states[0].partId;
    assert.equal(service.reach(id, 28).state!.step.parts[0].reached, 28);
    assert.equal(service.reach(id, 25).state!.step.parts[0].reached, 28, 'turning back takes nothing away');
    assert.equal(service.reach(id, 300).finished, false);
    assert.equal(service.reach(id, 31).finished, true);
    assert.equal(steps()[0].done, true); assert.equal(service.stepsOf(`book:${waraqat}`).length, 1);
    service.undoDone(first.id);
    assert.equal(steps()[0].done, false); assert.equal(steps()[0].parts![0].reached, 30);
    service.setDone(first.id, true); assert.equal(steps()[0].parts![0].reached, 30);
    service.setDone(first.id, false); assert.equal(steps()[0].parts![0].reached, 30);
    service.reach(id, 31); service.setDone(first.id, false);
    assert.equal(steps()[0].parts![0].reached, null, 'opened to be done once more, it begins anew');
  } finally { db.close(); }
});

test('several sources: the step is done when each part is, and the others under way are named', () => {
  const { db, book, service, steps } = fixture();
  try {
    const a = book('A'), b = book('B'), [first, , , last] = steps();
    service.setParts(first.id, [part(`book:${a}`, 1, 10), part(`book:${b}`, 600, 900, 'seconds')]);
    service.setParts(last.id, [part('course:logic', null, 5, 'parts')]);
    const course = service.stepsOf('course:logic')[0];
    assert.equal(service.reach(course.partId, 2, 5).finished, false);
    const state = service.stepsOf(`book:${a}`)[0];
    assert.deepEqual(state.underWay.map(step => step.title), ['شروط المجتهد']);
    assert.equal(service.reach(state.partId, 10).finished, false);
    assert.equal(service.reach(service.stepsOf(`book:${b}`)[0].partId, 898).finished, true, 'the last seconds need not be heard');
    assert.equal(service.reach(course.partId, 5, 5).finished, true);
  } finally { db.close(); }
});

test('changed pages keep how far one was, another book does not', () => {
  const { db, book, service, steps } = fixture();
  try {
    const a = book('A'), b = book('B'), [first] = steps();
    service.setParts(first.id, [part(`book:${a}`, 1, 10)]);
    const { id } = steps()[0].parts![0]; service.reach(id, 6);
    service.setParts(first.id, [{ id, ...part(`book:${a}`, 1, 20) }]); assert.equal(steps()[0].parts![0].reached, 6);
    service.setParts(first.id, [{ id, ...part(`book:${b}`, 1, 20) }]); assert.equal(steps()[0].parts![0].reached, null);
    service.setParts(first.id, []); assert.equal(steps()[0].parts, undefined);
  } finally { db.close(); }
});

test('a lecture is heard whole unless a time was set, and is done at its end', () => {
  const { db, book, service, steps } = fixture();
  try {
    const talk = book('Talk'), [first, second] = steps();
    service.setParts(first.id, [part(`book:${talk}`, null, null, 'seconds')]);
    assert.equal(isWholeLecture(steps()[0].parts![0]), true); assert.equal(steps()[0].parts![0].end, null);
    // Its length is known once it was opened.
    new SqliteSettingsRepository(db).set(DURATIONS_KEY, { [talk]: 2280 });
    const { id } = steps()[0].parts![0]; assert.equal(steps()[0].parts![0].end, 2280);
    assert.equal(service.reach(id, 1140).finished, false); assert.equal(partPercent(steps()[0].parts![0]), 50);
    assert.equal(service.reach(id, 2279).finished, true);
    service.setParts(second.id, [part(`book:${talk}`, 600, 900, 'seconds')]);
    assert.equal(isWholeLecture(steps()[1].parts![0]), false); assert.equal(steps()[1].parts![0].end, 900);
  } finally { db.close(); }
});

test('videos that were given pages become whole, books keep theirs', () => {
  const lengths: Record<string, number | null> = { talk: 2280, unknown: null }, lengthOf = (id: string) => lengths[id];
  const kept = (reference: string, start: number | null, end: number | null, unit: StepPartInput['unit'] = 'pages') => ({ id: reference, title: reference, reference, unit, start, end, reached: null, done: false }) as never;
  const mended = mendLectures([kept('book:talk', 1, 1), kept('book:unknown', 1, 1), kept('book:paper', 3, 9)], lengthOf)!;
  assert.deepEqual(mended.map(row => [row.unit, row.start, row.end]), [['seconds', null, 2280], ['seconds', null, null], ['pages', 3, 9]]);
  assert.deepEqual(mendLectures([kept('book:talk', 0, 2280, 'seconds')], lengthOf)!.map(row => row.start), [null]);
  assert.equal(mendLectures([kept('book:talk', 0, 600, 'seconds'), kept('book:paper', 3, 9)], lengthOf), null, 'a time that was set stays');
});

test('cards are counted from the reviews of the deck and the decks in it, since the step was given it', () => {
  const { db, service, steps } = fixture();
  try {
    const old = '2020-01-01T00:00:00.000Z', deck = db.prepare('INSERT INTO deck (id,name,parent_id,created_at,updated_at) VALUES (?,?,?,?,?)');
    deck.run('fiqh', 'Fiqh', null, old, old); deck.run('usul', 'Usul', 'fiqh', old, old);
    const learn = db.prepare('INSERT INTO knowledge (id) VALUES (?)');
    const review = (card: string, at: string) => db.prepare('INSERT INTO srs_review_log (id,knowledge_id,reviewed_at,rating) VALUES (?,?,?,3)').run(crypto.randomUUID(), card, at);
    for (const card of ['c1', 'c2', 'c3']) {
      learn.run(card);
      db.prepare('INSERT INTO deck_card (deck_id,knowledge_id,added_at) VALUES (?,?,?)').run('usul', card, old);
    }
    review('c1', old);
    const [, , third] = steps(); service.setParts(third.id, [part('deck:fiqh', null, 3, 'cards')]);
    const { partId } = service.stepsOf('deck:fiqh')[0], now = new Date(Date.now() + 1000).toISOString();
    assert.equal(service.reach(partId, 0).state!.step.parts[0].reached, 0);
    review('c1', now); review('c1', now); review('c2', now);
    assert.equal(service.reach(partId, 0).state!.step.parts[0].reached, 2);
    review('c3', now); assert.equal(service.reach(partId, 0).finished, true);
  } finally { db.close(); }
});
