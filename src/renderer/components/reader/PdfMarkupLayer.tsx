'use client';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { STAMPS, UNIT_POINTS, calibratedScale, measurementLabel, type MeasureUnit, type MeasureMode } from '../../../shared/pdf-study-tools';
import { loadedTranslations as translations } from '../../locales/loader';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { MessageSquare } from 'lucide-react';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import type { PdfEmbeddedMark } from '../../../shared/pdf-owned-annotations';
import { isShapeTool, parseShapeMark, shapeFromDrag, type MarkupTool, type Point, type ShapeMark } from '../../../shared/pdf-markup';
import { DEFAULT_MARKER, MARKER_INK, markerCorners, markerFromStroke, markerSize, MARKER_SIZE, MIN_STROKE, strokeIsFree, type GreyStrip, type MarkerPrefs } from '../../../shared/line-marker';
import { HIGHLIGHT_COLOR_HEX } from './PdfNativeViewer';

/**
 * What the PDF pages need to draw and make study marks (Waves 8.3, 9.1, 9.4). Given by the reader through context,
 * so the viewer's page components need no new props.
 */
export interface PdfMarkupContextValue {
  tool: MarkupTool;
  color: string;
  /** The drawn highlighter (KEY-822): its thickness, and what the reader is told of a page. */
  marker?: MarkerPrefs;
  onMarker?: (prefs: MarkerPrefs) => void;
  onPageWords?: (page: number, words: boolean) => void;
  /** A finished drag (or click) with a shape tool: the reader saves it. */
  onCreate: (mark: ShapeMark) => void;
  /** A click on a saved shape or pin: the reader opens it. */
  onOpen: (item: KnowledgeItemDTO, at: { x: number; y: number }) => void;
  /** The comment of a drawn line, opened from its sign. */
  onOpenComment?: (item: KnowledgeItemDTO, at: { x: number; y: number }) => void;
  /** Inline on-page text box editing state & callbacks. */
  editingTextId?: string | null;
  onStartEditText?: (id: string | null) => void;
  onSaveTextInline?: (item: KnowledgeItemDTO, nextText: string) => Promise<void> | void;
  onAdoptFreeText?: (mark: PdfEmbeddedMark, nextText: string) => Promise<KnowledgeItemDTO | null>;
  /** Open and total comment threads per item: a pin with threads, all resolved, turns grey. */
  threadCounts: Record<string, { open: number; total: number }>;
  labels: { pin: string; textBox: string; drawHint: string; markerHint?: string };
}
const PdfMarkupContext = createContext<PdfMarkupContextValue | null>(null);
export const PdfMarkupProvider = PdfMarkupContext.Provider;
export const usePdfMarkupContext = () => useContext(PdfMarkupContext);

const hex = (color: string) => HIGHLIGHT_COLOR_HEX[color] || HIGHLIGHT_COLOR_HEX.amber;

const corners = (mark: ShapeMark) => mark.from && mark.to && mark.thickness && mark.ratio ? markerCorners({ from: mark.from, to: mark.to, thickness: mark.thickness, ratio: mark.ratio }).map(corner => `${corner.x},${corner.y}`).join(' ') : '';
/** The ink itself lies under the words and blends with the scan. */
function MarkerInk({ mark, dark }: { mark: ShapeMark; dark: boolean }) {
  const ink = dark ? hex(mark.color) : MARKER_INK[mark.color] ?? MARKER_INK.amber;
  return <polygon points={corners(mark)} fill={ink} stroke={ink} strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={(mark.opacity ?? 1) * (dark ? .6 : 1)} />;
}

