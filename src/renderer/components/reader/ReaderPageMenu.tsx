'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Camera, Combine, Crop, FileDown, FilePen, Hand, ImagePlus, Info, MessageSquarePlus, MousePointer2, Printer, RotateCw, Search, Trash2, Type, ZoomIn } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { Modal } from '../ui/Modal';
import type { PdfViewDocument } from '../../libs/reader/pdf-view-document';
import type { PdfFeature } from '../../../shared/types/pdf-editor';
import type { TranslationKey } from '../../translations';

/** What the mouse does on a page: choose words, push the page, enlarge, or take a picture of a part (KEY-515). */
export type PagePointer = 'select' | 'hand' | 'zoom' | 'snapshot';
const ico = 'size-4';

export interface PageMenuPdf {
  openTool: (tool: PdfFeature, mode: 'view' | 'organize' | 'edit' | 'security' | 'convert') => void;
  pageOperation: (kind: 'rotate' | 'delete', page: number) => void;
  pageOperationDisabled: boolean;
}

export interface ReaderPageMenuProps {
  open: { x: number; y: number; page: number } | null;
  onClose: () => void;
  pdf: PageMenuPdf | null;
  totalPages: number;
  pointer: PagePointer;
  onPointer: (pointer: PagePointer) => void;
  /** Absent where there is nothing to comment on. */
  onComment?: () => void;
  onBookmark: () => void;
  bookmarked: boolean;
  onAddText?: () => void;
  onPrint?: () => void;
  onExport?: () => void;
  onFind: () => void;
  onTools?: () => void;
  onProperties: () => void;
}

