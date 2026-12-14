/**
 * BagLib modesty filter (KEY-624): the detection rules of HaramBlur 0.6.14, reused with the owner's permission
 * (see docs/features/modesty-filter/PLAN.md). Pure functions only, so main, the engine page and tests share them.
 */

export const MODESTY_SETTING = 'modesty.filter.v1';

/** Detector models (YOLO-style, 3 classes) and the nudity classifier, as decrypted from HaramBlur 0.6.14. */
export const MODESTY_MODELS = {
  large: { file: 'detector-640.tflite', source: '284e48c9ce57.bin', size: 640 },
  medium: { file: 'detector-416.tflite', source: '5631f16686ad.bin', size: 416 },
  small: { file: 'detector-320.tflite', source: '877e548af0ae.bin', size: 320 },
  nsfw: { file: 'nsfw-224.tflite', source: '62973e4442df.bin', size: 224 },
} as const;
export type ModestyDetectorModel = 'large' | 'medium' | 'small';

/** Detector classes: 0 woman, 1 man, 2 a third class (not used for gender blur), as HaramBlur's filter reads them. */
export const CLASS_FEMALE = 0;
export const CLASS_MALE = 1;
const DETECTOR_CLASSES = 3;
const MAX_DETECTED = 70;
const IOU_THRESHOLD = 0.7;
/** Letterbox fill, 114/255, as in HaramBlur. */
export const LETTERBOX_FILL = 114 / 255;

export interface ModestySettings {
  enabled: boolean;
  blurFemale: boolean;
  blurMale: boolean;
  nudity: boolean;
  /** 0.1 (relaxed) … 1 (strict); HaramBlur's default is 0.4. */
  strictness: number;
  /** Blur only the faces (true) or the whole picture (false). */
  facesOnly: boolean;
  blurAmount: number;
  model: ModestyDetectorModel;
}

