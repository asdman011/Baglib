import { parseEpubLocation } from './epub-marks';
import { parseShapeMark, type Box } from './pdf-markup';

/**
 * Comments of a book (KEY-514). A comment is a `note` item of the book; its place and what belongs to the place are in
 * `location` (no schema change):
 * - on words: `comment: true`, `text` (the words), `color`, with `rects` (PDF) or `cfi` (EPUB);
 * - on a place of a PDF page: a pin (see pdf-markup);
 * - on both: `status`, and `noteId` when the comment is also a note of the notes log (its expanded view).
 * Replies are the item's comment threads (ADR-010).
 */
export const COMMENT_STATUSES = ['none', 'accepted', 'cancelled', 'completed', 'rejected'] as const;
export type CommentStatus = typeof COMMENT_STATUSES[number];
export const COMMENT_COLORS = ['amber', 'emerald', 'rose', 'sky', 'violet'] as const;
export const DEFAULT_COMMENT_COLOR = 'violet';

const read = (location: string): Record<string, unknown> | null => {
  if (!location.startsWith('{')) return null;
  try { const value: unknown = JSON.parse(location); return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null; } catch { return null; }
};

/** The colour kept with the place, when there is one. */
export function locationColor(location: string): string | null {
  const color = read(location)?.color;
  return typeof color === 'string' && (COMMENT_COLORS as readonly string[]).includes(color) ? color : null;
}

/** The place with some of its values changed; the others are kept as they are. `undefined` removes one. */
export function patchLocation(location: string, patch: Record<string, unknown>): string {
  const value = read(location) ?? (/^(?:epub)?cfi\(/iu.test(location.trim()) ? { cfi: location.trim() } : { page: Number(location) || 1 });
  const next: Record<string, unknown> = { ...value, ...patch };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  return JSON.stringify(next);
}

export interface CommentPlace { kind: 'text' | 'pin'; color: string; status: CommentStatus; noteId: string | null; text: string; rects: Box[] }

/** What makes an item a comment on the page, or null for any other item. */
export function commentPlace(item: { knowledgeType?: string; type?: string; location: string }): CommentPlace | null {
  // A comment that was edited in the Notes screen is kept as a study note; it is still the comment on these words.
  if (!['note', 'study_note'].includes(item.knowledgeType ?? item.type ?? '')) return null;
  const value = read(item.location);
  if (!value || value.embedded === true) return null;
  const shape = parseShapeMark(item.location);
  const pin = shape?.shape === 'pin';
  const rects = Array.isArray(value.rects) ? (value.rects as Box[]) : [];
  const words = typeof value.text === 'string' ? value.text : '';
  if (!pin && (shape || !(rects.length || (words && parseEpubLocation(item.location))))) return null;
  return {
    kind: pin ? 'pin' : 'text',
    color: locationColor(item.location) ?? (pin ? shape.color : DEFAULT_COMMENT_COLOR),
    status: COMMENT_STATUSES.find(status => status === value.status) ?? 'none',
    noteId: typeof value.noteId === 'string' && value.noteId ? value.noteId : null,
    text: words,
    rects,
  };
}

/** A note's Markdown as the words of a comment, without the link to its place. */
export function noteAsComment(markdown: string): string {
  return markdown
    .replace(/^\s*\[\[book:[^\]]*\]\]\s*$/gmu, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/gu, '$1').replace(/\[\[([^\]]*)\]\]/gu, '$1')
    .replace(/^[ \t]{0,3}(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)/gmu, '')
    .replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/gu, '$2').replace(/<\/?(?:u|sup|sub|mark)>/giu, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!~>|])/gu, '$1')
    .replace(/\n{3,}/gu, '\n\n').trim();
}
