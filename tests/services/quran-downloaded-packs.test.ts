import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { QuranReader } from '../../src/main/services/quran/quran-reader';
import { presetResource, readerPreset } from '../../src/main/services/quran/reader-resources';
import type { QuranPack, QuranResource } from '../../src/shared/types/quran';

// Bug (2026-11-24): a tafsir downloaded from the QUL catalogue (Tafsir al-Tabari, tafsir/37) installed fine but never
// appeared in the reader's tafsir list, because only curated presets were readable.

const downloaded = (id: string, category: 'tafsir' | 'translation', title: string): QuranResource => ({
  id, category, title, sourcePath: `/resources/${id}`, tags: [], formats: ['Download sqlite'], related: [], restricted: false,
  fetchedAt: '', profile: { key: `qul:${id}:unverified`, qiraah: null, riwayah: null, tariq: null, numbering: null, segmentation: null, script: null, verified: false },
});
const pack = (id: string, resource: QuranResource): QuranPack => ({ id, resource, digest: 'b'.repeat(64), bytes: 1, files: [{ name: 'x.db', bytes: 1, type: 'sqlite' }], installedAt: '', capability: 'stored' });

test('readerPreset accepts downloaded QUL tafsir and translation packs only with the matching table', () => {
  const tabari = pack(randomUUID(), downloaded('tafsir/37', 'tafsir', 'Tafsir al-Tabari'));
  assert.equal(readerPreset(tabari, ['tafsir'])?.kind, 'tafsir');
  assert.equal(readerPreset(tabari, ['tafsir'])?.profile, 'hafs');
  assert.equal(readerPreset(tabari, ['translation']), undefined);
  const wordByWord = pack(randomUUID(), downloaded('translation/999', 'translation', 'Word by word'));
  assert.equal(readerPreset(wordByWord, ['word_translation']), undefined);
  assert.equal(readerPreset({ ...tabari, files: [{ name: 'a.json', bytes: 1, type: 'json' }] }, ['tafsir']), undefined);
  // Curated presets keep their own definition (Ibn Kathir has a filename; downloaded packs have none).
  assert.ok(readerPreset(pack(randomUUID(), presetResource('tafsir/22')))?.filename);
});

test('a downloaded tafsir and translation appear in the reader catalogue and can be read', { timeout: 10000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'baglib-downloaded-pack-'));
  const script = randomUUID(); const tafsir = randomUUID(); const translation = randomUUID(); const words = randomUUID();
  let reader: QuranReader | undefined;
  try {
    const make = async (id: string, sql: string, tables: string[]) => {
      await mkdir(path.join(root, 'packs', id), { recursive: true });
      await writeFile(path.join(root, 'packs', id, 'manifest.json'), JSON.stringify({ sqlite: [{ name: '0.sqlite', tables }] }));
      const db = new Database(path.join(root, 'packs', id, '0.sqlite'));
      try { db.exec(sql); } finally { db.close(); }
    };
    await make(tafsir, "CREATE TABLE tafsir (ayah_key TEXT, group_ayah_key TEXT, from_ayah TEXT, to_ayah TEXT, ayah_keys TEXT, text TEXT); INSERT INTO tafsir VALUES ('1:1','1:1','1:1','1:1','1:1','<div class=ar lang=ar><p>القول في تأويل البسملة</p></div>');", ['tafsir']);
    await make(translation, "CREATE TABLE translation (sura INTEGER, ayah INTEGER, ayah_key TEXT, text TEXT); INSERT INTO translation VALUES (1,1,'1:1','In the Name of God');", ['translation']);
    await make(words, 'CREATE TABLE word_translation (surah_number INTEGER, ayah_number INTEGER, text TEXT);', ['word_translation']);
    await mkdir(path.join(root, 'packs', script), { recursive: true });
    reader = new QuranReader(root, [
      pack(script, presetResource('quran-script/312')),
      pack(tafsir, downloaded('tafsir/37', 'tafsir', 'Tafsir al-Tabari')),
      pack(translation, downloaded('translation/278', 'translation', 'A. J. Arberry')),
      pack(words, downloaded('translation/999', 'translation', 'Word by word')),
    ]);
    const sources = reader.catalog().sources;
    assert.deepEqual(sources.filter(source => source.kind === 'tafsir').map(source => source.title), ['Tafsir al-Tabari']);
    assert.deepEqual(sources.filter(source => source.kind === 'translation').map(source => source.title), ['A. J. Arberry']);
    const commentary = await reader.commentary({ script, pack: tafsir, surah: 1, ayah: 1 });
    assert.match(JSON.stringify(commentary.nodes), /القول في تأويل البسملة/u);
  } finally {
    reader?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('inlineTranslation reads QUL inline-footnote JSON and plain "simple" translations', async () => {
  const { inlineTranslation } = await import('../../src/main/services/quran/quran-reader');
  assert.deepEqual(inlineTranslation(JSON.stringify('Praise[[note one]] be')), { text: 'Praise be', notes: ['note one'], anchors: [{ offset: 6, note: 1 }] });
  assert.equal(inlineTranslation('In the Name of God', 'plain').text, 'In the Name of God');
  // Arberry 37:25 starts with a quotation mark; in a plain pack it must keep it.
  assert.equal(inlineTranslation('"Why help you not one another?"', 'plain').text, '"Why help you not one another?"');
  assert.throws(() => inlineTranslation('plain text'));
});

test('translationEncoding decides the format per pack, not per verse', async () => {
  const { translationEncoding } = await import('../../src/main/services/quran/quran-reader');
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE translation (sura INTEGER, ayah INTEGER, text TEXT)');
    db.prepare('INSERT INTO translation VALUES (?,?,?)').run(37, 25, JSON.stringify('Why help[[n]] you not'));
    assert.equal(translationEncoding(db), 'json');
    db.prepare('INSERT INTO translation VALUES (?,?,?)').run(1, 1, 'In the Name of God');
    assert.equal(translationEncoding(db), 'plain');
  } finally { db.close(); }
});