/** The menu of a page, as in Acrobat: comment first, then what can be done with the page and the document. */
export function ReaderPageMenu({ open, onClose, pdf, totalPages, pointer, onPointer, onComment, onBookmark, bookmarked, onAddText, onPrint, onExport, onFind, onTools, onProperties }: ReaderPageMenuProps) {
  const { t } = useThemeLanguage();
  const page = open?.page ?? 1;
  const exports: [PdfFeature, TranslationKey][] = [['export-docx', 'pdfSuiteDocx'], ['export-pptx', 'pdfSuitePptx'], ['export-xlsx', 'pdfSuiteXlsx'], ['export-html', 'pdfSuiteHtml'], ['export-text', 'stirlingExportTxt']];
  const items: MenuItemProps[] = [
    { id: 'page-comment', label: t('commentAdd'), icon: <MessageSquarePlus className={ico} />, disabled: !onComment, onClick: onComment },
    { id: 'page-bookmark', label: t(bookmarked ? 'pageMenuBookmarkRemove' : 'ctxBookmark'), icon: <Bookmark className={ico} />, onClick: onBookmark },
    ...(pdf ? [
      { id: 'page-snapshot', label: t('pageMenuSnapshot'), icon: <Camera className={ico} />, onClick: () => onPointer('snapshot') },
      { id: 'page-edit', separator: true, label: t('pageMenuEditPdf'), icon: <FilePen className={ico} />, onClick: () => pdf.openTool('edit-content', 'edit') },
      { id: 'page-text', label: t('pageMenuAddText'), icon: <Type className={ico} />, onClick: onAddText },
      { id: 'page-image', label: t('pageMenuAddImage'), icon: <ImagePlus className={ico} />, onClick: () => pdf.openTool('add-image', 'edit') },
      { id: 'page-delete', label: t('pageMenuDelete'), icon: <Trash2 className={ico} />, disabled: pdf.pageOperationDisabled || totalPages < 2, onClick: () => pdf.pageOperation('delete', page) },
      { id: 'page-combine', label: t('pageMenuCombine'), icon: <Combine className={ico} />, onClick: () => pdf.openTool('organize', 'organize') },
    ] : []),
    ...(onExport || pdf ? [{
      id: 'page-export', separator: true, label: t('ctxExport'), icon: <FileDown className={ico} />,
      ...(pdf ? { children: [...(onExport ? [{ id: 'page-export-copy', label: t('exportPdfMenu'), icon: <FileDown className={ico} />, onClick: onExport }] : []), ...exports.map(([tool, label]) => ({ id: `page-${tool}`, label: t(label), icon: <FileDown className={ico} />, onClick: () => pdf.openTool(tool, 'convert') }))] } : { onClick: onExport }),
    }] : []),
    { id: 'page-find', separator: true, label: t(onTools ? 'pageMenuFindOrTools' : 'searchInBook'), icon: <Search className={ico} />, ...(onTools ? { children: [{ id: 'page-find-text', label: t('searchInBook'), icon: <Search className={ico} />, onClick: onFind }, { id: 'page-find-tools', label: t('pdfDirectoryTitle'), icon: <FilePen className={ico} />, onClick: onTools }] } : { onClick: onFind }) },
    { id: 'page-properties', label: t('pageMenuProperties'), icon: <Info className={ico} />, onClick: onProperties },
  ];
  const button = (id: string, label: string, icon: React.ReactNode, run: () => void, options: { pressed?: boolean; disabled?: boolean } = {}) => <button key={id} type="button" data-page-tool={id} aria-pressed={options.pressed} disabled={options.disabled} aria-label={label} title={label} onClick={run}
    className={`rounded p-1.5 hover:bg-primary/10 disabled:opacity-40 ${options.pressed ? 'bg-primary/15 text-primary-text' : ''}`}>{icon}</button>;
  return <Menu portal anchor={open} items={items} onClose={onClose} header={pdf ? <div role="group" aria-label={t('pageMenuPointer')} className="flex items-center gap-0.5 border-b border-subtle px-2 pb-1">
    {button('crop', t('pageMenuCrop'), <Crop className={ico} />, () => pdf.openTool('crop', 'organize'))}
    {button('rotate', t('pageMenuRotate'), <RotateCw className={ico} />, () => pdf.pageOperation('rotate', page), { disabled: pdf.pageOperationDisabled })}
    {onPrint && button('print', t('pageMenuPrint'), <Printer className={ico} />, onPrint)}
    <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
    {button('select', t('pageMenuSelect'), <MousePointer2 className={ico} />, () => onPointer('select'), { pressed: pointer === 'select' })}
    {button('hand', t('pageMenuHand'), <Hand className={ico} />, () => onPointer('hand'), { pressed: pointer === 'hand' })}
    {button('zoom', t('pageMenuZoom'), <ZoomIn className={ico} />, () => onPointer('zoom'), { pressed: pointer === 'zoom' })}
  </div> : undefined} />;
}

