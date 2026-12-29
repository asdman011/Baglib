import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { DeckRepository } from '../../src/main/database/repositories/deck.repository';
import { CardNoteRepository } from '../../src/main/database/repositories/card-note.repository';
import { KnowledgeCardRepository } from '../../src/main/database/repositories/knowledge-card.repository';
import { SrsService } from '../../src/main/services/srs';
import { PracticeService } from '../../src/main/services/practice';
import type { ReviewRating } from '../../src/shared/srs';

function fixture() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db, migrations);
  let now = new Date('2026-12-29T10:00:00.000Z');
  const srs = () => new SrsService(db, () => now); // as in the app: a new service for each call
  return {
    db, srs, decks: new DeckRepository(db), notes: new CardNoteRepository(db), cards: new KnowledgeCardRepository(db),
    pass: (minutes: number) => { now = new Date(now.getTime() + minutes * 60_000); },
    /** Everything an answer may change. */
    all: () => JSON.stringify([
      db.prepare('SELECT * FROM srs_state ORDER BY knowledge_id').all(),
      db.prepare('SELECT * FROM srs_review_log ORDER BY id').all(),
      db.prepare('SELECT * FROM knowledge_tag ORDER BY knowledge_id, tag_id').all(),
      db.prepare('SELECT * FROM practice_attempt ORDER BY id').all(),
      db.prepare('SELECT * FROM deck_card ORDER BY deck_id, knowledge_id').all(),
    ]),
  };
}

test('REV-11: undo brings back the exact scheduling of the card and its siblings, and removes the answer from the history', () => {
  for (const rating of [1, 2, 3, 4] as ReviewRating[]) {
    const f = fixture();
    try {
      const preset = f.decks.savePreset({ name: 'Bury', buryNew: true, buryReviews: true, buryInterday: true });
      const deck = f.decks.createDeck({ name: 'علم', presetId: preset.id });
      f.notes.saveNote({ noteTypeId: 'stock-basic-optional-reversed', fields: { Front: 'سؤال', Back: 'جواب', 'Add Reverse': 'y' }, deckId: deck.id });
      const first = f.srs().queue(deck.id).cards[0];
      const before = f.all();
      f.pass(1);
      f.srs().grade({ id: first.id, revision: first.revision, rating, durationMs: 900, deckId: deck.id });
      assert.notEqual(f.all(), before);
      f.pass(1);
      const queue = f.srs().undoGrade();
      assert.equal(f.all(), before, `rating ${rating}: everything is as it was`);
      assert.equal(queue.cards[0].id, first.id, 'the card is asked again at once');
      assert.equal(queue.cards[0].revision, first.revision);
      assert.equal(queue.reviewedToday, 0);
      assert.throws(() => f.srs().undoGrade(), /nothing-to-undo/);
    } finally { f.db.close(); }
  }
});

test('REV-11: answers are taken back one after the other, newest first, with the tag for hard cards and the practice attempt', () => {
  const f = fixture();
  try {
    const preset = f.decks.savePreset({ name: 'Leech', leechThreshold: 3, leechAction: 'suspend' });
    const deck = f.decks.createDeck({ name: 'Hard', presetId: preset.id });
    const [a, b] = ['one', 'two'].map(front => f.cards.save({ front, back: 'x', sourceKind: 'note' }));
    f.decks.addCardsToDeck(deck.id, [a.id, b.id], true);
    f.db.prepare(`UPDATE srs_state SET state='review', reps=5, lapses=2, stability=5, difficulty=7, due_at='2026-12-29T09:00:00.000Z', last_review='2026-12-20T09:00:00.000Z'`).run();
    const states = [f.all()];
    for (const step of [0, 1]) {
      f.pass(1);
      const card = f.srs().queue(deck.id).cards[0];
      const attempt = step === 0 ? new PracticeService(f.db).record({ knowledgeId: card.id, cardRevision: card.cardRevision, answerText: '', confidence: 3, checkMethod: 'self', result: 'incorrect' }) : null;
      f.srs().grade({ id: card.id, revision: card.revision, rating: 1, durationMs: 10, deckId: deck.id, ...(attempt ? { attemptId: attempt.id } : {}) });
      assert.equal((f.db.prepare('SELECT state FROM srs_state WHERE knowledge_id=?').get(card.id) as { state: string }).state, 'suspended');
      states.push(f.all());
    }
    f.srs().undoGrade();
    assert.equal(f.all(), states[1]);
    f.srs().undoGrade();
    assert.equal(f.all(), states[0]);
  } finally { f.db.close(); }
});

test('REV-11: nothing is touched when the card was changed or deleted after the answer', () => {
  const f = fixture();
  try {
    const deck = f.decks.createDeck({ name: 'Changed' });
    const card = f.cards.save({ front: 'q', back: 'a', sourceKind: 'note' });
    f.decks.addCardsToDeck(deck.id, [card.id], true);
    const answer = () => {
      const [first] = f.srs().queue(deck.id).cards;
      f.srs().grade({ id: first.id, revision: first.revision, rating: 4, durationMs: 1, deckId: deck.id });
    };
    answer();
    f.pass(1);
    f.srs().setDueDate(card.id, 0, deck.id);
    let now = f.all();
    assert.throws(() => f.srs().undoGrade(), /undo-changed/);
    assert.equal(f.all(), now);
    f.pass(1);
    answer();
    f.db.prepare('UPDATE knowledge SET deleted_at=? WHERE id=?').run('2026-12-29T10:05:00.000Z', card.id);
    now = f.all();
    assert.throws(() => f.srs().undoGrade(), /undo-changed/);
    assert.equal(f.all(), now);
  } finally { f.db.close(); }
});
