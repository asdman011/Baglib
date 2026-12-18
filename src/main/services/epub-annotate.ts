/**
 * KEY-605: an exported EPUB copy that carries the reader's marks, so they survive outside BagLib.
 *
 * EPUB has no common format for a reader's own marks (unlike PDF annotations), so the copy carries them three ways:
 * 1. Highlights are coloured inside the text (see-through colours, so night mode stays readable). Arabic words are
 *    never cut in the middle, or their letters would stop joining.
 * 2. Notes are pop-up footnotes (EPUB 3) or plain links (EPUB 2) into an added notes chapter at the end, which also
 *    lists every mark, including any that could not be placed in the text.
 * 3. A hidden, complete copy (`META-INF/baglib-annotations.json`, W3C Web Annotation model with the original CFI) so
 *    BagLib or other tools can read the marks back.
 *
 * The original file is never touched: this works on bytes and returns new bytes. Copy-protected (DRM) or signed books
 * are returned unchanged, because rewriting them would break them. Research and decisions: KEY-605 and KEY-604.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { DOMParser } from '../lazy-libs';
import { COLOR_HEX } from '../../shared/material-save';
import { parseEpubLocation } from '../../shared/epub-marks';

const posix = path.posix;

export interface EpubExportMark {
  id: string;
  /** The stored location: a CFI, or the JSON location the reader saves (cfi, text, colour, style, occurrence…). */
  location: string;
  text: string;
  note: string;
  color: string | null;
  createdAt: string;
  updatedAt: string;
}

export type EpubAnnotateReason = 'protected' | 'unreadable' | 'too-large' | 'no-marks';

export interface EpubAnnotateResult {
  output: Uint8Array | null;
  reason?: EpubAnnotateReason;
  /** Marks coloured inside the text. */
  placed: number;
  /** Marks listed only in the notes chapter, because their place in the text could not be found. */
  notesOnly: number;
}

/** Books above this size are copied unchanged, so a huge book cannot exhaust the export worker's memory. */
export const EPUB_ANNOTATE_MAX_BYTES = 300 * 1024 * 1024;

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const FONT_OBFUSCATION = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);
const SKIPPED_TAGS = new Set(['head', 'script', 'style', 'title', 'svg', 'math']);

/** The notes chapter is written in the language the export was started in (like the export's README). */
const LABELS = {
  ar: { title: 'علاماتي وملاحظاتي', intro: 'أضاف بغلب هذا الفصل عند التصدير. فيه كل علاماتك وملاحظاتك على هذا الكتاب بترتيب ورودها.', notInText: 'لم يُعثر على موضعها في النص.', back: 'العودة إلى النص', note: 'ملاحظة' },
  en: { title: 'My marks and notes', intro: 'BagLib added this chapter when exporting. It lists all your marks and notes on this book in reading order.', notInText: 'Its place in the text could not be found.', back: 'Back to the text', note: 'Note' },
} as const;

const NAMED_COLORS: Record<string, [number, number, number]> = {
  yellow: [255, 213, 0], green: [52, 199, 89], blue: [10, 132, 255], red: [255, 69, 58], pink: [255, 55, 145], purple: [175, 82, 222], orange: [255, 149, 0],
};

function colorKey(color: string | null): string {
  const value = (color || '').trim().toLowerCase();
  if (COLOR_HEX[value] || NAMED_COLORS[value]) return value;
  if (/^#[0-9a-f]{6}$/u.test(value)) return `x${value.slice(1)}`;
  return 'amber';
}

function rgbOf(key: string): [number, number, number] {
  if (NAMED_COLORS[key]) return NAMED_COLORS[key];
  const hex = key.startsWith('x') ? `#${key.slice(1)}` : COLOR_HEX[key] || COLOR_HEX.amber;
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

const escapeXml = (value: string) => value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/** Letters and marks of the Arabic script, which join to their neighbours inside a word. */
const isArabicWordChar = (ch: string | undefined) => !!ch && /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/u.test(ch) && !/[،؛؟٪-٭۔]/u.test(ch);
const isMark = (ch: string | undefined) => !!ch && /\p{M}/u.test(ch);

/** Splits a CFI's top-level parts (`base,start,end`), ignoring commas inside `[...]` assertions. */
function splitCfi(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0, current = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '^') { current += ch + (inner[i + 1] ?? ''); i++; continue; }
    if (ch === '[') depth++;
    if (ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) { parts.push(current); current = ''; continue; }
    current += ch;
  }
  parts.push(current);
  return parts;
}

