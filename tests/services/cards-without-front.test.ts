import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { KnowledgeCardRepository } from '../../src/main/database/repositories/knowledge-card.repository';
import { cardNeedsFront, validateCardInput } from '../../src/shared/types/knowledge-cards';
import { CONTEXT_ACTIONS } from '../../src/renderer/components/actions/context-actions';
import { READER_CHROME_TABS } from '../../src/renderer/components/reader/reader-chrome-state';
import { needFrontLabel } from '../../src/renderer/components/reader/ReaderCardsPanel';
import { translations } from '../../src/renderer/translations';

// KEY-651: a question card from a book may wait for its front; until it has one it never goes to review.
function setup() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  runMigrations(db, migrations);
  db.prepare(`INSERT INTO work (id, title) VALUES ('w1', 'Book 1'), ('w2', 'Book 2')`).run();
  return { db, cards: new KnowledgeCardRepository(db) };
}
const book = (front: string, back: string, page = 3, workId = 'w1') => ({ front, back, sourceKind: 'book' as const, sourceRef: `book:${workId}#p=${page}`, workId, noteTypeId: 'stock-basic' as const, deckId: 'memorization' });
const inDeck = (db: Database.Database, id: string) => Boolean(db.prepare('SELECT 1 FROM deck_card WHERE knowledge_id = ?').get(id));

test('only a book question card with a back may have an empty front', () => {
  assert.equal(validateCardInput(book('', 'The passage')).front, '');
  assert.throws(() => validateCardInput(book('', '   ')));
  assert.throws(() => validateCardInput({ ...book('', 'The passage'), noteTypeId: 'stock-cloze' }));
  assert.throws(() => validateCardInput({ front: '', back: 'x', sourceKind: 'hadith' }));
  assert.throws(() => validateCardInput({ front: '  ', back: 'x', sourceKind: 'note' }));
  assert.equal(cardNeedsFront({ front: ' ' }), true);
  assert.equal(cardNeedsFront({ front: 'Why?' }), false);
});

test('a card without a front is kept but stays out of every deck and out of review', () => {
  const { db, cards } = setup();
  const card = cards.save(book('', 'A highlighted sentence'));
  assert.equal(card.front, '');
  assert.equal(inDeck(db, card.id), false);
  assert.equal(cards.setMemorizing(card.id, true), false);
  assert.equal(inDeck(db, card.id), false);
  assert.equal(Boolean(db.prepare('SELECT 1 FROM srs_state WHERE knowledge_id = ?').get(card.id)), false);
});

test('once it gets a front it can go into review', () => {
  const { db, cards } = setup();
  const card = cards.save(book('', 'A highlighted sentence'));
  const updated = cards.update(card.id, { front: 'What does the author claim?', back: card.back, sourceKind: 'book', sourceRef: card.sourceRef ?? undefined }, card.cardRevision ?? 0);
  assert.equal(updated.front, 'What does the author claim?');
  assert.equal(cards.setMemorizing(card.id, true), true);
  assert.equal(inDeck(db, card.id), true);
});

test('two front-less cards on the same page stay two cards; the same highlight twice stays one', () => {
  const { cards } = setup();
  const first = cards.save(book('', 'First sentence'));
  const second = cards.save(book('', 'Second sentence'));
  assert.notEqual(first.id, second.id);
  assert.equal(cards.save(book('', 'First sentence')).id, first.id);
});

test('a card with a front still goes into the chosen deck as before', () => {
  const { db, cards } = setup();
  const card = cards.save(book('What is this about?', 'A sentence'));
  assert.equal(inDeck(db, card.id), true);
});

test("the Cards list holds every card of its own book, newest first, and no other book's", () => {
  const { db, cards } = setup();
  const a = cards.save(book('', 'One'));
  db.prepare(`UPDATE knowledge SET created_at = '2020-01-01' WHERE id = ?`).run(a.id);
  const b = cards.save({ ...book('Q?', 'Two'), sourceRef: 'book:w1@src1#p=9' });
  cards.save(book('', 'Other book', 3, 'w2'));
  assert.deepEqual(cards.forWork('w1').map(card => card.id), [b.id, a.id]);
  assert.deepEqual(cards.forWork('w1%'), []);
});

test('the reader has a Cards panel, and selected text can be made into a card', () => {
  assert.ok(READER_CHROME_TABS.some(tab => tab.id === 'cards'));
  assert.ok(CONTEXT_ACTIONS.selection.some(action => action.id === 'makeCard'));
});

test('Arabic and English text for front-less cards and the small highlight bar', () => {
  const keys = ['highlightCardNoFrontWarning', 'highlightCardSavedNoFrontToast', 'highlightBarLabel', 'highlightBarMore', 'readerPanelCards', 'readerCardsHint', 'readerCardsEmpty',
    'readerCardsNeedFrontZero', 'readerCardsNeedFrontOne', 'readerCardsNeedFrontTwo', 'readerCardsNeedFrontFew', 'readerCardsNeedFrontMany', 'readerCardsNeedFrontOther', 'readerCardsAddHighlights', 'readerCardsAddedHighlights', 'readerCardsNoNewHighlights', 'readerCardsNoFront', 'readerCardsInReview',
    'readerCardsNotInReview', 'readerCardsSaveFront', 'readerCardsFrontSaved', 'readerCardsShowAll', 'readerCardsShowNeedFront', 'readerCardsGoTo'] as const;
  for (const lang of ['ar', 'en'] as const) for (const key of keys) assert.ok(translations[lang][key], `${lang}.${key}`);
  assert.equal(translations.en.highlightCardQuestionPlaceholder, 'What is this talking about?');
  assert.equal(translations.ar.highlightCardQuestionPlaceholder, 'ما الذي يتحدث عنه هذا؟');
  const t = (key: keyof typeof translations.en) => translations.en[key];
  assert.equal(needFrontLabel(150, 'en', t), '150 cards need a front');
  assert.equal(needFrontLabel(1, 'en', t), '1 card needs a front');
  const ar = (key: keyof typeof translations.ar) => translations.ar[key];
  assert.equal(needFrontLabel(2, 'ar', ar), 'بطاقتان تحتاجان إلى وجه');
  assert.equal(needFrontLabel(150, 'ar', ar), '١٥٠ بطاقةً تحتاج إلى وجه');
});
