'use client';

import { quranCopyText } from '../../utils/quran-reference-label';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import type { QuranBookmark } from '../../utils/quran-bookmarks';
import { useCtrlWheelZoom } from '../../hooks/useCtrlWheelZoom';
import type { PassageHighlight } from '../../hooks/usePassageHighlights';
import { compareWords, parseQuranHighlight, wordInRange, type WordRef } from '../../../shared/passage-highlights';
import { createPortal } from 'react-dom';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, ZoomIn, ZoomOut } from 'lucide-react';
import type { QuranMushafPage } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Location = { surah: number; ayah: number; wordText?: string; range?: { start: WordRef; end: WordRef } };
interface QuranMushafViewProps {
  page: QuranMushafPage;
  surahs: { number: number; count: number; arabic?: string; name?: string }[];
  t: Translate;
  lang: 'ar' | 'en';
  dir: 'rtl' | 'ltr';
  selectedAyah: Location | null;
  onSelectAyah: (selection: Location | null) => void;
  onNavigatePage: (page: number) => void;
  onOpenInStudyReader?: (surah: number, ayah: number) => void;
  controlsHost?: HTMLElement | null;
  onCopyText: (text: string) => void;
  cardSource?: { script: string; tafsir: string };
  activeAudio?: Location & { isPlaying: boolean; activeWordIndex: number | null } | null;
  onPlayAyah?: (surah: number, ayah: number) => void;
  loading?: boolean;
  immersive?: boolean;
  onContextAyah?: (reference: Location, point: { x: number; y: number }) => void;
  onExploreAyah?: (reference: Location) => void;
  /** KEY-340: colour highlights to draw (whole ayahs or word ranges). */
  highlights?: PassageHighlight[];
  bookmarks?: QuranBookmark[];
  /** KEY-487: the word under the pointer, or null when it leaves the text. */
  onHoverWord?: (word: { surah: number; ayah: number; word: number; text: string; element: Element } | null) => void;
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

export function QuranMushafView({ surahs, controlsHost, page, t, lang, dir, selectedAyah, onSelectAyah, onNavigatePage, onCopyText, cardSource, activeAudio, loading = false, onContextAyah, onExploreAyah, highlights, bookmarks = [], onHoverWord, preview = false }: QuranMushafViewProps) {
  // A Mushaf names its surahs in Arabic, whatever the interface language.
  const surahHeading = (number: number) => { const name = surahs.find(surah => surah.number === number)?.arabic; return name ? t('quranMushafSurahHeading', { name }) : t('quranSurahNumber', { number }); };
  const [zoom, setZoom] = useState(100);
  // KEY-339: Ctrl+wheel steps the same 60-200% zoom as the buttons.
  const mushafRoot = useRef<HTMLDivElement>(null);
  const disabledZoomRef = useRef<HTMLDivElement>(null);
  useCtrlWheelZoom(preview ? disabledZoomRef : mushafRoot, step => setZoom(value => Math.max(60, Math.min(200, value + step * 10))));
  const surface = useRef<HTMLDivElement>(null);
  const touchOpened = useRef(false);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fontLoaded, setFontLoaded] = useState('');
  const [fontError, setFontError] = useState('');
  const fontName = page.profile === 'warsh' ? `QuranWarshPage${page.pageNumber}` : page.textFont ? `QuranText-${page.mushafSet}` : `QuranPage${page.mushafSet ?? ''}${page.pageNumber}`;
  // The V4 page fonts are colour fonts whose letters are black in their first palette; their second palette is the font's
  // own dark one (light letters, the same tajweed colours), so the dark theme uses it.
  const darkPalette = page.mushafSet === 'v4' ? `@font-palette-values --baglib-quran-dark { font-family: ${fontName}; base-palette: 1; } .dark .mushaf-svg-surface { font-palette: --baglib-quran-dark; }` : '';
  const markup = useMemo(() => ({ __html: page.svg.replace(/^<\?xml[\s\S]*?\?>/i, '').trim() }), [page.svg]);
  useEffect(() => {
    if (!page.fontUrl) return;
    let alive = true;
    const face = new FontFace(fontName, `url(${JSON.stringify(page.fontUrl)})`);
    void face.load().then(loaded => { if (alive) { document.fonts.add(loaded); setFontLoaded(page.fontUrl!); } }).catch(() => { if (alive) setFontError(page.fontUrl!); });
    return () => { alive = false; document.fonts.delete(face); };
  }, [fontName, page.fontUrl]);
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
    if (preview) return;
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
  }, [markup]);

  useEffect(() => {
    for (const group of surface.current?.querySelectorAll<SVGGElement>('[data-surah][data-aya]') || []) {
      const location = svgWordLocation(group);
      if (!location) continue;
      group.setAttribute('tabindex', '0');
      group.setAttribute('role', 'button');
      group.setAttribute('aria-label', `${group.getAttribute('data-canonical') || group.getAttribute('data-hafs') || group.getAttribute('data-imlaey') || ''} — ${t('quranAyahInspector')} ${location.surah}:${location.ayah}`);
      group.toggleAttribute('data-baglib-bookmark', bookmarks.some(bookmark => bookmark.target === 'quran:' + page.profile + ':' + location.surah + ':' + location.ayah));
      group.toggleAttribute('data-baglib-selected', selectedAyah?.surah === location.surah && selectedAyah.ayah === location.ayah);
      const playing = Boolean(activeAudio?.isPlaying && activeAudio.surah === location.surah && activeAudio.ayah === location.ayah);
      group.toggleAttribute('data-baglib-playing', playing);
      group.toggleAttribute('data-baglib-audio-word', playing && Number(group.getAttribute('data-word-index-in-ayah')) === activeAudio?.activeWordIndex);
    }
  }, [markup, bookmarks, page.profile, selectedAyah, activeAudio, t, fontLoaded, preview]);

  // KEY-340: drag across words to select a range (it may cross ayahs); Shift+click extends; Esc clears.
  const [range, setRange] = useState<{ start: WordRef; end: WordRef } | null>(null);
  const suppressClick = useRef(false);
  const wordRef = (element: Element | null): WordRef | null => {
    const word = element?.closest('[data-surah][data-aya]') ?? null;
    const location = svgWordLocation(word);
    // Word positions start at 1; the ayah-number mark has none (0), so it counts as the end of its ayah.
    return location && word ? { ...location, word: Number(word.getAttribute('data-word-index-in-ayah') ?? 0) || 999 } : null;
  };
  const ordered = range ? (compareWords(range.start, range.end) <= 0 ? range : { start: range.end, end: range.start }) : null;
  useEffect(() => {
    const marks = (highlights ?? []).map(item => ({ item, range: parseQuranHighlight(item.location) })).filter(entry => entry.range && entry.range.profile === page.profile);
    for (const group of surface.current?.querySelectorAll<Element>('[data-surah][data-aya]') || []) {
      const word = wordRef(group);
      if (!word) continue;
      group.toggleAttribute('data-baglib-range', Boolean(ordered && wordInRange(word, ordered)));
      const mark = marks.find(entry => wordInRange(word, entry.range!));
      if (mark) group.setAttribute('data-baglib-mark', mark.item.color); else group.removeAttribute('data-baglib-mark');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markup, highlights, ordered?.start.surah, ordered?.start.ayah, ordered?.start.word, ordered?.end.surah, ordered?.end.ayah, ordered?.end.word, fontLoaded, page.profile]);
  const startDrag = (event: React.PointerEvent) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    const start = wordRef(targetAt(event));
    if (!start || event.shiftKey) return;
    const x = event.clientX, y = event.clientY;
    let moved = false;
    const move = (next: PointerEvent) => {
      if (!moved && Math.hypot(next.clientX - x, next.clientY - y) < 6) return;
      moved = true;
      const end = wordRef(targetAt({ target: next.target as EventTarget, clientX: next.clientX, clientY: next.clientY }));
      if (end) setRange({ start, end });
    };
    const up = () => { if (moved) suppressClick.current = true; document.removeEventListener('pointermove', move); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up, { once: true });
  };
  const hoveredWord = useRef<Element | null>(null);
  const highlight = (element: Element | null, pointer = false) => {
    const word = element?.closest('[data-surah][data-aya]') ?? null;
    const location = svgWordLocation(word);
    if (word !== hoveredWord.current) {
      hoveredWord.current = word;
      if (pointer && location && word) onHoverWord?.({ ...location, word: Number(word.getAttribute('data-word-index-in-ayah') ?? 0), text: word.getAttribute('data-canonical') || word.getAttribute('data-hafs') || '', element: word });
      else if (!word) onHoverWord?.(null);
    }
    for (const group of surface.current?.querySelectorAll('[data-surah][data-aya]') || []) {
      const candidate = svgWordLocation(group);
      group.toggleAttribute('data-baglib-hover-ayah', Boolean(location && candidate?.surah === location.surah && candidate.ayah === location.ayah));
      group.toggleAttribute('data-baglib-hover-word', group === word);
    }
  };
  const select = (element: Element | null) => { const location = svgWordLocation(element); if (location) onSelectAyah(location); };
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
  const number = (value: number) => new Intl.NumberFormat(lang).format(value);
  const controls = <>
      <button type="button" disabled={page.pageNumber <= 1 || loading} onClick={() => onNavigatePage(page.pageNumber - 1)} aria-label={t('quranPrevious')} title={t('quranKeyboardHint')} className="p-2 rounded-lg border border-subtle disabled:opacity-30"><ChevronLeft className="size-4 rtl:rotate-180" /></button>
      <label className="flex flex-col items-center gap-1 text-xs"><span>{t('quranPage')}</span><input aria-label={t('quranJumpToPage')} type="number" min={1} max={page.totalPages} value={page.pageNumber} onChange={event => { const target = Number(event.target.value); if (Number.isInteger(target) && target >= 1 && target <= page.totalPages) onNavigatePage(target); }} className="w-16 min-w-0 rounded-lg border border-subtle bg-surface p-2 text-center" /><span>{number(page.totalPages)}</span></label>
      <button type="button" disabled={page.pageNumber >= page.totalPages || loading} onClick={() => onNavigatePage(page.pageNumber + 1)} aria-label={t('quranNext')} title={t('quranKeyboardHint')} className="p-2 rounded-lg border border-subtle disabled:opacity-30"><ChevronRight className="size-4 rtl:rotate-180" /></button>
      <button type="button" disabled={zoom <= 60} onClick={() => setZoom(value => Math.max(60, value - 10))} aria-label={t('quranZoomOut')} title={t('quranZoomOut')} className="p-2 rounded-lg border border-subtle disabled:opacity-30"><ZoomOut className="size-4" /></button>
      <button type="button" disabled={zoom >= 200} onClick={() => setZoom(value => Math.min(200, value + 10))} aria-label={t('quranZoomIn')} title={t('quranZoomIn')} className="p-2 rounded-lg border border-subtle disabled:opacity-30"><ZoomIn className="size-4" /></button>
      <button type="button" onClick={() => setZoom(100)} title={t('quranResetZoom')} className="p-2 text-xs rounded-lg border border-subtle" aria-label={t('quranResetZoom')}>{number(zoom)}%</button>
      <button type="button" onClick={() => {
        const plain = quranCopyText(page.words.filter(word => word.type !== 'aya-mark').map(word => word.canonicalText || word.textHafs || '').join(' '), { surah: page.surahStart, ayah: page.ayahStart }, lang, { surah: page.surahEnd, ayah: page.ayahEnd });
        const target = `quran:${page.profile}:${page.surahStart}:${page.ayahStart}-${page.ayahEnd}`;
        void formatPassageWithAnnotations(plain, { target }, lang, t).then(onCopyText);
      }} aria-label={t('quranCopyPage')} title={t('quranCopyPage')} className="p-2 rounded-lg border border-subtle"><Copy className="size-4" /></button>
  </>;
  return <div ref={mushafRoot} dir={dir} data-quran-mushaf data-quran-mushaf-preview={preview ? 'true' : undefined} data-word-actions={!preview && onHoverWord ? '' : undefined} data-card-script={cardSource?.script} data-card-tafsir={cardSource?.tafsir} className={preview ? 'flex flex-col w-full' : 'flex flex-col min-h-0 h-full'} style={preview ? undefined : { containerType: 'size' }}>
    <style>{`
      .mushaf-svg-surface [data-baglib-bookmark] > [data-baglib-hitbox] { fill:rgb(245 158 11 / .2); stroke:#b45309; stroke-width:.7px; }
      .mushaf-svg-surface span[data-baglib-bookmark] { box-shadow:inset 0 -3px #b45309; background:rgb(245 158 11 / .14); }
      .mushaf-svg-surface svg { width:100%; height:auto; display:block; }
      .mushaf-svg-surface path { fill:currentColor; transition:fill 120ms ease,filter 120ms ease; }
      .mushaf-svg-surface [data-surah][data-aya] { cursor:pointer; pointer-events:all; }
      .mushaf-svg-surface span[data-surah][data-aya] { display:inline-block; padding-block:3px; padding-inline:2px; }
      .mushaf-svg-surface span[data-baglib-hover-ayah] { text-shadow:0 0 9px rgb(16 185 129 / .4); }
      .mushaf-svg-surface span[data-baglib-hover-word],.mushaf-svg-surface span[data-baglib-selected] { color:#059669; }
      .mushaf-svg-surface [data-baglib-selected] path { fill:#047857; }
      .mushaf-svg-surface [data-baglib-playing] path { fill:#059669; }
      .mushaf-svg-surface [data-baglib-hover-ayah] path { filter:drop-shadow(0 0 3px rgb(16 185 129 / .55)); stroke:rgb(16 185 129 / .16); stroke-width:1.5px; }
      .mushaf-svg-surface [data-baglib-audio-word] path { fill:#d97706; }
      .mushaf-svg-surface [data-baglib-hover-word] path,.mushaf-svg-surface [data-surah][data-aya]:focus-visible path { fill:#059669 !important; filter:drop-shadow(0 0 3px rgb(16 185 129 / .5)); }
      .mushaf-svg-surface [data-baglib-range] > [data-baglib-hitbox] { fill: rgb(59 130 246 / .28); }
      .mushaf-svg-surface span[data-baglib-range] { background-color: rgb(59 130 246 / .28); }
      .mushaf-svg-surface [data-baglib-mark="amber"] > [data-baglib-hitbox], .mushaf-svg-surface span[data-baglib-mark="amber"] { fill: rgb(250 204 21 / .45); background-color: rgb(250 204 21 / .45); }
      .mushaf-svg-surface [data-baglib-mark="emerald"] > [data-baglib-hitbox], .mushaf-svg-surface span[data-baglib-mark="emerald"] { fill: rgb(74 222 128 / .4); background-color: rgb(74 222 128 / .4); }
      .mushaf-svg-surface [data-baglib-mark="rose"] > [data-baglib-hitbox], .mushaf-svg-surface span[data-baglib-mark="rose"] { fill: rgb(248 113 113 / .38); background-color: rgb(248 113 113 / .38); }
      .mushaf-svg-surface [data-baglib-mark="sky"] > [data-baglib-hitbox], .mushaf-svg-surface span[data-baglib-mark="sky"] { fill: rgb(96 165 250 / .38); background-color: rgb(96 165 250 / .38); }
      .mushaf-svg-surface [data-baglib-mark="violet"] > [data-baglib-hitbox], .mushaf-svg-surface span[data-baglib-mark="violet"] { fill: rgb(192 132 252 / .38); background-color: rgb(192 132 252 / .38); }
      .dark .mushaf-svg-surface [data-baglib-selected] path,.dark .mushaf-svg-surface [data-baglib-hover-word] path { fill:#34d399 !important; }
      ${darkPalette}
    `}</style>
    {!preview && (controlsHost ? createPortal(<div className="flex flex-wrap items-center gap-2">{controls}</div>, controlsHost) : <div className="absolute left-0 top-1/2 -translate-y-1/2 z-10 flex flex-col gap-2 rounded-2xl bg-surface/95 border border-subtle p-2 shadow-lg max-h-[70dvh] overflow-auto">{controls}</div>)}
    {/* KEY-308: with the controls in the shared header (KEY-305) the floating rail is gone, so the page no longer needs its wide gutters. */}
    <div className={preview ? 'w-full px-3 sm:px-5 py-3 bg-white dark:bg-zinc-950' : `flex-1 min-h-0 overflow-auto overscroll-contain [scrollbar-gutter:stable_both-edges] bg-white dark:bg-zinc-950 ${controlsHost ? 'px-4 sm:px-8 pt-6 pb-10' : 'px-14 sm:px-20 pt-16 pb-24'}`}>
      <div ref={surface} className={`mushaf-svg-surface mx-auto text-zinc-900 dark:text-zinc-100 ${preview ? 'pointer-events-none select-none' : ''}`} style={preview ? { width: '100%', maxWidth: '360px', containerType: 'inline-size' } : { width: `${zoom}%`, containerType: 'inline-size', maxWidth: zoom === 100 ? `min(100%, calc((100cqh - ${controlsHost ? '4rem' : '10rem'}) * 0.68))` : undefined }} onClick={preview ? undefined : event => {
        const target = targetAt(event);
        if (suppressClick.current) { suppressClick.current = false; return; }
        if (event.shiftKey) {
          const end = wordRef(target);
          const anchor = range?.start ?? (selectedAyah ? { surah: selectedAyah.surah, ayah: selectedAyah.ayah, word: 0 } : null);
          if (end && anchor) { setRange({ start: anchor, end }); return; }
        }
        if (range) setRange(null);
        if (clickTimer.current) clearTimeout(clickTimer.current);
        clickTimer.current = setTimeout(() => select(target), 250);
      }} onDoubleClick={preview ? undefined : event => {
        if (clickTimer.current) clearTimeout(clickTimer.current);
        const target = targetAt(event);
        const reference = svgWordLocation(target);
        onSelectAyah(null);
        if (reference) onExploreAyah?.({ ...reference, wordText: target?.getAttribute('data-canonical') || target?.getAttribute('data-hafs') || undefined });
      }} onClickCapture={preview ? undefined : event => {
        const native=event.nativeEvent as MouseEvent & {pointerType?:string;sourceCapabilities?:{firesTouchEvents?:boolean}};
        if(touchOpened.current&&(native.pointerType==='touch'||native.sourceCapabilities?.firesTouchEvents)){event.preventDefault();event.stopPropagation();}
        touchOpened.current=false;
      }} onContextMenu={preview ? undefined : event => {
        if (clickTimer.current) clearTimeout(clickTimer.current);
        const target = targetAt(event);
        const reference = svgWordLocation(target);
        const word = wordRef(target);
        const inRange = ordered && word && wordInRange(word, ordered) ? ordered : undefined;
        if (reference && onContextAyah) { event.preventDefault(); onContextAyah({ ...reference, wordText: target?.getAttribute('data-canonical') || target?.getAttribute('data-hafs') || undefined, range: inRange }, { x: event.clientX, y: event.clientY }); }
      }} onPointerMove={preview ? undefined : event => highlight(targetAt(event), event.pointerType !== 'touch' && !event.buttons)} onPointerOver={preview ? undefined : event => highlight(targetAt(event), event.pointerType !== 'touch' && !event.buttons)} onPointerLeave={preview ? undefined : () => highlight(null)} onPointerDownCapture={preview ? undefined : startDrag} onFocus={preview ? undefined : event => highlight(event.target as Element)} onBlur={preview ? undefined : () => highlight(null)} onPointerDown={preview ? undefined : event => {
        if(event.pointerType !== 'touch')return;
        const target = targetAt(event); const reference = svgWordLocation(target); if(!reference)return;
        const x=event.clientX,y=event.clientY;
        touchOpened.current=false;
        const timer=setTimeout(()=>{touchOpened.current=true;if(clickTimer.current)clearTimeout(clickTimer.current);onContextAyah?.(reference,{x,y});},550);
        const cancel=()=>{clearTimeout(timer); document.removeEventListener('pointerup',cancel);document.removeEventListener('pointercancel',cancel);document.removeEventListener('pointermove',move);};
        const move=(next:PointerEvent)=>{if(next.pointerType==='touch'&&Math.hypot(next.clientX-x,next.clientY-y)>10)cancel();};
        document.addEventListener('pointerup',cancel,{once:true});document.addEventListener('pointercancel',cancel,{once:true});document.addEventListener('pointermove',move);
      }} onKeyDown={preview ? undefined : event => { if (event.key === 'Escape' && range) { setRange(null); return; } if(event.key==='ContextMenu' || event.shiftKey && event.key==='F10'){const target=targetAt(event as unknown as React.MouseEvent);const reference=svgWordLocation(target);if(reference){event.preventDefault();event.stopPropagation();const r=(event.target as Element).getBoundingClientRect();onContextAyah?.(reference,{x:r.x+r.width/2,y:r.bottom});}return;} if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(event.target as Element); } }}>
        {page.glyphLines ? fontLoaded !== page.fontUrl ? <p role={fontError === page.fontUrl ? 'alert' : 'status'}>{t(fontError === page.fontUrl ? 'quranReaderError' : 'quranLoading')}</p> : page.textFont ? <div dir="rtl" lang="ar" data-mushaf-text-page={page.mushafSet} style={{ lineHeight: 2.1 }}>
          {page.glyphLines.map(line => <div key={line.number} data-mushaf-line={line.type === 'ayah' ? line.number : undefined} data-mushaf-line-type={line.type} className={`flex min-h-[2.1em] items-center gap-[.16em] ${line.centered || line.type !== 'ayah' ? 'justify-center' : 'justify-between'}`}>
            {line.type === 'ayah' ? line.words.map(word => <span key={`${word.surah}:${word.ayah}:${word.position}`} tabIndex={preview ? undefined : 0} role={preview ? undefined : 'button'} aria-label={preview ? undefined : t('quranAyahInspector')+' '+word.surah+':'+word.ayah} data-surah={word.surah} data-aya={word.ayah} data-word-index-in-ayah={word.position} data-canonical={word.text} style={{ fontFamily: fontName, whiteSpace: 'nowrap' }}>{word.glyph}</span>) : line.type === 'surah_name' ? <span className="font-reading text-[.7em]">{surahHeading(line.surah)}</span> : <span style={{ fontFamily: fontName }}>{page.basmalaWords}</span>}
          </div>)}
        </div> : <div dir="rtl" lang="ar" style={{ fontSize: page.layoutMode === 'adapted' ? '4.2cqw' : '5.5cqw', lineHeight: 1.8, aspectRatio: page.layoutMode === 'adapted' ? '382.68 / 547.09' : undefined }}>
          {page.glyphLines.map(line => <div key={line.number} data-quran-unicode-line={page.layoutMode === 'adapted' || undefined} style={page.layoutMode === 'adapted' ? { height: `${100 / 15}%`, alignItems: 'center' } : undefined} className={`flex min-h-[1.8em] ${line.centered || line.type !== 'ayah' ? 'justify-center' : 'justify-between'}`}>
            {line.type === 'ayah' ? line.words.map(word => <span key={`${word.surah}:${word.ayah}:${word.position}`} tabIndex={preview ? undefined : 0} role={preview ? undefined : 'button'} aria-label={preview ? undefined : t('quranAyahInspector')+' '+word.surah+':'+word.ayah} data-surah={word.surah} data-aya={word.ayah} data-word-index-in-ayah={word.position} data-canonical={word.text} style={{ fontFamily: word.marker ? 'sans-serif' : fontName, fontSize: word.marker ? '.6em' : undefined, whiteSpace: 'nowrap' }}>{word.glyph}</span>) : <span className="font-reading text-[.7em]">{line.type === 'surah_name' ? surahHeading(line.surah) : page.basmala}</span>}
          </div>)}
        </div> : <div dangerouslySetInnerHTML={markup} />}
      </div>
    </div>
  </div>;
}
