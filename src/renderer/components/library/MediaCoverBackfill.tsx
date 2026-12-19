'use client';

import { useEffect, useRef } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { isLectureFormat } from '../../../shared/lectures';
import { resolveMediaCover } from '../../utils/media-cover';

function isPageCoverBackfillCandidate(book: {
  coverImage?: string;
  filePath?: string;
  digitalFormat?: string;
  metadataProvenance?: { fieldSources?: { coverImage?: { status?: string } } };
}): boolean {
  if (book.coverImage && book.coverImage.trim().length > 0) return false;
  if (!book.filePath) return false;
  if (book.metadataProvenance?.fieldSources?.coverImage?.status === 'user_override') return false;
  const lower = book.filePath.toLowerCase();
  return lower.endsWith('.docx') || lower.endsWith('.pdf') || book.digitalFormat === 'DOCX' || book.digitalFormat === 'PDF';
}

export function MediaCoverBackfill() {
  const { books, refreshBooks } = useWorkspace();
  const attempted = useRef(new Set<string>());
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    const api = window.electronAPI?.lectures;
    const extractPdfCover = window.electronAPI?.extractPdfCover;
    const updateBook = window.electronAPI?.updateBook;
    for (const book of books) {
      const key = book.id + ':' + book.filePath;
      if (book.coverImage || !book.filePath || attempted.current.has(key)) continue;

      if (api && typeof api.embeddedCover === 'function' && typeof api.saveCoverFrame === 'function' && isLectureFormat(book.digitalFormat)) {
        attempted.current.add(key);
        queue.current = queue.current.then(async () => {
          const cover = await resolveMediaCover(book, api);
          if (cover) await refreshBooks();
        }).catch(() => {});
        continue;
      }

      // KEY-747: backfill first-page covers for existing Word (.docx) and PDF materials without one.
      if (typeof extractPdfCover === 'function' && typeof updateBook === 'function' && isPageCoverBackfillCandidate(book)) {
        attempted.current.add(key);
        queue.current = queue.current.then(async () => {
          const res = await extractPdfCover(book.filePath!, 1);
          if (res?.success && res.coverUrl) {
            await updateBook({ ...book, coverImage: res.coverUrl });
            await refreshBooks();
          }
        }).catch(() => {});
      }
    }
  }, [books, refreshBooks]);
  return null;
}
