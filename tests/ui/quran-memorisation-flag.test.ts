import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_FLAGS, featureEnabled, setFeatureOverridesForTests } from '../../src/shared/feature-flags';
import { contextActions } from '../../src/renderer/components/actions/context-actions';
import { shownPlans } from '../../src/renderer/libs/memorise-plans';
import { newPlan } from '../../src/shared/memorise-plan';
import { translations } from '../../src/renderer/translations';

// KEY-775: Quran memorisation and review is an experiment, hidden for version one.
afterEach(() => setFeatureOverridesForTests({}));
const t = (key: keyof typeof translations.en) => translations.en[key];
const plans = [
  newPlan('q', { kind: 'quran', surah: 2 }, 'Al-Baqarah', 1, 10, 5, '2026-12-01'),
  newPlan('p', { kind: 'poem', id: 7 }, 'A poem', 1, 10, 5, '2026-12-01'),
  newPlan('h', { kind: 'hadith', target: 'sunnah:bukhari:1' }, 'A hadith', 1, 1, 1, '2026-12-01'),
];

test('Quran memorisation is off by default', () => {
  assert.equal(FEATURE_FLAGS.quranMemorisation, false);
  assert.equal(featureEnabled('quranMemorisation'), false);
});

test('off: hide-words leaves the ayah menu, other ayah actions and Make a card stay', () => {
  const ids = contextActions('quran', { srs: () => {} }, t).map(item => item.id);
  assert.ok(!ids.includes('memorise'));
  for (const id of ['srs', 'note', 'copy', 'tafsir']) assert.ok(ids.includes(id), id);
  // General memorisation of a hadith is untouched.
  assert.ok(contextActions('hadith', {}, t).some(item => item.id === 'memorise'));
});

test('off: Quran plans are hidden from view but poem and hadith plans show', () => {
  assert.deepEqual(shownPlans(plans).map(plan => plan.id), ['p', 'h']);
});

test('on: everything comes back', () => {
  setFeatureOverridesForTests({ quranMemorisation: true });
  assert.ok(contextActions('quran', {}, t).some(item => item.id === 'memorise'));
  assert.deepEqual(shownPlans(plans).map(plan => plan.id), ['q', 'p', 'h']);
});

test('the plans-empty message without the ayah exists in both languages', () => {
  for (const lang of ['ar', 'en'] as const) assert.ok(translations[lang].memorisePlanEmptyNoQuran);
});
