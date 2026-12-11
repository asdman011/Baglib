import type { Database } from 'better-sqlite3';
import type { FeedKnowledgeAnchor } from '../../../shared/feed';
import type { SaveCardInput } from '../../../shared/types/knowledge-cards';
import { CardDeckService } from '../card-decks';

/**
 * Flashcards from Feed highlights (KEY-618). Each Feed highlight, quote or note becomes one review card in the
 * spaced-repetition system, in a deck the user names (by default "Feed"). The card asks you to recall what you marked:
 * - a passage with your own note: the passage on the front, your note on the back;
 * - a passage alone: its opening words on the front, the whole passage on the back;
 * - a note alone: the article (and video time) on the front, your note on the back.
 * Cards use the existing "note" card kind and remember their Feed record (`feed-knowledge:<id>`), so making cards
 * again only adds the new ones. No schema change.
 */
export const FEED_CARD_REF_PREFIX = 'feed-knowledge:';
const CUE_WORDS = 8;

function cue(text: string): string | null {
  const words = text.trim().split(/\s+/u);
  return words.length > CUE_WORDS + 3 ? `${words.slice(0, CUE_WORDS).join(' ')} …` : null;
}

function clock(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** The card for one Feed record, or null when it has nothing to recall. */
export function feedKnowledgeCard(k: FeedKnowledgeAnchor): SaveCardInput | null {
  const quoted = (k.quotedText || '').trim();
  const note = (k.noteContent || '').trim();
  const title = (k.feedItemTitle || '').trim();
  const base = { sourceKind: 'note' as const, sourceRef: `${FEED_CARD_REF_PREFIX}${k.id}`, sourceLabel: title.slice(0, 500) || undefined };
  if (quoted && note) return { ...base, front: quoted, back: note };
  if (quoted) {
    const opening = cue(quoted);
    return { ...base, front: opening ?? (title ? `«${title}»` : quoted), back: quoted };
  }
  if (note) {
    const at = k.anchorKind === 'timestamp' ? clock(k.timestampSeconds) : '';
    const front = [title ? `«${title}»` : '', at].filter(Boolean).join(' · ');
    return front ? { ...base, front, back: note } : null;
  }
  return null;
}

export function existingFeedCardRefs(db: Database): Set<string> {
  const rows = db
    .prepare(
      `SELECT c.source_ref AS ref FROM card_detail c JOIN knowledge k ON k.id = c.knowledge_id
       WHERE k.deleted_at IS NULL AND c.source_ref LIKE ?`,
    )
    .all(`${FEED_CARD_REF_PREFIX}%`) as { ref: string }[];
  return new Set(rows.map((r) => r.ref));
}

/** Makes review cards from Feed records into the named deck; records that already have a card are skipped. */
export function makeFeedFlashcards(
  db: Database,
  entries: FeedKnowledgeAnchor[],
  deckName: string,
): { deckName: string; added: number; alreadyMade: number; skipped: number } {
  const name = deckName.trim().slice(0, 200) || 'Feed';
  const existing = existingFeedCardRefs(db);
  const drafts: SaveCardInput[] = [];
  let alreadyMade = 0;
  for (const entry of entries) {
    const card = feedKnowledgeCard(entry);
    if (!card) continue;
    if (existing.has(card.sourceRef!)) {
      alreadyMade += 1;
      continue;
    }
    drafts.push(card);
  }
  if (drafts.length === 0) return { deckName: name, added: 0, alreadyMade, skipped: 0 };
  const result = new CardDeckService(db).generateFromDrafts(name, drafts, true);
  return { deckName: result.deck.name, added: drafts.length - result.skipped, alreadyMade, skipped: result.skipped };
}
