import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type Database from 'better-sqlite3';
import { createTestDatabase } from '../helpers/test-db';
import { DeckRepository } from '../../src/main/database/repositories/deck.repository';
import { CardNoteRepository } from '../../src/main/database/repositories/card-note.repository';
import { RevisionBrowserService } from '../../src/main/services/revision-browser.service';
import { SrsService } from '../../src/main/services/srs';
import { ensureExampleDeck, EXAMPLE_DECK_ID, removeExampleDeck } from '../../src/renderer/components/tours/example-deck';
import { translations, type TranslationKey } from '../../src/renderer/translations';

describe('The example deck of the Review guide (KEY-810)', () => {
  let db: Database.Database, decks: DeckRepository, notes: CardNoteRepository, browser: RevisionBrowserService;
  const words = (lang: 'en' | 'ar') => (key: TranslationKey) => translations[lang][key] as string;
  const cards = () => browser.browse({ deckId: EXAMPLE_DECK_ID, limit: 500 }).items;
  beforeEach(() => {
    db = createTestDatabase();
    decks = new DeckRepository(db); notes = new CardNoteRepository(db); browser = new RevisionBrowserService(db);
    const srs = new SrsService(db);
    Object.assign(globalThis, { window: { dispatchEvent: () => true, electronAPI: {
      knowledgeCards: { deckTree: async () => srs.deckTree(), createDeck: async (input: never) => decks.createDeck(input), browse: async (query: never) => browser.browse(query), bulkAction: async (input: never) => browser.bulkAction(input), deleteDeck: async (id: string, confirmed: boolean) => decks.deleteDeck(id, confirmed) },
      cardNotes: { saveNote: async (input: never) => notes.saveNote(input) },
    } } });
  });
  afterEach(() => { db.close(); Reflect.deleteProperty(globalThis, 'window'); });

  it('has four cards that are ready to review, and is made only once', async () => {
    await ensureExampleDeck(words('en'));
    await ensureExampleDeck(words('ar'));
    for (const card of [1, 2, 3, 4]) assert.ok(cards().some(row => row.front === translations.en[`exampleCard${card}Front` as TranslationKey] && row.back.endsWith(translations.en[`exampleCard${card}Back` as TranslationKey] as string)), `card ${card}`);
    assert.equal(new SrsService(db).deckTree().find(deck => deck.id === EXAMPLE_DECK_ID)?.newCount, 4);
    assert.equal(decks.getDeck(EXAMPLE_DECK_ID)?.name, 'Example deck');
  });

  it('goes with its cards, touches no other deck, and can come back', async () => {
    const own = decks.createDeck({ name: 'Mine' });
    notes.saveNote({ noteTypeId: 'stock-basic', fields: { Front: 'q', Back: 'a' }, deckId: own.id });
    await ensureExampleDeck(words('ar'));
    await removeExampleDeck();
    assert.equal(decks.getDeck(EXAMPLE_DECK_ID), null);
    assert.equal(browser.browse({ limit: 500 }).items.length, 1);
    await ensureExampleDeck(words('ar'));
    assert.equal(cards().length, 4);
  });

  it('stays when the person put a card of their own in it', async () => {
    await ensureExampleDeck(words('en'));
    notes.saveNote({ noteTypeId: 'stock-basic', fields: { Front: 'mine', Back: 'a' }, deckId: EXAMPLE_DECK_ID });
    await removeExampleDeck();
    assert.ok(decks.getDeck(EXAMPLE_DECK_ID));
    assert.deepEqual(cards().map(card => card.front), ['mine']);
  });
});