/** The part of the page's picture round a place, in grey. The colours of the reading theme are not in it. */
function greyStrip(page: HTMLElement | null, y: number): GreyStrip | null {
  const canvas = page?.querySelector<HTMLCanvasElement>('.pdf-canvas');
  if (!canvas?.width || !canvas.height) return null;
  try {
    const width = Math.min(1100, canvas.width), scale = width / canvas.width, pageHeight = canvas.height * scale;
    const top = Math.max(0, Math.floor((y / 100 - .06) * pageHeight)), height = Math.min(Math.floor(pageHeight), Math.ceil((y / 100 + .06) * pageHeight)) - top;
    if (height < 10) return null;
    const small = new OffscreenCanvas(width, height), pen = small.getContext('2d', { willReadFrequently: true });
    if (!pen) return null;
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, width, height);
    pen.drawImage(canvas, 0, top / scale, canvas.width, height / scale, 0, 0, width, height);
    const colors = pen.getImageData(0, 0, width, height).data, data = new Uint8Array(width * height);
    for (let index = 0; index < data.length; index++) data[index] = colors[index * 4] * .3 + colors[index * 4 + 1] * .59 + colors[index * 4 + 2] * .11;
    return { data, width, height, top, pageHeight };
  } catch { return null; }
}

function ShapeSvg({ mark, preview }: { mark: ShapeMark; preview?: boolean }) {
  const stroke = hex(mark.color);
  const common = { stroke, strokeWidth: 2, vectorEffect: 'non-scaling-stroke' as const, fill: 'none', opacity: preview ? 0.7 : 1 };
  const { x, y, width, height } = mark.box;
  if (mark.shape === 'marker') return <polygon points={corners(mark)} fill="transparent" stroke="transparent" strokeWidth={2} vectorEffect="non-scaling-stroke" />;
  if (mark.shape === 'measure' && mark.measurement?.mode === 'distance' && mark.from && mark.to) return <line x1={mark.from.x} y1={mark.from.y} x2={mark.to.x} y2={mark.to.y} {...common} />;
  if (mark.shape === 'measure' || mark.shape === 'stamp' || mark.shape === 'rect') return <rect x={x} y={y} width={width} height={height} {...common} />;
  if (mark.shape === 'area') return <rect x={x} y={y} width={width} height={height} {...common} strokeDasharray="6 4" fill={stroke} fillOpacity={0.08} />;
  if (mark.shape === 'oval') return <ellipse cx={x + width / 2} cy={y + height / 2} rx={width / 2} ry={height / 2} {...common} />;
  if (mark.shape === 'arrow' && mark.from && mark.to) {
    // The head is drawn in page percent, so it is computed here rather than with an SVG marker (which would stretch).
    const angle = Math.atan2(mark.to.y - mark.from.y, mark.to.x - mark.from.x), size = 2;
    const left = { x: mark.to.x - size * Math.cos(angle - 0.45), y: mark.to.y - size * Math.sin(angle - 0.45) };
    const right = { x: mark.to.x - size * Math.cos(angle + 0.45), y: mark.to.y - size * Math.sin(angle + 0.45) };
    return <g {...common}><line x1={mark.from.x} y1={mark.from.y} x2={mark.to.x} y2={mark.to.y} /><polyline points={`${left.x},${left.y} ${mark.to.x},${mark.to.y} ${right.x},${right.y}`} /></g>;
  }
  return null;
}

