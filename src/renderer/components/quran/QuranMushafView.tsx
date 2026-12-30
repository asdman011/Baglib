'use client';

import type { PassageHighlight } from '../../hooks/usePassageHighlights';
import { compareWords, parseQuranHighlight, wordInRange, type WordRef } from '../../../shared/passage-highlights';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { QuranAyahTheme, QuranMushafPage } from '../../../shared/types/quran';
import { QuranNoteMarks, QuranRibbons, QuranThemeTitles } from './QuranPageMarks';
import { closerPage, PAGE_SPACE } from './quran-page-frame';
import { pageLines, regionBoxes, regionPath, type Box, type LineBand, type PageFrame, type WordBox } from './quran-regions';
import { wordNoted, type QuranNoteMark } from './useQuranNotes';
import type { QuranPlaceMark } from './useQuranPlaces';
import type { TranslationKey } from '../../translations';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Location = { surah: number; ayah: number; word?: number; wordText?: string; range?: { start: WordRef; end: WordRef } };
interface QuranMushafViewProps {
  page: QuranMushafPage;
  surahs: { number: number; count: number; arabic?: string; name?: string }[];
  t: Translate;
  lang: 'ar' | 'en';
  dir: 'rtl' | 'ltr';
  selectedAyah: Location | null;
  /** The ayah pressed, or the words dragged over (`range`), with where they are in the window. */
  onSelectAyah: (selection: Location | null, at?: Box) => void;
  cardSource?: { script: string; tafsir: string };
  activeAudio?: Location & { isPlaying: boolean; activeWordIndex: number | null } | null;
  onContextAyah?: (reference: Location, point: { x: number; y: number }) => void;
  onExploreAyah?: (reference: Location) => void;
  /** KEY-340: colour highlights to draw (whole ayahs or word ranges). */
  highlights?: PassageHighlight[];
  /** The bookmarks that stand on this page: ribbons from its top. */
  places?: readonly QuranPlaceMark[];
  onOpenPlaces?: (places: readonly QuranPlaceMark[], at: { x: number; y: number }) => void;
  /** An ayah to show for a moment after coming to it from a list. */
  glow?: { surah: number; ayah: number; key: number } | null;
  /** KEY-487: the word under the pointer, or null when it leaves the text. */
  onHoverWord?: (word: { surah: number; ayah: number; word: number; text: string; element: Element } | null) => void;
  /** The ayah themes to tint, each with its title in the margin. */
  themes?: readonly QuranAyahTheme[];
  /** Notes and comments on this page: a quiet mark outside it, and a line under a word that has one. */
  notes?: readonly QuranNoteMark[];
  onOpenNotes?: (notes: QuranNoteMark[], at: { x: number; y: number }) => void;
  /** The width of the page in pixels; without it the page fills what holds it. */
  width?: number;
  /** A neighbour of the page being read: shown, not used. */
  idle?: boolean;
  /** KEY-644: compact non-interactive page preview (e.g. fixed Dashboard Quran card). */
  preview?: boolean;
}

export function svgWordLocation(element: Element | null): Location | null {
  const group = element?.closest('[data-surah][data-aya]');
  if (!group) return null;
  const surah = Number(group.getAttribute('data-surah'));
  const ayah = Number(group.getAttribute('data-aya'));
  return Number.isInteger(surah) && surah >= 1 && surah <= 114 && Number.isInteger(ayah) && ayah >= 1 && ayah <= 300 ? { surah, ayah } : null;
}

/** A menu opened by touch or by the keyboard knows its word too. */
const withWord = (element: Element | null, reference: Location): Location => { const word = element?.closest('[data-surah][data-aya]'); return { ...reference, word: Number(word?.getAttribute('data-word-index-in-ayah')) || undefined, wordText: word?.getAttribute('data-canonical') || word?.getAttribute('data-hafs') || undefined }; };

/** Solid, and made light together, so two highlights that touch show no darker line between them. */
const TINT: Record<string, string> = { amber: 'rgb(250 204 21)', emerald: 'rgb(74 222 128)', rose: 'rgb(248 113 113)', sky: 'rgb(96 165 250)', violet: 'rgb(192 132 252)' };
const THEME_TINTS = ['rgb(217 119 6 / .1)', 'rgb(2 132 199 / .1)'];
const NO_PLACES: QuranPlaceMark[] = [];

/** Fifteen quiet lines in place of a page that is still on its way; no words that come and go. */
export function QuranPageSkeleton() {
  return <div aria-hidden="true" data-quran-page-skeleton className="flex flex-col justify-between py-[8%]" style={{ aspectRatio: '293 / 459' }}>{Array.from({ length: 15 }, (_, index) => <span key={index} className="block h-[1.6%] rounded-full bg-current opacity-[.07]" />)}</div>;
}

