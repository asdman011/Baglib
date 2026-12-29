import { validateQuestion, type QuestionKind, type QuestionPayload } from '../practice';
export const CARD_SOURCE_KINDS = ['book', 'quran', 'hadith', 'poetry', 'note', 'term', 'person'] as const;
export type CardSourceKind = typeof CARD_SOURCE_KINDS[number];
export const CARD_NOTE_TYPES = ['stock-basic', 'stock-cloze'] as const;
export type CardNoteTypeId = typeof CARD_NOTE_TYPES[number];

const MAX_CARD_TEXT = 20_000;
const MAX_CARD_FIELD = 500;

export interface SaveCardInput {
  questionKind?: QuestionKind;
  payload?: QuestionPayload;
  front: string;
  back: string;
  sourceKind: CardSourceKind;
  sourceRef?: string;
  sourceLabel?: string;
  language?: string;
  /** Only for cards from a library book. */
  workId?: string;
  /** Optional note type override ('stock-basic' | 'stock-cloze'). */
  noteTypeId?: CardNoteTypeId;
  /** Optional target deck id; falls back to the default memorization deck when omitted. */
  deckId?: string;
  /** Optional existing tags (e.g. 'ai-generated') stored in knowledge_tag. */
  tags?: string[];
}

export interface KnowledgeCard {
  id: string;
  questionKind?: QuestionKind;
  payload?: QuestionPayload;
  cardRevision?: number;
  front: string;
  back: string;
  sourceKind: CardSourceKind;
  sourceRef: string | null;
  sourceLabel: string | null;
  language: string | null;
  workId: string | null;
  memorizing: boolean;
  aiGenerated?: boolean;
  createdAt: string;
  noteId?: string | null;
  ord?: number | null;
}

/** A note or highlight kept after its book was deleted. */
export interface PreservedKnowledge {
  id: string;
  bookTitle: string;
  type: string;
  text: string;
  createdAt: string;
}

export const DECK_SOURCES = ['notes', 'highlights', 'quran', 'hadith', 'poetry'] as const;
export type DeckSource = typeof DECK_SOURCES[number];

export interface DeckInput {
  name: string;
  sources: DeckSource[];
  memorize: boolean;
}

export interface CardDeck {
  id: string;
  name: string;
  cards: number;
}

export interface DeckResult {
  deck: CardDeck;
  added: number;
  /** Texts too long to be a card. They are left out, never shortened. */
  skipped: number;
}

/** KEY-318: a deck straight from a range of ayahs (Hafs). The back of each card is the pack text, exact. */
export interface AyahDeckInput {
  name: string;
  surah: number;
  from: number;
  to: number;
  memorize: boolean;
}

export function validateAyahDeckInput(input: unknown, ayahCounts: readonly number[]): AyahDeckInput {
  const { name, surah, from, to, memorize } = (input ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || name.length > 200) throw new Error('invalid-request');
  if (!Number.isInteger(surah) || (surah as number) < 1 || (surah as number) > ayahCounts.length) throw new Error('invalid-request');
  const last = ayahCounts[(surah as number) - 1];
  if (!Number.isInteger(from) || !Number.isInteger(to) || (from as number) < 1 || (to as number) < (from as number) || (to as number) > last) throw new Error('invalid-request');
  return { name: name.trim(), surah: surah as number, from: from as number, to: to as number, memorize: memorize === true };
}

export function validateDeckInput(input: unknown): DeckInput {
  const { name, sources, memorize } = (input ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || name.length > 200) throw new Error('invalid-request');
  if (!Array.isArray(sources) || !sources.length || sources.some(source => !DECK_SOURCES.includes(source))) throw new Error('invalid-request');
  return { name: name.trim(), sources: [...new Set(sources)] as DeckSource[], memorize: memorize === true };
}

