import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { KnowledgeCardRepository } from '../../src/main/database/repositories/knowledge-card.repository';
import { SrsService } from '../../src/main/services/srs';
import { NO_BALANCE, readBalance, spreadInterval, spreadRange, type SrsBalance } from '../../src/shared/srs-balance';

const on = (days: Partial<Record<number, SrsBalance['days'][number]>> = {}): SrsBalance => ({ spread: true, days: NO_BALANCE.days.map((day, index) => days[index] ?? day) });

test('KEY-519: ranges are those of Anki; short intervals stay', () => {
  assert.deepEqual(spreadRange(1, 36500), { from: 1, to: 1 });
  assert.deepEqual(spreadRange(2, 36500), { from: 2, to: 2 });
  assert.deepEqual(spreadRange(3, 36500), { from: 2, to: 4 });
  assert.deepEqual(spreadRange(7, 36500), { from: 5, to: 9 });
  assert.deepEqual(spreadRange(90, 36500), { from: 84, to: 96 });
  assert.deepEqual(spreadRange(90, 88), { from: 84, to: 88 });
});

test('KEY-519: off, or with an equal load, nothing moves; a full day is left', () => {
  const base = { maximum: 36500, loads: new Map<number, number>(), weekday: 0 };
  assert.equal(spreadInterval(10, { ...base, balance: NO_BALANCE, loads: new Map([[10, 99]]) }), 10);
  assert.equal(spreadInterval(10, { ...base, balance: on() }), 10);
  assert.equal(spreadInterval(10, { ...base, balance: on(), loads: new Map([[10, 5], [9, 3], [11, 3]]) }), 8, 'the emptiest day of the range');
  assert.equal(spreadInterval(1, { ...base, balance: on(), loads: new Map([[1, 500]]) }), 1);
  assert.equal(spreadInterval(10, { ...base, balance: on(), loads: new Map([[10, 5], [9, 0], [8, 0]]), floor: 9 }), 11, 'not sooner than the last interval');
});

test('KEY-519: an easy day takes less, and many cards are spread over the days', () => {
  // Today is Thursday (4); 8 days on is a Friday (5).
  const friday = on({ 5: 'minimum' });
  assert.notEqual((4 + spreadInterval(8, { balance: friday, maximum: 36500, loads: new Map(), weekday: 4 })) % 7, 5);
  const loads = new Map<number, number>(), counts = new Map<number, number>();
  for (let card = 0; card < 100; card++) {
    const day = spreadInterval(10, { balance: on(), maximum: 36500, loads, weekday: 2 });
    loads.set(day, (loads.get(day) ?? 0) + 1); counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  assert.equal(counts.size, 5);
  assert.ok([...counts.values()].every(count => count === 20), JSON.stringify([...counts]));
});

test('KEY-519: what is kept is read safely', () => {
  assert.deepEqual(readBalance(null), NO_BALANCE);
  assert.deepEqual(readBalance({ spread: 'yes', days: ['minimum'] }), NO_BALANCE);
  assert.deepEqual(readBalance({ spread: true, days: ['normal', 'x', 'reduced', 'normal', 'normal', 'minimum', 'normal'] }).days, ['normal', 'normal', 'reduced', 'normal', 'normal', 'minimum', 'normal']);
  assert.deepEqual(readBalance({ spread: true, days: Array(7).fill('minimum') }).days, NO_BALANCE.days);
});

test('KEY-519: the interval shown is the one used, and the cards are spread', () => {
  const db = new Database(':memory:');
  runMigrations(db, migrations);
  const now = new Date('2026-11-02T12:00:00Z');
  const cards = new KnowledgeCardRepository(db), service = new SrsService(db, () => now);
  for (let index = 0; index < 12; index++) { const card = cards.save({ front: `q${index}`, back: 'a', sourceKind: 'note', sourceRef: 'note:t' }); cards.setMemorizing(card.id, true); }
  db.prepare("UPDATE srs_state SET due_at=?, state='review', stability=10, difficulty=5, reps=3, last_review='2026-10-23T12:00:00.000Z'").run(now.toISOString());
  const dates = () => new Set((db.prepare("SELECT due_at FROM srs_state WHERE last_review = ?").all(now.toISOString()) as { due_at: string }[]).map(row => row.due_at.slice(0, 10))).size;
  const answer = () => {
    const card = service.queue().cards[0], shown = card.intervals![3]!;
    service.grade({ id: card.id, revision: card.revision, rating: 3, durationMs: 1 });
    const row = db.prepare('SELECT due_at FROM srs_state WHERE knowledge_id=?').get(card.id) as { due_at: string };
    assert.equal(Math.round((Date.parse(row.due_at) - now.getTime()) / 60000), shown);
  };
  assert.equal(service.getBalance().spread, false);
  for (let index = 0; index < 4; index++) answer();
  assert.equal(dates(), 1, 'off: all on one day');
  service.setBalance({ spread: true, days: [] });
  for (let index = 0; index < 8; index++) answer();
  assert.ok(dates() >= 4, `on: ${dates()} days`);
  db.close();
});
