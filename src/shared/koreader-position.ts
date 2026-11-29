/**
 * A reading position as KOReader writes it: a page number for documents with fixed pages, an xpointer for the
 * others (here the start of the chapter: DocFragment counts the spine from 1). Anything else it cannot open.
 */
export function koReaderPosition(format: string, page: number, sectionIndex: number | undefined): string | null {
  if (['PDF', 'CBZ', 'CBR', 'DJVU'].includes(format.toUpperCase())) return String(Math.max(1, Math.round(page)));
  return Number.isInteger(sectionIndex) && sectionIndex! >= 0 ? `/body/DocFragment[${sectionIndex! + 1}]/body` : null;
}