function InlineTextBox({
  item,
  mark,
  editing,
  placeholder,
  onStartEdit,
  onSave,
  onCancel,
}: {
  item: KnowledgeItemDTO;
  mark: ShapeMark;
  editing: boolean;
  placeholder: string;
  onStartEdit: () => void;
  onSave: (nextText: string) => void;
  onCancel: () => void;
}) {
  const initial = item.noteContent ?? '';
  const [draft, setDraft] = useState(initial);
  const committedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) {
      committedRef.current = false;
      const timer = setTimeout(() => {
        setDraft(item.noteContent ?? '');
        textareaRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [editing, item.noteContent]);

  const commit = (nextValue: string) => {
    if (committedRef.current) return;
    committedRef.current = true;
    onSave(nextValue);
  };

  if (editing) {
    return (
      <textarea
        ref={textareaRef}
        data-inline-text-editor={item.id}
        data-pdf-mark="text"
        data-mark-id={item.id}
        dir="auto"
        maxLength={4000}
        value={draft}
        placeholder={placeholder}
        onChange={e => setDraft(e.target.value)}
        onClick={e => e.stopPropagation()}
        onPointerDown={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()}
        onKeyDown={e => {
          e.stopPropagation();
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            commit(draft);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            if (draft !== initial && draft.trim()) {
              commit(draft);
            } else {
              committedRef.current = true;
              onCancel();
            }
          }
        }}
        onBlur={() => commit(draft)}
        className="absolute z-[35] resize-none overflow-auto whitespace-pre-wrap break-words rounded-sm border-2 bg-white/95 px-1.5 py-1 text-[11px] leading-snug text-neutral-900 shadow-sm outline-none ring-2 ring-amber-500/70"
        style={{
          left: `${mark.box.x}%`,
          top: `${mark.box.y}%`,
          width: `${mark.box.width}%`,
          minHeight: `${mark.box.height}%`,
          borderColor: hex(mark.color),
        }}
      />
    );
  }

  return (
    <button
      type="button"
      data-pdf-mark="text"
      data-mark-id={item.id}
      dir={mark.language === 'ar' ? 'rtl' : 'auto'}
      onClick={e => {
        e.stopPropagation();
        onStartEdit();
      }}
      className="absolute z-[26] flex cursor-text items-start justify-start overflow-auto whitespace-pre-wrap break-words rounded-sm border-2 bg-white/90 px-1.5 py-1 text-start text-[11px] leading-snug text-neutral-900"
      style={{
        left: `${mark.box.x}%`,
        top: `${mark.box.y}%`,
        width: `${mark.box.width}%`,
        minHeight: `${mark.box.height}%`,
        borderColor: hex(mark.color),
      }}
    >
      {item.noteContent || placeholder}
    </button>
  );
}

