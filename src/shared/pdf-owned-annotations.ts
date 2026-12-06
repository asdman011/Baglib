import { AnnotationMode, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';

/**
 * ADR-012: BagLib writes its marks into the PDF as annotations authored "BagLib". BagLib's own reader already draws
 * those marks from its database (where they are editable), so its renderers skip them; other viewers show them.
 * Annotations from anywhere else are drawn as before.
 */
export const BAGLIB_AUTHOR = 'BagLib';
const OWNED_SUBTYPES = new Set(['Highlight', 'Underline', 'StrikeOut', 'Square', 'Circle', 'Line', 'FreeText', 'Text', 'Stamp', 'Polygon']);
const MARKUP_SUBTYPES = new Set([
  'Highlight',
  'Underline',
  'StrikeOut',
  'Squiggly',
  'Square',
  'Circle',
  'Polygon',
  'Line',
  'Ink',
  'Caret',
  'FreeText',
  'Text',
]);

export type EmbeddedMarkupSubtype =
  | 'Highlight'
  | 'Underline'
  | 'StrikeOut'
  | 'Squiggly'
  | 'Square'
  | 'Circle'
  | 'Polygon'
  | 'Line'
  | 'Ink'
  | 'Caret'
  | 'FreeText'
  | 'Text';
export type EmbeddedMarkKind = 'markup' | 'freetext' | 'pin';
export type EmbeddedMarkupStyle = 'highlight' | 'underline' | 'strike';
export type EmbeddedColorName = 'amber' | 'emerald' | 'rose' | 'sky' | 'violet';

export interface PdfEmbeddedReply {
  author?: string;
  content: string;
  modificationDate?: string;
}

export interface PdfEmbeddedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfEmbeddedMark {
  id: string;
  pdfAnnotationId: string;
  page: number;
  kind: EmbeddedMarkKind;
  subtype: EmbeddedMarkupSubtype;
  style: EmbeddedMarkupStyle;
  rects: PdfEmbeddedRect[];
  color: EmbeddedColorName;
  colorHex?: string;
  author?: string;
  noteContent?: string;
  modificationDate?: string;
  replies?: PdfEmbeddedReply[];
}

export interface RawPdfAnnotation {
  id?: string;
  subtype?: string;
  rect?: readonly number[] | Float32Array;
  quadPoints?: readonly number[] | Float32Array | null;
  color?: readonly number[] | Uint8ClampedArray | null;
  hidden?: boolean;
  titleObj?: { str?: string } | null;
  contentsObj?: { str?: string } | null;
  richText?: { str?: string } | null;
  inReplyTo?: string | null;
  replyType?: string | null;
  name?: string | null;
  borderStyle?: { width?: number } | null;
  modificationDate?: string | null;
}

export interface PdfAnnotationViewport {
  width: number;
  height: number;
  convertToViewportRectangle(rect: number[]): number[];
}

const SEMANTIC_RGB: ReadonlyArray<{ id: EmbeddedColorName; rgb: readonly [number, number, number] }> = [
  { id: 'amber', rgb: [0xFA, 0xCC, 0x15] },
  { id: 'emerald', rgb: [0x34, 0xD3, 0x99] },
  { id: 'rose', rgb: [0xFB, 0x71, 0x85] },
  { id: 'sky', rgb: [0x38, 0xBD, 0xF8] },
  { id: 'violet', rgb: [0xA7, 0x8B, 0xFA] },
];

const clampPercent = (value: number): number => Math.max(0, Math.min(100, value));

function normalizeAnnotationText(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const normalized = raw.replace(/\r\n|\r/g, '\n').trim();
  return normalized || undefined;
}

function toPercentRect(
  rawRect: readonly number[],
  viewport: PdfAnnotationViewport,
  minHitSize = 0.2,
  allowThinExpansion = false,
): PdfEmbeddedRect | null {
  if (rawRect.length < 4 || !viewport.width || !viewport.height) return null;
  const converted = viewport.convertToViewportRectangle([rawRect[0], rawRect[1], rawRect[2], rawRect[3]]);
  if (!converted || converted.length < 4) return null;
  let left = clampPercent((Math.min(converted[0], converted[2]) / viewport.width) * 100);
  let right = clampPercent((Math.max(converted[0], converted[2]) / viewport.width) * 100);
  let top = clampPercent((Math.min(converted[1], converted[3]) / viewport.height) * 100);
  let bottom = clampPercent((Math.max(converted[1], converted[3]) / viewport.height) * 100);
  let width = right - left;
  let height = bottom - top;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (allowThinExpansion) {
    if (width < minHitSize) {
      const cx = (left + right) / 2;
      left = clampPercent(cx - minHitSize / 2);
      right = clampPercent(left + minHitSize);
      left = clampPercent(right - minHitSize);
      width = right - left;
    }
    if (height < minHitSize) {
      const cy = (top + bottom) / 2;
      top = clampPercent(cy - minHitSize / 2);
      bottom = clampPercent(top + minHitSize);
      top = clampPercent(bottom - minHitSize);
      height = bottom - top;
    }
  }
  if (width < 0.2 || height < 0.2) return null;
  return {
    x: Number(left.toFixed(3)),
    y: Number(top.toFixed(3)),
    width: Number(width.toFixed(3)),
    height: Number(height.toFixed(3)),
  };
}

function mapAnnotationColor(color: readonly number[] | Uint8ClampedArray | null | undefined): { color: EmbeddedColorName; colorHex?: string } {
  if (!color || color.length < 3) return { color: 'amber' };
  const [r, g, b] = [Math.round(color[0]), Math.round(color[1]), Math.round(color[2])].map(v => Math.max(0, Math.min(255, v)));
  const hex = `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  let best: EmbeddedColorName = 'amber';
  let bestDist = Infinity;
  for (const candidate of SEMANTIC_RGB) {
    const dr = r - candidate.rgb[0];
    const dg = g - candidate.rgb[1];
    const db = b - candidate.rgb[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate.id;
    }
  }
  return { color: best, colorHex: hex };
}

/**
 * Extracts clickable/selectable annotations authored by external PDF software
 * (Acrobat, Preview, Foxit, Zotero, Chrome, etc.), including text markups,
 * shape highlights (Square/Circle/Polygon/Line), FreeText text boxes, Text sticky notes,
 * and IRT reply threads, skipping BagLib's own DB-backed annotations.
 */
export function extractForeignMarkupAnnotations(
  pageNumber: number,
  rawAnnotations: readonly RawPdfAnnotation[],
  viewport: PdfAnnotationViewport,
): PdfEmbeddedMark[] {
  const repliesByParent = new Map<string, PdfEmbeddedReply[]>();
  for (const ann of rawAnnotations) {
    if (!ann || ann.hidden) continue;
    if (ann.titleObj?.str === BAGLIB_AUTHOR) continue;
    if (!ann.inReplyTo || ann.replyType === 'Group') continue;
    const content = normalizeAnnotationText(ann.contentsObj?.str) ?? normalizeAnnotationText(ann.richText?.str);
    if (!content) continue;
    const parentId = String(ann.inReplyTo);
    const author = ann.titleObj?.str?.trim() || undefined;
    const modificationDate = ann.modificationDate?.trim() || undefined;
    const list = repliesByParent.get(parentId) ?? [];
    list.push({
      content,
      ...(author ? { author } : {}),
      ...(modificationDate ? { modificationDate } : {}),
    });
    repliesByParent.set(parentId, list);
  }

  const result: PdfEmbeddedMark[] = [];
  for (let index = 0; index < rawAnnotations.length; index++) {
    const ann = rawAnnotations[index];
    if (!ann || ann.hidden) continue;
    if (!ann.subtype || !MARKUP_SUBTYPES.has(ann.subtype)) continue;
    if (ann.titleObj?.str === BAGLIB_AUTHOR) continue;
    if (ann.inReplyTo && ann.replyType !== 'Group') continue;

    const rects: PdfEmbeddedRect[] = [];
    const quadPoints = ann.quadPoints;
    if (quadPoints && quadPoints.length >= 8) {
      for (let i = 0; i + 7 < quadPoints.length; i += 8) {
        const xs = [quadPoints[i], quadPoints[i + 2], quadPoints[i + 4], quadPoints[i + 6]];
        const ys = [quadPoints[i + 1], quadPoints[i + 3], quadPoints[i + 5], quadPoints[i + 7]];
        const mapped = toPercentRect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], viewport);
        if (mapped) rects.push(mapped);
      }
    }
    const allowThin = ann.subtype === 'Line' || ann.subtype === 'Ink' || ann.subtype === 'Caret' || ann.subtype === 'Text' || ann.subtype === 'Square';
    if (rects.length === 0 && ann.rect && ann.rect.length >= 4) {
      const mapped = toPercentRect([ann.rect[0], ann.rect[1], ann.rect[2], ann.rect[3]], viewport, 0.8, allowThin);
      if (mapped) rects.push(mapped);
    }
    if (rects.length === 0) continue;

    const subtype = ann.subtype as EmbeddedMarkupSubtype;
    const kind: EmbeddedMarkKind = subtype === 'FreeText' ? 'freetext' : subtype === 'Text' ? 'pin' : 'markup';
    const style: EmbeddedMarkupStyle = subtype === 'StrikeOut' ? 'strike' : (subtype === 'Underline' || subtype === 'Squiggly') ? 'underline' : 'highlight';
    const pdfAnnotationId = ann.id ? String(ann.id) : `annot-${index}`;
    const rawColor = mapAnnotationColor(ann.color);
    const { color, colorHex } = subtype === 'FreeText' && ann.color && ann.color.length >= 3 && ann.color[0] > 240 && ann.color[1] > 240 && ann.color[2] > 240
      ? { color: 'rose' as EmbeddedColorName, colorHex: rawColor.colorHex }
      : rawColor;
    const author = ann.titleObj?.str?.trim() || undefined;
    const noteContent = normalizeAnnotationText(ann.contentsObj?.str) ?? normalizeAnnotationText(ann.richText?.str);
    const modificationDate = ann.modificationDate?.trim() || undefined;
    const replies = repliesByParent.get(pdfAnnotationId);

    result.push({
      id: `embedded:${pageNumber}:${pdfAnnotationId}`,
      pdfAnnotationId,
      page: pageNumber,
      kind,
      subtype,
      style,
      rects,
      color,
      ...(colorHex ? { colorHex } : {}),
      ...(author ? { author } : {}),
      ...(noteContent ? { noteContent } : {}),
      ...(modificationDate ? { modificationDate } : {}),
      ...(replies && replies.length ? { replies } : {}),
    });
  }
  return result;
}

export function isEmbeddedMarkLocation(location: string): {
  embedded: true;
  kind?: EmbeddedMarkKind;
  pdfAnnotationId?: string;
  author?: string;
  colorHex?: string;
  replies?: PdfEmbeddedReply[];
} | null {
  if (!location || !location.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(location) as Record<string, unknown>;
    if (parsed && parsed.embedded === true) {
      const kind = parsed.kind === 'freetext' || parsed.kind === 'pin' || parsed.kind === 'markup' ? parsed.kind : undefined;
      const rawReplies = Array.isArray(parsed.replies)
        ? parsed.replies.filter((r): r is PdfEmbeddedReply => Boolean(r && typeof r === 'object' && typeof (r as PdfEmbeddedReply).content === 'string'))
        : undefined;
      return {
        embedded: true,
        ...(kind ? { kind } : {}),
        ...(typeof parsed.pdfAnnotationId === 'string' ? { pdfAnnotationId: parsed.pdfAnnotationId } : {}),
        ...(typeof parsed.author === 'string' && parsed.author.trim() ? { author: parsed.author.trim() } : {}),
        ...(typeof parsed.colorHex === 'string' ? { colorHex: parsed.colorHex } : {}),
        ...(rawReplies && rawReplies.length ? { replies: rawReplies } : {}),
      };
    }
  } catch { /* ignore invalid JSON */ }
  return null;
}

export function embeddedIdOfLocation(location: string): string | null {
  if (!location || !location.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(location) as Record<string, unknown>;
    if (typeof parsed.replacesPdfAnnotationId === 'string' && parsed.replacesPdfAnnotationId) return parsed.replacesPdfAnnotationId;
    if (typeof parsed.embeddedId === 'string' && parsed.embeddedId) return parsed.embeddedId;
    if (typeof parsed.pdfAnnotationId === 'string' && parsed.pdfAnnotationId) return parsed.pdfAnnotationId;
  } catch { /* ignore invalid JSON */ }
  return null;
}

export async function renderWithoutOwned(
  document: PDFDocumentProxy,
  page: PDFPageProxy,
  hiddenIds?: ReadonlySet<string>,
): Promise<{ annotationMode: number }> {
  try {
    const annotations = await page.getAnnotations({ intent: 'display' }) as { id: string; subtype: string; titleObj?: { str?: string } }[];
    let hidden = 0;
    for (const annotation of annotations) {
      const isOwned = annotation.titleObj?.str === BAGLIB_AUTHOR && OWNED_SUBTYPES.has(annotation.subtype);
      const isHiddenExternal = Boolean(hiddenIds?.has(annotation.id));
      if (!isOwned && !isHiddenExternal) {
        const storage = document.annotationStorage as unknown as { has?: (k: string) => boolean; remove?: (k: string) => void } | undefined;
        if (storage?.has?.(annotation.id)) storage.remove?.(annotation.id);
        continue;
      }
      document.annotationStorage.setValue(annotation.id, { noView: true });
      hidden++;
    }
    return { annotationMode: hidden ? AnnotationMode.ENABLE_STORAGE : AnnotationMode.ENABLE };
  } catch { return { annotationMode: AnnotationMode.ENABLE }; }
}
