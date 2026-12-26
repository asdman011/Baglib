/**
 * ADR-012: unified saving of BagLib additions into library files. Pure logic shared by the main process (saving,
 * export) and the renderer (settings, export dialog); the PDF writing itself is `assets/pdf-editor/baglib_marks.py`.
 */
import { MARKER_INK, markerCorners } from './line-marker';
import { MARK_HEX, parseShapeMark, textStyleOf, thickRects, wordInk } from './pdf-markup';
import { commentPlace } from './reader-comments';

export const SAVE_MODES = ['after-change', 'interval', 'manual'] as const;
export type SaveMode = typeof SAVE_MODES[number];
export interface SavePolicy { mode: SaveMode; intervalMinutes: number }
/** The interval choices offered in Settings → Saving (KEY-605). */
export const SAVE_INTERVAL_PRESETS = [1, 5, 10, 30] as const;
export const DEFAULT_SAVE_POLICY: SavePolicy = { mode: 'after-change', intervalMinutes: 5 };
/** After-change mode waits this long after the last completed action, so a burst of actions is one write. */
export const AFTER_CHANGE_QUIET_MS = 1500;
export const BACKUP_RETENTION_MS = 24 * 60 * 60 * 1000;

export function validateSavePolicy(input: unknown): SavePolicy {
  const value = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const mode = SAVE_MODES.find(entry => entry === value.mode) ?? DEFAULT_SAVE_POLICY.mode;
  const minutes = Number(value.intervalMinutes);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 120) return { mode, intervalMinutes: DEFAULT_SAVE_POLICY.intervalMinutes };
  // An older free-typed interval moves to the nearest offered choice (a tie goes to the shorter one).
  const nearest = SAVE_INTERVAL_PRESETS.reduce<number>((best, preset) => Math.abs(preset - minutes) < Math.abs(best - minutes) ? preset : best, SAVE_INTERVAL_PRESETS[0]);
  return { mode, intervalMinutes: nearest };
}

/** What a material's file state is, as the reader shows it. */
export interface MaterialSaveStatus {
  supported: boolean;            // a PDF file of a library book
  writable: boolean;             // the PDF engine (pikepdf) is available
  signed?: boolean;              // carries a certificate signature, so BagLib does not write into it
  pending: boolean;              // BagLib additions differ from what was last written into the file
  lastSavedAt: string | null;
  incident: 'interrupted' | 'corrupt' | 'external-change' | null;
  backup: { path: string; expiresAt: string | null } | null;
}

export const ADDITION_KINDS = ['highlight', 'underline', 'strike', 'rect', 'oval', 'arrow', 'text', 'area', 'pin', 'note', 'question', 'stamp', 'measure', 'marker'] as const;
export type AdditionKind = typeof ADDITION_KINDS[number];
interface Box { x: number; y: number; width: number; height: number }
export interface Reply { text: string; created: string | null; modified: string | null }
export interface Addition {
  id: string; kind: AdditionKind; page: number; color?: string; colorId?: string;
  rects?: Box[]; box?: Box; from?: { x: number; y: number }; to?: { x: number; y: number };
  text?: string; quote?: string; rtl?: boolean; created: string | null; modified: string | null;
  stampId?: string; language?: 'ar' | 'en'; measurement?: import('./pdf-study-tools').Measurement;
  replacesPdfAnnotationId?: string;
  /** How strong the ink is, 0.1 to 1; left out where the reader never chose (the writer's own strength). */
  opacity?: number;
  /** The four corners of a drawn highlight, which may lie at a slant. */
  corners?: { x: number; y: number }[];
  replies: Reply[]; resolved: string | null;
}
export interface BookmarkAddition { id: string; page: number; title: string }
/** KEY-639: solid patches over what the modesty filter found, in percent of the page as shown. */
export interface PageCovers { page: number; boxes: { x: number; y: number; width: number; height: number }[] }
export interface AdditionsPayload { items: Addition[]; bookmarks: BookmarkAddition[]; ocrPages?: import('./types/ocr').OcrPageResult[]; covers?: PageCovers[] }

export const EMBED_OCR_ON_SAVE_KEY = 'save.embedOcrTextLayer.v1';
export const ocrEmbedPendingKey = (sourceId: string) => `ocrEmbedPending:${sourceId}`;
export const ocrEmbeddedPagesKey = (sourceId: string) => `ocrEmbeddedPages:${sourceId}`;

export const COLOR_HEX: Record<string, string> = { amber: '#f59e0b', emerald: '#10b981', rose: '#f43f5e', sky: '#0ea5e9', violet: '#8b5cf6' };

/** A knowledge row of the material, as read from the database (trashed rows are never passed). */
export interface MarkRow {
  id: string; type: string; location: string; createdAt: string | null; updatedAt: string | null;
  color: string | null; quote: string | null; note: string | null; question: string | null; label: string | null;
}
export interface CommentRow { knowledgeId: string; parentId: string | null; content: string; createdAt: string | null; updatedAt: string | null; resolvedAt: string | null }

