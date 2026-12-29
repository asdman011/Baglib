import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { DeckRepository } from '../../src/main/database/repositories/deck.repository';
import { KnowledgeCardRepository } from '../../src/main/database/repositories/knowledge-card.repository';
import { SrsService } from '../../src/main/services/srs';

function fixture() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db, migrations);
  const decks = new DeckRepository(db), cards = new KnowledgeCardRepository(db), srs = new SrsService(db);
  const parent = decks.createDeck({ name: 'Riyad' }), child = decks.createDeck({ name: 'النية', parentId: parent.id }), other = decks.createDeck({ name: 'Other' });
  const [a, b, shared] = ['a', 'باب', 'shared'].map(front => cards.save({ front, back: 'x', sourceKind: 'note' }).id);
  decks.addCardsToDeck(parent.id, [a, shared], true);
  decks.addCardsToDeck(child.id, [b], true);
  decks.addCardsToDeck(other.id, [shared], true);
  db.prepare(`INSERT INTO deck_subscription (id, deck_id, source_kind, source_ref, note_type_id) SELECT 'sub', ?, 'poem', 'p:1', id FROM card_note_type LIMIT 1`).run(child.id);
  const first = srs.queue(parent.id).cards.find(card => card.id === a)!;
  srs.grade({ id: a, revision: first.revision, rating: 4, durationMs: 5, deckId: parent.id });
  const all = (table: string, order: string) => db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
  return {
    db, decks, parent, child, other, a, b, shared,
    learning: () => JSON.stringify([all('srs_state', 'knowledge_id'), all('srs_review_log', 'id')]),
    decksNow: () => JSON.stringify([all('deck', 'id'), all('deck_subscription', 'id'), all('deck_card', 'deck_id, knowledge_id')]),
    alive: () => (db.prepare('SELECT id FROM knowledge WHERE deleted_at IS NULL ORDER BY id').all() as { id: string }[]).map(row => row.id),
    inDeck: (id: string) => (db.prepare('SELECT knowledge_id AS id FROM deck_card WHERE deck_id = ? ORDER BY position').all(id) as { id: string }[]).map(row => row.id),
  };
}

test('REV-04: kept cards move to the chosen deck with their dates and history; Undo puts everything back', () => {
  const f = fixture();
  try {
    const learning = f.learning(), before = f.decksNow(), alive = f.alive();
    assert.equal(f.decks.deleteDeckAndCards(f.parent.id, { keepIn: f.other.id }), true);
    assert.equal(f.decks.getDeck(f.parent.id), null);
    assert.equal(f.decks.getDeck(f.child.id), null);
    assert.deepEqual([...f.inDeck(f.other.id)].sort(), [f.a, f.b, f.shared].sort());
    assert.equal(f.learning(), learning, 'no date and no answer changed');
    assert.equal(new DeckRepository(f.db).undoDeleteDeck(), true);
    assert.equal(f.decksNow(), before);
    assert.equal(f.learning(), learning);
    assert.deepEqual(f.alive(), alive);
    assert.equal(f.decks.undoDeleteDeck(), false, 'only once');
  } finally { f.db.close(); }
});

test('REV-04: cards deleted with the deck go to the trash, a card of another deck stays, and Undo brings them back', () => {
  const f = fixture();
  try {
    const learning = f.learning(), before = f.decksNow(), alive = f.alive();
    f.decks.deleteDeckAndCards(f.parent.id, 'delete');
    assert.deepEqual(f.alive(), [f.shared]);
    assert.deepEqual(f.inDeck(f.other.id), [f.shared]);
    assert.equal(f.learning(), learning, 'the history of the deleted cards is kept');
    assert.equal(f.decks.undoDeleteDeck(), true);
    assert.deepEqual(f.alive(), alive);
    assert.equal(f.decksNow(), before);
    assert.equal(f.learning(), learning);
  } finally { f.db.close(); }
});

test('REV-04: a wrong place for the cards is refused, and an Undo that is not possible changes nothing', () => {
  const f = fixture();
  try {
    const before = f.decksNow();
    assert.throws(() => f.decks.deleteDeckAndCards(f.parent.id, { keepIn: f.child.id }), /invalid-request/);
    assert.throws(() => f.decks.deleteDeckAndCards(f.parent.id, { keepIn: 'none' }), /invalid-request/);
    assert.equal(f.decksNow(), before);
    f.decks.deleteDeckAndCards(f.parent.id, 'delete');
    f.decks.createDeck({ name: 'Riyad' });
    const now = f.decksNow(), alive = f.alive();
    assert.equal(f.decks.undoDeleteDeck(), false);
    assert.equal(f.decksNow(), now);
    assert.deepEqual(f.alive(), alive);
  } finally { f.db.close(); }
});