export interface KnowledgeCardsAPI {
  recordAttempt(input: import('../practice').PracticeInput): Promise<import('../practice').PracticeAttempt>;
  judgeAttempt(input: import('../practice').JudgeAttemptInput): Promise<import('../practice').PracticeAttempt>;
  listAttempts(query?: import('../practice').AttemptQuery): Promise<import('../practice').PracticeAttempt[]>;
  clearPracticeHistory(confirmed: boolean): Promise<void>;
  update(id: string, input: SaveCardInput, expectedRevision: number): Promise<KnowledgeCard>;
  decks(): Promise<CardDeck[]>;
  generateDeck(input: DeckInput): Promise<DeckResult>;
  /** KEY-318: one card per ayah in the range; rejects with quran-not-installed when the pack is missing. */
  generateAyahDeck(input: AyahDeckInput): Promise<DeckResult>;
  /** KEY-319: rejects with hadith-not-installed or hadith-range-empty. */
  generateHadithDeck(input: import('../hadith-deck').HadithDeckInput): Promise<DeckResult>;
  /** Resolves false when the save dialog is cancelled. */
  exportDeck(id: string): Promise<boolean>;
  reviewQueue(deckId?: string | null): Promise<import('../srs').ReviewQueue>;
  gradeReview(input: import('../srs').GradeReviewInput): Promise<import('../srs').ReviewQueue>;
  /** REV-11: takes the last answer back; rejects with nothing-to-undo or undo-changed. */
  undoReview(): Promise<import('../srs').ReviewQueue>;
  deckTree(): Promise<import('../srs').DeckTreeNode[]>;
  createDeck(input: import('../srs').SaveDeckInput): Promise<import('../srs').DeckItem>;
  createFilteredDeck(input: import('../srs').SaveFilteredDeckInput): Promise<import('../srs').DeckItem>;
  renameDeck(id: string, name: string): Promise<import('../srs').DeckItem>;
  moveDeck(id: string, parentId: string | null): Promise<import('../srs').DeckItem>;
  deleteDeck(id: string, confirmWithCards?: boolean): Promise<boolean>;
  /** REV-04: its cards move to the deck `keepIn`, or are deleted with it (null). */
  deleteDeckAndCards(id: string, keepIn: string | null): Promise<boolean>;
  undoDeleteDeck(): Promise<boolean>;
  getCard(id: string): Promise<KnowledgeCard | null>;
  /** How many cards a practice deck with this search would hold. */
  countSearch(search: string): Promise<number>;
  assignPreset(deckId: string, presetId: string | null): Promise<import('../srs').DeckItem>;
  listPresets(): Promise<import('../srs').SrsPreset[]>;
  savePreset(input: import('../srs').SaveSrsPresetInput): Promise<import('../srs').SrsPreset>;
  copyPreset(id: string, newName?: string): Promise<import('../srs').SrsPreset>;
  deletePreset(id: string): Promise<boolean>;
  buryCard(cardId: string, deckId?: string | null): Promise<import('../srs').ReviewQueue>;
  buryNoteSiblings(cardId: string, deckId?: string | null): Promise<import('../srs').ReviewQueue>;
  unbury(deckId?: string | null, cardId?: string | null): Promise<import('../srs').ReviewQueue>;
  suspendCard(cardId: string, suspended: boolean, deckId?: string | null): Promise<import('../srs').ReviewQueue>;
  forgetCard(cardId: string, deckId?: string | null): Promise<import('../srs').ReviewQueue>;
  setDueDate(cardId: string, days: number, deckId?: string | null): Promise<import('../srs').ReviewQueue>;
  getBalance(): Promise<import('../srs-balance').SrsBalance>;
  setBalance(balance: import('../srs-balance').SrsBalance): Promise<import('../srs-balance').SrsBalance>;
  getRolloverHour(): Promise<number>;
  setRolloverHour(hour: number): Promise<number>;
  deckOverview(deckId: string): Promise<import('../srs').DeckOverviewData>;
  studiedToday(deckId?: string | null): Promise<import('../srs').StudiedTodayStats>;
  updateDeckMeta(input: import('../srs').UpdateDeckMetaInput): Promise<import('../srs').DeckItem>;
  assignPresetToSubtree(deckId: string, presetId: string | null): Promise<number>;
  getCollectionOptions(): Promise<import('../srs-options').SrsCollectionOptions>;
  setCollectionOptions(
    patch: Partial<import('../srs-options').SrsCollectionOptions>,
  ): Promise<import('../srs-options').SrsCollectionOptions>;
  customStudy(
    input: import('../srs').CustomStudyInput,
  ): Promise<{ deckId: string; createdFiltered: boolean; count: number }>;
  rebuildFilteredDeck(deckId: string): Promise<import('../srs').DeckItem>;
  emptyFilteredDeck(deckId: string): Promise<import('../srs').DeckItem>;
  reschedulePreset(presetId: string): Promise<{ updated: number }>;
  cardInfo(cardId: string): Promise<import('../srs').CardInfoData | null>;
  list(query?: { search?: string; offset?: number }): Promise<KnowledgeCard[]>;
  browse(query?: import('../revision-browser').RevisionBrowseQuery): Promise<import('../revision-browser').RevisionBrowseResult>;
  bulkAction(input: import('../revision-browser').RevisionBulkAction): Promise<import('../revision-browser').RevisionBulkResult>;
  save(input: SaveCardInput): Promise<KnowledgeCard>;
  listPreserved(): Promise<PreservedKnowledge[]>;
  remove(id: string): Promise<boolean>;
  setMemorizing(id: string, memorizing: boolean): Promise<boolean>;
  /** KEY-651: every card made from this book, newest first, with or without a front. */
  forWork(workId: string): Promise<KnowledgeCard[]>;
}

