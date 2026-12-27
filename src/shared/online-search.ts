/** KEY-852: one search in several places of the internet. Each place answers for itself, so that a silent one holds nobody up. */
export type OnlineKind = 'books' | 'articles' | 'hadith' | 'tafsir' | 'lectures';
export const ONLINE_KINDS: readonly OnlineKind[] = ['books', 'hadith', 'tafsir', 'articles', 'lectures'];

export type OnlinePlaceId = 'shamela' | 'wikisource' | 'archive' | 'gutenberg' | 'hadeethenc' | 'tafsir' | 'journals' | 'archive-audio';
export const ONLINE_PLACES: readonly { id: OnlinePlaceId; kind: OnlineKind }[] = [
  { id: 'shamela', kind: 'books' }, { id: 'wikisource', kind: 'books' }, { id: 'archive', kind: 'books' }, { id: 'gutenberg', kind: 'books' },
  { id: 'hadeethenc', kind: 'hadith' }, { id: 'tafsir', kind: 'tafsir' }, { id: 'journals', kind: 'articles' }, { id: 'archive-audio', kind: 'lectures' },
];
export const ONLINE_PLACES_OFF_SETTING = 'online-search.off';

export interface OnlineHit {
  /** `place:key`, enough for the main process to bring it. */ id: string;
  place: OnlinePlaceId; title: string; author: string;
  /** Words around what was found. */ excerpt?: string;
  picture?: string; /** The page of it. */ page: string;
  /** `add`: it becomes a book, an article or a saved text. `open`: its page is opened, and what is wanted is taken there. */ act: 'add' | 'save' | 'open';
  /** The material of the library it became before. */ known: string | null;
}
export interface OnlineSearchAPI {
  /** Rejects when the place did not answer. */
  ask(place: OnlinePlaceId, words: string): Promise<OnlineHit[]>;
  add(hitId: string): Promise<import('./add-material').WebSaved>;
}

/** Sites without a search that programs may use: their own page with the words opens inside BagLib. */
export const ONLINE_SITES = [
  { id: 'islamweb', home: 'https://www.islamweb.net/' },
  { id: 'islamway', home: 'https://ar.islamway.net/' },
  { id: 'dorar', home: 'https://dorar.net/' },
  { id: 'alukah', home: 'https://www.alukah.net/' },
  { id: 'hindawi', home: 'https://www.hindawi.org/' },
] as const;
export type OnlineSiteId = (typeof ONLINE_SITES)[number]['id'];
