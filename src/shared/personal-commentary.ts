export const COMMENTARY_KINDS = ['reflection', 'question', 'research', 'cross-reference', 'insight', 'academic'] as const;
export type CommentaryKind = typeof COMMENTARY_KINDS[number];

const MAX_TEXT = 100_000;
// An ayah, some ayahs or a hadith, by its number in the research database or by its own address (KEY-902); with `#w3-5` it is about those of its words (`passage-words.ts`).
const REFERENCE = /^(quran:(?:(?:hafs|warsh):)?\d{1,3}:\d{1,3}(?:-\d{1,3})?(?:#w[1-9]\d{0,2}(?:-[1-9]\d{0,2})?)?|(?:hadith:\d{1,12}|sunnah:[A-Za-z][\w-]{0,60}:\d{1,4}:[^\s\[\]|#%]{1,180})(?:#[wt][1-9]\d{0,3}(?:-[1-9]\d{0,3})?)?)$/u;

export interface CommentaryEntry {
  id: string;
  /** Profile-qualified Quran target, hadith id or hadith address. Legacy unqualified Quran targets belong to Hafs. */
  reference: string;
  kind: CommentaryKind;
  text: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface CommentaryInput {
  id?: string;
  reference: string;
  kind: CommentaryKind;
  text: string;
  expectedRevision?: number;
}

export interface CommentaryAPI {
  list(reference: string): Promise<CommentaryEntry[]>;
  search(query: string): Promise<CommentaryEntry[]>;
  save(input: CommentaryInput): Promise<CommentaryEntry>;
  remove(id: string): Promise<boolean>;
}

export const validCommentaryReference = (value: unknown): value is string => typeof value === 'string' && REFERENCE.test(value);

export function validateCommentary(input: unknown): CommentaryInput {
  const { id, reference, kind, text, expectedRevision } = (input ?? {}) as Record<string, unknown>;
  if (!validCommentaryReference(reference) || !COMMENTARY_KINDS.includes(kind as CommentaryKind)) throw new Error('invalid-request');
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw new Error('invalid-request');
  if (id !== undefined && (typeof id !== 'string' || !/^[\w-]{1,180}$/u.test(id))) throw new Error('invalid-request');
  if (expectedRevision !== undefined && !Number.isSafeInteger(expectedRevision)) throw new Error('invalid-request');
  return { id: id as string | undefined, reference, kind: kind as CommentaryKind, text, expectedRevision: expectedRevision as number | undefined };
}

/** Earlier Quran comments used Hafs numbering without naming its profile. */
export function commentaryReferenceKey(reference: string): string {
  return reference.replace(/^quran:(\d)/u, 'quran:hafs:$1');
}

/** The kind of a personal comment, from where it is kept; null for a note. */
export const commentaryKindOf = (sourceRef?: string): CommentaryKind | null => sourceRef?.startsWith('commentary:') ? COMMENTARY_KINDS.find(kind => sourceRef.endsWith(`:${kind}`)) ?? null : null;
