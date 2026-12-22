import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SCREEN_GUIDE_IDS, parseOnboardingPreferences, screenGuideDue, screenGuideForView, withScreenGuideSeen, withScreenGuidesReset,
} from '../../src/shared/onboarding';
import { SCREEN_GUIDES, SCREEN_GUIDE_STEPS, greetingKey } from '../../src/renderer/components/layout/ScreenGuide';
import { SETTINGS_DIRECTORY } from '../../src/renderer/components/layout/settings-directory-model';
import { translations } from '../../src/renderer/translations';

// KEY-670: a short full-screen guide the first time each main screen opens.
test('each main screen has a guide; Quran waits while its memorisation is hidden', () => {
  assert.deepEqual([...SCREEN_GUIDE_IDS], ['library', 'reader', 'notes', 'cards', 'sunnah']);
  for (const id of SCREEN_GUIDE_IDS) assert.equal(screenGuideForView(id), id);
  assert.equal(screenGuideForView('quran'), null);
  assert.equal(screenGuideForView('dashboard'), null);
});

test('a guide shows once, only after the app-wide welcome is finished', () => {
  assert.equal(screenGuideDue(undefined, 'library'), false, 'the welcome comes first');
  assert.equal(screenGuideDue({ seen: false }, 'library'), false);
  assert.equal(screenGuideDue({ seen: true, introDone: true }, 'library'), true);
  const after = withScreenGuideSeen({ seen: true, introDone: true, libraryFolder: 'D:/Books' }, 'library');
  assert.equal(screenGuideDue(after, 'library'), false);
  assert.equal(screenGuideDue(after, 'reader'), true);
  assert.equal(after.libraryFolder, 'D:/Books', 'the other onboarding choices are kept');
  const both = withScreenGuideSeen(after, 'reader');
  assert.deepEqual(parseOnboardingPreferences(both).guides, { library: true, reader: true });
  const reset = withScreenGuidesReset(both);
  assert.equal(screenGuideDue(reset, 'library'), true);
  assert.equal(reset.seen, true);
  assert.deepEqual(parseOnboardingPreferences({ seen: true, guides: { library: true, bogus: true, reader: 'yes' } }).guides, { library: true });
});

test('every guide uses the same three-step layout, and the first card says what this place is, personally', () => {
  assert.equal(SCREEN_GUIDE_STEPS, 3);
  for (const lang of ['en', 'ar'] as const) {
    for (const id of SCREEN_GUIDE_IDS) {
      const guide = SCREEN_GUIDES[id];
      assert.equal(guide.features.length, 3);
      for (const key of [guide.title, guide.body, guide.tip, ...guide.features.flatMap(f => [f.title, f.body])]) {
        assert.ok(translations[lang][key], `${lang}.${key}`);
      }
    }
  }
  assert.equal(translations.en.screenGuideLibraryTitle, 'This is your library');
  assert.equal(translations.en.screenGuideNotesTitle, 'These are your notes');
  assert.equal(translations.ar.screenGuideSunnahTitle, 'مكانك للسنة النبوية');
  assert.equal(greetingKey(8), 'dashGreetingMorning');
  assert.equal(greetingKey(14), 'dashGreetingAfternoon');
  assert.equal(greetingKey(22), 'dashGreetingEvening');
  for (const key of ['screenGuideSkip', 'screenGuideBack', 'screenGuideNext', 'screenGuideStart', 'screenGuideStep', 'screenGuideWhatTitle', 'screenGuideReadyTitle', 'settingScreenGuides', 'settingScreenGuidesDescription', 'settingScreenGuidesDone'] as const) {
    assert.ok(translations.en[key] && translations.ar[key], key);
  }
});

test('Settings can show the guides again', () => {
  assert.ok(SETTINGS_DIRECTORY.some(entry => entry.action === 'screenGuides'));
});

test('the guide motion stops when reduced motion is asked for, and mirrors in Arabic', () => {
  const css = fs.readFileSync('src/renderer/app/ui-motion.css', 'utf8');
  const block = css.slice(css.indexOf('KEY-670'));
  assert.match(block, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.screen-guide-backdrop/u);
  assert.match(block, /\[data-screen-guide\]\[dir="rtl"\] \{ --guide-dir: -1; \}/u);
});

test('live test runs hold the guides unless a run asks for them', () => {
  const main = fs.readFileSync('src/main/index.ts', 'utf8');
  assert.match(main, /isLiveHarnessRun\(\) && process\.env\.BAGLIB_LIVE_GUIDES !== '1' \? \['--baglib-hold-screen-guides'\]/u);
});
