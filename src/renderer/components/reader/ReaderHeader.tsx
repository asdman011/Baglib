'use client';
import { matchesShortcut } from '../actions/shortcuts';
import React, { useEffect, useId, useRef, useState } from 'react';
import { ALargeSmall, ArrowLeft, ChevronLeft, ChevronRight, Eye, Search, PanelRight, Maximize2, Menu as MenuIcon, BookOpenText, MoreHorizontal, Save, Settings, Wrench, ZoomIn, ZoomOut, Check, FileType2, PencilRuler } from 'lucide-react';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { Button, IconButton } from '../ui/Button';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { MarkupBarCompact } from './ReaderMarkupBar';
import type { TranslationKey } from '../../translations';
import type { ReaderViewMode } from '../../libs/reader/types';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEPS, clampZoom, zoomStep, type PdfFit } from '../../libs/reader/pdf-zoom';
import type { PictureEdit } from '../../../shared/reader-picture';
import type { PdfFeature } from '../../../shared/types/pdf-editor';
import type { StirlingWorkstationMode } from './PdfWorkstationTools';
import { formatReaderNumber, parseReaderPage } from './reader-chrome-state';

/** KEY-749: what a button of the reader's bar opens: the Menu (file, save, then all tools) or one group of tools. */
export type ReaderToolsSection = 'menu' | 'annotate' | 'organize' | 'convert';
export const READER_BAR_SECTIONS: readonly { id: ReaderToolsSection; label: TranslationKey }[] = [
  { id: 'menu', label: 'readerBarMenu' }, { id: 'annotate', label: 'readerBarEdit' }, { id: 'organize', label: 'readerBarOrganize' }, { id: 'convert', label: 'readerBarConvert' },
];

