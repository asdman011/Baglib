/**
 * KEY-854: the list of paper books being added. The covers come from the phone one after another; the list says what each
 * book is and where it will stand. These are its rules, used by the window and by the main process alike.
 */
import { dropEmpty, latinDigits, titleSimilarity, type CoverChoice, type DigitalCandidate, type OtherPerson, type ScanCover, type ScanField, type ScanFields, type ScanItem, type ScanSession } from './book-scanner';
import type { PhoneCameraStart } from './document-scan';
import { LARGEST_SHELF_NUMBER } from './shelf-place';

/** The choices on the first screen, kept for next time. */
export interface BookChoices { defaultCover: 'online' | 'photo'; digital: boolean; vision: boolean }
export const FIRST_CHOICES: BookChoices = { defaultCover: 'online', digital: true, vision: false };

/** The shelf of all these books, and the number of the first one. */
export interface RowPlace { room?: string; shelf?: string; first?: number }
export interface BookPlace { room?: string; shelf?: string; shelfNumber?: number }
/** What the reader changed. A field that is there without a value is emptied. */
export interface BookChange {
  fields?: ScanFields;
  place?: NonNullable<ScanItem['place']>;
  coverChoice?: CoverChoice;
  keepDuplicate?: boolean;
  skipDigital?: boolean;
  /** Look the book up again with what is known now. */ lookUp?: boolean;
}

export interface PaperBooks {
  session: ScanSession;
  /** Gemini may read covers: not set up, waiting for a yes, or allowed. */ gemini: 'none' | 'ask' | 'ready';
  /** There is a key for searching by a photo. */ photoSearch: boolean;
}
export interface BooksAdded { workIds: string[]; /** Paper copies that went to a book that was digital only. */ joined: string[]; failed: string[]; digital: number }

export interface PaperBooksAPI {
  open(): Promise<PaperBooks>;
  setChoices(id: string, choices: BookChoices): Promise<ScanSession>;
  setRow(id: string, row: RowPlace): Promise<ScanSession>;
  addPhotos(id: string, photos: { name: string; modified: number; bytes: ArrayBuffer }[]): Promise<ScanSession>;
  /** A picture of the book: the photo, the one found online, or the reader's own. */ picture(id: string, itemId: string, which: CoverChoice | /** The photo before its cover was cut out. */ 'raw'): Promise<ArrayBuffer>;
  /** The cover cut out of its photo; null keeps the photo as it is. */ trimmed(id: string, itemId: string, cover: ArrayBuffer | null, /** `cut` of the book when this was begun. */ version: number): Promise<ScanSession>;
  /** KEY-865: covers on the web for this book, those most like the photo first. Its title and author are sent. */ findCovers(id: string, itemId: string): Promise<{ source: string; picture: ArrayBuffer }[]>;
  /** Uses one of those just found. */ takeCover(id: string, itemId: string, index: number): Promise<ScanSession>;
  change(id: string, itemId: string, change: BookChange): Promise<ScanSession>;
  chooseCover(id: string, itemId: string, picture: ArrayBuffer): Promise<ScanSession>;
  /** Looks for a better picture with the photo itself. Says whether one was found. */ searchByPhoto(id: string, itemId: string): Promise<{ session: ScanSession; found: boolean }>;
  remove(id: string, itemId: string): Promise<ScanSession>;
  putBack(id: string, itemId: string): Promise<ScanSession>;
  add(id: string): Promise<BooksAdded>;
  undo(id: string, workIds: string[]): Promise<void>;
  /** Saves the key for searching by a photo, or takes it away. */ setPhotoKey(key: string | null): Promise<boolean>;
  hasPhotoKey(): Promise<boolean>;
  phoneStart(id: string, address: string | undefined, lang: 'ar' | 'en'): Promise<PhoneCameraStart>;
  phoneStop(): Promise<void>;
  onChange(listener: (session: ScanSession) => void): () => void;
  onPhone(listener: (state: { id: string; connected: boolean; stopped?: boolean }) => void): () => void;
  /** Free digital copies joined their books. */ onDigital(listener: (books: { workId: string; title: string }[]) => void): () => void;
}