/** Shapes, text boxes and pins of one page, and the drawing surface while a shape tool is armed. */
export function PdfMarkupLayer({ pageNumber, items, wordless = false, dark = false }: { pageNumber: number; items: KnowledgeItemDTO[]; /** The page is known to have no words to select. */ wordless?: boolean; dark?: boolean }) {
  const context = useContext(PdfMarkupContext);
  const surface = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ start: Point; end: Point } | null>(null);
  const { t, lang } = useThemeLanguage();
  const [stampId, setStampId] = useState<string>(STAMPS[0].id);
  const [stampLanguage, setStampLanguage] = useState<'ar' | 'en' | null>(null);
  const [measureMode, setMeasureMode] = useState<MeasureMode>('distance');
  const [unit, setUnit] = useState<MeasureUnit>('pt');
  const [knownLength, setKnownLength] = useState(10);
  const [calibrating, setCalibrating] = useState(false);
  const [calibration, setCalibration] = useState<{ unit: MeasureUnit; scale: number } | null>(null);
  // KEY-822: the highlighter draws on a page without words. The picture is read once, when the stroke begins.
  const [stroke, setStroke] = useState<{ start: Point; end: Point; free: boolean } | null>(null);
  const strip = useRef<GreyStrip | null>(null);
  const pressed = useRef(false);
  const inking = wordless && context?.tool === 'highlight';
  const markerPrefs = context?.marker ?? DEFAULT_MARKER;
  const inkOf = (from: Point, to: Point, free: boolean) => {
    const page = surface.current?.getBoundingClientRect();
    return page?.width ? markerFromStroke({ number: pageNumber, width: page.width, height: page.height }, from, to, context?.color ?? 'amber', markerPrefs, free, strip.current) : null;
  };
  const turnWheel = useRef<(event: WheelEvent) => void>(() => {});
  useEffect(() => {
    turnWheel.current = event => {
      if (!stroke) return;
      event.preventDefault(); event.stopPropagation();
      const page = surface.current?.getBoundingClientRect(), now = inkOf(stroke.start, stroke.end, stroke.free);
      const size = markerPrefs.fit && now?.thickness && page ? now.thickness / 100 * page.width : markerPrefs.size;
      context?.onMarker?.({ ...markerPrefs, size: markerSize(size + (event.deltaY < 0 ? MARKER_SIZE.step : -MARKER_SIZE.step)), fit: false });
    };
  });
  useEffect(() => {
    const element = surface.current;
    if (!inking || !element) return;
    const turn = (event: WheelEvent) => turnWheel.current(event);
    element.addEventListener('wheel', turn, { passive: false });
    return () => element.removeEventListener('wheel', turn);
  }, [inking]);
  if (!context) return null;
  const inked = inking && stroke ? inkOf(stroke.start, stroke.end, stroke.free) : null;
  const marks = items.map(item => ({ item, mark: parseShapeMark(item.location) })).filter((entry): entry is { item: KnowledgeItemDTO; mark: ShapeMark } => Boolean(entry.mark));
  const drawing = isShapeTool(context.tool);
  const point = (event: React.PointerEvent): Point => {
    const box = surface.current!.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * 100, y: ((event.clientY - box.top) / box.height) * 100 };
  };
  const sizes = () => { const box = surface.current!.getBoundingClientRect(); return { number: pageNumber, width: box.width, height: box.height }; };
  /** KEY-830: the saved mark under the highlighter: a press on it opens it, as with the selecting tool. */
  const markUnder = (event: React.MouseEvent) => {
    const id = document.elementsFromPoint(event.clientX, event.clientY).find(element => element.closest('[data-mark-id]'))?.closest('[data-mark-id]')?.getAttribute('data-mark-id');
    return id ? items.find(item => item.id === id) : undefined;
  };
  const preview = drag ? shapeFromDrag(context.tool, pageNumber, drag.start, drag.end, context.color) : null;
  const open = (item: KnowledgeItemDTO) => (event: React.MouseEvent) => { event.stopPropagation(); context.onOpen(item, { x: event.clientX, y: event.clientY }); };
  const drawn = marks.filter(({ mark }) => mark.shape === 'marker');
  return <>
    {(drawn.length > 0 || inked) && <svg className="pointer-events-none absolute inset-0 z-[11] h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style={{ mixBlendMode: dark ? 'screen' : 'multiply' }}>
      {drawn.map(({ item, mark }) => <g key={item.id} data-pdf-ink={item.id}><MarkerInk mark={mark} dark={dark} /></g>)}
      {inked && <g data-pdf-ink="new"><MarkerInk mark={inked} dark={dark} /></g>}
    </svg>}
    {/* Outlines are drawn without catching the mouse, so the text under them stays selectable; their edges take clicks. */}
    <svg className="pdf-markup-shapes pointer-events-none absolute inset-0 z-[25] h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {marks.filter(({ mark }) => mark.shape !== 'pin' && mark.shape !== 'text' && mark.shape !== 'stamp').map(({ item, mark }) => <g key={item.id} data-pdf-mark={mark.shape} data-mark-id={item.id} tabIndex={0} className="pointer-events-auto cursor-pointer outline-none! focus-visible:[&_*]:stroke-focus" style={{ pointerEvents: mark.shape === 'marker' ? 'all' : 'visibleStroke' }} onClick={open(item)}>
        <ShapeSvg mark={mark} />
      </g>)}
      {preview && preview.shape !== 'pin' && preview.shape !== 'text' && <ShapeSvg mark={preview} preview />}
    </svg>
    {marks.filter(({ mark }) => mark.shape === 'text').map(({ item, mark }) => (
      <InlineTextBox
        key={item.id}
        item={item}
        mark={mark}
        editing={context.editingTextId === item.id}
        placeholder={context.labels.textBox}
        onStartEdit={() => context.onStartEditText?.(item.id)}
        onSave={nextText => { void context.onSaveTextInline?.(item, nextText); }}
        onCancel={() => context.onStartEditText?.(null)}
      />
    ))}
    {marks.filter(({ mark }) => mark.shape === 'stamp' || mark.shape === 'measure').map(({ item, mark }) => <button key={item.id} type="button" data-pdf-mark={mark.shape} data-mark-id={item.id} dir={mark.language === 'ar' ? 'rtl' : 'auto'} onClick={open(item)}
      className="absolute z-[26] rounded-md border-2 bg-white/90 px-1.5 py-1 text-center text-sm font-semibold leading-relaxed text-neutral-900"
      style={{ left: `${mark.box.x}%`, top: `${mark.box.y}%`, width: `${mark.shape === 'measure' ? Math.max(mark.box.width, 12) : mark.box.width}%`, minHeight: mark.shape === 'measure' ? undefined : `${mark.box.height}%`, borderColor: hex(mark.color), fontFamily: mark.shape === 'stamp' ? 'Noto Naskh Arabic, serif' : undefined }}>
      {mark.shape === 'measure' ? measurementLabel(mark, lang) : item.noteContent || context.labels.textBox}
    </button>)}
    {/* A drawn line with a comment has its sign at the line's end. */}
    {drawn.filter(({ item }) => item.noteContent?.trim()).map(({ item, mark }) => <button key={item.id} type="button" data-comment-icon={item.id} aria-label={context.labels.pin} title={context.labels.pin} onClick={event => { event.stopPropagation(); context.onOpenComment?.(item, { x: event.clientX, y: event.clientY }); }}
      className="absolute z-[41] flex size-5 -translate-x-1/2 -translate-y-full cursor-pointer items-center justify-center rounded-full rounded-bl-none border-2 border-white text-white shadow-md" style={{ left: `${Math.min(98, mark.box.x + mark.box.width)}%`, top: `${Math.max(3, mark.box.y)}%`, backgroundColor: hex(mark.color) }}>
      <MessageSquare size={10} aria-hidden="true" /></button>)}
    {marks.filter(({ mark }) => mark.shape === 'pin').map(({ item, mark }) => {
      const counts = context.threadCounts[item.id];
      const open_ = counts?.open ?? 0;
      const resolved = Boolean(counts && counts.total > 0 && counts.open === 0);
      return <button key={item.id} type="button" data-pdf-mark="pin" data-mark-id={item.id} aria-label={context.labels.pin} title={item.noteContent || context.labels.pin} onClick={open(item)}
        className="absolute z-[27] flex size-6 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none border-2 border-white text-white shadow-md"
        data-pin-resolved={resolved || undefined}
        style={{ left: `${mark.box.x}%`, top: `${mark.box.y}%`, backgroundColor: resolved ? '#9ca3af' : hex(mark.color) }}>
        <MessageSquare size={12} aria-hidden="true" />
        {open_ > 1 && <span className="absolute -end-2 -top-2 rounded-full bg-rose-600 px-1 text-[9px] leading-tight">{open_}</span>}
      </button>;
    })}
    {(context.tool === 'stamp' || context.tool === 'measure') && <div data-pdf-study-options className="absolute start-2 top-2 z-[45] flex w-[22rem] max-w-[calc(100%-1rem)] flex-wrap items-center gap-2 rounded-lg border border-subtle bg-surface p-2 text-xs text-main shadow-lg" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {context.tool === 'stamp' ? <>
        <select data-stamp-choice aria-label={t('markupToolStamp')} value={stampId} onChange={event => setStampId(event.target.value)} className="min-w-0 rounded border border-subtle bg-canvas p-1 leading-relaxed">
          {STAMPS.map(stamp => <option key={stamp.id} value={stamp.id}>{translations[stampLanguage ?? lang][stamp.label]}</option>)}
        </select>
        <select data-stamp-language aria-label={t('stampLanguage')} value={stampLanguage ?? lang} onChange={event => setStampLanguage(event.target.value as 'ar' | 'en')} className="min-w-0 max-w-full rounded border border-subtle bg-canvas p-1">
          <option value="ar">{t('langArabic')}</option><option value="en">{t('langEnglish')}</option>
        </select>
      </> : <>
        <select data-measure-mode aria-label={t('measureMode')} value={measureMode} onChange={event => setMeasureMode(event.target.value as MeasureMode)} className="min-w-0 max-w-full rounded border border-subtle bg-canvas p-1"><option value="distance">{t('measureDistance')}</option><option value="area">{t('measureArea')}</option></select>
        <select data-measure-unit aria-label={t('measureUnit')} value={unit} onChange={event => { setUnit(event.target.value as MeasureUnit); setCalibration(null); }} className="min-w-0 max-w-full rounded border border-subtle bg-canvas p-1">
          <option value="pt">{t('measurePt')}</option><option value="cm">{t('measureCm')}</option><option value="mm">{t('measureMm')}</option><option value="inch">{t('measureInch')}</option>
        </select>
        <input data-measure-length aria-label={t('measureLength')} type="number" min="0.001" max="100000" step="any" value={knownLength} onChange={event => setKnownLength(Number(event.target.value))} className="w-16 rounded border border-subtle bg-canvas p-1" />
        <button data-measure-calibrate type="button" disabled={!Number.isFinite(knownLength) || knownLength <= 0} aria-pressed={calibrating} onClick={() => setCalibrating(value => !value)} className="rounded border border-subtle p-1">{t('measureCalibrate')}</button>
        <button type="button" onClick={() => { setCalibration(null); setCalibrating(false); }} className="rounded border border-subtle p-1">{t('measureReset')}</button>
        <p className="w-full leading-relaxed" role="status">{t(calibrating ? 'measureCalibrating' : 'measureReady')}</p>
      </>}
    </div>}
    {drawing && <div ref={surface} data-pdf-draw-surface={context.tool} title={context.labels.drawHint} className="absolute inset-0 z-[40] cursor-crosshair touch-none"
      onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); const at = point(event); setDrag({ start: at, end: at }); event.currentTarget.setPointerCapture?.(event.pointerId); }}
      onPointerMove={event => { if (drag) setDrag({ ...drag, end: point(event) }); }}
      onPointerUp={event => {
        if (!drag) return;
        const mark = shapeFromDrag(context.tool, pageNumber, drag.start, point(event), context.color);
        setDrag(null);
        if (!mark) return;
        if (mark.shape === 'stamp') {
          const stamp = STAMPS.find(entry => entry.id === stampId)!;
          context.onCreate({ ...mark, stampId: stamp.id, language: stampLanguage ?? lang, color: stamp.color });
        } else if (mark.shape === 'measure' && mark.from && mark.to) {
          const element = surface.current?.closest<HTMLElement>('[data-pdf-width]');
          const page = { width: Number(element?.dataset.pdfWidth), height: Number(element?.dataset.pdfHeight) };
          if (!page.width || !page.height) return;
          if (calibrating) {
            setCalibration({ unit, scale: calibratedScale(mark.from, mark.to, page, knownLength) });
            setCalibrating(false);
          } else context.onCreate({ ...mark, measurement: { mode: measureMode, unit, page, pointsPerUnit: calibration?.unit === unit ? calibration.scale : UNIT_POINTS[unit], language: lang } });
        } else context.onCreate(mark);
      }}
      onPointerCancel={() => setDrag(null)} />}
    {inking && <div ref={surface} data-pdf-draw-surface="marker" title={context.labels.markerHint} className="absolute inset-0 z-[40] cursor-crosshair touch-none"
      onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); const at = point(event); strip.current = greyStrip(surface.current?.parentElement ?? null, at.y); pressed.current = false; setStroke({ start: at, end: at, free: event.shiftKey }); event.currentTarget.setPointerCapture?.(event.pointerId); }}
      onPointerMove={event => {
        if (!stroke) { event.currentTarget.style.cursor = markUnder(event) ? 'pointer' : ''; return; }
        const end = point(event); setStroke({ ...stroke, end, free: event.shiftKey || strokeIsFree(sizes(), stroke.start, end, stroke.free) });
      }}
      onPointerUp={event => {
        if (!stroke) return;
        const end = point(event), page = sizes();
        pressed.current = Math.hypot((end.x - stroke.start.x) / 100 * page.width, (end.y - stroke.start.y) / 100 * page.height) < MIN_STROKE;
        const mark = pressed.current ? null : inkOf(stroke.start, end, event.shiftKey || strokeIsFree(page, stroke.start, end, stroke.free));
        setStroke(null); strip.current = null; if (mark) context.onCreate(mark);
      }}
      onClick={event => {
        // The end of a stroke is a click too. A press on no mark of BagLib's goes on to the page, which knows the file's own.
        const item = pressed.current ? markUnder(event) : undefined;
        if (!pressed.current || item) event.stopPropagation();
        if (item) context.onOpen(item, { x: event.clientX, y: event.clientY });
      }}
      onPointerCancel={() => { setStroke(null); strip.current = null; }} />}
  </>;
}
