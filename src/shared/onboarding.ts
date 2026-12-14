export const ONBOARDING_KEY = 'onboarding.v1';

export interface OnboardingPreferences {
  seen: boolean;
  introDone?: boolean;
  libraryFolder?: string;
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
