/**
 * Features built but not part of the version being shipped (KEY-775). A flag that is off hides every place the feature
 * shows to the user; its code, data, migrations and tests stay. Turning the flag on restores the feature as it was.
 */
export const FEATURE_FLAGS = {
  /**
   * Quran memorisation and review (an experiment, not confirmed for version one): hide-words on an ayah, Quran
   * memorising plans, the ayah-range deck (reader and decks panel), Quran cards as a deck source, and muraja'a in the
   * daily wird. General memorisation (poems, hadith), Make a card (KEY-651) and saved Quran cards are not affected.
   */
  quranMemorisation: false,
  /**
   * Who the narrators of a hadith are (the user, 2026-12-27): the data is not complete, so it is left out of the app and
   * a name in the isnad says that it is coming soon. Off, it hides the chain tab, the narrator cards, their decks, their
   * search and their numbers. The names stay coloured: that comes from the text of the hadith, not from this data.
   */
  narratorInfo: false,
} as const;

export type FeatureFlag = keyof typeof FEATURE_FLAGS;

/** A module-level override so tests can check both states; the app itself never calls it. */
let overrides: Partial<Record<FeatureFlag, boolean>> = {};

export function featureEnabled(flag: FeatureFlag): boolean {
  return overrides[flag] ?? FEATURE_FLAGS[flag];
}

/** Tests only. */
export function setFeatureOverridesForTests(next: Partial<Record<FeatureFlag, boolean>>): void {
  overrides = { ...next };
}
