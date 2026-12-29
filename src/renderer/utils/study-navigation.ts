import type { SunnahCollectionId } from '../../shared/types/sunnah';
import { seriesOfTarget } from '../../shared/library-series';
import { openLibrarySeries } from '../libs/library-series';
import type { BookItem } from '../../shared/types/work';
import { isLectureFormat } from '../../shared/lectures';
import { isOnlineLecture } from '../../shared/online-lectures';
import { passageTarget } from '../../shared/passage-words';
import { parseBoardTarget, parseBookTarget, parseNoteTarget, parseQuranTarget, validStudyTarget } from '../../shared/study-notes';
import { areStudyBoardsVisible } from '../../shared/boards';
import type { WorkspaceView } from '../../shared/workspace-tabs';
import { openQuranAyah } from './quran-navigation';
import { openPoetryReference } from './poetry-navigation';
import { openLecture } from './lecture-navigation';

export type TabEventRef = string | { id: string; isFocused: boolean } | null | undefined;

export function isTabEventTarget(tab: TabEventRef, event?: Event): boolean {
  if (!tab) return true;
  const tabId = typeof tab === 'string' ? tab : tab.id;
  const isFocused = typeof tab === 'string' ? true : tab.isFocused;
  const targetTabId = (event as CustomEvent<{ tabId?: string }> | undefined)?.detail?.tabId;
  if (targetTabId) return targetTabId === tabId;
  return isFocused;
}

export function canConsumePendingTabTarget(targetTabId: string | undefined, tab: TabEventRef): boolean {
  if (!tab) return true;
  if (typeof tab === 'string') return !targetTabId || targetTabId === tab;
  if (targetTabId) return targetTabId === tab.id;
  return tab.isFocused;
}

export const STUDY_NOTE_OPEN = 'baglib:study-note-open';
let pendingNote: { id?: string; content?: string; anchor?: string; tabId?: string } | null = null;
let pendingCfi: { workId: string; cfi: string; tabId?: string } | null = null;
export function consumePendingCfi(workId: string, tab?: TabEventRef): string | null {
  if (!pendingCfi || pendingCfi.workId !== workId) return null;
  if (!canConsumePendingTabTarget(pendingCfi.tabId, tab)) return null;
  const cfi = pendingCfi.cfi;
  pendingCfi = null;
  return cfi;
}
let pendingPage: { workId: string; page: number; tabId?: string } | null = null;
/** Sent when a page or cfi request for a book arrives after its tab's reader may already have mounted. */
export const STUDY_BOOK_LOCATION = 'baglib:study-book-location';
/** The page a `book:<id>#p=N` link asked for; read once by the reader when that book opens. */
export function consumePendingPage(workId: string, tab?: TabEventRef): number | null {
  if (!pendingPage || pendingPage.workId !== workId) return null;
  if (!canConsumePendingTabTarget(pendingPage.tabId, tab)) return null;
  const page = pendingPage.page; pendingPage = null; return page;
}
let pendingSunnah: { collection: SunnahCollectionId; chapter: number; hadith: string; tabId?: string } | null = null;
function dispatchCustomEvent(name: string, detail?: unknown): void {
  const Ctor = (typeof window !== 'undefined' && (window as unknown as { CustomEvent?: typeof CustomEvent }).CustomEvent) || CustomEvent;
  window.dispatchEvent(new Ctor(name, { detail }));
}

export function openStudyNote(target: { id?: string; content?: string; anchor?: string; tabId?: string }): void {
  pendingNote = target;
  dispatchCustomEvent(STUDY_NOTE_OPEN, { tabId: target.tabId });
}