/** The hand, the magnifier and the snapshot, on the pages of a PDF. Escape gives the arrow back. */
export function PagePointerTools({ pointer, onPointer, container, document: pdf }: { pointer: PagePointer; onPointer: (pointer: PagePointer) => void; container: () => HTMLElement | null; document: PdfViewDocument | null }) {
  const { t } = useThemeLanguage();
  const { showToast } = useToast();
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const latest = useRef({ pdf, t, showToast, onPointer });
  useEffect(() => { latest.current = { pdf, t, showToast, onPointer }; });
  useEffect(() => {
    const view = container();
    if (!view || pointer === 'select') return;
    view.setAttribute('data-page-pointer', pointer);
    let start: { x: number; y: number; left: number; top: number; id: number; page: HTMLElement | null } | null = null;
    const swallow = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      swallow(event);
      start = { x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop, id: event.pointerId, page: (event.target as Element).closest<HTMLElement>('.pdf-page-container') };
      view.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      swallow(event);
      if (pointer === 'hand') { view.scrollLeft = start.left - (event.clientX - start.x); view.scrollTop = start.top - (event.clientY - start.y); }
      else if (pointer === 'snapshot') setBox({ left: Math.min(start.x, event.clientX), top: Math.min(start.y, event.clientY), width: Math.abs(event.clientX - start.x), height: Math.abs(event.clientY - start.y) });
    };
    const copyPart = async (page: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }) => {
      const { pdf: document_, t: say, showToast: toast } = latest.current;
      try {
        const bounds = page.getBoundingClientRect(), number = Number(page.dataset.pageNumber);
        const left = Math.max(bounds.left, Math.min(from.x, to.x)), right = Math.min(bounds.right, Math.max(from.x, to.x));
        const top = Math.max(bounds.top, Math.min(from.y, to.y)), bottom = Math.min(bounds.bottom, Math.max(from.y, to.y));
        if (!document_ || right - left < 6 || bottom - top < 6) return;
        const info = await document_.pageInfo(number);
        const shown = bounds.width / info.width;
        const scale = Math.min(8, Math.max(3, shown), Math.sqrt(16_000_000 / (((right - left) / shown) * ((bottom - top) / shown))));
        const ratio = scale / shown;
        const bitmap = await document_.render(number, scale, 1, document_.signal, { x: (left - bounds.left) * ratio, y: (top - bounds.top) * ratio, width: Math.max(1, Math.floor((right - left) * ratio)), height: Math.max(1, Math.floor((bottom - top) * ratio)) });
        if (!bitmap) throw new Error('snapshot');
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': await canvas.convertToBlob({ type: 'image/png' }) })]);
        toast({ message: say('pageMenuSnapshotDone') });
      } catch (error) { console.error('[page-snapshot]', error); toast({ message: say('readerPictureFailed'), type: 'danger' }); }
    };
    const up = (event: PointerEvent) => {
      const from = start;
      start = null;
      if (!from || event.pointerId !== from.id) return;
      swallow(event);
      if (pointer === 'zoom') {
        const far = Math.hypot(event.clientX - from.x, event.clientY - from.y);
        // A part that is drawn around fills the view; a click enlarges around it, and with Alt makes smaller.
        const part = far > 12 ? Math.min(view.clientWidth / Math.max(12, Math.abs(event.clientX - from.x)), view.clientHeight / Math.max(12, Math.abs(event.clientY - from.y))) : 1.3225;
        const notches = Math.max(1, Math.min(20, Math.round(Math.log(part) / Math.log(1.15))));
        const x = far > 12 ? (from.x + event.clientX) / 2 : event.clientX, y = far > 12 ? (from.y + event.clientY) / 2 : event.clientY;
        for (let index = 0; index < notches; index++) setTimeout(() => view.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: event.altKey ? 100 : -100, clientX: x, clientY: y, bubbles: true, cancelable: true })), index * 16);
      } else if (pointer === 'snapshot') {
        setBox(null);
        latest.current.onPointer('select');
        if (from.page) void copyPart(from.page, from, { x: event.clientX, y: event.clientY });
      }
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setBox(null); latest.current.onPointer('select'); } };
    view.addEventListener('pointerdown', down, true);
    view.addEventListener('pointermove', move, true);
    view.addEventListener('pointerup', up, true);
    for (const type of ['mousedown', 'mouseup', 'click', 'dblclick'] as const) view.addEventListener(type, swallow, true);
    window.addEventListener('keydown', key, true);
    return () => {
      view.removeAttribute('data-page-pointer');
      view.removeEventListener('pointerdown', down, true);
      view.removeEventListener('pointermove', move, true);
      view.removeEventListener('pointerup', up, true);
      for (const type of ['mousedown', 'mouseup', 'click', 'dblclick'] as const) view.removeEventListener(type, swallow, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [pointer, container]);
  return box ? createPortal(<div data-page-snapshot-box className="pointer-events-none fixed z-[70] border-2 border-dashed border-primary bg-primary/10" style={box} />, document.body) : null;
}

