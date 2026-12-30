import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { translations } from '../../src/renderer/translations';

// Keys composed at runtime from a value, such as `status${state}`.
// KEY-343 replaces the transcript placeholder. Keep existing shared keys available while retiring their UI.
const retiredKeys = new Set(['lectureTranscriptPending']);
const dynamicPrefixes = ['sunnahSearchCountIn', 'sunnahFoundIn', 'bayanVerses', 'addedAlreadyMany_', 'status', 'stepPages_', 'stepMinutes_', 'stepCards_', 'stepParts_', 'stepLessons_', 'stirlingOptSize', 'stirlingOptPerSheet', 'driveBackupError_', 'advancedSqlError_', 'driveBackupReach_', 'driveBackupConnect_', 'quranPlaceColor_', 'feedCleanupAsk_', 'guideSteps_', 'addBooks_', 'addItems_', 'addVideos_', 'addPages_', 'addPlace_', 'addSite_', 'reviewTimes_', 'reviewAnswers_', 'reviewCards_', 'reviewSeconds_', 'reviewMinutes_', 'prayerBefore_', 'lectureAskMinutes_', 'lectureAskHours_', 'reviewOptUsed_', 'reviewOptOthers_', 'deckHolds_'];

const sources = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
  const full = path.join(directory, entry.name);
  if (entry.isDirectory()) return ['.next', 'out', 'node_modules'].includes(entry.name) ? [] : sources(full);
  if (entry.name === 'translations.ts' || /[\\/]locales[\\/](?:ar|en)\.ts$/u.test(full)) return [];
  return /\.tsx?$/.test(entry.name) ? [full] : [];
});

test('Arabic and English define the same keys', () => {
  assert.deepEqual(Object.keys(translations.ar).sort(), Object.keys(translations.en).sort());
});

// Tests count as references: some suites pin keys no screen shows yet. See docs/features/Dataset UI coverage audit.md.
test('every translation key is referenced', () => {
  const code = [...sources(path.resolve('src')), ...sources(path.resolve('research-editor/app/src')), ...sources(path.resolve('tests'))].map(file => fs.readFileSync(file, 'utf8')).join('\n');
  const quoted = new Set([...code.matchAll(/['"`]([A-Za-z_][A-Za-z0-9_]*)(?=['"`])/g)].map(match => match[1]));
  const accessed = new Set([...code.matchAll(/\.([A-Za-z_][A-Za-z0-9_]*)/g)].map(match => match[1]));
  const unused = Object.keys(translations.en).filter(key => !quoted.has(key) && !accessed.has(key) && !dynamicPrefixes.some(prefix => key.startsWith(prefix)) && !retiredKeys.has(key));
  assert.deepEqual(unused, []);
});