const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/u;
const pageOf = (location: string): number | null => {
  if (/^\d+$/u.test(location)) return Number(location);
  try { const page = Number((JSON.parse(location) as { page?: unknown }).page); return Number.isInteger(page) && page > 0 ? page : null; } catch { return null; }
};
const rectsOf = (location: string): Box[] => {
  try {
    const rects = (JSON.parse(location) as { rects?: unknown }).rects;
    return Array.isArray(rects) ? rects.filter((rect): rect is Box => !!rect && typeof rect === 'object' && ['x', 'y', 'width', 'height'].every(key => Number.isFinite((rect as Record<string, unknown>)[key]))) : [];
  } catch { return []; }
};

/**
 * The additions BagLib writes into the PDF, from its own records: marks with a page, their comment threads as replies,
 * questions and page notes, and bookmarks. Notes without a page (study notes about the book) are not page additions.
 */
export function collectAdditions(rows: MarkRow[], comments: CommentRow[]): AdditionsPayload {
  const threads = new Map<string, CommentRow[]>();
  for (const comment of comments) threads.set(comment.knowledgeId, [...(threads.get(comment.knowledgeId) ?? []), comment]);
  const items: Addition[] = [], bookmarks: BookmarkAddition[] = [];
  for (const row of [...rows].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id))) {
    const page = pageOf(row.location);
    if (!page) continue;
    if (row.type === 'bookmark') { bookmarks.push({ id: row.id, page, title: row.label?.trim() || String(page) }); continue; }
    const thread = (threads.get(row.id) ?? []).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
    const tops = thread.filter(comment => !comment.parentId);
    const resolved = tops.length && tops.every(comment => comment.resolvedAt) ? tops.map(comment => comment.resolvedAt!).sort().at(-1)! : null;
    const common = { id: row.id, page, created: row.createdAt, modified: row.updatedAt ?? row.createdAt, replies: thread.map(comment => ({ text: comment.content, created: comment.createdAt, modified: comment.updatedAt ?? comment.createdAt })), resolved };
    if (row.type === 'highlight') {
      const rects = rectsOf(row.location);
      if (!rects.length) continue;
      const colorId = row.color && COLOR_HEX[row.color] ? row.color : 'amber';
      const kind = textStyleOf(row.location), { opacity, thickness } = kind === 'highlight' ? wordInk(row.location) : {};
      // With a strength of its own the file gets the page's very colour, so both look alike. Others stay as they were written.
      items.push({ ...common, kind, rects: thickRects(rects, thickness), colorId, color: opacity ? MARK_HEX[colorId as keyof typeof MARK_HEX] : COLOR_HEX[colorId], ...(opacity ? { opacity } : {}), ...(row.quote ? { quote: row.quote } : {}), ...(row.note ? { text: row.note } : {}) });
      continue;
    }
    const shape = parseShapeMark(row.location);
    // A drawn highlight is a highlight of the PDF too, with the ink the page shows (KEY-827).
    if (shape?.shape === 'marker') {
      if (shape.from && shape.to && shape.thickness && shape.ratio) items.push({ ...common, kind: 'marker', box: shape.box, corners: markerCorners({ from: shape.from, to: shape.to, thickness: shape.thickness, ratio: shape.ratio }), colorId: shape.color, color: MARKER_INK[shape.color] ?? MARKER_INK.amber, opacity: shape.opacity ?? 1, ...(row.note ? { text: row.note, rtl: RTL.test(row.note) } : {}) });
      continue;
    }
    if (shape) {
      const text = row.note ?? '';
      let replacesPdfAnnotationId: string | undefined;
      try {
        const rawReplaces = (JSON.parse(row.location) as { replacesPdfAnnotationId?: unknown }).replacesPdfAnnotationId;
        if (typeof rawReplaces === 'string' && rawReplaces) replacesPdfAnnotationId = rawReplaces;
      } catch { /* ignore */ }
      items.push({
        ...common,
        kind: shape.shape,
        ...(shape.shape === 'stamp' ? { stampId: shape.stampId, language: shape.language } : {}),
        ...(shape.measurement ? { measurement: shape.measurement } : {}),
        ...(replacesPdfAnnotationId ? { replacesPdfAnnotationId } : {}),
        box: shape.box,
        colorId: shape.color,
        color: COLOR_HEX[shape.color] ?? COLOR_HEX.amber,
        ...(shape.from && shape.to ? { from: shape.from, to: shape.to } : {}),
        ...(text ? { text, rtl: RTL.test(text) } : {}),
      });
      continue;
    }
    // A comment on words (KEY-514): the words are marked in its colour and the comment is the mark's text, as in Acrobat.
    const place = row.type === 'note' ? commentPlace({ type: 'note', location: row.location }) : null;
    if (place?.kind === 'text' && place.rects.length) {
      const rects = rectsOf(row.location);
      if (rects.length) { items.push({ ...common, kind: 'highlight', rects, colorId: place.color, color: COLOR_HEX[place.color] ?? COLOR_HEX.violet, ...(place.text ? { quote: place.text } : {}), ...(row.note ? { text: row.note, rtl: RTL.test(row.note) } : {}) }); continue; }
    }
    if (row.type === 'question') { items.push({ ...common, kind: 'question', text: row.question ?? row.note ?? '' }); continue; }
    if (row.type === 'note' || row.type === 'quote') items.push({ ...common, kind: 'note', text: row.note ?? row.quote ?? '' });
  }
  return { items, bookmarks };
}

