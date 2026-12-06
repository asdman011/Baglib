'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { PdfViewDocument } from '../../libs/reader/pdf-view-document';
import { pictureAt, type PagePicture, type SelectedPicture } from '../../../shared/reader-picture';
import { matchesKeyCode } from '../actions/shortcuts';

/** Asks the reader to show the menu of a picture. */
export type PictureMenu = (selected: SelectedPicture, at: { x: number; y: number }) => void;

/**
 * Pictures of a PDF page can be selected (KEY-508): a click takes the one under the pointer, and then the right button on
 * it opens its menu (KEY-515); the right button elsewhere is for the page. Text stays selectable over a picture, and marks and drawing tools keep the pointer when they are in use.
 */
export function PdfPictureLayer({ pdfDoc, pageNumber, container, onMenu }: { pdfDoc: PdfViewDocument; pageNumber: number; container: React.RefObject<HTMLDivElement | null>; onMenu: PictureMenu }) {
  const [selected, setSelected] = useState<PagePicture | null>(null);
  const pictures = useRef<PagePicture[] | null>(null);
  const latest = useRef(onMenu);
  const chosen = useRef<PagePicture | null>(null);
  useEffect(() => { latest.current = onMenu; chosen.current = selected; });
  useEffect(() => {
    const page = container.current;
    if (!page) return;
    let alive = true;
    let asked: Promise<PagePicture[]> | null = null;
    let down: { x: number; y: number } | null = null;
    pictures.current = null;
    const known = () => asked ??= pdfDoc.pictures(pageNumber).then(found => { if (alive) pictures.current = found; return found; }, () => { asked = null; return []; });
    /** The picture here, unless the pointer is on words, a mark or a control. */
    const hit = (event: MouseEvent, found: readonly PagePicture[]): PagePicture | null => {
      const target = event.target as Element | null;
      if (target?.closest('button, a, input, textarea, [data-mark-id], [data-pdf-text-mark], svg, [data-markup-surface]')) return null;
      if (document.elementsFromPoint?.(event.clientX, event.clientY).some(element => element.hasAttribute('data-mark-id'))) return null;
      if (target?.closest('.textLayer span:not(.markedContent), .ocr-text-overlay span') && target.textContent?.trim()) return null;
      const box = page.getBoundingClientRect();
      return pictureAt(found, (event.clientX - box.left) / box.width * 100, (event.clientY - box.top) / box.height * 100);
    };
    const choose = (picture: PagePicture): SelectedPicture => ({ page: pageNumber, picture, alt: '', read: () => pdfDoc.picture(pageNumber, picture.index) });
    const onMove = (event: MouseEvent) => {
      if (!pictures.current) { void known(); return; }
      if (event.buttons) return;
      page.toggleAttribute('data-over-picture', Boolean(hit(event, pictures.current)));
    };
    const onDown = (event: MouseEvent) => { down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null; };
    const onClick = (event: MouseEvent) => {
      const start = down;
      down = null;
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4 || event.detail > 1) return;
      void known().then(found => {
        if (!alive) return;
        const picture = window.getSelection()?.toString() ? null : hit(event, found);
        setSelected(picture);
      });
    };
    const onContext = (event: MouseEvent) => {
      const picture = chosen.current;
      const box = page.getBoundingClientRect();
      if (!picture || window.getSelection()?.toString().trim() || !pictureAt([picture], (event.clientX - box.left) / box.width * 100, (event.clientY - box.top) / box.height * 100)) return;
      event.preventDefault();
      event.stopPropagation();
      latest.current(choose(picture), { x: event.clientX, y: event.clientY });
    };
    const outside = (event: MouseEvent) => { if (!page.contains(event.target as Node) && !(event.target as Element | null)?.closest?.('[data-baglib-menu], [role="dialog"]')) setSelected(null); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
      else if ((event.ctrlKey || event.metaKey) && matchesKeyCode(event, 'c') && !window.getSelection()?.toString()) {
        setSelected(current => {
          if (current) { event.preventDefault(); window.dispatchEvent(new CustomEvent('baglib:copy-picture', { detail: choose(current) })); }
          return current;
        });
      }
    };
    page.addEventListener('mousemove', onMove);
    page.addEventListener('mousedown', onDown);
    page.addEventListener('click', onClick);
    page.addEventListener('contextmenu', onContext, true);
    document.addEventListener('mousedown', outside);
    window.addEventListener('keydown', key);
    return () => {
      alive = false;
      page.removeAttribute('data-over-picture');
      page.removeEventListener('mousemove', onMove);
      page.removeEventListener('mousedown', onDown);
      page.removeEventListener('click', onClick);
      page.removeEventListener('contextmenu', onContext, true);
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('keydown', key);
    };
  }, [pdfDoc, pageNumber, container]);
  if (!selected) return null;
  return <div data-pdf-picture-selected={selected.index} aria-hidden="true" className="absolute z-[22] pointer-events-none outline-2 outline-blue-500 bg-blue-500/20" style={{ left: `${selected.x}%`, top: `${selected.y}%`, width: `${selected.width}%`, height: `${selected.height}%` }} />;
}
