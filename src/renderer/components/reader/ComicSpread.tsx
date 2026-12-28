import React from 'react';

interface ComicPage { url: string; label: string }

/**
 * Two facing pages of a comic. The first page comes first, and the direction in which the book is read (not the language of
 * BagLib) puts it on the right or on the left, so the pages are never swapped here (KEY-906).
 */
export function ComicSpread({ first, second, direction, onFirstLoad }: { first: ComicPage; second: ComicPage; direction: 'rtl' | 'ltr'; onFirstLoad?: React.ReactEventHandler<HTMLImageElement> }) {
  const page = 'max-w-[48%] max-h-[82vh] object-contain rounded-2xl shadow-2xl border border-subtle';
  return (
    <div dir={direction} data-comic-spread className="flex items-center justify-center gap-4 w-full">
      <img src={first.url} alt={first.label} onLoad={onFirstLoad} className={page} />
      <img src={second.url} alt={second.label} className={page} />
    </div>
  );
}