interface Step { index: number; offset?: number }
function parseSteps(pathText: string): Step[] | null {
  const steps: Step[] = [];
  const re = /\/(\d+)(?:\[[^\]]*\])?(?::(\d+))?/gyu;
  let match: RegExpExecArray | null;
  let consumed = 0;
  while ((match = re.exec(pathText))) {
    steps.push({ index: Number(match[1]), ...(match[2] !== undefined ? { offset: Number(match[2]) } : {}) });
    consumed = re.lastIndex;
  }
  // Allow a trailing text-location assertion such as `[;s=a]` or side bias only.
  return steps.length && consumed > 0 && /^(?:\[[^\]]*\])?$/u.test(pathText.slice(consumed)) ? steps : null;
}

interface ParsedCfi { spineIndex: number; start: Step[]; end: Step[] }
/** Parses the two shapes BagLib stores: `epubcfi(P,S,E)` and `epubcfi(START,END)` with END a full in-document path. */
export function parseRangeCfi(cfi: string): ParsedCfi | null {
  const inner = /^(?:epubcfi|cfi)\((.*)\)$/isu.exec(cfi.trim())?.[1];
  if (!inner) return null;
  const parts = splitCfi(inner);
  const [packagePath, docPath = ''] = parts[0].split('!');
  const pkg = parseSteps(packagePath);
  if (!pkg || pkg.length < 2 || pkg[0].index !== 6 || pkg[1].index % 2 !== 0) return null;
  const spineIndex = pkg[1].index / 2 - 1;
  if (parts.length === 3) {
    const parent = docPath ? parseSteps(docPath) : [];
    const start = parseSteps(parts[1]), end = parseSteps(parts[2]);
    if (!parent || !start || !end) return null;
    return { spineIndex, start: [...parent, ...start], end: [...parent, ...end] };
  }
  if (parts.length === 2) {
    const start = docPath ? parseSteps(docPath) : null, end = parseSteps(parts[1].includes('!') ? parts[1].split('!')[1] : parts[1]);
    return start && end ? { spineIndex, start, end } : null;
  }
  return null;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- linkedom's DOM types are loose; nodes are checked by nodeType. */
type DomNode = any;

/** Resolves a CFI path (from the root element) to a text node and offset, following EPUB CFI child-index rules. */
function resolvePoint(root: DomNode, steps: Step[]): { node: DomNode; offset: number } | null {
  let current: DomNode = root;
  // The first step addresses the root element's children: CFIs are counted from the document node.
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const children: DomNode[] = Array.from(current.childNodes || []);
    if (step.index % 2 === 0) {
      const elements = children.filter(child => child.nodeType === 1);
      const next = elements[step.index / 2 - 1];
      if (!next) return null;
      current = next;
      if (i === steps.length - 1) {
        // An element target: its start (offset 0 of its first text) is the best text position.
        const first = firstText(current);
        return first ? { node: first, offset: 0 } : null;
      }
      continue;
    }
    // Odd step: the text between element children (2k-1 = before the k-th element).
    const gap = (step.index - 1) / 2;
    let seen = 0;
    const texts: DomNode[] = [];
    for (const child of children) {
      if (child.nodeType === 1) { seen++; if (seen > gap) break; continue; }
      if (seen === gap && child.nodeType === 3) texts.push(child);
    }
    if (!texts.length) return null;
    let offset = step.offset ?? 0;
    for (const text of texts) {
      const length = String(text.data ?? '').length;
      if (offset <= length) return { node: text, offset };
      offset -= length;
    }
    const last = texts[texts.length - 1];
    return { node: last, offset: String(last.data ?? '').length };
  }
  return null;
}

