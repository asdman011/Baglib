import { useSyncExternalStore } from 'react';
import { mergeOnboarding, ONBOARDING_KEY, parseOnboardingPreferences, type OnboardingPreferences } from '../../../shared/onboarding';

/** One copy of the saved first-days state for the tours, the welcome and the first steps on Home. */
let state: OnboardingPreferences | null = null;
let saving: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
const publish = (value: unknown) => { state = parseOnboardingPreferences(value); for (const listener of listeners) listener(); };

export async function loadOnboarding(): Promise<OnboardingPreferences | null> {
  const settings = window.electronAPI?.settings;
  // The screens can also load in a plain browser tab (the dev server), where there is nothing to remember.
  if (!settings) return null;
  publish(await settings.get(ONBOARDING_KEY));
  return state;
}

/** Saves a change on top of what is saved now, one after another, so two changes can't undo each other. */
export function saveOnboarding(patch: Parameters<typeof mergeOnboarding>[1]): Promise<boolean> {
  const settings = window.electronAPI?.settings;
  if (!settings) return Promise.resolve(false);
  const run = saving.then(async () => {
    const next = mergeOnboarding(await settings.get(ONBOARDING_KEY), patch);
    if (await settings.set(ONBOARDING_KEY, next) !== true) return false;
    publish(next);
    return true;
  }).catch(() => false);
  saving = run;
  return run;
}

export function useOnboarding(): OnboardingPreferences | null {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state, () => null);
}

export const START_TOUR_EVENT = 'baglib:start-tour';
/** Starts a tour from anywhere: Home, the search, Support or Settings. */
export function startTour(tour: import('../../../shared/onboarding').TourId, step?: string): void {
  window.dispatchEvent(new CustomEvent(START_TOUR_EVENT, { detail: { tour, step } }));
}
