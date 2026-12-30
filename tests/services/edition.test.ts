import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FULL_EDITION, parseEdition } from '../../src/shared/edition';
import { FEATURES } from '../../src/shared/features';
import { MUALLAQAT } from '../../src/shared/muallaqat';
import { edition, setEditionForTests } from '../../src/main/services/edition';
import { AddonStateService } from '../../src/main/services/addons';
import { readPreferredEngine } from '../../src/main/services/ocr/ocr-preference';
import { collectionKeys } from '../../src/renderer/utils/sunnah-collections';

const text = fs.readFileSync('assets/installer/edition.json', 'utf8');
afterEach(() => setEditionForTests(null));

// KEY-981
test('a development run has no edition and keeps everything', () => {
  assert.deepEqual(edition(), FULL_EDITION);
  assert.equal(new AddonStateService({ get: () => null, set: () => true } as never).isEnabled('transcription'), true);
  assert.deepEqual(parseEdition('nonsense'), FULL_EDITION);
});

test('the version names only books and parts the app knows, and none twice', () => {
  const raw = JSON.parse(text) as { sunnah: { books: string[]; soon: string[] }; poetry: { eras: string[]; soon: string[] } };
  for (const id of [...raw.sunnah.books, ...raw.sunnah.soon]) assert.ok(Object.hasOwn(collectionKeys, id), id);
  assert.deepEqual(raw.sunnah.books, ['Bukhari', 'Muslim']);
  for (const [here, soon] of [[raw.sunnah.books, raw.sunnah.soon], [raw.poetry.eras, raw.poetry.soon]]) assert.deepEqual(here.filter(item => soon.includes(item)), []);
  for (const id of parseEdition(text).featuresSoon) assert.ok(FEATURES.some(feature => feature.id === id));
  assert.equal(MUALLAQAT.length, 10);
});

test('speech to text is off and cannot be turned on, and the own choice is kept', () => {
  const values = new Map<string, unknown>();
  const settings = { get: (key: string) => values.get(key) ?? null, set: (key: string, value: unknown) => { values.set(key, value); return true; } };
  new AddonStateService(settings as never).setEnabled('feed', false);
  setEditionForTests(parseEdition(text));
  const addons = new AddonStateService(settings as never);
  assert.equal(addons.isEnabled('transcription'), false);
  addons.setEnabled('transcription', true);
  assert.equal(addons.isEnabled('transcription'), false);
  addons.setEnabled('feed', true);
  setEditionForTests(FULL_EDITION);
  assert.equal(addons.isEnabled('transcription'), true);
  assert.equal(addons.isEnabled('feed'), true);
});

test('an engine that is left out is never the chosen one', () => {
  setEditionForTests(parseEdition(text));
  assert.equal(readPreferredEngine({ get: () => 'paddleocr_vl' } as never), 'waraqa');
  assert.equal(readPreferredEngine({ get: () => 'ocrmypdf' } as never), 'ocrmypdf');
});