function firstText(node: DomNode): DomNode | null {
  for (const child of Array.from(node.childNodes || []) as DomNode[]) {
    if (child.nodeType === 3 && String(child.data ?? '').length) return child;
    if (child.nodeType === 1) { const found = firstText(child); if (found) return found; }
  }
  return null;
}

interface TextIndex { nodes: DomNode[]; starts: number[]; flat: string }
function indexText(body: DomNode): TextIndex {
  const nodes: DomNode[] = [], starts: number[] = [];
  let flat = '';
  const walk = (node: DomNode) => {
    for (const child of Array.from(node.childNodes || []) as DomNode[]) {
      if (child.nodeType === 3) { nodes.push(child); starts.push(flat.length); flat += String(child.data ?? ''); }
      else if (child.nodeType === 1 && !SKIPPED_TAGS.has(String(child.localName || child.tagName || '').toLowerCase())) walk(child);
    }
  };
  walk(body);
  return { nodes, starts, flat };
}

const squeeze = (value: string) => value.replace(/[\s­​-‏ـ]+/gu, '');

/** Finds the n-th occurrence of `text` in the chapter, ignoring spacing differences. Returns flat offsets. */
function findByText(index: TextIndex, text: string, occurrence: number): [number, number] | null {
  const wanted = squeeze(text);
  if (!wanted) return null;
  let squeezed = '';
  const map: number[] = [];
  for (let i = 0; i < index.flat.length; i++) {
    const ch = index.flat[i];
    if (squeeze(ch) === '') continue;
    squeezed += ch;
    map.push(i);
  }
  let at = -1, from = 0;
  for (let n = 0; n <= occurrence; n++) {
    at = squeezed.indexOf(wanted, from);
    if (at < 0) return null;
    from = at + 1;
  }
  return [map[at], map[at + wanted.length - 1] + 1];
}

/** Moves the range outward so it never cuts an Arabic word, or a letter from its vowel marks. */
export function snapToWords(flat: string, start: number, end: number): [number, number] {
  let s = start, e = end;
  while (s > 0 && isMark(flat[s])) s--;
  if (s > 0 && isArabicWordChar(flat[s - 1]) && isArabicWordChar(flat[s])) while (s > 0 && isArabicWordChar(flat[s - 1])) s--;
  while (e < flat.length && isMark(flat[e])) e++;
  if (e > 0 && e < flat.length && isArabicWordChar(flat[e - 1]) && isArabicWordChar(flat[e])) while (e < flat.length && isArabicWordChar(flat[e])) e++;
  return [s, e];
}

interface PlannedMark {
  mark: EpubExportMark;
  number: number;
  colorKey: string;
  style: 'highlight' | 'underline' | 'strike';
  spineIndex: number | null;
  range: [number, number] | null;
  chapter?: string;
  text: string;
}

function readXml(source: string): DomNode {
  return new DOMParser().parseFromString(source, 'text/xml');
}

function serialize(doc: DomNode, original: string): string {
  let out = String(doc.toString());
  // Keep the original XML declaration spacing; linkedom drops the newline after it.
  if (/^\s*<\?xml/u.test(original) && !/^\s*<\?xml/u.test(out)) out = `<?xml version="1.0" encoding="utf-8"?>\n${out}`;
  return out;
}

function isProtected(files: Record<string, Uint8Array>): boolean {
  if (files['META-INF/rights.xml'] || files['META-INF/license.lcpl'] || files['META-INF/signatures.xml']) return true;
  const encryption = files['META-INF/encryption.xml'];
  if (!encryption) return false;
  const algorithms = [...strFromU8(encryption).matchAll(/Algorithm\s*=\s*"([^"]+)"/gu)].map(match => match[1]);
  return algorithms.some(algorithm => !FONT_OBFUSCATION.has(algorithm));
}

