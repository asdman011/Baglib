// KEY-853: what the sources of a pathway look like beside it: a cover, a name and who it is by.
import type { BookItem } from '../../../../shared/types/work';
import { getWorkTypeInfo } from '../../../../shared/types/metadata';
import type { LibrarySeries } from '../../../../shared/library-series';
import { seriesOfTarget } from '../../../../shared/library-series';
import { isLectureFormat } from '../../../../shared/lectures';
import { isOnlineLecture } from '../../../../shared/online-lectures';
import { parseBookTarget } from '../../../../shared/study-notes';
import { sourceType } from '../../../../shared/pathway-focus';
import { nextTarget } from '../../../../shared/pathway-model';
import { courseOfReference, deckOfReference, openPart, sourceOfReference, type StepPart } from '../../../../shared/step-parts';
import type { PathwayItem } from '../../../../shared/pathways';

export type SourceKind = 'book' | 'lecture' | 'article' | 'link' | 'note' | 'verse' | 'deck' | 'course';
export interface SourceView {
  key: string;
  kind: SourceKind;
  title: string;
  /** Who it is by; empty when nobody is named. */
  by: string;
  cover?: string;
  section: string;
  /** The entry in the pathway; a deck or a course is only in its step. */
  item: PathwayItem | null;
  /** A playlist's lectures. */
  lessons?: string[];
}

const LECTURES = new Set(['lecture', 'podcast', 'video']), ARTICLES = new Set(['article', 'research_paper', 'periodical']);
/** Nobody named is nothing to show. */
export const authorOf = (book: Pick<BookItem, 'author'>): string => /^(?:unknown(?: author)?|غير معروف|مؤلف غير معروف)$/iu.test(book.author?.trim() ?? '') ? '' : book.author ?? '';
export function kindOfBook(book: BookItem): 'book' | 'lecture' | 'article' {
  const type = getWorkTypeInfo(book.workTypeId || book.workType).key;
  if (LECTURES.has(type) || isOnlineLecture(book) || Boolean(book.filePath) && isLectureFormat(book.digitalFormat)) return 'lecture';
  return ARTICLES.has(type) ? 'article' : 'book';
}

/** Every source of the pathway in its order, each once, however often it is listed. */
export function sourceViews(items: readonly PathwayItem[], books: readonly BookItem[], series: readonly LibrarySeries[]): SourceView[] {
  const byId = new Map(books.map(book => [book.id, book])), seen = new Set<string>();
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder).flatMap((item): SourceView[] => {
    if (item.kind === 'step') return [];
    const key = item.reference ? sourceOfReference(item.reference) : item.url ?? item.id;
    if (seen.has(key)) return [];
    seen.add(key);
    const base = { key, title: item.title, by: '', section: item.section, item };
    const list = item.reference ? seriesOfTarget(item.reference) : null;
    if (list) {
      const found = series.find(row => row.id === list), lessons = found?.workIds.filter(id => byId.has(id)) ?? [];
      const books = lessons.map(id => byId.get(id)!);
      return [{ ...base, title: found?.name ?? item.title, kind: books.length && books.every(book => kindOfBook(book) === 'book') ? 'book' : 'lecture', cover: books.find(book => book.coverImage)?.coverImage, lessons }];
    }
    const type = sourceType(item);
    const book = type === 'book' ? byId.get(parseBookTarget(item.reference!)?.id ?? '') : undefined;
    if (book) return [{ ...base, title: book.title, by: authorOf(book), kind: kindOfBook(book), cover: book.coverImage }];
    return [{ ...base, kind: type === 'note' ? 'note' : type === 'ayah' || type === 'hadith' ? 'verse' : type === 'link' ? 'link' : 'book' }];
  });
}

/** Whether a step's part is read or heard in this source; a lecture belongs to its playlist. */
export function holdsPart(view: SourceView, part: Pick<StepPart, 'reference'>): boolean {
  const source = sourceOfReference(part.reference);
  return view.key === source || Boolean(source.startsWith('book:') && view.lessons?.includes(source.slice(5)));
}

export interface StepSource { view: SourceView; part: StepPart | null }

/** The source of a step: the one it names, else the one that fits its stage best (a step without a part works as before). */
export function sourceOfStep(step: PathwayItem | null, items: PathwayItem[], views: readonly SourceView[]): StepSource | null {
  if (!step) return null;
  const part = openPart(step);
  if (!part) {
    const target = nextTarget(items, step), view = target && views.find(row => row.item?.id === target.id);
    return view ? { view, part: null } : null;
  }
  const kind = deckOfReference(part.reference) ? 'deck' : courseOfReference(part.reference) ? 'course' : null;
  const view = views.find(row => holdsPart(row, part));
  return { view: view ?? { key: part.reference, kind: kind ?? 'book', title: part.title, by: '', section: step.section, item: null }, part };
}

export interface StageSource { view: SourceView; part: StepPart | null; present: boolean }

/** What stands in the margin beside a stage: what its steps read, the present one first, then what was put in that stage. */
export function stageSources(section: string, items: readonly PathwayItem[], views: readonly SourceView[], present: StepSource | null, presentSection: string | null): StageSource[] {
  const rows: StageSource[] = [];
  const add = (view: SourceView, part: StepPart | null, now = false) => { if (!rows.some(row => row.view.key === view.key)) rows.push({ view, part, present: now }); };
  if (present && presentSection === section) add(present.view, present.part, true);
  for (const step of [...items].sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (step.kind !== 'step' || step.section !== section) continue;
    for (const part of step.parts ?? []) { const view = views.find(row => holdsPart(row, part)); if (view) add(view, part); }
  }
  for (const view of views) if (view.section === section) add(view, null);
  return rows;
}

// Room for the column beside the plan, or for names in the margin. Measured on the drawing: plan 768, column 440, strip 92.
export const PLAN = 768, COLUMN = 440, STRIP = 92;
/** Where the sources go in a page of this width: the open column, or folded, with names in the margin where there is room. */
export function sourcesLayout(width: number, folded: boolean): { place: 'column' | 'folded'; margin: number } {
  if (!folded && width >= PLAN + COLUMN + 52 + 48) return { place: 'column', margin: 0 };
  const margin = Math.floor((width - PLAN) / 2) - STRIP - 48;
  return { place: 'folded', margin: margin >= 190 ? Math.min(440, margin) : 0 };
}