/** Stable text of a payload: its digest tells whether the file already holds exactly these additions. */
export const additionsKey = (payload: AdditionsPayload) => JSON.stringify(payload);

export const EXPORT_CATEGORIES = ['textMarks', 'shapes', 'textBoxes', 'comments', 'replies', 'questions', 'bookmarks', 'pageNotes', 'stamps'] as const;
export type ExportCategory = typeof EXPORT_CATEGORIES[number];
const CATEGORY_OF: Record<AdditionKind, ExportCategory> = {
  highlight: 'textMarks', underline: 'textMarks', strike: 'textMarks', marker: 'textMarks', rect: 'shapes', oval: 'shapes', arrow: 'shapes', area: 'shapes',
  stamp: 'stamps', measure: 'shapes', text: 'textBoxes', pin: 'comments', note: 'pageNotes', question: 'questions',
};
export const categoryOf = (kind: AdditionKind) => CATEGORY_OF[kind];
export interface ExportOptions { categories: ExportCategory[]; pages?: { from: number; to: number } | null; colors?: string[] | null; kinds?: AdditionKind[] | null; covers?: PageCovers[] | null }

export function validateExportOptions(input: unknown): ExportOptions {
  const value = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const categories = Array.isArray(value.categories) ? EXPORT_CATEGORIES.filter(category => (value.categories as unknown[]).includes(category)) : [];
  const raw = value.pages as { from?: unknown; to?: unknown } | null | undefined;
  const from = Number(raw?.from), to = Number(raw?.to);
  const pages = raw && Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from ? { from, to } : null;
  const colors = Array.isArray(value.colors) ? value.colors.filter((color): color is string => typeof color === 'string' && color in COLOR_HEX) : null;
  const kinds = Array.isArray(value.kinds) ? ADDITION_KINDS.filter(kind => (value.kinds as unknown[]).includes(kind)) : null;
  return { categories, pages, colors: colors?.length ? colors : null, kinds: kinds?.length ? kinds : null, covers: validCovers(value.covers) };
}

const MAX_COVER_PAGES = 20_000, MAX_COVER_BOXES = 200;
/** Covers as the reader sent them: whole pages and numbers only, boxes kept inside the page. */
export function validCovers(input: unknown): PageCovers[] | null {
  if (!Array.isArray(input) || !input.length) return null;
  const out: PageCovers[] = [];
  for (const entry of input.slice(0, MAX_COVER_PAGES)) {
    const page = Number((entry as PageCovers)?.page);
    if (!Number.isInteger(page) || page < 1 || !Array.isArray((entry as PageCovers).boxes)) continue;
    const boxes = (entry as PageCovers).boxes.slice(0, MAX_COVER_BOXES).flatMap(box => {
      const [x, y, width, height] = [box?.x, box?.y, box?.width, box?.height].map(Number);
      if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return [];
      const left = Math.min(100, Math.max(0, x)), top = Math.min(100, Math.max(0, y));
      return [{ x: left, y: top, width: Math.min(100 - left, width), height: Math.min(100 - top, height) }];
    });
    if (boxes.length) out.push({ page, boxes });
  }
  return out.length ? out : null;
}

/**
 * Only what the user chose. Everything else is left out of the payload, so the writer — which first removes all
 * BagLib-owned annotations — never puts it in the exported file. Replies are dropped (with their resolved state)
 * unless "replies" is chosen.
 */
export function filterForExport(payload: AdditionsPayload, options: ExportOptions): AdditionsPayload {
  const chosen = new Set(options.categories);
  const inPages = (page: number) => !options.pages || (page >= options.pages.from && page <= options.pages.to);
  const items = payload.items.filter(item => chosen.has(categoryOf(item.kind)) && inPages(item.page)
    && (!options.colors || !item.colorId || options.colors.includes(item.colorId))
    && (!options.kinds || options.kinds.includes(item.kind)))
    .map(item => chosen.has('replies') ? item : { ...item, replies: [], resolved: null });
  const covers = options.covers?.filter(cover => inPages(cover.page));
  return { items, bookmarks: chosen.has('bookmarks') ? payload.bookmarks.filter(bookmark => inPages(bookmark.page)) : [], ...(covers?.length ? { covers } : {}) };
}
