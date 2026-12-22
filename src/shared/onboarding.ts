export const ONBOARDING_KEY = 'onboarding.v1';

export interface OnboardingPreferences {
  seen: boolean;
  introDone?: boolean;
  libraryFolder?: string;
  /** KEY-670: first-use screen guides already seen, one flag per guide. */
  guides?: Partial<Record<ScreenGuideId, true>>;
}

export type OnboardingMode = 'full' | 'setup' | 'tour';

export type OnboardingStepId =
  | 'welcome'
  | 'language'
  | 'folder'
  | 'packs'
  | 'import'
  | 'intro-day'
  | 'intro-read'
  | 'intro-remember';

export const FULL_ONBOARDING_STEPS: readonly OnboardingStepId[] = [
  'welcome',
  'language',
  'folder',
  'packs',
  'import',
  'intro-day',
  'intro-read',
  'intro-remember',
];

export const SETUP_ONBOARDING_STEPS: readonly OnboardingStepId[] = [
  'language',
  'folder',
  'packs',
  'import',
];

export const TOUR_ONBOARDING_STEPS: readonly OnboardingStepId[] = [
  'intro-day',
  'intro-read',
  'intro-remember',
];

export function getOnboardingSteps(mode: OnboardingMode): readonly OnboardingStepId[] {
  switch (mode) {
    case 'tour':
      return TOUR_ONBOARDING_STEPS;
    case 'setup':
      return SETUP_ONBOARDING_STEPS;
    default:
      return FULL_ONBOARDING_STEPS;
  }
}

export function parseOnboardingPreferences(value: unknown): OnboardingPreferences {
  if (!value || typeof value !== 'object') return { seen: false };
  const raw = value as Record<string, unknown>;
  const prefs: OnboardingPreferences = { seen: raw.seen === true };
  if (typeof raw.introDone === 'boolean') prefs.introDone = raw.introDone;
  if (typeof raw.libraryFolder === 'string' && raw.libraryFolder.trim()) {
    prefs.libraryFolder = raw.libraryFolder;
  }
  if (raw.guides && typeof raw.guides === 'object') {
    const guides: Partial<Record<ScreenGuideId, true>> = {};
    for (const id of SCREEN_GUIDE_IDS) if ((raw.guides as Record<string, unknown>)[id] === true) guides[id] = true;
    prefs.guides = guides;
  }
  return prefs;
}

/**
 * Decide whether onboarding should open automatically on startup.
 * - Brand-new user (seen is false and introDone is not true) -> 'full' (welcome + setup + intro).
 * - Existing user who already finished setup (seen === true, even if introDone is absent) -> null.
 * - User who finished or skipped the flow -> null.
 */
export function shouldShowOnboardingOnStartup(value: unknown): OnboardingMode | null {
  const prefs = parseOnboardingPreferences(value);
  if (prefs.seen || prefs.introDone === true) return null;
  return 'full';
}

export function nextOnboardingPreferences(
  current: OnboardingPreferences,
  mode: OnboardingMode,
): OnboardingPreferences {
  if (mode === 'tour') {
    return { ...current, introDone: true };
  }
  if (mode === 'setup') {
    return { ...current, seen: true };
  }
  return { ...current, seen: true, introDone: true };
}

export function resolveOnboardingArrowDelta(key: string, dir: 'ltr' | 'rtl'): -1 | 0 | 1 {
  if (key === 'ArrowRight') return dir === 'rtl' ? -1 : 1;
  if (key === 'ArrowLeft') return dir === 'rtl' ? 1 : -1;
  return 0;
}

/**
 * KEY-670: each main screen gets a short first-use guide, shown full screen the first time it opens.
 * The Quran guide waits while Quran memorisation is hidden for version one (KEY-775).
 */
export const SCREEN_GUIDE_IDS = ['library', 'reader', 'notes', 'cards', 'sunnah'] as const;
export type ScreenGuideId = typeof SCREEN_GUIDE_IDS[number];

const GUIDE_FOR_VIEW: Readonly<Record<string, ScreenGuideId>> = { library: 'library', reader: 'reader', notes: 'notes', cards: 'cards', sunnah: 'sunnah' };

export function screenGuideForView(view: string): ScreenGuideId | null {
  return GUIDE_FOR_VIEW[view] ?? null;
}

/** A guide waits until the app-wide welcome is finished, and then shows once. */
export function screenGuideDue(value: unknown, id: ScreenGuideId): boolean {
  const prefs = parseOnboardingPreferences(value);
  if (!prefs.seen && prefs.introDone !== true) return false;
  return prefs.guides?.[id] !== true;
}

/** Merges into what is saved now, so the other onboarding choices are kept. */
export function withScreenGuideSeen(value: unknown, id: ScreenGuideId): OnboardingPreferences {
  const base = value && typeof value === 'object' ? value as OnboardingPreferences : parseOnboardingPreferences(value);
  const prefs = parseOnboardingPreferences(base);
  return { ...base, guides: { ...prefs.guides, [id]: true } };
}

export function withScreenGuidesReset(value: unknown): OnboardingPreferences {
  const base = value && typeof value === 'object' ? value as OnboardingPreferences : parseOnboardingPreferences(value);
  return { ...base, guides: {} };
}