export interface ReaderHeaderProps {
  title: string; author?: string; format: string; dir: 'rtl' | 'ltr';
  page?: number; total?: number; onPage?: (page: number) => void;
  viewMode: ReaderViewMode; onViewMode: (mode: ReaderViewMode) => void;
  zoom?: number; onZoom?: (zoom: number) => void; onFit?: () => void; onReflow?: () => void;
  /** Least and most zoom, when they are not those of a PDF. */
  zoomRange?: [number, number]; fitMode?: PdfFit; onFitMode?: (fit: PdfFit) => void;
  /** KEY-508: a picture of a page; the rectangle is in points of the page as it is shown. */
  redactPicture?: (page: number, rect: number[]) => void; editPicture?: (page: number, rect: number[], payload: { action: PictureEdit | 'link'; url?: string; target?: number }) => void;
  /** KEY-515: a tool of the workstation, and changes to one page, from the menu of the page. */
  openTool?: (tool: PdfFeature, mode: StirlingWorkstationMode) => void; pageOperation?: (kind: 'rotate' | 'delete', page: number) => void;
  onClose: () => void; onPanel: () => void; panelOpen?: boolean; onSearch: () => void; onTools?: () => void;
  /** KEY-749: Menu, Edit, Organize and Convert, where the document has tools (PDF). */
  onOpenTools?: (section: ReaderToolsSection) => void; toolsSection?: ReaderToolsSection;
  /** KEY-751: a book that is not a PDF shows the same buttons greyed out; their tip offers Convert to PDF. */
  onConvertToPdf?: () => void; converting?: boolean;
  /** KEY-751: shows or hides the floating tool dock, which can otherwise only come back from the More menu. */
  dockShown?: boolean; onToggleDock?: () => void;
  onSave?: () => void; saveState?: string; saveLabel?: string; saveDisabled?: boolean;
  focusMode?: boolean; onFocusMode?: (focus: boolean) => void;
  /** KEY-749, layout C: the top bar and the dock step aside for one small bar at the foot of the page. */
  onReadingMode?: () => void;
  visible?: boolean; onMouseEnter?: () => void; onMouseLeave?: () => void;
  markupBar?: React.ReactNode; overflowItems?: MenuItemProps[];
  ocrChip?: React.ReactNode;
  /** KEY-857: how far one is in the pathway step this book is read for. */
  stepCircle?: React.ReactNode;
  /** KEY-862: "Add to pathway", second in the menu. */
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

export function ReaderHeader({ title, author, format, dir, page, total, onPage, viewMode, onViewMode, zoom = 100, onZoom, onFit, onReflow, zoomRange = [MIN_ZOOM, MAX_ZOOM], fitMode, onFitMode,
  onClose, onPanel, panelOpen, onSearch, onTools, onOpenTools, toolsSection, onConvertToPdf, converting = false, dockShown, onToggleDock, onSave, saveState = 'recorded', saveLabel, saveDisabled,
  focusMode = false, onFocusMode, onReadingMode, visible = true, onMouseEnter, onMouseLeave, markupBar, overflowItems = [], ocrChip, stepCircle, t }: ReaderHeaderProps) {
  const [hasFocus, setHasFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [peek, setPeek] = useState(false);
  const [goTo, setGoTo] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const toolbarId = useId();
  // KEY-751: the tip under the greyed buttons of a book that is not a PDF.
  const [notPdfTip, setNotPdfTip] = useState(false);
  const tipTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);
  const shown = visible || hasFocus || pinned || peek;
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const handleFocusIn = () => setHasFocus(true);
    const handleFocusOut = () => {
      setTimeout(() => {
        if (!el.contains(document.activeElement)) {
          setHasFocus(false);
        }
      }, 0);
    };
    el.addEventListener('focusin', handleFocusIn);
    el.addEventListener('focusout', handleFocusOut);
    return () => {
      el.removeEventListener('focusin', handleFocusIn);
      el.removeEventListener('focusout', handleFocusOut);
    };
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (matchesShortcut(event, 'reader-focus', 'reader') && onFocusMode) { event.preventDefault(); setHasFocus(false); setPeek(false); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); onFocusMode(!focusMode); }
      if (event.key === 'Escape' && focusMode) { setHasFocus(false); setPeek(false); onFocusMode?.(false); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [focusMode, onFocusMode]);
  useEffect(() => {
    const handleMove = (e: MouseEvent) => {
      if (headerRef.current) {
        const rect = headerRef.current.getBoundingClientRect();
        const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
        if (!inside && peek) {
          setPeek(false);
          onMouseLeave?.();
        }
      }
    };
    window.addEventListener('mousemove', handleMove);
    return () => window.removeEventListener('mousemove', handleMove);
  }, [peek, onMouseLeave]);
  useEffect(() => {
    const header = headerRef.current;
    const region = header?.closest<HTMLElement>('[role="region"]');
    if (!header || !region) return;
    // The selection bar opens in a layer outside the reader, so the page itself carries the height too.
    const holders = [region, document.documentElement];
    const update = () => { for (const holder of holders) holder.style.setProperty('--reader-toolbar-bottom', shown ? `${header.getBoundingClientRect().bottom}px` : '0px'); };
    update(); const observer = new ResizeObserver(update); observer.observe(header);
    return () => { observer.disconnect(); for (const holder of holders) holder.style.removeProperty('--reader-toolbar-bottom'); };
  }, [shown]);
  const [least, most] = zoomRange;
  const zoomTo = (direction: 1 | -1) => onZoom?.(zoomStep(zoom, direction, least, most));
  // Ctrl with plus, minus or zero, as in any reader; BagLib's own text does not change size.
  const zoomKeys = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    zoomKeys.current = event => {
      if (!onZoom || !(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
      if (event.key === '+' || event.key === '=') zoomTo(1);
      else if (event.key === '-' || event.key === '_') zoomTo(-1);
      else if (event.key === '0') onZoom(100);
      else return;
      event.preventDefault();
    };
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (headerRef.current?.getClientRects().length) zoomKeys.current(event); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const number = (value: number) => formatReaderNumber(value, dir === 'rtl' ? 'ar' : 'en');
  const modes = [ ['single', 'viewModeSingle'], ['two-column', 'viewModeTwoColumn'], ['scrolled', 'viewModeScrolled'] ] as const;
  // RDR-12: one short list. What stands on the bar is not repeated here, except on a narrow bar, which leaves page view and size out.
  const overflow = (): MenuItemProps[] => [
    ...overflowItems,
    ...((headerRef.current?.clientWidth ?? 0) < 1040 ? [{
      id: 'menu-view',
      label: t('readerMenuView'),
      icon: <Eye className="size-4" />,
      children: [
        ...modes.map(([mode, label]) => ({ label: t(label), onClick: () => onViewMode(mode) })),
        ...(onFitMode ? [{ label: t('fitPage'), separator: true, onClick: () => onFitMode('page') }, { label: t('readerFitWidth'), onClick: () => onFitMode('width') }] : onFit ? [{ label: t('fitPage'), separator: true, onClick: onFit }] : []),
        ...(onZoom ? [{ label: t('quranZoomIn'), icon: <ZoomIn className="size-4" />, separator: true, onClick: () => zoomTo(1) }, { label: t('quranZoomOut'), icon: <ZoomOut className="size-4" />, onClick: () => zoomTo(-1) }] : []),
      ],
    }] : []),
    {
      id: 'screen-settings',
      label: t('settingsForThisScreen'),
      icon: <Settings className="size-4" />,
      separator: true,
      onClick: () => openSettingsWindow({ section: 'reader' }),
    },
  ];
  return <>
    {/* KEY-508: only when the toolbar is away; it stood over the page, and over the search box of the app. */}
    <Button variant="secondary" size="sm" data-reader-toolbar-toggle aria-controls={toolbarId} aria-expanded={shown} aria-keyshortcuts="Alt+M" onClick={() => setPinned(value => !value)}
      className={`${shown ? 'sr-only focus:not-sr-only focus:absolute focus:top-14' : 'absolute top-1 opacity-0 hover:opacity-100 focus-visible:opacity-100'} start-1/2 -translate-x-1/2 rtl:translate-x-1/2 z-40 min-h-9 max-w-[calc(100vw-2rem)] text-primary-text shadow-sm motion-reduce:transition-none`}>{t(pinned ? 'readerToolbarUnpin' : 'readerToolbarShow')}</Button>
    {focusMode && <div data-reader-focus-zone className="absolute inset-x-0 top-0 z-30 h-3" onPointerEnter={() => setPeek(true)} onPointerDown={() => setPinned(true)} />}
    <header ref={headerRef} id={toolbarId} data-reader-top-bar data-reader-shared-header data-pdf-header={format === 'PDF' ? '' : undefined} role="toolbar" aria-label={t('a11yToolbarLandmark')} dir={dir}
      onFocusCapture={() => setHasFocus(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHasFocus(false); }}
      onMouseEnter={() => { setPeek(true); onMouseEnter?.(); }} onMouseLeave={() => { setPeek(false); onMouseLeave?.(); }}
      className={`${focusMode ? 'absolute top-0 inset-x-0' : 'relative'} @container z-40 flex h-11 min-h-11 w-full shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-border bg-surface/95 px-3 text-text backdrop-blur-xl select-none transition-[transform,opacity] duration-200 motion-reduce:transition-none`}
      style={{ transform: shown ? 'translateY(0)' : 'translateY(-110%)', opacity: shown ? 1 : 0, pointerEvents: shown ? 'auto' : 'none' }}>
      {/* Start Zone: Back, then the bar's task buttons (KEY-749). The title is on the app's tab already. */}
      <div className="min-w-0 flex-1 flex items-center gap-1" title={[title, author].filter(Boolean).join(' · ')}>
        <IconButton size="sm" label={t('backToLibrary')} onClick={onClose} className="shrink-0"><ArrowLeft className="size-4 rtl:rotate-180" /></IconButton>
        {onOpenTools && <>
          <span className="h-4 w-px shrink-0 bg-border/70 mx-1" aria-hidden="true" />
          <nav aria-label={t('readerBarMenu')} className="flex min-w-0 items-center gap-0.5 overflow-hidden">
            {READER_BAR_SECTIONS.map(section => (
              <Button key={section.id} size="sm" variant="ghost" data-reader-bar-section={section.id} aria-pressed={toolsSection === section.id}
                onClick={() => onOpenTools(section.id)}
                className={`shrink-0 gap-1.5 px-2.5 text-xs font-medium ${toolsSection === section.id ? 'bg-primary/15 text-primary-text' : 'text-text'} ${section.id === 'menu' ? '' : 'hidden @min-[760px]:inline-flex'}`}>
                {section.id === 'menu' && <MenuIcon className="size-4" />}{t(section.label)}
              </Button>
            ))}
          </nav>
        </>}
        {!onOpenTools && onConvertToPdf && <>
          <span className="h-4 w-px shrink-0 bg-border/70 mx-1" aria-hidden="true" />
          <div className="relative flex min-w-0 items-center" data-reader-not-pdf
            onMouseEnter={() => { window.clearTimeout(tipTimer.current); setNotPdfTip(true); }}
            onMouseLeave={() => { window.clearTimeout(tipTimer.current); tipTimer.current = window.setTimeout(() => setNotPdfTip(false), 250); }}
            onFocusCapture={() => { window.clearTimeout(tipTimer.current); setNotPdfTip(true); }}
            onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setNotPdfTip(false); }}
            onKeyDown={event => { if (event.key === 'Escape') setNotPdfTip(false); }}>
            <nav aria-label={t('readerBarMenu')} className="flex min-w-0 items-center gap-0.5 overflow-hidden">
              {READER_BAR_SECTIONS.map(section => (
                <Button key={section.id} size="sm" variant="ghost" data-reader-bar-section={section.id} aria-disabled="true" aria-describedby={`${toolbarId}-not-pdf`}
                  onClick={() => setNotPdfTip(true)}
                  className={`shrink-0 cursor-default gap-1.5 px-2.5 text-xs font-medium text-text-muted opacity-50 hover:bg-transparent ${section.id === 'menu' ? '' : 'hidden @min-[760px]:inline-flex'}`}>
                  {section.id === 'menu' && <MenuIcon className="size-4" />}{t(section.label)}
                </Button>
              ))}
            </nav>
            {/* The tip opens under the greyed buttons on hover or keyboard focus; the padding bridges the gap so the pointer can reach its button. */}
            <div className={`absolute start-0 top-full z-50 pt-1.5 transition-opacity duration-150 ${notPdfTip ? 'visible opacity-100' : 'invisible opacity-0'}`}>
              <div id={`${toolbarId}-not-pdf`} role="tooltip" data-reader-not-pdf-tip className="w-72 rounded-xl border border-border bg-surface p-3 text-xs leading-relaxed text-text shadow-lg">
                <p>{t('readerNotPdfTip')}</p>
                <Button size="sm" variant="primary" data-reader-convert-pdf disabled={converting} onClick={onConvertToPdf} className="mt-2 gap-1.5">
                  <FileType2 className="size-4" aria-hidden="true" />{t('readerConvertToPdf')}
                </Button>
              </div>
            </div>
          </div>
        </>}
      </div>