const optionalField = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > MAX_CARD_FIELD) throw new Error('invalid-request');
  return value;
};

/** KEY-651: a card without a front is kept in its book's card list and never goes to review until it gets one. */
export const cardNeedsFront = (card: Pick<KnowledgeCard, 'front'>): boolean => !card.front.trim();

/** Text is kept exactly as given, because sacred text must stay verbatim. */
export function validateCardInput(input: unknown): SaveCardInput {
  const value = (input ?? {}) as Record<string, unknown>;
  const { front, back, sourceKind } = value;
  if (typeof front !== 'string' || front.length > MAX_CARD_TEXT) throw new Error('invalid-request');
  if (typeof back !== 'string' || back.length > MAX_CARD_TEXT) throw new Error('invalid-request');
  // KEY-651: a question card from a book may wait for its front (it stays out of review until it has one); every other card needs a front.
  if (!front.trim() && !(sourceKind === 'book' && back.trim() && value.noteTypeId !== 'stock-cloze')) throw new Error('invalid-request');
  if (!CARD_SOURCE_KINDS.includes(sourceKind as CardSourceKind)) throw new Error('invalid-request');
  if (['quran','hadith','poetry'].includes(sourceKind as string) && (value.questionKind && value.questionKind !== 'recall' || value.payload)) throw new Error('invalid-request');
  const tags = Array.isArray(value.tags)
    ? value.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0 && t.length <= 64).map(t => t.trim()).slice(0, 20)
    : undefined;
  let noteTypeId: CardNoteTypeId | undefined;
  if (value.noteTypeId !== undefined && value.noteTypeId !== null && value.noteTypeId !== '') {
    if (typeof value.noteTypeId !== 'string' || !CARD_NOTE_TYPES.includes(value.noteTypeId as CardNoteTypeId)) {
      throw new Error('invalid-request');
    }
    noteTypeId = value.noteTypeId as CardNoteTypeId;
  }
  const deckId = optionalField(value.deckId);
  return {
    ...validateQuestion(value.questionKind, value.payload),
    front,
    back,
    sourceKind: sourceKind as CardSourceKind,
    sourceRef: optionalField(value.sourceRef),
    sourceLabel: optionalField(value.sourceLabel),
    language: optionalField(value.language),
    workId: optionalField(value.workId),
    ...(noteTypeId ? { noteTypeId } : {}),
    ...(deckId ? { deckId } : {}),
    ...(tags?.length ? { tags } : {}),
  };
}