export const inList = (item: ScanItem) => item.status !== 'filed' && item.status !== 'skipped';
export const beingRead = (item: ScanItem) => !!item.fresh || item.status === 'queued' || item.status === 'reading' || item.status === 'searching';
/** A title was read, but no catalogue knows it, and neither the reader nor Gemini said it: ornate lettering is often misread. */
export const unsure = (item: ScanItem) => !!item.fields.title && !item.edited?.includes('title') && item.readBy !== 'gemini' && item.reasons.some(reason => reason === 'no-match' || reason === 'weak-match');
/** Read, but what it is called is not known for sure: the only thing the reader is asked for. */
export const unnamed = (item: ScanItem) => inList(item) && !beingRead(item) && (!item.fields.title || unsure(item));
/** This very book is on the shelves already. It is added only when the reader wants another copy. */
export const alreadyOwned = (item: ScanItem) => !!item.duplicate?.physical && !item.keepDuplicate;
export const canAdd = (item: ScanItem) => inList(item) && !beingRead(item) && !unnamed(item) && !alreadyOwned(item);
/** The free digital copy that will come with the book. */
export const freeCopy = (item: ScanItem): DigitalCandidate | undefined => item.duplicate && !item.keepDuplicate && !item.duplicate.physical ? undefined : item.digital?.candidates[0];

/**
 * Where every book stands. The numbers go up in the order the books were photographed, and a book whose title is still
 * unknown keeps its place. A number set by hand changes that one book only. A book sent to another shelf leaves the row.
 */
export function rowPlaces(session: Pick<ScanSession, 'items' | 'stamp' | 'first' | 'row'>): Map<string, BookPlace> {
  const { stamp, first } = session, places = new Map<string, BookPlace>();
  let at = 0;
  for (const item of session.items) {
    const here = inList(item);
    if (!here && !(item.status === 'filed' && item.filedIn === (session.row ?? 0))) continue;
    const own = item.place ?? {}, shelf = (own.shelf ?? stamp.shelf ?? '').trim(), room = (own.room ?? stamp.room ?? '').trim();
    const elsewhere = own.shelf !== undefined && shelf !== (stamp.shelf ?? '').trim();
    const next = shelf && !elsewhere && first ? first + at : undefined;
    if (!elsewhere) at++;
    const number = own.shelfNumber === undefined ? next : own.shelfNumber ?? undefined;
    if (here) places.set(item.id, dropEmpty({ room: room || undefined, shelf: shelf || undefined, shelfNumber: shelf && number && number <= LARGEST_SHELF_NUMBER ? number : undefined }));
  }
  return places;
}

/** A new shelf or first number for the row. Books that wait from a shelf that is already added stay on that shelf. */
export function changeRow(session: ScanSession, row: RowPlace): ScanSession {
  const stamp = dropEmpty({ room: row.room?.trim(), shelf: row.shelf?.trim() }), first = row.first;
  if (stamp.room === session.stamp.room && stamp.shelf === session.stamp.shelf && first === session.first) return session;
  const now = session.row ?? 0, begun = session.items.some(item => item.status === 'filed' && item.filedIn === now);
  if (!begun) return { ...session, stamp, first };
  const places = rowPlaces(session);
  return { ...session, stamp, first, row: now + 1, items: session.items.map(item => inList(item) ? { ...item, place: { room: places.get(item.id)?.room ?? '', shelf: places.get(item.id)?.shelf ?? '', shelfNumber: places.get(item.id)?.shelfNumber ?? null } } : item) };
}

export function changeBook(item: ScanItem, change: BookChange): ScanItem {
  const next = { ...item };
  if (change.fields) {
    next.fields = dropEmpty({ ...item.fields, ...change.fields });
    next.edited = [...new Set([...(item.edited ?? []), ...Object.keys(change.fields) as ScanField[]])];
    // A title that was misread comes with an author that was misread.
    if (change.fields.title && unsure(item) && !next.edited.includes('authors') && titleSimilarity(item.fields.title, change.fields.title) < 0.5) delete next.fields.authors;
  }
  if (change.place) next.place = { ...item.place, ...change.place };
  if (change.coverChoice) next.coverChoice = change.coverChoice;
  if (change.keepDuplicate !== undefined) next.keepDuplicate = change.keepDuplicate;
  if (change.skipDigital !== undefined) next.skipDigital = change.skipDigital;
  return next;
}
/** Two changes of the same book, the later one last. */
export const joinChanges = (first: BookChange | undefined, then: BookChange): BookChange => ({
  ...first, ...then,
  ...(first?.fields || then.fields ? { fields: { ...first?.fields, ...then.fields } } : {}),
  ...(first?.place || then.place ? { place: { ...first?.place, ...then.place } } : {}),
});

