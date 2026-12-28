import React from 'react';

interface SpreadPage { pageNumber: number; html: string }

/**
 * Two facing pages of a book whose text reflows. The first page comes first: the direction of the text around them
 * puts it on the right in Arabic and on the left in English, so the pages are never swapped here (KEY-888).
 */
export function ReflowableSpread({ first, second, lineHeight }: { first: SpreadPage; second: SpreadPage; lineHeight: number | string }) {
  const page = 'prose prose-slate dark:prose-invert max-w-none break-words';
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12 w-full" data-reflowable-spread>
      <div data-study-epub-page={first.pageNumber} dangerouslySetInnerHTML={{ __html: first.html }} className={page} style={{ lineHeight }} />
      <div data-study-epub-page={second.pageNumber} dangerouslySetInnerHTML={{ __html: second.html }} className={`${page} md:border-s md:ps-8 md:border-subtle/40`} style={{ lineHeight }} />
    </div>
  );
}