export function QuranMushafView({ surahs, page, t, lang, dir, selectedAyah, onSelectAyah, cardSource, activeAudio, onContextAyah, onExploreAyah, highlights, places = NO_PLACES, onOpenPlaces, glow, themes, notes, onOpenNotes, onHoverWord, width, idle = false, preview = false }: QuranMushafViewProps) {
  const still = preview || idle;
  // A Mushaf names its surahs in Arabic, whatever the interface language.
  const surahHeading = (number: number) => { const name = surahs.find(surah => surah.number === number)?.arabic; return name ? t('quranMushafSurahHeading', { name }) : t('quranSurahNumber', { number }); };
  const surface = useRef<HTMLDivElement>(null);
  const touchOpened = useRef(false);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fontLoaded, setFontLoaded] = useState('');
  const [fontError, setFontError] = useState('');
  const [fontRetry, setFontRetry] = useState(0);
  const fontName = page.profile === 'warsh' ? `QuranWarshPage${page.pageNumber}` : page.textFont ? `QuranText-${page.mushafSet}` : `QuranPage${page.mushafSet ?? ''}${page.pageNumber}`;
  // The V4 page fonts are colour fonts whose letters are black in their first palette; their second palette is the font's
  // own dark one (light letters, the same tajweed colours), so the dark theme uses it.
  const darkPalette = page.mushafSet === 'v4' ? `@font-palette-values --baglib-quran-dark { font-family: ${fontName}; base-palette: 1; } .dark .mushaf-svg-surface { font-palette: --baglib-quran-dark; }` : '';
  const markup = useMemo(() => ({ __html: closerPage(page.svg.replace(/^<\?xml[\s\S]*?\?>/i, '').trim(), page.pageNumber) }), [page.svg, page.pageNumber]);
  useEffect(() => {
    if (!page.fontUrl) return;
    let alive = true;
    const face = new FontFace(fontName, `url(${JSON.stringify(page.fontUrl)})`);
    void face.load().then(loaded => { if (alive) { document.fonts.add(loaded); setFontLoaded(page.fontUrl!); } }).catch(() => { if (alive) setFontError(page.fontUrl!); });
    return () => { alive = false; document.fonts.delete(face); };
  }, [fontName, page.fontUrl, fontRetry]);
  useEffect(() => {
    if (page.textFont && fontLoaded === page.fontUrl && surface.current) {
      // A text font has no fixed word widths, so the size is set by this page's own lines: most lines fill the width and
      // are spread to it; a longer one is made smaller, never cut.
      const root = surface.current.querySelector<HTMLElement>('[data-mushaf-text-page]');
      const fitText = () => {
        if (!root?.clientWidth) return;
        const lines = [...root.querySelectorAll<HTMLElement>('[data-mushaf-line]')];
        for (const line of lines) line.style.fontSize = '';
        root.style.fontSize = '20px';
        const natural = (line: HTMLElement) => [...line.children].reduce((sum, word) => sum + word.getBoundingClientRect().width, 0) + Math.max(0, line.children.length - 1) * 20 * .16;
        const widths = new Map(lines.map(line => [line, natural(line)]));
        const sorted = [...widths.values()].sort((first, second) => first - second);
        const typical = sorted[Math.floor((sorted.length - 1) * .75)];
        if (!typical) return;
        const width = lines[0].clientWidth;
        const size = Math.min(20 * width * .97 / typical, width * .075);
        root.style.fontSize = `${size}px`;
        for (const [line, value] of widths) { const needed = value * size / 20; if (needed > width * .985) line.style.fontSize = `${size * width * .985 / needed}px`; }
      };
      fitText();
      // Only a new width matters; the size set here changes the height, which must not start another round.
      let width = root?.clientWidth ?? 0;
      let frame = 0;
      const watch = new ResizeObserver(() => {
        if (!root || root.clientWidth === width) return;
        width = root.clientWidth;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fitText);
      });
      watch.observe(surface.current);
      return () => { cancelAnimationFrame(frame); watch.disconnect(); };
    }
    if (page.layoutMode !== 'adapted' || fontLoaded !== page.fontUrl || !surface.current) return;
    const element = surface.current;
    const fit = () => {
      for (const line of element.querySelectorAll<HTMLElement>('[data-quran-unicode-line]')) {
        line.style.fontSize = '';
        if (line.clientWidth && line.scrollWidth > line.clientWidth) line.style.fontSize = `${parseFloat(getComputedStyle(line).fontSize) * line.clientWidth / line.scrollWidth * .98}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [page.layoutMode, page.textFont, page.fontUrl, page.glyphLines, fontLoaded]);

  useEffect(() => {
    if (still) return;
    for (const group of surface.current?.querySelectorAll<SVGGElement>('[data-surah][data-aya]') || []) {
      if (typeof group.getBBox !== 'function' || group.querySelector('[data-baglib-hitbox]')) continue;
      const bounds = group.getBBox();
      const rectangle = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rectangle.setAttribute('data-baglib-hitbox', '');
      rectangle.setAttribute('x', String(bounds.x - 3));
      rectangle.setAttribute('y', String(bounds.y - 5));
      rectangle.setAttribute('width', String(bounds.width + 6));
      rectangle.setAttribute('height', String(bounds.height + 10));
      rectangle.setAttribute('fill', 'transparent');
      group.insertBefore(rectangle, group.firstChild);
    }
    return () => { if (clickTimer.current) clearTimeout(clickTimer.current); };
  }, [markup, still]);

  /** Which word of the text each drawn word belongs to. */
  const spoken = useMemo(() => new Map(page.words.filter(word => word.position).map(word => [`${word.surah}:${word.ayah}:${word.wordIndex}`, word.position!])), [page.words]);
  useEffect(() => {
    if (preview) return;
    for (const group of surface.current?.querySelectorAll<SVGGElement>('[data-surah][data-aya]') || []) {
      const location = svgWordLocation(group);
      if (!location) continue;
      group.setAttribute('tabindex', '0');
      group.setAttribute('role', 'button');
      group.setAttribute('aria-label', `${group.getAttribute('data-canonical') || group.getAttribute('data-hafs') || group.getAttribute('data-imlaey') || ''} — ${t('quranAyahInspector')} ${location.surah}:${location.ayah}`);
      group.toggleAttribute('data-baglib-selected', selectedAyah?.surah === location.surah && selectedAyah.ayah === location.ayah);
      const playing = Boolean(activeAudio?.isPlaying && activeAudio.surah === location.surah && activeAudio.ayah === location.ayah);
      group.toggleAttribute('data-baglib-playing', playing);
      const word = Number(group.getAttribute('data-word-index-in-ayah'));
      group.toggleAttribute('data-baglib-audio-word', playing && word > 0 && (spoken.get(`${location.surah}:${location.ayah}:${word}`) ?? word) === activeAudio?.activeWordIndex);
    }
  }, [markup, selectedAyah, activeAudio, t, fontLoaded, preview, spoken]);

  // KEY-814: what is marked is drawn under the words as one shape over its lines, never word by word: the words' own boxes
  // overlap, and each overlap showed as a darker patch.
  const lineOf = useMemo(() => { const known = new Map(page.words.filter(word => word.line !== undefined && word.type !== 'aya-mark').map(word => [`${word.surah}:${word.ayah}:${word.wordIndex}`, word.line!])); for (const line of page.glyphLines ?? []) for (const word of line.words) known.set(`${word.surah}:${word.ayah}:${word.position}`, line.number); return known; }, [page]);
  const [lines, setLines] = useState<LineBand[]>([]);
  const [frame, setFrame] = useState<PageFrame | null>(null);
  const ready = !page.glyphLines || fontLoaded === page.fontUrl;
  useEffect(() => {
    const root = surface.current;
    if (preview || !root || !ready) return;
    const measure = () => {
      const origin = root.getBoundingClientRect();
      if (!origin.width) return;
      const unit = origin.width / (root.querySelector<SVGSVGElement>('svg:not([data-quran-regions])')?.viewBox?.baseVal?.width || 382.68);
      const words: WordBox[] = [];
      for (const group of root.querySelectorAll('[data-surah][data-aya]')) {
        const location = svgWordLocation(group);
        if (!location) continue;
        const word = Number(group.getAttribute('data-word-index-in-ayah') ?? 0), box = group.getBoundingClientRect();
        // The box that takes the pointer is wider and higher than the letters; what is marked follows the letters.
        const hit = group.querySelector('[data-baglib-hitbox]')?.getBoundingClientRect(), padX = hit ? 3 * unit : 0, padY = hit ? 5 * unit : 0;
        // The drawing says which line a word is on. Its height does not: a pause sign over a word can stand as high as the line above.
        const drawn = /^md-line-(\d+)$/u.exec(group.closest('[id^="md-line-"]')?.id ?? '')?.[1];
        words.push({ surah: location.surah, ayah: location.ayah, word: word || 999, position: spoken.get(`${location.surah}:${location.ayah}:${word}`), line: page.glyphLines ? lineOf.get(`${location.surah}:${location.ayah}:${word}`) : drawn ? Number(drawn) : undefined, left: box.left - origin.left + padX, right: box.right - origin.left - padX, top: box.top - origin.top + padY, bottom: box.bottom - origin.top - padY });
      }
      const bands = pageLines(words);
      setLines(bands);
      const box = (selector: string) => root.querySelector(selector)?.getBoundingClientRect(), name = box('[id^="md-non-quranic-header-juz"]'), first = box('[id^="md-line-"]') ?? box('[data-mushaf-line-type],[data-quran-unicode-line]');
      const slot = root.closest('[data-quran-slot]'), over = slot ? origin.top - slot.getBoundingClientRect().top + slot.scrollTop : 0;
      setFrame({ width: origin.width, head: over > 0 && over < 56 ? over : undefined, nameRight: name?.width ? name.right - origin.left : null, nameTop: name?.width ? name.top - origin.top : null, firstTop: Math.min(first?.height ? first.top - origin.top : Infinity, bands[0]?.top ?? Infinity) });
    };
    const frame = requestAnimationFrame(measure), late = setTimeout(measure, 350);
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => { cancelAnimationFrame(frame); clearTimeout(late); observer.disconnect(); };
  }, [markup, ready, preview, lineOf, spoken, page.glyphLines]);

  const placeOf = (chosen: (word: WordBox) => boolean): Box | null => {
    const boxes = regionBoxes(lines, chosen), origin = surface.current?.getBoundingClientRect();
    if (!boxes.length || !origin) return null;
    return { left: origin.left + Math.min(...boxes.map(box => box.left)), right: origin.left + Math.max(...boxes.map(box => box.right)), top: origin.top + boxes[0].top, bottom: origin.top + boxes.at(-1)!.bottom };
  };

  // KEY-340: drag across words to select a range (it may cross ayahs); Shift+click extends; Esc clears.
  const [range, setRange] = useState<{ start: WordRef; end: WordRef } | null>(null);
  const suppressClick = useRef(false);
  // The choice was let go from outside (its bar was closed): the words are let go too.
  const chosen = Boolean(selectedAyah);
  const [wasChosen, setWasChosen] = useState(chosen);
  if (wasChosen !== chosen) { setWasChosen(chosen); if (!chosen) setRange(null); }
  const wordRef = (element: Element | null): WordRef | null => {
    const word = element?.closest('[data-surah][data-aya]') ?? null;
    const location = svgWordLocation(word);
    // Word positions start at 1; the ayah-number mark has none (0), so it counts as the end of its ayah.
    return location && word ? { ...location, word: Number(word.getAttribute('data-word-index-in-ayah') ?? 0) || 999 } : null;
  };
  const ordered = range ? (compareWords(range.start, range.end) <= 0 ? range : { start: range.end, end: range.start }) : null;
  useEffect(() => {
    const marks = (highlights ?? []).map(item => ({ item, range: parseQuranHighlight(item.location) })).filter(entry => entry.range && entry.range.profile === page.profile);
    if (still) return;
    for (const group of surface.current?.querySelectorAll<Element>('[data-surah][data-aya]') || []) {
      const word = wordRef(group);
      if (!word) continue;
      group.toggleAttribute('data-baglib-range', Boolean(ordered && wordInRange(word, ordered)));
      const mark = marks.find(entry => wordInRange(word, entry.range!));
      if (mark) group.setAttribute('data-baglib-mark', mark.item.color); else group.removeAttribute('data-baglib-mark');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markup, highlights, ordered?.start.surah, ordered?.start.ayah, ordered?.start.word, ordered?.end.surah, ordered?.end.ayah, ordered?.end.word, fontLoaded, page.profile, still]);
  const startDrag = (event: React.PointerEvent) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    const start = wordRef(targetAt(event));
    if (!start || event.shiftKey) return;
    const x = event.clientX, y = event.clientY;
    let moved = false;
    let last: { start: WordRef; end: WordRef } | null = null;
    const move = (next: PointerEvent) => {
      if (!moved && Math.hypot(next.clientX - x, next.clientY - y) < 6) return;
      moved = true;
      const end = wordRef(targetAt({ target: next.target as EventTarget, clientX: next.clientX, clientY: next.clientY }));
      if (end) { last = { start, end }; setRange(last); }
    };
    const up = (done: PointerEvent) => {
      if (moved) suppressClick.current = true;
      if (last) { const [from, to] = compareWords(last.start, last.end) <= 0 ? [last.start, last.end] : [last.end, last.start]; onSelectAyah({ surah: from.surah, ayah: from.ayah, range: { start: from, end: to } }, placeOf(word => wordInRange(word, { start: from, end: to })) ?? { left: done.clientX, right: done.clientX, top: done.clientY - 24, bottom: done.clientY + 24 }); }
      document.removeEventListener('pointermove', move); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up, { once: true });
  };
  const [hovered, setHovered] = useState('');
  const hoveredWord = useRef<Element | null>(null);
  const highlight = (element: Element | null, pointer = false) => {
    const word = element?.closest('[data-surah][data-aya]') ?? null;
    const location = svgWordLocation(word);
    if (word !== hoveredWord.current) {
      hoveredWord.current = word;
      if (pointer && location && word) onHoverWord?.({ ...location, word: Number(word.getAttribute('data-word-index-in-ayah') ?? 0), text: word.getAttribute('data-canonical') || word.getAttribute('data-hafs') || '', element: word });
      else if (!word) onHoverWord?.(null);
    }
    for (const group of surface.current?.querySelectorAll('[data-baglib-hover-word]') || []) if (group !== word) group.removeAttribute('data-baglib-hover-word');
    word?.setAttribute('data-baglib-hover-word', '');
    setHovered(location ? `${location.surah}:${location.ayah}` : '');
  };
  const select = (element: Element | null) => { const word = element?.closest('[data-surah][data-aya]') ?? null; const location = svgWordLocation(word); onSelectAyah(location, location ? placeOf(item => item.surah === location.surah && item.ayah === location.ayah) ?? word!.getBoundingClientRect() : undefined); };
  const targetAt = (event: { target: EventTarget; clientX: number; clientY: number }) => {
    const direct = (event.target as Element).closest('[data-surah][data-aya]');
    if (direct) return direct;
    let nearest: Element | null = null;
    let distance = 12;
    for (const word of surface.current?.querySelectorAll('[data-surah][data-aya]') || []) {
      const bounds = word.getBoundingClientRect();
      const candidate = Math.hypot(Math.max(bounds.left - event.clientX, 0, event.clientX - bounds.right), Math.max(bounds.top - event.clientY, 0, event.clientY - bounds.bottom));
      if (candidate < distance) { nearest = word; distance = candidate; }
    }
    return nearest;
  };
  const drawing = useMemo(() => <div dangerouslySetInnerHTML={markup} />, [markup]);
  const inAyah = (surah: number, from: number, to = from) => (word: WordBox) => word.surah === surah && word.ayah >= from && word.ayah <= to;
  const inRange = (span: { start: WordRef; end: WordRef }) => (word: WordBox) => wordInRange(word, span);
  const shown = useMemo(() => {
    if (preview || !lines.length) return [];
    const list: { key: string; kind: 'theme' | 'mark'; fill: string; chosen: (word: WordBox) => boolean }[] = [];
    themes?.forEach((theme, index) => list.push({ key: `theme-${theme.surahNumber}-${theme.ayahFrom}`, kind: 'theme', fill: THEME_TINTS[index % 2], chosen: inAyah(theme.surahNumber, theme.ayahFrom, theme.ayahTo) }));
    for (const item of highlights ?? []) { const span = parseQuranHighlight(item.location); if (span && span.profile === page.profile) list.push({ key: item.id, kind: 'mark', fill: TINT[item.color] ?? TINT.amber, chosen: inRange(span) }); }
    return list.map(({ chosen, ...region }) => ({ ...region, boxes: regionBoxes(lines, chosen, region.kind !== 'theme') })).filter(region => region.boxes.length).map(region => ({ ...region, path: regionPath(region.boxes) }));
  }, [lines, themes, highlights, page.profile, preview]);
  // A word with a note has a light dotted line under it, unlike any highlight.
  const underlined = useMemo(() => preview ? [] : lines.flatMap(line => line.words.filter(word => notes?.some(note => wordNoted(note, { surah: word.surah, ayah: word.ayah, word: word.position ?? word.word }))).map(word => ({ key: `${word.surah}:${word.ayah}:${word.word}`, left: word.left + 2, right: word.right - 2, y: line.bottom - 3 }))), [lines, notes, preview]);
  // QRN-02: the word being recited keeps its normal ink colour, with a soft tint and a clear underline beneath it.
  const spokenWord = useMemo(() => {
    if (preview || !activeAudio?.isPlaying || !activeAudio.activeWordIndex) return [];
    return lines.flatMap(line => line.words
      .filter(word => word.surah === activeAudio.surah && word.ayah === activeAudio.ayah && (word.position ?? word.word) === activeAudio.activeWordIndex)
      .map(word => ({ key: `${word.surah}:${word.ayah}:${word.word}`, left: word.left - 1, right: word.right + 1, top: line.top, bottom: line.bottom })));
  }, [lines, activeAudio, preview]);
  const live = [
    hovered && !range && { key: 'hover', fill: 'rgb(16 185 129 / .09)', chosen: inAyah(Number(hovered.split(':')[0]), Number(hovered.split(':')[1])) },
    activeAudio?.isPlaying && { key: 'playing', fill: 'var(--color-here, rgb(16 185 129 / .16))', chosen: inAyah(activeAudio.surah, activeAudio.ayah) },
    selectedAyah && !range && { key: 'selected', fill: 'rgb(59 130 246 / .2)', chosen: inAyah(selectedAyah.surah, selectedAyah.ayah) },
    ordered && { key: 'range', fill: 'rgb(59 130 246 / .26)', chosen: inRange(ordered) },
  ].filter(item => !!item);
  const under = !preview && lines.length > 0 && <svg aria-hidden="true" data-quran-regions className="pointer-events-none absolute inset-0 -z-10 h-full w-full overflow-visible">
    {(['theme', 'mark'] as const).map(kind => <g key={kind} opacity={kind === 'mark' ? .42 : undefined}>{shown.filter(region => region.kind === kind).map(region => <path key={region.key} data-quran-region={kind} d={region.path} style={{ fill: region.fill }} />)}</g>)}
    {live.map(region => <path key={region.key} data-quran-region={region.key} d={regionPath(regionBoxes(lines, region.chosen))} style={{ fill: region.fill }} />)}
    {spokenWord.map(word => <g key={`spoken-${word.key}`} data-quran-audio-word-highlight={word.key}><rect x={word.left} y={word.top} width={Math.max(0, word.right - word.left)} height={Math.max(0, word.bottom - word.top)} rx={4} style={{ fill: 'rgb(217 119 6 / .18)' }} /><line data-quran-audio-word-line={word.key} x1={word.left + 1} x2={word.right - 1} y1={word.bottom - 2} y2={word.bottom - 2} style={{ stroke: 'var(--color-citation, #b45309)' }} strokeWidth={2.2} strokeLinecap="round" /></g>)}
    {glow && !idle && <path key={`glow-${glow.key}`} data-quran-region="glow" d={regionPath(regionBoxes(lines, inAyah(glow.surah, glow.ayah)))} className="animate-[quran-glow_1.9s_ease-out_forwards]" style={{ fill: 'rgb(245 158 11 / .5)' }} />}
    {underlined.map(word => <line key={word.key} data-quran-word-note={word.key} x1={word.left} x2={word.right} y1={word.y} y2={word.y} stroke="#b45309" strokeWidth={1.6} strokeDasharray="1.5 3" strokeLinecap="round" />)}
  </svg>;
  // A Mushaf page reads from the right whatever the interface language, so its margins are physical sides.
  const margins = !preview && lines.length > 0 && <>
    {!!themes?.length && <QuranThemeTitles themes={themes} lines={lines} still={idle} t={t} />}
    {!!notes?.length && <QuranNoteMarks notes={notes} lines={lines} onOpen={(items, at) => onOpenNotes?.(items, at)} lang={lang} t={t} />}
    {places.length > 0 && frame && Number.isFinite(frame.firstTop) && <QuranRibbons key={idle ? 'idle' : 'open'} places={places} frame={frame} still={idle} onOpen={(items, at) => onOpenPlaces?.(items, at)} lang={lang} t={t} />}
  </>;
  return <div dir={dir} data-quran-mushaf={idle ? 'idle' : ''} data-quran-page={page.pageNumber} data-quran-mushaf-preview={preview ? 'true' : undefined} data-word-actions={!still && onHoverWord ? '' : undefined} data-card-script={cardSource?.script} data-card-tafsir={cardSource?.tafsir} className="flex w-full flex-col">
    <style>{`
      .mushaf-svg-surface svg { width:100%; height:auto; display:block; }
      .mushaf-svg-surface path { fill:currentColor; transition:fill 120ms ease,filter 120ms ease; }
      .mushaf-svg-surface [data-surah][data-aya] { cursor:pointer; pointer-events:all; }
      .mushaf-svg-surface span[data-surah][data-aya] { display:inline-block; padding-block:3px; padding-inline:2px; }
      .mushaf-svg-surface span[data-baglib-hover-word] { color:#059669; }
      .mushaf-svg-surface [data-baglib-playing] path { fill:currentColor; }
      .mushaf-svg-surface [data-baglib-audio-word] path { fill:currentColor; }
      .mushaf-svg-surface [data-baglib-hover-word] path,.mushaf-svg-surface [data-surah][data-aya]:focus-visible path { fill:#059669 !important; }
      .dark .mushaf-svg-surface [data-baglib-hover-word] path { fill:#34d399 !important; }
      @keyframes quran-ribbon { from { transform: scaleY(.12); opacity: .4; } }
      @keyframes quran-glow { 0%, 25% { opacity: 1; } 100% { opacity: 0; } }
      ${darkPalette}
    `}</style>
    <div className={preview ? 'bg-white px-3 py-3 dark:bg-zinc-950' : 'relative mx-auto'} style={preview ? undefined : { paddingBlock: PAGE_SPACE, width: width ? `${width}px` : '100%', maxWidth: '100%' }}>
      {margins && <div data-quran-page-marks className="pointer-events-none absolute inset-x-0 z-10 [&_button]:pointer-events-auto" style={{ insetBlock: PAGE_SPACE }}>{margins}</div>}
      <div ref={surface} className={`mushaf-svg-surface relative isolate mx-auto text-zinc-900 dark:text-zinc-100 ${still ? 'pointer-events-none select-none' : ''}`} style={{ width: preview ? '360px' : width ? `${width}px` : '100%', maxWidth: '100%', containerType: 'inline-size' }} onClick={still ? undefined : event => {
        const target = targetAt(event);
        if (suppressClick.current) { suppressClick.current = false; return; }
        if (event.shiftKey) {
          const end = wordRef(target);
          const anchor = range?.start ?? (selectedAyah ? { surah: selectedAyah.surah, ayah: selectedAyah.ayah, word: 0 } : null);
          if (end && anchor) { setRange({ start: anchor, end }); return; }
        }
        if (range) { setRange(null); onSelectAyah(null); return; }
        if (clickTimer.current) clearTimeout(clickTimer.current);
        clickTimer.current = setTimeout(() => select(target), 250);
      }} onDoubleClick={still ? undefined : event => {
        if (clickTimer.current) clearTimeout(clickTimer.current);
        const target = targetAt(event);
        const reference = svgWordLocation(target);
        onSelectAyah(null);
        if (reference) onExploreAyah?.({ ...reference, wordText: target?.getAttribute('data-canonical') || target?.getAttribute('data-hafs') || undefined });
      }} onClickCapture={still ? undefined : event => {
        const native=event.nativeEvent as MouseEvent & {pointerType?:string;sourceCapabilities?:{firesTouchEvents?:boolean}};
        if(touchOpened.current&&(native.pointerType==='touch'||native.sourceCapabilities?.firesTouchEvents)){event.preventDefault();event.stopPropagation();}
        touchOpened.current=false;
      }} onContextMenu={still ? undefined : event => {
        if (clickTimer.current) clearTimeout(clickTimer.current);
        const target = targetAt(event);
        const reference = svgWordLocation(target);
        const word = wordRef(target);
        const inRange = ordered && word && wordInRange(word, ordered) ? ordered : undefined;
        if (reference && onContextAyah) { event.preventDefault(); onContextAyah({ ...reference, word: Number(target?.getAttribute('data-word-index-in-ayah')) || undefined, wordText: target?.getAttribute('data-canonical') || target?.getAttribute('data-hafs') || undefined, range: inRange }, { x: event.clientX, y: event.clientY }); }
      }} onPointerMove={still ? undefined : event => highlight(targetAt(event), event.pointerType !== 'touch' && !event.buttons)} onPointerOver={still ? undefined : event => highlight(targetAt(event), event.pointerType !== 'touch' && !event.buttons)} onPointerLeave={still ? undefined : () => highlight(null)} onPointerDownCapture={still ? undefined : startDrag} onFocus={still ? undefined : event => highlight(event.target as Element)} onBlur={still ? undefined : () => highlight(null)} onPointerDown={still ? undefined : event => {
        if(event.pointerType !== 'touch')return;
        const target = targetAt(event); const reference = svgWordLocation(target); if(!reference)return;
        const x=event.clientX,y=event.clientY;
        touchOpened.current=false;
        const timer=setTimeout(()=>{touchOpened.current=true;if(clickTimer.current)clearTimeout(clickTimer.current);onContextAyah?.(withWord(target,reference),{x,y});},550);
        const cancel=()=>{clearTimeout(timer); document.removeEventListener('pointerup',cancel);document.removeEventListener('pointercancel',cancel);document.removeEventListener('pointermove',move);};
        const move=(next:PointerEvent)=>{if(next.pointerType==='touch'&&Math.hypot(next.clientX-x,next.clientY-y)>10)cancel();};
        document.addEventListener('pointerup',cancel,{once:true});document.addEventListener('pointercancel',cancel,{once:true});document.addEventListener('pointermove',move);
      }} onKeyDown={still ? undefined : event => { if (event.key === 'Escape' && (range || selectedAyah)) { event.stopPropagation(); setRange(null); onSelectAyah(null); return; } if(event.key==='ContextMenu' || event.shiftKey && event.key==='F10'){const target=targetAt(event as unknown as React.MouseEvent);const reference=svgWordLocation(target);if(reference){event.preventDefault();event.stopPropagation();const r=(event.target as Element).getBoundingClientRect();onContextAyah?.(withWord(target,reference),{x:r.x+r.width/2,y:r.bottom});}return;} if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(event.target as Element); } }}>
        {under}
        {page.glyphLines ? fontLoaded !== page.fontUrl ? fontError === page.fontUrl ? <div role="alert" data-quran-page-error className="mx-auto my-8 max-w-md rounded-2xl border border-subtle bg-surface p-6 text-center font-sans text-main"><p className="font-display text-lg font-semibold leading-relaxed">{t('quranPageErrorTitle')}</p><p className="mt-2 text-sm leading-relaxed text-muted">{t('quranPageErrorBody')}</p><button type="button" onClick={() => { setFontError(''); setFontRetry(n => n + 1); }} className="mt-4 cursor-pointer rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast">{t('quranPageTryAgain')}</button></div> : <QuranPageSkeleton /> : page.textFont ? <div dir="rtl" lang="ar" data-mushaf-text-page={page.mushafSet} style={{ lineHeight: 2.1 }}>
          {page.glyphLines.map(line => <div key={line.number} data-mushaf-line={line.type === 'ayah' ? line.number : undefined} data-mushaf-line-type={line.type} className={`flex min-h-[2.1em] items-center gap-[.16em] ${line.centered || line.type !== 'ayah' ? 'justify-center' : 'justify-between'}`}>
            {line.type === 'ayah' ? line.words.map(word => <span key={`${word.surah}:${word.ayah}:${word.position}`} tabIndex={still ? undefined : 0} role={still ? undefined : 'button'} aria-label={still ? undefined : t('quranAyahInspector')+' '+word.surah+':'+word.ayah} data-surah={word.surah} data-aya={word.ayah} data-word-index-in-ayah={word.position} data-canonical={word.text} style={{ fontFamily: fontName, whiteSpace: 'nowrap' }}>{word.glyph}</span>) : line.type === 'surah_name' ? <span className="font-reading text-[.7em]">{surahHeading(line.surah)}</span> : <span style={{ fontFamily: fontName }}>{page.basmalaWords}</span>}
          </div>)}
        </div> : <div dir="rtl" lang="ar" style={{ fontSize: page.layoutMode === 'adapted' ? '4.2cqw' : '5.5cqw', lineHeight: 1.8, aspectRatio: page.layoutMode === 'adapted' ? '382.68 / 547.09' : undefined }}>
          {page.glyphLines.map(line => <div key={line.number} data-quran-unicode-line={page.layoutMode === 'adapted' || undefined} style={page.layoutMode === 'adapted' ? { height: `${100 / 15}%`, alignItems: 'center' } : undefined} className={`flex min-h-[1.8em] ${line.centered || line.type !== 'ayah' ? 'justify-center' : 'justify-between'}`}>
            {line.type === 'ayah' ? line.words.map(word => <span key={`${word.surah}:${word.ayah}:${word.position}`} tabIndex={still ? undefined : 0} role={still ? undefined : 'button'} aria-label={still ? undefined : t('quranAyahInspector')+' '+word.surah+':'+word.ayah} data-surah={word.surah} data-aya={word.ayah} data-word-index-in-ayah={word.position} data-canonical={word.text} style={{ fontFamily: word.marker ? 'sans-serif' : fontName, fontSize: word.marker ? '.6em' : undefined, whiteSpace: 'nowrap' }}>{word.glyph}</span>) : <span className="font-reading text-[.7em]">{line.type === 'surah_name' ? surahHeading(line.surah) : page.basmala}</span>}
          </div>)}
        </div> : drawing}
      </div>
    </div>
  </div>;
}