export const DEFAULT_MODESTY_SETTINGS: ModestySettings = {
  enabled: true, blurFemale: true, blurMale: false, nudity: true, strictness: 0.4, facesOnly: true, blurAmount: 30, model: 'large',
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function normalizeModestySettings(raw: unknown): ModestySettings {
  const value = raw && typeof raw === 'object' ? raw as Partial<ModestySettings> : {};
  const d = DEFAULT_MODESTY_SETTINGS;
  const bool = (v: unknown, fallback: boolean) => typeof v === 'boolean' ? v : fallback;
  const num = (v: unknown, fallback: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
  return {
    enabled: bool(value.enabled, d.enabled),
    blurFemale: bool(value.blurFemale, d.blurFemale),
    blurMale: bool(value.blurMale, d.blurMale),
    nudity: bool(value.nudity, d.nudity),
    strictness: num(value.strictness, d.strictness, 0.1, 1),
    facesOnly: bool(value.facesOnly, d.facesOnly),
    blurAmount: num(value.blurAmount, d.blurAmount, 4, 60),
    model: value.model === 'medium' || value.model === 'small' ? value.model : 'large',
  };
}

/** HaramBlur's object score threshold for a strictness: 0.48 at 0.1, 0.45 at 0.4, 0.40 at 1. */
export function objectScoreThreshold(strictness: number): number {
  const s = Number.isFinite(strictness) ? clamp(strictness, 0.1, 1) : 0.4;
  if (s <= 0.4) return round3(lerp(0.48, 0.45, (s - 0.1) / 0.3));
  return round3(lerp(0.45, 0.4, (s - 0.4) / 0.6));
}

export interface Letterbox { size: number; gain: number; padX: number; padY: number; width: number; height: number }

/** Where a picture of width × height lands inside a size × size model input (scaled down or up, centred). */
export function letterbox(width: number, height: number, size: number): Letterbox {
  const gain = Math.min(size / height, size / width);
  const w = Math.round(width * gain), h = Math.round(height * gain);
  return { size, gain, padX: Math.floor((size - w) / 2), padY: Math.floor((size - h) / 2), width: w, height: h };
}

/** RGBA pixels of the letterboxed picture (size × size) into the model's NHWC float input. */
export function rgbaToInput(rgba: Uint8ClampedArray | Uint8Array, size: number, box: Letterbox): Float32Array {
  const out = new Float32Array(size * size * 3).fill(LETTERBOX_FILL);
  for (let y = box.padY; y < box.padY + box.height; y++) {
    for (let x = box.padX; x < box.padX + box.width; x++) {
      const p = (y * size + x), i = p * 4, o = p * 3;
      out[o] = rgba[i] / 255; out[o + 1] = rgba[i + 1] / 255; out[o + 2] = rgba[i + 2] / 255;
    }
  }
  return out;
}

export interface Detection { x: number; y: number; w: number; h: number; score: number; cls: number }

const iou = (a: Detection, b: Detection) => {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return a.w <= 0 || a.h <= 0 || b.w <= 0 || b.h <= 0 ? 0 : inter / union;
};

/**
 * Detector output `[1, 4+classes, anchors]` (cx, cy, w, h, class scores) to boxes in model pixels, best first, after
 * HaramBlur's NMS (IoU 0.7, at most 70 boxes, classes compared together).
 */
export function decodeDetections(output: Float32Array, threshold: number, classes = DETECTOR_CLASSES): Detection[] {
  const channels = 4 + classes;
  if (output.length % channels !== 0) throw Error(`Detector output ${output.length} is not divisible by ${channels}`);
  const n = output.length / channels;
  const found: (Detection & { index: number })[] = [];
  for (let i = 0; i < n; i++) {
    let cls = 0, score = output[4 * n + i];
    for (let c = 1; c < classes; c++) { const s = output[(4 + c) * n + i]; if (s > score) { score = s; cls = c; } }
    if (!(score > threshold)) continue;
    const w = output[2 * n + i], h = output[3 * n + i];
    found.push({ index: i, score, cls, x: output[i] - w / 2, y: output[n + i] - h / 2, w, h });
  }
  found.sort((a, b) => b.score - a.score || a.index - b.index);
  const kept: Detection[] = [];
  for (const d of found) {
    if (kept.length >= MAX_DETECTED) break;
    if (!kept.some(k => iou(d, k) >= IOU_THRESHOLD)) kept.push({ x: d.x, y: d.y, w: d.w, h: d.h, score: d.score, cls: d.cls });
  }
  return kept;
}

/** Which classes to blur, exactly as HaramBlur's filter: women only → class 0; men only → class 1; both → 0 and 1. */
export function wantedClass(cls: number, blurFemale: boolean, blurMale: boolean): boolean {
  const female = cls === CLASS_FEMALE, male = cls === CLASS_MALE;
  if (blurFemale && blurMale) return female || male;
  if (blurFemale) return female;
  if (blurMale) return male;
  return false;
}

/** Model-pixel boxes back to picture pixels, clipped to the picture. */
export function toPicture(boxes: Detection[], box: Letterbox, width: number, height: number): Detection[] {
  const k = 1 / (box.gain || 1);
  return boxes.map(d => {
    const x = clamp((d.x - box.padX) * k, 0, width), y = clamp((d.y - box.padY) * k, 0, height);
    return { ...d, x, y, w: clamp(d.w * k, 0, width - x), h: clamp(d.h * k, 0, height - y) };
  }).filter(d => d.w > 1 && d.h > 1);
}

const NSFW_CLASSES = ['Drawing', 'Hentai', 'Neutral', 'Porn', 'Sexy'] as const;

/** HaramBlur's nudity rule over the top-3 classes of the 224 classifier. Video uses a lower strictness. */
export function nsfwVerdict(probabilities: ArrayLike<number>, strictness: number, video = false): boolean {
  const s = clamp(video ? strictness * 0.3 + 0.17 : strictness, 0.1, 0.6);
  const table = [
    { nsfw: false, thresh: 0.5 },
    { nsfw: true, thresh: 0.5 + (1 - s) * 0.7 },
    { nsfw: false, thresh: 0.5 + s * 0.5 },
    { nsfw: true, thresh: 0.1 + (1 - s) * 0.5 },
    { nsfw: true, thresh: 0.1 + (1 - s) * 0.6 },
  ];
  const top = Array.from({ length: NSFW_CLASSES.length }, (_, id) => ({ id, p: probabilities[id] ?? 0 })).sort((a, b) => b.p - a.p).slice(0, 3);
  let bad = 0, good = 0;
  for (const { id, p } of top) {
    if (table[id].nsfw) bad = Math.max(bad, p - table[id].thresh); else good = Math.max(good, p - table[id].thresh);
  }
  const points: [number, number][] = [[0.1, 0.93], [0.29, 0.911], [0.4, 0.9], [0.6, 0.88]];
  let i = 1;
  while (i < points.length - 1 && s > points[i][0]) i++;
  const [x0, y0] = points[i - 1], [x1, y1] = points[i];
  const hentaiLimit = s === x1 ? y1 : y0 + (y1 - y0) * (s - x0) / (x1 - x0);
  const hentai = top.find(t => t.id === 1)?.p ?? 0;
  return bad - good >= 0.15 || hentai >= hentaiLimit;
}

export type ModestyVerdict = 'clear' | 'face' | 'nsfw' | 'error';

export interface ModestyResult {
  verdict: ModestyVerdict;
  width: number;
  height: number;
  /** Boxes to blur, in picture pixels (faces of the blurred gender). */
  boxes: Detection[];
  ms?: number;
  error?: string;
}

/** Grow a face box by a share of its size on each side (headscarf, hair, chin), clipped to the picture. */
export function padBox(d: Detection, width: number, height: number, share = 0.2): Detection {
  const dx = d.w * share, dy = d.h * share;
  const x = Math.max(0, d.x - dx), y = Math.max(0, d.y - dy);
  return { ...d, x, y, w: Math.min(width, d.x + d.w + dx) - x, h: Math.min(height, d.y + d.h + dy) - y };
}

/**
 * Per-book choice of the modesty filter in the reader (KEY-654, the user, 2026-12-12). Arabic books seldom have pictures
 * of people, so the filter is off for them unless the reader turns it on in the reader's menu; English books and
 * magazines (in any language) keep it on. The choice is kept per book under this key: { [bookId]: on }.
 */
export const MODESTY_BOOKS_SETTING = 'modesty.books.v1';

export interface ModestyBook {
  id?: string;
  language?: string | null;
  title?: string | null;
  workType?: string;
  workTypeId?: string;
  digitalFormat?: string | null;
  filePath?: string | null;
}

const ARABIC_LANGUAGE = /^(ar|ara|arb)(\b|[-_])|arabic|عرب/i;
const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/gu;
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/gu;

/** Whether this book is a PDF (by recorded format, else by file extension). */
export function isPdfBook(book: ModestyBook): boolean {
  const format = typeof book.digitalFormat === 'string' ? book.digitalFormat.trim().toLowerCase() : '';
  if (format === 'pdf') return true;
  if (format) return false;
  return typeof book.filePath === 'string' && /\.pdf$/i.test(book.filePath.trim());
}

/** An Arabic book: by its recorded language, else by the script of its title. */
export function isArabicBook(book: ModestyBook): boolean {
  const language = typeof book.language === 'string' ? book.language.trim() : '';
  if (language) return ARABIC_LANGUAGE.test(language);
  const title = book.title ?? '';
  const arabic = title.match(ARABIC_LETTER)?.length ?? 0, latin = title.match(LATIN_LETTER)?.length ?? 0;
  return arabic > 0 && arabic >= latin;
}

/**
 * Whether the filter runs for a book when the reader has not chosen:
 * - PDFs: off by default regardless of detected language or periodical type (KEY-685).
 * - Other book formats (e.g. EPUB): on, except for Arabic books that are not magazines (KEY-654).
 */
export function modestyDefaultForBook(book: ModestyBook, periodical: boolean): boolean {
  if (isPdfBook(book)) return false;
  return periodical || !isArabicBook(book);
}

/** The reader's choice for this book, else the default. */
export function bookModestyOn(choices: unknown, book: ModestyBook, periodical: boolean): boolean {
  const chosen = book.id && choices && typeof choices === 'object' ? (choices as Record<string, unknown>)[book.id] : undefined;
  return typeof chosen === 'boolean' ? chosen : modestyDefaultForBook(book, periodical);
}
