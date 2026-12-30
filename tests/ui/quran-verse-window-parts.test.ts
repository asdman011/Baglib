import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VERSE_GROUPS, verseGroupOf } from '../../src/renderer/components/quran/QuranVerseWindow';
import type { VerseTab } from '../../src/renderer/components/quran/quran-reading-mode';
import { enTranslations as en } from '../../src/renderer/locales/en';
import { arTranslations as ar } from '../../src/renderer/locales/ar';

const all: readonly VerseTab[] = ['tafsir', 'translations', 'meanings', 'grammar', 'topics', 'similar', 'hadith', 'online', 'notes'];

test('QRN-03: five names, and every one of the nine parts stands in exactly one of them', () => {
  assert.equal(VERSE_GROUPS.length, 5);
  assert.deepEqual(VERSE_GROUPS.flatMap(group => [...group.parts.map(([id]) => id), ...(group.more ? [group.more] : [])]).sort(), [...all].sort());
  for (const tab of all) assert.ok(verseGroupOf(tab).more === tab || verseGroupOf(tab).parts.some(([id]) => id === tab), tab);
});

test('QRN-03: the five names stay short enough to fit in both languages', () => {
  const names = (words: unknown) => VERSE_GROUPS.map(group => (words as Record<string, string>)[group.label] ?? '');
  for (const words of [en, ar]) for (const name of names(words)) assert.ok(name.length > 0 && name.length <= 12, name);
});