/** Prints pages of the PDF through the print window of the computer. */
export function PrintPagesDialog({ document: pdf, page, totalPages, title, onClose }: { document: PdfViewDocument | null; page: number; totalPages: number; title: string; onClose: () => void }) {
  const { t, lang } = useThemeLanguage();
  const [from, setFrom] = useState(String(page));
  const [to, setTo] = useState(String(page));
  const [done, setDone] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const stopped = useRef(false);
  useEffect(() => { stopped.current = false; return () => { stopped.current = true; }; }, []);
  const digits = (value: string) => Number(value.replace(/[٠-٩]/gu, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))));
  const first = digits(from), last = digits(to);
  const valid = Number.isInteger(first) && Number.isInteger(last) && first >= 1 && last >= first && last <= totalPages;
  const print = async () => {
    if (!pdf || !valid) return;
    setFailed(false); setDone(0);
    const urls: string[] = [];
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', width: '0', height: '0', border: '0', insetInlineEnd: '0', bottom: '0' });
    try {
      const pages: { url: string; wide: boolean }[] = [];
      for (let number = first; number <= last; number++) {
        const info = await pdf.pageInfo(number);
        const bitmap = await pdf.render(number, Math.min(2.5, Math.sqrt(9_000_000 / (info.width * info.height))), 1, pdf.signal);
        if (!bitmap || stopped.current) { bitmap?.close(); throw new Error('cancelled'); }
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        const url = URL.createObjectURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 }));
        urls.push(url);
        pages.push({ url, wide: info.width > info.height });
        setDone(number - first + 1);
      }
      document.body.appendChild(frame);
      const inner = frame.contentDocument!;
      inner.title = title;
      const style = inner.createElement('style');
      style.textContent = '@page{margin:0}body{margin:0}img{display:block;width:100vw;height:100vh;object-fit:contain;break-after:page}img:last-child{break-after:auto}';
      inner.head.appendChild(style);
      for (const entry of pages) { const image = inner.createElement('img'); image.src = entry.url; inner.body.appendChild(image); await image.decode(); }
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
      onClose();
    } catch (error) { if (!stopped.current) { console.error('[print-pages]', error); setFailed(true); setDone(null); } }
    finally { setTimeout(() => { frame.remove(); urls.forEach(url => URL.revokeObjectURL(url)); }, 60_000); }
  };
  const field = 'w-20 rounded-lg border border-subtle bg-canvas p-2 text-sm';
  return <Modal open onClose={onClose} title={t('pageMenuPrint')} size="sm">
    <form data-print-pages className="space-y-3 text-sm" onSubmit={event => { event.preventDefault(); void print(); }}>
      <p className="flex flex-wrap items-center gap-2"><label className="inline-flex items-center gap-2">{t('pageMenuPrintFrom')}<input data-print-from inputMode="numeric" value={from} onChange={event => setFrom(event.target.value)} className={field} /></label><label className="inline-flex items-center gap-2">{t('pageMenuPrintTo')}<input data-print-to inputMode="numeric" value={to} onChange={event => setTo(event.target.value)} className={field} /></label></p>
      <p className="flex flex-wrap gap-2 text-xs"><button type="button" className="rounded-lg border border-subtle px-2 py-1 hover:bg-canvas" onClick={() => { setFrom('1'); setTo(String(totalPages)); }}>{t('pageMenuPrintAll')}</button><button type="button" className="rounded-lg border border-subtle px-2 py-1 hover:bg-canvas" onClick={() => { setFrom(String(page)); setTo(String(page)); }}>{t('pageMenuPrintThis')}</button></p>
      {done !== null && <p role="status" className="text-xs text-muted">{t('pageMenuPrintBusy', { current: done.toLocaleString(lang), total: (last - first + 1).toLocaleString(lang) })}</p>}
      {failed && <p role="alert" className="text-xs text-danger">{t('studyActionFailed')}</p>}
      <button type="submit" data-print-start disabled={!valid || done !== null} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-white disabled:opacity-50"><Printer className={ico} />{t('pageMenuPrint')}</button>
    </form>
  </Modal>;
}

export function DocumentPropertiesDialog({ rows, onClose }: { rows: [TranslationKey, string | null | undefined][]; onClose: () => void }) {
  const { t } = useThemeLanguage();
  return <Modal open onClose={onClose} title={t('pageMenuProperties')} size="md">
    <dl data-document-properties className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm leading-relaxed">
      {rows.filter(([, value]) => value).map(([label, value]) => <React.Fragment key={label}><dt className="text-muted">{t(label)}</dt><dd dir="auto" className="min-w-0 select-text break-words">{value}</dd></React.Fragment>)}
    </dl>
  </Modal>;
}