/** The picture the book gets now, and which one of the three it is. */
export function coverNow(item: Pick<ScanItem, 'coverChoice' | 'onlineCover' | 'photo' | 'own'>, defaultCover: CoverChoice): { which: CoverChoice; cover: ScanCover } {
  const wish = item.coverChoice ?? defaultCover;
  if (wish === 'own' && item.own) return { which: 'own', cover: item.own };
  if (wish === 'online' && item.onlineCover) return { which: 'online', cover: item.onlineCover };
  return { which: 'photo', cover: item.photo };
}

/** A year as typed. A year of the Hijri calendar is kept as it is printed, never turned into another one. */
export function readYear(text: string): Pick<ScanFields, 'publicationYear' | 'yearLabel'> {
  const plain = latinDigits(text).trim();
  if (!plain) return { publicationYear: undefined, yearLabel: undefined };
  const number = /^\d{4}\s*(?:م|ce|ad)?$/iu.test(plain) ? Number.parseInt(plain, 10) : 0;
  if (number > 1500 && number <= new Date().getFullYear() + 1) return { publicationYear: number, yearLabel: undefined };
  return { publicationYear: undefined, yearLabel: /^\d{4}$/u.test(plain) && number >= 1200 && number <= 1500 ? `${text.trim()}هـ` : text.trim().slice(0, 60) };
}

const ROLES: readonly { role: OtherPerson['role']; words: RegExp }[] = [
  { role: 'translator', words: /^(?:مترجم|ترجمة|ترجمه|المترجم|translator|translated(?: by)?|trans\.?|tr\.?)$/iu },
  { role: 'editor', words: /^(?:محقق|المحقق|تحقيق|محرر|المحرر|تحرير|editor|edited(?: by)?|ed\.?|eds\.?)$/iu },
  { role: 'commentator', words: /^(?:شارح|الشارح|شرح|معلق|تعليق|commentator|commentary|notes)$/iu },
  { role: 'advisor', words: /^(?:مشرف|المشرف|إشراف|اشراف|مراجع|مراجعة|تقديم|advisor|supervisor|reviewer|foreword)$/iu },
  { role: 'scribe', words: /^(?:ناسخ|الناسخ|خطاط|scribe|calligrapher)$/iu },
  { role: 'co_author', words: /^(?:مؤلف|المؤلف|مؤلف مشارك|author|co-?author)$/iu },
];

/** "Name (translator), another (editor)" as people. Someone without a part is an editor, the usual one on a cover. */
export function readPeople(text: string): Pick<ScanFields, 'muhaqqiq' | 'translators' | 'others'> {
  let muhaqqiq: string | undefined;
  const translators: string[] = [], others: OtherPerson[] = [];
  for (const part of text.split(/[،,؛;\n]/u).slice(0, 12)) {
    const [, name = '', said = ''] = /^\s*([^()]*?)\s*(?:\(\s*([^()]*?)\s*\)?)?\s*$/u.exec(part) ?? [];
    if (!name) continue;
    const role = ROLES.find(entry => entry.words.test(said))?.role ?? 'editor';
    if (role === 'translator') translators.push(name.slice(0, 200));
    else if (role === 'editor' && !muhaqqiq) muhaqqiq = name.slice(0, 200);
    else others.push({ name: name.slice(0, 200), role });
  }
  return { muhaqqiq, translators: translators.length ? translators : undefined, others: others.length ? others : undefined };
}
export function peopleText(fields: ScanFields, word: (role: OtherPerson['role']) => string, comma: string): string {
  const people: OtherPerson[] = [...(fields.translators ?? []).map(name => ({ name, role: 'translator' as const })), ...(fields.muhaqqiq ? [{ name: fields.muhaqqiq, role: 'editor' as const }] : []), ...(fields.others ?? [])];
  return people.map(person => `${person.name} (${word(person.role)})`).join(`${comma} `);
}
/** Names or tags with commas of either language between them. */
export const listFrom = (text: string): string[] | undefined => { const parts = [...new Set(text.split(/[،,؛;\n]/u).map(part => part.trim()).filter(Boolean))].slice(0, 30); return parts.length ? parts : undefined; };
