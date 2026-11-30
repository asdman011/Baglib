'use client';

import React, { useEffect, useRef } from 'react';
import type { PdfViewDocument } from '../../libs/reader/pdf-view-document';
import { detailRegion, regionCovers, type PageRegion } from '../../libs/reader/pdf-zoom';

/**
 * Deep zoom (KEY-508): past a size the whole page is not drawn at full sharpness, so only the part that can be seen is,
 * over the page. It follows scrolling.
 */
export function PdfPageDetail({ pdfDoc, pageNumber, scale, width, height, filter }: { pdfDoc: PdfViewDocument; pageNumber: number; scale: number; width: number; height: number; filter?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = host.current;
    const scroller = layer?.closest<HTMLElement>('.pdf-native-viewer-container');
    if (!layer || !scroller) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let work: AbortController | null = null;
    let drawn: PageRegion | null = null;
    const draw = async () => {
      const page = layer.getBoundingClientRect(), view = scroller.getBoundingClientRect();
      const visible = { x: view.left - page.left, y: view.top - page.top, width: view.width, height: view.height };
      const dpr = window.devicePixelRatio || 1;
      const region = detailRegion(visible, { width, height }, dpr);
      if (!region || (drawn && regionCovers(drawn, visible, { width, height }))) return;
      work?.abort();
      const own = work = new AbortController();
      const bitmap = await pdfDoc.render(pageNumber, scale, dpr, own.signal, region).catch(() => null);
      if (!bitmap || own.signal.aborted) { bitmap?.close(); return; }
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      canvas.dataset.pdfDetail = String(scale);
      canvas.className = 'absolute pointer-events-none';
      // In shares of the page: it stays in its place, stretched, until the next size is drawn over it (KEY-513).
      Object.assign(canvas.style, { left: `${region.x / width * 100}%`, top: `${region.y / height * 100}%`, width: `${region.width / width * 100}%`, height: `${region.height / height * 100}%` });
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      bitmap.close();
      layer.replaceChildren(canvas);
      drawn = region;
    };
    const schedule = (delay: number) => { clearTimeout(timer); timer = setTimeout(() => void draw(), delay); };
    const onScroll = () => schedule(90);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    schedule(60);
    return () => { clearTimeout(timer); work?.abort(); scroller.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [pdfDoc, pageNumber, scale, width, height]);
  useEffect(() => { const layer = host.current; return () => layer?.replaceChildren(); }, [pdfDoc, pageNumber]);
  return <div ref={host} aria-hidden="true" data-pdf-detail-layer className="absolute inset-0 pointer-events-none overflow-hidden" style={{ filter }} />;
}
