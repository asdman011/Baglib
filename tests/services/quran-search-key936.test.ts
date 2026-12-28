/**
 * KEY-936 unit tests: Quran search proclitic expansion (و ف ب ل ك, و/ف + ب ل ك, ل+ال -> لل),
 * exact-words-first ordering, paging without repeats, two-word phrases, and short-word guard.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { QuranReader } from '../../src/main/services/quran/quran-reader';
import { quranSearchTermForms } from '../../src/main/services/quran/qul-catalog';
import { presetResource, readerPresets } from '../../src/main/services/quran/reader-resources';
import type { QuranPack } from '../../src/shared/types/quran';

async function buildQuranFixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'baglib-quran-key936-'));
  const packs: QuranPack[] = [];

  const add = async (resource: string, sql: string) => {
    const preset = readerPresets.find((p) => p.id === resource)!;
    const id = randomUUID();
    await mkdir(path.join(root, 'packs', id), { recursive: true });
    const filename = path.join(root, 'packs', id, '0.sqlite');
    const db = new Database(filename);
    db.exec(sql);
    db.close();
    const digest = createHash('sha256').update(await readFile(filename)).digest('hex');
    const pack: QuranPack = {
      id,
      digest,
      resource: presetResource(resource),
      bytes: 1,
      files: [{ name: preset.filename.replace(/\.zip$/, ''), bytes: 1, type: 'sqlite' }],
      installedAt: '',
      capability: 'stored',
    };
    packs.push(pack);
    return pack;
  };

  const scriptPack = await add(
    'quran-script/312',
    `CREATE TABLE words(id INTEGER,location TEXT,surah INTEGER,ayah INTEGER,word INTEGER,text TEXT);
     INSERT INTO words VALUES
       -- الصبر appears only as بالصبر (2:45, 2:153, 90:17, 103:3)
       (1,'2:45:1',2,45,1,'وَٱسۡتَعِينُواْ'),(2,'2:45:2',2,45,2,'بِٱلصَّبۡرِ'),(3,'2:45:3',2,45,3,'وَٱلصَّلَوٰةِ'),
       (4,'2:153:1',2,153,1,'ٱسۡتَعِينُواْ'),(5,'2:153:2',2,153,2,'بِٱلصَّبۡرِ'),(6,'2:153:3',2,153,3,'وَٱلصَّلَوٰةِ'),
       (7,'90:17:1',90,17,1,'وَتَوَاصَوۡاْ'),(8,'90:17:2',90,17,2,'بِٱلصَّبۡرِ'),(9,'90:17:3',90,17,3,'وَتَوَاصَوۡاْ'),(10,'90:17:4',90,17,4,'بِٱلۡمَرۡحَمَةِ'),
       (11,'103:3:1',103,3,1,'وَتَوَاصَوۡاْ'),(12,'103:3:2',103,3,2,'بِٱلصَّبۡرِ'),
       -- الناس: exact + للناس + والناس + بالناس + وللناس
       (13,'4:1:1',4,1,1,'يَٰٓأَيُّهَا'),(14,'4:1:2',4,1,2,'ٱلنَّاسُ'),
       (15,'2:185:1',2,185,1,'هُدٗى'),(16,'2:185:2',2,185,2,'لِّلنَّاسِ'),
       (17,'114:6:1',114,6,1,'مِنَ'),(18,'114:6:2',114,6,2,'ٱلۡجِنَّةِ'),(19,'114:6:3',114,6,3,'وَٱلنَّاسِ'),
       (20,'17:60:1',17,60,1,'فِتۡنَةٗ'),(21,'17:60:2',17,60,2,'لِّلنَّاسِ'),(22,'17:60:3',17,60,3,'بِٱلنَّاسِ'),
       (23,'22:1:1',22,1,1,'يَٰٓأَيُّهَا'),(24,'22:1:2',22,1,2,'ٱلنَّاسُ'),(25,'22:1:3',22,1,3,'ٱتَّقُواْ'),
       -- الرحمة: exact + بالرحمة + للرحمة
       (26,'6:12:1',6,12,1,'كَتَبَ'),(27,'6:12:2',6,12,2,'عَلَىٰ'),(28,'6:12:3',6,12,3,'نَفۡسِهِ'),(29,'6:12:4',6,12,4,'ٱلرَّحۡمَةَ'),
       (30,'30:36:1',30,36,1,'وَإِذَآ'),(31,'30:36:2',30,36,2,'أَذَقۡنَا'),(32,'30:36:3',30,36,3,'ٱلنَّاسَ'),(33,'30:36:4',30,36,4,'بِٱلرَّحۡمَةِ'),
       -- الله: exact + لله + ولله
       (34,'1:2:1',1,2,1,'ٱلۡحَمۡدُ'),(35,'1:2:2',1,2,2,'لِلَّهِ'),(36,'1:2:3',1,2,3,'رَبِّ'),(37,'1:2:4',1,2,4,'ٱلۡعَٰلَمِينَ'),
       (38,'1:1:1',1,1,1,'بِسۡمِ'),(39,'1:1:2',1,1,2,'ٱللَّهِ'),
       -- Short words that MUST NOT grow: رب vs كرب, صبر vs فصبر
       (40,'6:64:1',6,64,1,'وَمِن'),(41,'6:64:2',6,64,2,'كُلِّ'),(42,'6:64:3',6,64,3,'كَرۡبٖ'),
       (43,'46:35:1',46,35,1,'فَٱصۡبِرۡ'),(44,'46:35:2',46,35,2,'صَبَرَ'),
       (45,'12:18:1',12,18,1,'فَصَبۡرٞ'),(46,'12:18:2',12,18,2,'جَمِيلٞ');`
  );

  const translationPack = await add(
    'translation/193',
    `CREATE TABLE translation(sura INTEGER,ayah INTEGER,ayah_key TEXT,text TEXT);
     INSERT INTO translation VALUES
       (2,45,'2:45','"Seek help through patience and prayer."'),
       (2,153,'2:153','"Seek help through patience."');`
  );

  return { root, scriptPack, translationPack, reader: new QuranReader(root, packs) };
}

describe('KEY-936: Quran search proclitic matching & exact-first paging', () => {
  it('expands terms starting with ال and terms > 3 letters, while keeping short terms exact', () => {
    const sabrDef = quranSearchTermForms('الصبر');
    assert.ok(sabrDef.includes('الصبر'));
    assert.ok(sabrDef.includes('بالصبر'));
    assert.ok(sabrDef.includes('والصبر'));
    assert.ok(sabrDef.includes('فالصبر'));
    assert.ok(sabrDef.includes('كالصبر'));
    assert.ok(sabrDef.includes('للصبر'));
    assert.ok(sabrDef.includes('وبالصبر'));
    assert.ok(sabrDef.includes('فبالصبر'));
    assert.ok(sabrDef.includes('وللصبر'));
    assert.ok(sabrDef.includes('فللصبر'));

    const allahForms = quranSearchTermForms('الله');
    assert.ok(allahForms.includes('لله'));
    assert.ok(allahForms.includes('ولله'));
    assert.ok(allahForms.includes('فلله'));

    // A query that itself starts with و still finds the bare word, as it did before.
    assert.ok(quranSearchTermForms('وتواصوا').includes('تواصوا'));

    // Short terms (<= 3 letters, not starting with ال) stay exact
    assert.deepEqual(quranSearchTermForms('رب'), ['رب']);
    assert.deepEqual(quranSearchTermForms('صبر'), ['صبر']);
    assert.deepEqual(quranSearchTermForms('نور'), ['نور']);

    // Non-Arabic words stay exact
    assert.deepEqual(quranSearchTermForms('patience'), ['patience']);
  });

  it('finds الصبر via بالصبر (2:45, 2:153, 90:17, 103:3)', async () => {
    const { root, scriptPack, reader } = await buildQuranFixture();
    try {
      const hits = await reader.search(scriptPack.id, 'الصبر');
      const refs = hits.map((h) => `${h.surah}:${h.ayah}`).sort();
      assert.deepEqual(refs, ['103:3', '2:153', '2:45', '90:17']);
    } finally {
      reader.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('finds الناس with exact words first, followed by للناس, والناس, بالناس without repeats', async () => {
    const { root, scriptPack, reader } = await buildQuranFixture();
    try {
      const all = await reader.search(scriptPack.id, 'الناس', { limit: 20, offset: 0 });
      const refs = all.map((h) => `${h.surah}:${h.ayah}`);
      // 3 exact hits: 4:1, 22:1, 30:36
      // 3 proclitic hits: 2:185 (للناس), 17:60 (للناس/بالناس), 114:6 (والناس)
      assert.equal(refs.length, 6);
      assert.equal(new Set(refs).size, 6, 'no duplicate ayahs');
      const exactSet = new Set(['4:1', '22:1', '30:36']);
      const extraSet = new Set(['2:185', '17:60', '114:6']);
      assert.ok(refs.slice(0, 3).every((r) => exactSet.has(r)), `first 3 should be exact hits, got ${refs.slice(0, 3)}`);
      assert.ok(refs.slice(3).every((r) => extraSet.has(r)), `last 3 should be proclitic hits, got ${refs.slice(3)}`);

      // Paging with offset & limit across exact/proclitic boundary produces exact same list without repeats
      const page1 = await reader.search(scriptPack.id, 'الناس', { limit: 2, offset: 0 });
      const page2 = await reader.search(scriptPack.id, 'الناس', { limit: 2, offset: 2 });
      const page3 = await reader.search(scriptPack.id, 'الناس', { limit: 2, offset: 4 });
      const page4 = await reader.search(scriptPack.id, 'الناس', { limit: 2, offset: 6 });
      const pagedRefs = [...page1, ...page2, ...page3, ...page4].map((h) => `${h.surah}:${h.ayah}`);
      assert.deepEqual(pagedRefs, refs);
    } finally {
      reader.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('finds الرحمة exact first then بالرحمة, and supports two-word phrases', async () => {
    const { root, scriptPack, reader } = await buildQuranFixture();
    try {
      const rahma = await reader.search(scriptPack.id, 'الرحمة');
      assert.deepEqual(
        rahma.map((h) => `${h.surah}:${h.ayah}`),
        ['6:12', '30:36']
      );

      // Two-word phrase: استعينوا الصبر matches both 2:153 (استعينوا بالصبر) and 2:45 (واستعينوا بالصبر)
      const phrase = await reader.search(scriptPack.id, 'استعينوا الصبر');
      assert.deepEqual(
        phrase.map((h) => `${h.surah}:${h.ayah}`).sort(),
        ['2:153', '2:45']
      );

      // Two-word phrase where one verse has exact words and another has proclitic:
      const exactFirstPhrase = await reader.search(scriptPack.id, 'استعينوا بالصبر');
      assert.equal(`${exactFirstPhrase[0]?.surah}:${exactFirstPhrase[0]?.ayah}`, '2:153');
      assert.equal(exactFirstPhrase.length, 2);
    } finally {
      reader.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not grow short words (رب never matches كرب; صبر never matches فصبر)', async () => {
    const { root, scriptPack, reader } = await buildQuranFixture();
    try {
      const rabb = await reader.search(scriptPack.id, 'رب');
      assert.deepEqual(rabb.map((h) => `${h.surah}:${h.ayah}`), ['1:2']);
      assert.ok(!rabb.some((h) => h.surah === 6 && h.ayah === 64), 'رب must not match كرب in 6:64');

      const sabr = await reader.search(scriptPack.id, 'صبر');
      assert.deepEqual(sabr.map((h) => `${h.surah}:${h.ayah}`), ['46:35']);
      assert.ok(!sabr.some((h) => h.surah === 12 && h.ayah === 18), 'short صبر stays exact');
    } finally {
      reader.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