      {/* Center Zone: Natural Reading Controls Pill (Page Navigation + View Mode + Zoom) */}
      {(onPage || onZoom) && (
        <div className="flex shrink-0 items-center gap-1 rounded-xl border border-border/70 bg-canvas/70 px-1.5 py-0.5">
          {onPage && (
            <div className="flex items-center gap-0.5 text-[11px]">
              {(total ?? 1) > 1 && (
                <IconButton
                  size="sm"
                  label={t('pdfNavPrevious')}
                  disabled={(page ?? 1) <= 1}
                  onClick={() => onPage(Math.max(1, (page ?? 1) - 1))}
                  className="hidden @min-[640px]:inline-flex size-7 p-1"
                >
                  <ChevronLeft className="size-3.5 rtl:rotate-180" />
                </IconButton>
              )}
              <form className="flex shrink-0 items-center gap-1" onSubmit={event => {
                event.preventDefault();
                const value = event.currentTarget.querySelector('input')?.value ?? goTo ?? '';
                const next = parseReaderPage(value, total ?? 1);
                if (next !== undefined) onPage(next);
                setGoTo(null);
              }}>
                <input data-reader-go-to type="text" inputMode="numeric" role="spinbutton" aria-valuemin={1} aria-valuemax={total}
                  aria-valuenow={parseReaderPage(goTo ?? String(page ?? 1), total ?? 1)} aria-valuetext={goTo ?? number(page ?? 1)}
                  aria-label={t('readerGoToPage')} title={number(page ?? 1)} value={goTo ?? number(page ?? 1)}
                  onChange={event => setGoTo(event.target.value)} onBlur={() => setGoTo(null)}
                  onKeyDown={event => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    const current = parseReaderPage(goTo ?? String(page ?? 1), total ?? 1) ?? page ?? 1;
                    const step = event.key === 'ArrowUp' ? 1 : -1;
                    setGoTo(number(Math.max(1, Math.min(total ?? 1, current + step))));
                  }}
                  className="w-11 rounded-md border border-border bg-surface px-1 py-1 text-center tabular-nums focus-visible:outline-focus" />
                <span className="hidden sm:inline text-text-muted whitespace-nowrap">/ {number(total ?? 1)}</span>
              </form>
              {(total ?? 1) > 1 && (
                <IconButton
                  size="sm"
                  label={t('pdfNavNext')}
                  data-reader-next-page
                  disabled={total !== undefined && (page ?? 1) >= total}
                  onClick={() => onPage(Math.min(total ?? 1, (page ?? 1) + 1))}
                  className="hidden @min-[640px]:inline-flex size-7 p-1"
                >
                  <ChevronRight className="size-3.5 rtl:rotate-180" />
                </IconButton>
              )}
            </div>
          )}
          {onPage && (
            <span className="hidden @min-[1040px]:block h-4 w-px bg-border/70 mx-0.5" aria-hidden="true" />
          )}
          {/* KEY-308: breakpoints follow the header's own width; the open side panel narrows it while the window stays wide. These controls are also in the ⋯ menu. */}
          <div className="hidden @min-[1040px]:flex shrink-0 items-center gap-1">
            <select aria-label={t('readerViewMode')} value={viewMode} onChange={event => { if (event.target.value === 'reflow') onReflow?.(); else onViewMode(event.target.value as ReaderViewMode); }} className="max-w-28 rounded-lg bg-transparent px-2 py-1 text-xs leading-relaxed hover:bg-surface cursor-pointer outline-none">
              {modes.map(([mode, label]) => <option key={mode} value={mode}>{t(label)}</option>)}
              {onReflow && <option value="reflow">{t('pdfA11yReflowReader')}</option>}
            </select>
            {onZoom && <>
              <IconButton size="sm" label={t('quranZoomOut')} data-reader-zoom-out disabled={zoom <= least} onClick={() => zoomTo(-1)} className="size-7 p-1"><ZoomOut className="size-3.5" /></IconButton>
              <select data-reader-zoom={zoom} aria-label={t('readerZoom')} value={zoom === 100 && fitMode ? fitMode : String(zoom)} onChange={event => { const value = event.target.value; if (value === 'page' || value === 'width') onFitMode?.(value); else onZoom(clampZoom(Number(value), least, most)); }} className="w-auto min-w-[7.5rem] max-w-[10.5rem] rounded-lg bg-transparent px-1.5 py-1 text-xs tabular-nums leading-relaxed hover:bg-surface cursor-pointer outline-none">
                {onFitMode && <><option value="page">{t('fitPage')}</option><option value="width">{t('readerFitWidth')}</option></>}
                {[...new Set([...ZOOM_STEPS.filter(step => step >= least && step <= most && (!fitMode || step !== 100)), ...(zoom === 100 && fitMode ? [] : [zoom])])].sort((a, b) => a - b).map(step => <option key={step} value={String(step)}>{number(step)}%</option>)}
              </select>
              <IconButton size="sm" label={t('quranZoomIn')} data-reader-zoom-in disabled={zoom >= most} onClick={() => zoomTo(1)} className="size-7 p-1"><ZoomIn className="size-3.5" /></IconButton>
            </>}
            {onFit && !onFitMode && <Button size="sm" variant="ghost" onClick={onFit}>{t('fitPage')}</Button>}
          </div>
        </div>
      )}

      {/* End Zone: Annotation Bar, Panels, Tools, Save, Focus & Organized Overflow */}
      <div className="flex shrink-0 items-center gap-1">
        {stepCircle}
        <MarkupBarCompact.Provider value={true}>{markupBar}</MarkupBarCompact.Provider>
        <IconButton size="sm" label={t('readerPanelTitle')} data-reader-panel-toggle data-toggle-knowledge aria-pressed={panelOpen} onClick={onPanel} className="shrink-0"><PanelRight className="size-4 rtl:-scale-x-100" /></IconButton>
        <IconButton size="sm" label={t('searchInBook')} data-reader-search onClick={onSearch} className="shrink-0"><Search className="size-4" /></IconButton>
        {onTools && <IconButton size="sm" label={t(format === 'PDF' ? 'pdfCompactToolsBtn' : 'typographySettings')} data-reader-tools onClick={onTools} className="shrink-0">{format === 'PDF' ? <Wrench className="size-4" /> : <ALargeSmall className="size-4" />}</IconButton>}
        <span data-reader-ocr-status-slot className="inline-flex shrink-0 empty:hidden">{ocrChip}</span>
        {/* RDR-17: keep save status in the live region only; show a steady tick on the Save button so the bar never shifts. */}
        <span data-pdf-save-state={saveState} role="status" className="sr-only">{saveLabel ?? t('readerMarksRecorded')}</span>
        {onSave && (
          <IconButton
            size="sm"
            label={t('pdfSaveDocument')}
            title={saveLabel ? `${t('pdfSaveDocument')} — ${saveLabel}` : t('pdfSaveDocument')}
            data-reader-save
            disabled={saveDisabled}
            onClick={onSave}
            className="relative shrink-0"
          >
            <Save className={`size-4 ${saveState === 'saving' ? 'animate-pulse' : ''}`} />
            {saveState === 'saved' && (
              <span
                data-reader-save-tick
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0.5 end-0.5 flex size-3 items-center justify-center rounded-full bg-primary text-primary-contrast ring-1 ring-surface"
              >
                <Check className="size-2 stroke-[3]" />
              </span>
            )}
            {(saveState === 'staged' || saveState === 'incident') && (
              <span
                data-reader-save-dot={saveState}
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0.5 end-0.5 size-2 rounded-full bg-warning ring-1 ring-surface"
              />
            )}
          </IconButton>
        )}
        {onToggleDock && !focusMode && <IconButton size="sm" label={t(dockShown ? 'readerDockHide' : 'readerDockShow')} aria-pressed={!!dockShown} data-reader-dock-toggle onClick={event => { event.currentTarget.blur(); onToggleDock(); }}
          className={`shrink-0 ${dockShown ? 'bg-primary/15 text-primary-text' : ''}`}><PencilRuler className="size-4" /></IconButton>}
        {onReadingMode && !focusMode && <IconButton size="sm" label={t('readerReadingMode')} data-reader-reading-mode onClick={event => { event.currentTarget.blur(); onReadingMode(); }} className="shrink-0"><BookOpenText className="size-4" /></IconButton>}
        {onFocusMode && <Button size="sm" variant="ghost" aria-label={t('zenModePurePage')} title={`${t('zenModePurePage')} (F11)`} aria-keyshortcuts="F11" aria-pressed={focusMode} data-reader-focus-toggle onClick={event => { event.currentTarget.blur(); setPinned(false); setPeek(false); onFocusMode(!focusMode); }} className="shrink-0 gap-1.5 px-2 text-xs"><Maximize2 className="size-4" /><span className="hidden @min-[1180px]:inline">{t('zenModePurePage')}</span></Button>}
        <Menu portal align="end" trigger={props => <IconButton {...props} size="sm" label={t('pdfHeaderMore')} data-pdf-header-more className="shrink-0"><MoreHorizontal className="size-4" /></IconButton>} items={[]} onOpenMenu={overflow} className="max-h-[75vh] overflow-y-auto" />
      </div>
    </header>
  </>;
}