function annotationsCss(keys: Iterable<string>): string {
  const lines = [
    '/* Added by BagLib when exporting: your highlights and notes. */',
    '.baglib-hl { border-radius: 0.15em; -webkit-box-decoration-break: clone; box-decoration-break: clone; }',
    '.baglib-ul { background: none; text-decoration-line: underline; text-decoration-thickness: 0.12em; text-underline-offset: 0.2em; }',
    '.baglib-st { background: none; text-decoration-line: line-through; }',
    'a.baglib-noteref { font-size: 0.7em; vertical-align: super; line-height: 0; text-decoration: none; unicode-bidi: isolate; padding-inline: 0.1em; }',
    '.baglib-notes h1 { font-size: 1.4em; }',
    '.baglib-notes .baglib-intro { opacity: 0.75; font-size: 0.9em; }',
    '.baglib-notes .baglib-entry { margin-block: 1em; padding-inline-start: 0.8em; border-inline-start: 0.25em solid rgba(128, 128, 128, 0.5); }',
    '.baglib-notes blockquote { margin: 0; }',
    '.baglib-notes .baglib-note { margin-block: 0.3em 0; }',
    '.baglib-notes .baglib-missing { opacity: 0.7; font-size: 0.85em; }',
  ];
  for (const key of keys) {
    const [r, g, b] = rgbOf(key);
    lines.push(`.baglib-c-${key} { background-color: rgba(${r}, ${g}, ${b}, 0.35); text-decoration-color: rgb(${r}, ${g}, ${b}); }`);
    lines.push(`.baglib-entry.baglib-c-${key} { background: none; border-inline-start-color: rgb(${r}, ${g}, ${b}); }`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Returns the bytes of an EPUB copy that carries `marks`, or `output: null` with a reason when the copy must stay
 * unchanged. Never throws for a bad book: an unreadable one is reported as `unreadable`.
 */
export function annotateEpub(input: Uint8Array, marks: readonly EpubExportMark[], lang: 'ar' | 'en'): EpubAnnotateResult {
  const none = (reason: EpubAnnotateReason): EpubAnnotateResult => ({ output: null, reason, placed: 0, notesOnly: 0 });
  const usable = marks.filter(mark => mark.text.trim() || mark.note.trim());
  if (!usable.length) return none('no-marks');
  if (input.byteLength > EPUB_ANNOTATE_MAX_BYTES) return none('too-large');
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(input); } catch { return none('unreadable'); }
  if (isProtected(files)) return none('protected');
  try {
    return build(input, files, usable, lang);
  } catch {
    return none('unreadable');
  }
}

function build(input: Uint8Array, files: Record<string, Uint8Array>, marks: readonly EpubExportMark[], lang: 'ar' | 'en'): EpubAnnotateResult {
  const container = files['META-INF/container.xml'];
  const opfPath = container ? /full-path\s*=\s*"([^"]+)"/u.exec(strFromU8(container))?.[1] : undefined;
  if (!opfPath || !files[opfPath]) throw new Error('no-package');
  const opfSource = strFromU8(files[opfPath]);
  const opf = readXml(opfSource);
  const opfDir = posix.dirname(opfPath) === '.' ? '' : posix.dirname(opfPath);
  const resolveHref = (href: string) => posix.normalize(posix.join(opfDir, decodeURIComponent(href.split('#')[0])));
  const epub3 = Number.parseFloat(opf.documentElement.getAttribute('version') || '2') >= 3;
  const fixedLayout = /pre-paginated/u.test(opfSource);

  const manifest = new Map<string, { href: string; type: string }>();
  for (const item of Array.from(opf.getElementsByTagName('item')) as DomNode[]) {
    manifest.set(item.getAttribute('id'), { href: item.getAttribute('href') || '', type: item.getAttribute('media-type') || '' });
  }
  const spine = (Array.from(opf.getElementsByTagName('itemref')) as DomNode[]).map(ref => {
    const item = manifest.get(ref.getAttribute('idref'));
    return item ? resolveHref(item.href) : null;
  });

  // 1. Plan: where every mark goes.
  const planned: PlannedMark[] = marks.map((mark, i) => {
    const loc = parseEpubLocation(mark.location);
    const parsed = loc ? parseRangeCfi(loc.cfi.startsWith('/') ? `epubcfi(${loc.cfi})` : loc.cfi) : null;
    const spineIndex = parsed?.spineIndex ?? (loc?.sectionIndex ?? null);
    return {
      mark, number: i + 1, colorKey: colorKey(mark.color ?? loc?.color ?? null),
      style: loc?.style === 'underline' ? 'underline' : loc?.style === 'strike' ? 'strike' : 'highlight',
      spineIndex: spineIndex !== null && spineIndex >= 0 && spineIndex < spine.length ? spineIndex : null,
      range: null, chapter: loc?.chapter, text: mark.text || loc?.text || '',
    };
  });

  const docs = new Map<number, { doc: DomNode; source: string; index: TextIndex }>();
  const docAt = (spineIndex: number) => {
    if (docs.has(spineIndex)) return docs.get(spineIndex)!;
    const entry = spine[spineIndex];
    if (!entry || !files[entry]) return null;
    const source = strFromU8(files[entry]);
    const doc = readXml(source);
    const body = doc.getElementsByTagName('body')[0];
    if (!body) return null;
    const value = { doc, source, index: indexText(body) };
    docs.set(spineIndex, value);
    return value;
  };

  for (const item of planned) {
    if (item.spineIndex === null || !item.text.trim()) continue;
    const target = docAt(item.spineIndex);
    if (!target) continue;
    const loc = parseEpubLocation(item.mark.location);
    const parsed = loc ? parseRangeCfi(loc.cfi.startsWith('/') ? `epubcfi(${loc.cfi})` : loc.cfi) : null;
    let range: [number, number] | null = null;
    if (parsed) {
      const root = target.doc.documentElement;
      const start = resolvePoint(root, parsed.start), end = resolvePoint(root, parsed.end);
      const flatAt = (point: { node: DomNode; offset: number } | null) => {
        if (!point) return -1;
        const at = target.index.nodes.indexOf(point.node);
        return at < 0 ? -1 : target.index.starts[at] + point.offset;
      };
      const s = flatAt(start), e = flatAt(end);
      // Trust the position only when it still covers the words the reader marked.
      if (s >= 0 && e > s && squeeze(target.index.flat.slice(s, e)) === squeeze(item.text)) range = [s, e];
    }
    range ??= findByText(target.index, item.text, Math.max(0, (loc?.occurrence ?? 0)));
    if (range) item.range = snapToWords(target.index.flat, range[0], range[1]);
  }

  // Number the marks in reading order, so note [1] comes first in the book and in the notes chapter.
  const readingOrder = (a: PlannedMark, b: PlannedMark) => (a.spineIndex ?? 1e9) - (b.spineIndex ?? 1e9) || (a.range?.[0] ?? 1e12) - (b.range?.[0] ?? 1e12) || a.number - b.number;
  const ordered = [...planned].sort(readingOrder);
  ordered.forEach((item, i) => { item.number = i + 1; });

  // 2. Wrap marked text in every touched chapter, and add note links.
  const notesHref = posix.join(opfDir, uniqueName(files, opfDir, 'baglib-notes', '.xhtml'));
  const cssHref = posix.join(opfDir, uniqueName(files, opfDir, 'baglib-annotations', '.css'));
  const usedColors = new Set<string>();
  const refDocOf = new Map<number, string>();
  for (const [spineIndex, target] of docs) {
    const inDoc = planned.filter(item => item.spineIndex === spineIndex && item.range);
    if (!inDoc.length) continue;
    const docPath = spine[spineIndex]!;
    const docDir = posix.dirname(docPath);
    const toNotes = posix.relative(docDir, notesHref) || posix.basename(notesHref);
    const { doc, index } = target;
    for (let n = 0; n < index.nodes.length; n++) {
      const node = index.nodes[n];
      const nodeStart = index.starts[n], data = String(node.data ?? ''), nodeEnd = nodeStart + data.length;
      const covering = inDoc.filter(item => item.range![0] < nodeEnd && item.range![1] > nodeStart);
      if (!covering.length) continue;
      const cuts = new Set<number>([nodeStart, nodeEnd]);
      for (const item of covering) { cuts.add(Math.max(nodeStart, item.range![0])); cuts.add(Math.min(nodeEnd, item.range![1])); }
      const points = [...cuts].sort((a, b) => a - b);
      const parent = node.parentNode;
      const fragments: DomNode[] = [];
      for (let p = 0; p < points.length - 1; p++) {
        const [a, b] = [points[p], points[p + 1]];
        const piece = data.slice(a - nodeStart, b - nodeStart);
        if (!piece) continue;
        const over = covering.filter(item => item.range![0] <= a && item.range![1] >= b);
        if (!over.length || !piece.trim()) { fragments.push(doc.createTextNode(piece)); continue; }
        const top = over[over.length - 1];
        usedColors.add(top.colorKey);
        const span = doc.createElement('span');
        const styleClass = top.style === 'underline' ? ' baglib-ul' : top.style === 'strike' ? ' baglib-st' : '';
        span.setAttribute('class', `baglib-hl baglib-c-${top.colorKey}${styleClass}`);
        span.setAttribute('data-baglib-id', over.map(item => item.mark.id).join(' '));
        span.appendChild(doc.createTextNode(piece));
        fragments.push(span);
        // A note link goes right after the last piece of its mark (not in fixed-layout pages, which must not reflow).
        if (!fixedLayout) {
          for (const item of over) {
            if (item.range![1] !== b || !item.mark.note.trim()) continue;
            const link = doc.createElement('a');
            if (epub3) link.setAttribute('epub:type', 'noteref');
            link.setAttribute('class', 'baglib-noteref');
            link.setAttribute('id', `baglib-ref-${item.number}`);
            link.setAttribute('href', `${toNotes}#baglib-note-${item.number}`);
            link.appendChild(doc.createTextNode(`[${item.number}]`));
            fragments.push(link);
            refDocOf.set(item.number, docPath);
          }
        }
      }
      for (const fragment of fragments) parent.insertBefore(fragment, node);
      parent.removeChild(node);
    }
    const head = doc.getElementsByTagName('head')[0];
    if (head) {
      const link = doc.createElement('link');
      link.setAttribute('rel', 'stylesheet');
      link.setAttribute('type', 'text/css');
      link.setAttribute('href', posix.relative(docDir, cssHref) || posix.basename(cssHref));
      head.appendChild(link);
    }
    files[docPath] = strToU8(serialize(doc, target.source));
  }

  // 3. The notes chapter: every mark in reading order.
  const placed = planned.filter(item => item.range).length;
  const label = LABELS[lang];
  const notesDir = posix.dirname(notesHref);
  const entries = ordered.map(item => {
    usedColors.add(item.colorKey);
    const back = refDocOf.get(item.number);
    const tag = epub3 && back ? 'aside' : 'div';
    const typeAttr = epub3 && back ? ' epub:type="footnote"' : '';
    const quote = item.text.trim() ? `<blockquote dir="auto"><p dir="auto">${escapeXml(item.text.trim())}</p></blockquote>` : '';
    const note = item.mark.note.trim() ? `<p class="baglib-note" dir="auto"><b>${escapeXml(label.note)}:</b> ${escapeXml(item.mark.note.trim()).replace(/\n/gu, '<br/>')}</p>` : '';
    const missing = !item.range && item.text.trim() ? `<p class="baglib-missing">${escapeXml(label.notInText)}</p>` : '';
    const backLink = back ? `<p><a href="${escapeXml(posix.relative(notesDir, back) || posix.basename(back))}#baglib-ref-${item.number}">${escapeXml(label.back)}</a></p>` : '';
    return `<${tag}${typeAttr} id="baglib-note-${item.number}" class="baglib-entry baglib-c-${item.colorKey}"><p><b>[${item.number}]</b>${item.chapter ? ` <bdi>${escapeXml(item.chapter)}</bdi>` : ''}</p>${quote}${note}${missing}${backLink}</${tag}>`;
  });
  const notesXhtml = `<?xml version="1.0" encoding="utf-8"?>\n${epub3 ? '<!DOCTYPE html>\n' : ''}<html xmlns="${XHTML_NS}"${epub3 ? ' xmlns:epub="http://www.idpf.org/2007/ops"' : ''} xml:lang="${lang}" lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">\n<head><title>${escapeXml(label.title)}</title><link rel="stylesheet" type="text/css" href="${escapeXml(posix.relative(notesDir, cssHref) || posix.basename(cssHref))}"/></head>\n<body class="baglib-notes">${epub3 ? '<section epub:type="appendix">' : '<div>'}<h1>${escapeXml(label.title)}</h1><p class="baglib-intro">${escapeXml(label.intro)}</p>\n${entries.join('\n')}\n${epub3 ? '</section>' : '</div>'}</body>\n</html>\n`;
  files[notesHref] = strToU8(notesXhtml);
  files[cssHref] = strToU8(annotationsCss(usedColors));

  // 4. Declare the new files in the package, and put the notes chapter at the end of the reading order.
  const manifestEl = opf.getElementsByTagName('manifest')[0];
  const spineEl = opf.getElementsByTagName('spine')[0];
  const ids = new Set(manifest.keys());
  const freshId = (base: string) => { let id = base, n = 2; while (ids.has(id)) id = `${base}-${n++}`; ids.add(id); return id; };
  const notesId = freshId('baglib-notes'), cssId = freshId('baglib-annotations-css');
  const addItem = (id: string, href: string, type: string) => {
    const item = opf.createElement('item');
    item.setAttribute('id', id);
    item.setAttribute('href', opfDir ? posix.relative(opfDir, href) : href);
    item.setAttribute('media-type', type);
    manifestEl.appendChild(item);
  };
  addItem(notesId, notesHref, 'application/xhtml+xml');
  addItem(cssId, cssHref, 'text/css');
  const itemref = opf.createElement('itemref');
  itemref.setAttribute('idref', notesId);
  spineEl.appendChild(itemref);
  files[opfPath] = strToU8(serialize(opf, opfSource));

  // 5. The hidden, complete copy (W3C Web Annotation model), with the original positions.
  const originalSha256 = createHash('sha256').update(input).digest('hex');
  const collection = {
    '@context': 'http://www.w3.org/ns/anno.jsonld',
    type: 'AnnotationCollection',
    label: 'BagLib marks',
    generator: { name: 'BagLib' },
    'baglib:format': 1,
    'baglib:textChanged': true,
    'baglib:originalSha256': originalSha256,
    total: planned.length,
    items: planned.map(item => {
      const loc = parseEpubLocation(item.mark.location);
      return {
        id: `urn:baglib:mark:${item.mark.id}`,
        type: 'Annotation',
        motivation: item.mark.note.trim() ? 'commenting' : 'highlighting',
        created: item.mark.createdAt || undefined,
        modified: item.mark.updatedAt || undefined,
        ...(item.mark.note.trim() ? { body: { type: 'TextualBody', value: item.mark.note, format: 'text/plain' } } : {}),
        target: {
          source: item.spineIndex !== null ? spine[item.spineIndex] : undefined,
          selector: [
            ...(loc?.cfi ? [{ type: 'FragmentSelector', conformsTo: 'http://www.idpf.org/epub/linking/cfi/epub-cfi.html', value: loc.cfi }] : []),
            ...(item.text ? [{ type: 'TextQuoteSelector', exact: item.text }] : []),
          ],
        },
        'baglib:color': item.mark.color ?? loc?.color ?? null,
        'baglib:style': item.style,
        'baglib:placedInText': !!item.range,
        'baglib:noteNumber': item.number,
      };
    }),
  };
  files['META-INF/baglib-annotations.json'] = strToU8(`${JSON.stringify(collection, null, 2)}\n`);

  // 6. Repack: `mimetype` first and stored, as the EPUB format requires.
  // A fixed entry date keeps the copy byte-for-byte the same on every export of the same marks.
  const mtime = new Date('2000-01-01T00:00:00Z');
  const zippable: Zippable = {};
  if (files.mimetype) zippable.mimetype = [files.mimetype, { level: 0, mtime }];
  for (const [name, data] of Object.entries(files)) {
    if (name === 'mimetype') continue;
    zippable[name] = [data, { level: /\.(x?html?|xml|opf|ncx|css|json|txt|svg|js)$/iu.test(name) ? 6 : 0, mtime }];
  }
  return { output: zipSync(zippable), placed, notesOnly: planned.length - placed };
}

function uniqueName(files: Record<string, Uint8Array>, dir: string, base: string, ext: string): string {
  let name = `${base}${ext}`, n = 2;
  while (files[posix.join(dir, name)]) name = `${base}-${n++}${ext}`;
  return name;
}
