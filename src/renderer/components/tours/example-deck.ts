import type { TranslationKey } from '../../translations';
import type { DeckTreeNode } from '../../../shared/srs';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';

/**
 * KEY-810: a small deck to practise on, made when someone starts the guide of Review. It is an ordinary deck with ordinary
 * cards, made and scheduled like any other, and it can be deleted with one press at the end of the guide. Its id is fixed,
 * so asking for the guide again brings the same deck and never a second one.
 */
export const EXAMPLE_DECK_ID = 'baglib-example-deck';
const CARDS: readonly [front: TranslationKey, back: TranslationKey][] = [
  ['exampleCard1Front', 'exampleCard1Back'], ['exampleCard2Front', 'exampleCard2Back'],
  ['exampleCard3Front', 'exampleCard3Back'], ['exampleCard4Front', 'exampleCard4Back'],
];
/** Tells the example cards from any card the person puts in the same deck. */
const EXAMPLE_TAG = 'baglib-example';
type Translate = (key: TranslationKey) => string;

const flat = (nodes: DeckTreeNode[]): DeckTreeNode[] => nodes.flatMap(node => [node, ...flat(node.children)]);
const changed = () => window.dispatchEvent(new CustomEvent(KNOWLEDGE_CARD_SAVED));

export async function ensureExampleDeck(t: Translate): Promise<void> {
  const { knowledgeCards, cardNotes } = window.electronAPI;
  if (flat(await knowledgeCards.deckTree()).some(deck => deck.id === EXAMPLE_DECK_ID)) return;
  await knowledgeCards.createDeck({ id: EXAMPLE_DECK_ID, name: t('exampleDeckName'), description: t('exampleDeckAbout') });
  for (const [front, back] of CARDS) {
    await cardNotes.saveNote({ noteTypeId: 'stock-basic', fields: { Front: t(front), Back: t(back) }, deckId: EXAMPLE_DECK_ID, tags: [EXAMPLE_TAG] });
  }
  changed();
}

/** Deletes the example cards, and the deck with them. A deck that also holds a card of the person's own is kept, with that card. */
export async function removeExampleDeck(): Promise<void> {
  const { knowledgeCards } = window.electronAPI;
  const { items } = await knowledgeCards.browse({ deckId: EXAMPLE_DECK_ID, limit: 500 });
  const examples = items.filter(card => card.tags.includes(EXAMPLE_TAG));
  if (examples.length) await knowledgeCards.bulkAction({ action: 'delete', cardIds: examples.map(card => card.id), confirmed: true });
  if (examples.length === items.length) await knowledgeCards.deleteDeck(EXAMPLE_DECK_ID, true);
  changed();
}