export const QUICK_NOTE_OPEN = 'baglib:quick-note-open';
/** Opens a distraction-free, empty popup dialog to capture a new note without navigating to the Notes log. */
export function openQuickNoteModal(text?: string): void {
  dispatchCustomEvent(QUICK_NOTE_OPEN, text);
}
/** Opens the Notes tab at a folder (`courses/…`, `quran/2`). */
export const NOTES_FOLDER_OPEN = 'baglib:notes-folder-open';
let pendingFolder: { path: string; tabId?: string } | null = null;
export function openNotesFolder(path: string, tabId?: string): void {
  pendingFolder = { path, tabId };
  dispatchCustomEvent(NOTES_FOLDER_OPEN, { tabId });
}
export function consumeNotesFolder(tab?: TabEventRef): string | null {
  if (!pendingFolder || !canConsumePendingTabTarget(pendingFolder.tabId, tab)) return null;
  const { path } = pendingFolder; pendingFolder = null; return path;
}
export function consumeStudyNote(tab?: TabEventRef) {
  if (!pendingNote) return null;
  if (!canConsumePendingTabTarget(pendingNote.tabId, tab)) return null;
  const value = pendingNote; pendingNote = null; return value;
}
export function openSunnahReference(target: NonNullable<typeof pendingSunnah>): void {
  pendingSunnah = target;
  dispatchCustomEvent('baglib:sunnah-open', target);
}
export function consumeSunnahReference(tab?: TabEventRef) {
  if (!pendingSunnah) return null;
  if (!canConsumePendingTabTarget(pendingSunnah.tabId, tab)) return null;
  const value = pendingSunnah; pendingSunnah = null; return value;
}

export function studyTargetView(target: string, books: BookItem[] = []): WorkspaceView | null {
  if (!validStudyTarget(target)) return null;
  if (target.startsWith('note:')) return 'notes';
  if (target.startsWith('board:')) return 'notes';
  if (target.startsWith('quran:')) return 'quran';
  if (target.startsWith('sunnah:')) return 'sunnah';
  if (target.startsWith('poetry:')) return 'bayan';
  if (target.startsWith('media:')) return 'lectures';
  if (target.startsWith('person:narrator:')) return 'sunnah';
  if (target.startsWith('person:card:')) return 'notes';
  if (target.startsWith('person:')) return 'library';
  if (seriesOfTarget(target)) return 'library';
  if (target.startsWith('book:')) {
    const parsed = parseBookTarget(target);
    const book = parsed ? books.find(item => item.id === parsed.id) : undefined;
    if (book && (isOnlineLecture(book) || book.workType === 'lecture' && book.filePath && isLectureFormat(book.digitalFormat))) return 'lectures';
    return 'reader';
  }
  return null;
}

export function studyTargetTitle(target: string, books: BookItem[] = []): string {
  if (target.startsWith('book:')) {
    const parsed = parseBookTarget(target);
    const book = parsed ? books.find(item => item.id === parsed.id) : undefined;
    return book?.title ?? '';
  }
  return '';
}

/** What a link leads to is no longer here: `StudyDeepLinkBridge` says so and, with `remove`, offers to take the link away (KEY-842). */
export const PERSON_OPEN = 'baglib:person-open';
export const STUDY_LINK_MISSING = 'baglib:study-link-missing';
export const isMissingTarget = (error: unknown): boolean => error instanceof Error && error.message.startsWith('missing-');
/** Tells the reader when the failure is a target that is gone; false for any other failure. */
export function reportMissingLink(error: unknown, remove?: () => unknown): boolean {
  if (!isMissingTarget(error)) return false;
  dispatchCustomEvent(STUDY_LINK_MISSING, { remove });
  return true;
}

async function noteExists(id: string): Promise<boolean> {
  const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
  const personal = await api?.studyNotes?.list?.();
  if (!personal || personal.some(note => note.id === id)) return true;
  const knowledge = await api?.knowledge?.getAll?.();
  return !knowledge || knowledge.some((item: { id: string; knowledgeType: string }) => item.id === id && ['note', 'study_note', 'reading_reflection'].includes(item.knowledgeType));
}

