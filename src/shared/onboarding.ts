/** What Baglib remembers about a person's first days: the welcome, the first book's chapters and the guided tours (KEY-794). */
export const ONBOARDING_KEY = 'onboarding.v1';

/** The chapters of "Your first book". They are also the first steps shown on Home. */
export const FIRST_BOOK_CHAPTERS = ['mark', 'remember', 'write', 'find', 'own'] as const;
export type FirstBookChapter = typeof FIRST_BOOK_CHAPTERS[number];
export const TOUR_IDS = ['firstBook', 'library', 'notes', 'quran', 'sunnah', 'feed', 'planner', 'bayan', 'pathways', 'cards'] as const;
export type TourId = typeof TOUR_IDS[number];

export interface TourProgress {
  chapters?: Partial<Record<FirstBookChapter, true>>;
  /** The step where the first-book tour was left. */
  at?: string;
  done?: Partial<Record<TourId, true>>;
  /** Tours that were offered. An offer is made once. */
  offered?: Partial<Record<TourId, true>>;
  /** Whether Home shows the first steps. Only people who met the welcome have it. */
  firstSteps?: 'shown' | 'hidden';
}
export interface OnboardingPreferences {
  /** The welcome has been answered and doesn't open by itself again. */
  seen: boolean;
  introDone?: boolean;
  libraryFolder?: string;
  tours?: TourProgress;
}

const flags = <T extends string>(ids: readonly T[], value: unknown): Partial<Record<T, true>> => {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(ids.filter(id => raw[id] === true).map(id => [id, true])) as Partial<Record<T, true>>;
};

export function parseTourProgress(value: unknown): TourProgress {
  if (!value || typeof value !== 'object') return {};
  const raw = value as Record<string, unknown>;
  return {
    chapters: flags(FIRST_BOOK_CHAPTERS, raw.chapters), done: flags(TOUR_IDS, raw.done), offered: flags(TOUR_IDS, raw.offered),
    ...(typeof raw.at === 'string' && raw.at ? { at: raw.at.slice(0, 64) } : {}),
    ...(raw.firstSteps === 'shown' || raw.firstSteps === 'hidden' ? { firstSteps: raw.firstSteps } : {}),
  };
}

export function parseOnboardingPreferences(value: unknown): OnboardingPreferences {
  if (!value || typeof value !== 'object') return { seen: false };
  const raw = value as Record<string, unknown>;
  const prefs: OnboardingPreferences = { seen: raw.seen === true };
  if (typeof raw.introDone === 'boolean') prefs.introDone = raw.introDone;
  if (typeof raw.libraryFolder === 'string' && raw.libraryFolder.trim()) prefs.libraryFolder = raw.libraryFolder;
  if (raw.tours && typeof raw.tours === 'object') prefs.tours = parseTourProgress(raw.tours);
  return prefs;
}

/** The welcome opens by itself only for someone who has never answered it. */
export function welcomeDue(value: unknown): boolean {
  const prefs = parseOnboardingPreferences(value);
  return !prefs.seen && prefs.introDone !== true;
}

/** Merges a change into what is saved now. Everything else that is saved, known here or not, stays as it is. */
export function mergeOnboarding(value: unknown, patch: Omit<Partial<OnboardingPreferences>, 'tours'> & { tours?: TourProgress }): OnboardingPreferences {
  const base = (value && typeof value === 'object' ? value : {}) as OnboardingPreferences;
  const tours = parseTourProgress(base.tours), next = patch.tours;
  return {
    ...base, ...patch, seen: patch.seen ?? base.seen === true,
    ...(next || base.tours ? {
      tours: { ...tours, ...next, chapters: { ...tours.chapters, ...next?.chapters }, done: { ...tours.done, ...next?.done }, offered: { ...tours.offered, ...next?.offered } },
    } : {}),
  };
}

/** The first chapter that isn't done yet, or null when all are. */
export function nextChapter(progress: TourProgress | undefined): FirstBookChapter | null {
  return FIRST_BOOK_CHAPTERS.find(chapter => progress?.chapters?.[chapter] !== true) ?? null;
}

/** Forward or back for an arrow key, in the direction the language is read. */
export function resolveOnboardingArrowDelta(key: string, dir: 'ltr' | 'rtl'): -1 | 0 | 1 {
  if (key === 'ArrowRight') return dir === 'rtl' ? -1 : 1;
  if (key === 'ArrowLeft') return dir === 'rtl' ? 1 : -1;
  return 0;
}
