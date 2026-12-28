'use client';
// KEY-857: what can be chosen of a source: a book's chapters and pages, a lecture's sections and minutes.

import { useEffect, useState } from 'react';
import type { BookItem } from '../../../../shared/types/work';
import type { Lecture } from '../../../../shared/lectures';

export interface Chapter { title: string; start: number; end: number | null }
interface Entry { title: string; page: number; items: Entry[] }

/** The chapters of a book's own contents, each up to the page before the next one. One title that holds all the others is the book's name, not a chapter. */
export function chaptersOf(outline: readonly Entry[], pages: number | null): Chapter[] {
  let level = [...outline];
  while (level.length === 1 && level[0].items.length) level = [...level[0].items];
  const named = level.filter(row => row.title.trim() && row.page > 0).sort((a, b) => a.page - b.page);
  return named.map((row, index) => {
    const next = named[index + 1]?.page;
    return { title: row.title.trim(), start: row.page, end: next === undefined ? pages : Math.max(row.page, next - 1) };
  });
}

export interface Material { chapters: Chapter[]; /** Pages of a book, seconds of a lecture. */ size: number | null; loading: boolean }

/** Reads the contents of a PDF once; other formats have no fixed pages to take chapters from. */
export function useBookMaterial(book: BookItem | undefined): Material {
  const [found, setFound] = useState<Material>({ chapters: [], size: null, loading: Boolean(book) });
  const id = book?.id, path = book?.digitalFormat?.toUpperCase() === 'PDF' ? book.filePath : undefined, pages = Number(book?.pagesCount) || null;
  useEffect(() => {
    if (!path) { setFound({ chapters: [], size: pages, loading: false }); return; }
    const stop = new AbortController();
    setFound({ chapters: [], size: pages, loading: true });
    void (async () => {
      const [{ PdfViewDocument }, { normalizePdfUrl }, { getPdfPassword }] = await Promise.all([
        import('../../../libs/reader/pdf-view-document'),
        import('../../reader/PdfNativeViewer'),
        import('../../../../shared/pdf-password'),
      ]);
      const url = normalizePdfUrl(path);
      if (!url || stop.signal.aborted) return;
      const password = getPdfPassword(path);
      const document = await PdfViewDocument.open(url, stop.signal, () => {}, password ? { password } : undefined);
      try {
        const outline = await document.outline().catch(() => []);
        if (!stop.signal.aborted) setFound({ chapters: chaptersOf(outline, document.numPages), size: document.numPages, loading: false });
      } finally { await document.destroy().catch(() => undefined); }
    })().catch(() => { if (!stop.signal.aborted) setFound({ chapters: [], size: pages, loading: false }); });
    return () => stop.abort();
  }, [id, path, pages]);
  return found;
}

export function lectureMaterial(lecture: Lecture | undefined): Material {
  const size = lecture?.duration ? Math.floor(lecture.duration) : null, sections = lecture?.sections ?? [];
  return { size, loading: false, chapters: sections.map((row, index) => ({ title: row.title, start: Math.floor(row.start), end: sections[index + 1] ? Math.floor(sections[index + 1].start) : size })) };
}