export async function navigateStudyReference(target: string, books: BookItem[], onBook: (book: BookItem) => void, onNote: (id: string, anchor?: string) => void, tabId?: string): Promise<void> {
  if (!validStudyTarget(target)) throw new Error('invalid-reference');
  if (target.startsWith('note:')) { const parsed = parseNoteTarget(target)!; if (!await noteExists(parsed.id)) throw new Error('missing-note'); onNote(parsed.id, parsed.anchor); return; }
  if (target.startsWith('board:')) {
    const parsed = parseBoardTarget(target);
    if (!parsed) throw new Error('invalid-reference');
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    // A board that was brought into Notes is the note with its id (KEY-837).
    if ((await api?.studyNotes?.list?.().catch(() => []))?.some(note => note.id === parsed.id)) { onNote(parsed.id); return; }
    const editorAvailable = await api?.researchEditor?.available?.().catch(() => false);
    if (areStudyBoardsVisible(Boolean(editorAvailable))) {
      try { sessionStorage.setItem('baglib:active-board-id', parsed.id); } catch {}
      dispatchCustomEvent('baglib:open-boards', tabId ? { tabId } : undefined);
      return;
    }
    throw new Error('missing-board');
  }
  const series = seriesOfTarget(target);
  if (series) {
    if (!(await window.electronAPI.librarySeries.list()).some(item => item.id === series)) throw new Error('missing-book');
    openLibrarySeries(series, tabId);
    return;
  }
  if (target.startsWith('book:')) {
    const parsed = parseBookTarget(target);
    const defaultBook = parsed && books.find(book => book.id === parsed.id);
    if (!defaultBook) throw new Error('missing-book');
    let book = defaultBook;
    if (parsed.sourceId) {
      const sourceBook = await window.electronAPI.getBookSource(parsed.id, parsed.sourceId);
      if (sourceBook) book = sourceBook;
      else window.dispatchEvent(new CustomEvent('baglib:study-source-missing'));
    }
    // A lecture has no reader: in a tab of its own it is the lectures' screen that has to be told.
    if (tabId && studyTargetView(target, books) === 'lectures') { openLecture({ id: book.id, seconds: null, tabId }); return; }
    pendingCfi = parsed.cfi ? { workId: book.id, cfi: parsed.cfi, ...(tabId ? { tabId } : {}) } : null;
    pendingPage = parsed.page ? { workId: book.id, page: parsed.page, ...(tabId ? { tabId } : {}) } : null;
    // A link opened in a new tab: the tab (and its reader) is created before this point, and the source lookup above
    // can finish after the reader has already read an empty request. Tell a mounted reader to read it again.
    if (tabId && (pendingPage || pendingCfi)) dispatchCustomEvent(STUDY_BOOK_LOCATION, { workId: book.id, tabId });
    onBook({ ...book }); return;
  }
  if (target.startsWith('quran:')) {
    const parsed = parseQuranTarget(target)!;
    const { profile, surah, from: ayah } = parsed;
    const catalog = await window.electronAPI.quran.readerCatalog();
    if (!catalog.ok) throw new Error('missing-source');
    const source = catalog.data.sources.find(source => source.kind === 'script' && source.profile === profile);
    if (!source) throw new Error('missing-source');
    openQuranAyah({ script: source.id, surah: +surah, ayah: +ayah, ...(tabId ? { tabId } : {}) }); return;
  }
  if (target.startsWith('media:')) {
    const [, id, seconds] = target.split(':');
    if (!books.some((book: BookItem) => book.id === id) && !((await window.electronAPI?.getAllBooks?.())?.some((book: BookItem) => book.id === id) ?? true)) throw new Error('missing-book');
    openLecture({ id, seconds: +seconds, ...(tabId ? { tabId } : {}) });
    return;
  }
  if (target.startsWith('poetry:')) {
    const [, , poem, from, to] = passageTarget(target).split(':');
    const found = await window.electronAPI?.poetry?.detail?.(+poem);
    if (found && !(found.ok && found.data)) throw new Error('missing-source');
    openPoetryReference({ poemId: +poem, from: +from, to: +to, ...(tabId ? { tabId } : {}) });
    return;
  }
  if (target.startsWith('person:')) {
    const found = await window.electronAPI.personDetail(target);
    if (!found.ok || !found.data) throw new Error('missing-person');
    dispatchCustomEvent(PERSON_OPEN, found.data);
    return;
  }
  const [, collection, chapter, ...hadith] = passageTarget(target).split(':');
  const api = window.electronAPI?.sunnah;
  const source = await api?.chapter(collection as SunnahCollectionId, +chapter);
  const id = hadith.join(':');
  if (!source?.ok || !source.data.hadiths.some(hadith => hadith.id === id)) throw new Error('missing-source');
  openSunnahReference({ collection: collection as SunnahCollectionId, chapter: +chapter, hadith: id, ...(tabId ? { tabId } : {}) });
}
