/** KEY-495: the Shamela books of the Online Library, shared between the main process and the renderer. */
export interface ShamelaBook {
  /** Shamela's own book number, as in shamela.ws/book/<id>. */
  id: number;
  title: string;
  /** The title as the dataset prints it, when it differs. */
  printed?: string;
  /** Index into the catalogue's sections, or -1. */
  section: number;
  author: string;
  /** Hijri year of the author's death; 0 when Shamela gives none. */
  death: number;
  /** 0: the dataset does not hold this book's text. */
  pages: number;
  volumes: number;
  /** How much is transferred for this book alone. */
  bytes: number;
}

export interface ShamelaCatalogue { dataset: string; revision: string; sections: string[]; books: ShamelaBook[] }

/** `shamela`: the user's own Shamela, page for page. `dataset`: the public dataset's flattened text. */
export type ShamelaSource = 'shamela' | 'dataset';

/** The books on this computer, and whether Shamela itself can be opened. */
export interface ShamelaOnDisk { books: number[]; program: boolean }

export interface ShamelaStatus { id: number; phase: 'reading' | 'shamela' | 'making'; received: number; total: number }

export type ShamelaError = 'not-found' | 'busy' | 'cancelled' | 'offline' | 'rate-limited' | 'changed' | 'unreadable' | 'disk' | 'incomplete' | 'failed';

export interface ShamelaDownloadResult { success: boolean; source?: ShamelaSource; filePath?: string; byteSize?: number; pages?: number; sha256?: string; publisher?: string; error?: ShamelaError }

/** The printed title, unless Shamela's own name is that title with the edition added, which tells two editions apart. */
export const shamelaTitle = (book: Pick<ShamelaBook, 'title' | 'printed'>): string => !book.printed || book.title.startsWith(book.printed) ? book.title : book.printed;

export const shamelaPage = (id: number): string => `https://shamela.ws/book/${id}`;
