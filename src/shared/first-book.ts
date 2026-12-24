import places from './first-book-places.json';

/**
 * KEY-798: "Your first book", a six-page PDF in Arabic and in English that teaches Baglib by being used.
 * Its ids are fixed, so every screen can recognise it without asking, and asking for it again brings the same book back.
 * The words are in scripts/first-book/text.cjs; scripts/first-book/build.cjs writes the PDFs and the places below.
 */
export type FirstBookLang = 'en' | 'ar';
export const FIRST_BOOK_IDS: Readonly<Record<FirstBookLang, string>> = {
  en: 'f1c57b00-6b00-4b00-8b00-0000000000e1',
  ar: 'f1c57b00-6b00-4b00-8b00-0000000000a1',
};
export const FIRST_BOOK_PAGES = 6;
/** The page of each chapter. Page 1 is the cover. */
export const FIRST_BOOK_PAGE = { mark: 2, remember: 3, write: 4, find: 5, own: 6 } as const;

export function firstBookLang(workId: string | null | undefined): FirstBookLang | null {
  if (workId === FIRST_BOOK_IDS.en) return 'en';
  if (workId === FIRST_BOOK_IDS.ar) return 'ar';
  return null;
}

/** Where a chapter's framed line sits on its page, as parts of the page's width and height. */
export interface PagePlace { x: number; y: number; w: number; h: number }
export function firstBookPlace(lang: FirstBookLang, page: number): PagePlace | null {
  return (places as Record<FirstBookLang, Record<string, PagePlace>>)[lang][String(page)] ?? null;
}
