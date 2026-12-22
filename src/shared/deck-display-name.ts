/**
 * KEY-707: the default deck is stored as "Memorization" (id 'memorization'). Until the user renames
 * it, screens show it in the interface language instead of that stored English name.
 */
export const DEFAULT_DECK_ID = 'memorization';
const DEFAULT_DECK_STORED_NAME = 'Memorization';

export function deckDisplayName(deck: { id: string; name: string }, defaultLabel: string): string {
  return deck.id === DEFAULT_DECK_ID && deck.name === DEFAULT_DECK_STORED_NAME ? defaultLabel : deck.name;
}
