import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { QuranReader } from '../../src/main/services/quran/quran-reader';
import { namesOtherReading, presetResource, readerPreset } from '../../src/main/services/quran/reader-resources';
import { HAFS_SURAH_AYAH_COUNTS } from '../../src/shared/quran-wird';
import type { QuranPack, QuranResource } from '../../src/shared/types/quran';

// Bug (2026-11-24): a tafsir downloaded from the QUL catalogue (Tafsir al-Tabari, tafsir/37) installed fine but never
// appeared in the reader's tafsir list, because only curated presets were readable.

const downloaded = (id: string, category: QuranResource['category'], title: string): QuranResource => ({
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
  assert.equal(readerPreset(wordByWord, ['word_translation'])?.kind, 'word-translation');
  assert.equal(readerPreset(wordByWord, ['something_else']), undefined);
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
    await make(words, 'CREATE TABLE word_translation (surah_number INTEGER, ayah_number INTEGER, word_number TEXT, text TEXT);', ['word_translation']);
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

test('KEY-488: other downloaded kinds are readable when they follow the QUL format', { timeout: 20000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'baglib-downloaded-kinds-'));
  let reader: QuranReader | undefined;
  try {
    const packs: QuranPack[] = [];
    const make = async (resource: QuranResource, tables: string[], build: (db: Database.Database) => void) => {
      const id = randomUUID();
      await mkdir(path.join(root, 'packs', id), { recursive: true });
      await writeFile(path.join(root, 'packs', id, 'manifest.json'), JSON.stringify({ sqlite: [{ name: '0.sqlite', tables }] }));
      const db = new Database(path.join(root, 'packs', id, '0.sqlite'));
      try { build(db); } finally { db.close(); }
      packs.push({ ...pack(id, resource), digest: createHash('sha256').update(id).digest('hex') });
      return id;
    };
    const recitation = (title: string, number: number, address: (surah: number, ayah: number) => string, rows = 6236) => make(downloaded(`recitation/${number}`, 'recitation', title), ['verses'], db => {
      db.exec('CREATE TABLE verses (surah_number INTEGER, ayah_number INTEGER, audio_url TEXT, duration INTEGER, segments TEXT)');
      // As in the real file, ayah_number keeps counting after Al-Fatihah.
      const insert = db.prepare('INSERT INTO verses VALUES (?,?,?,NULL,?)');
      let count = 0;
      db.transaction(() => HAFS_SURAH_AYAH_COUNTS.forEach((ayat, index) => { for (let ayah = 1; ayah <= ayat; ayah++) if (count++ < rows) insert.run(index + 1, index ? count : ayah, address(index + 1, ayah), '[[0,1,0,720]]'); }))();
    });
    const file = (surah: number, ayah: number) => `${String(surah).padStart(3, '0')}${String(ayah).padStart(3, '0')}.mp3`;
    // The downloaded packs come first here; curated ones must still be chosen by default.
    const italian = await make(downloaded('surah-info/6', 'surah-info', 'Surah Info - Italian'), ['surah_infos'], db => db.exec("CREATE TABLE surah_infos (surah_number INTEGER, surah_name TEXT, text TEXT, short_text TEXT); INSERT INTO surah_infos VALUES (1,'Al-Fatihah','<p>Secondo</p>',NULL)"));
    const english = await make(presetResource('surah-info/3'), ['surah_infos'], db => db.exec("CREATE TABLE surah_infos (surah_number INTEGER, surah_name TEXT, text TEXT, short_text TEXT); INSERT INTO surah_infos VALUES (1,'Al-Fatihah','<p>Name</p>','Short')"));
    const syllables = await make(downloaded('transliteration/477', 'transliteration', 'Syllables'), ['transliterations'], db => db.exec("CREATE TABLE transliterations (sura INTEGER, ayah INTEGER, ayah_key TEXT, text TEXT); INSERT INTO transliterations VALUES (1,1,'1:1','bis-mil')"));
    const dosari = await recitation('Yasser Al-Dosari', 103, (surah, ayah) => `https://audio-cdn.tarteel.ai/quran/yasserAlDosari/${file(surah, ayah)}`);
    await recitation('Abdur-Rashid Sufi [Soosi]', 328, (surah, ayah) => `https://audio-cdn.tarteel.ai/quran/sufi/${file(surah, ayah)}`);
    await recitation('Mahmoud Khalil Al-Husary', 111, (surah, ayah) => `https://audio-cdn.tarteel.ai/quran/husaryWarsh/${file(surah, ayah)}`);
    await recitation('Elsewhere', 901, (surah, ayah) => `https://example.org/${file(surah, ayah)}`);
    await recitation('Incomplete', 902, (surah, ayah) => `https://audio-cdn.tarteel.ai/quran/x/${file(surah, ayah)}`, 6235);
    await recitation('Wrong ayah', 903, surah => `https://audio-cdn.tarteel.ai/quran/x/${file(surah, 1)}`);
    await make(downloaded('quran-script/53', 'quran-script', 'Uthmani simple'), ['words'], db => db.exec('CREATE TABLE words (id INTEGER, location TEXT, surah INTEGER, ayah INTEGER, word INTEGER, text TEXT)'));
    reader = new QuranReader(root, packs);
    const ids = (kind: string) => reader!.catalog().sources.filter(source => source.kind === kind).map(source => source.id);
    assert.deepEqual(ids('recitation'), [dosari]);
    assert.deepEqual(ids('surah-info'), [english, italian]);
    assert.deepEqual(ids('ayah-transliteration'), [syllables]);
    // Another script is stored only: it must never stand in for the canonical text.
    assert.deepEqual(ids('script'), []);
    assert.equal((await reader.surahIntro(undefined, 1))?.shortText, 'Short');
    assert.equal((await reader.surahIntro(italian, 1))?.text, '<p>Secondo</p>');
    assert.equal(await reader.surahIntro(italian, 2), null);
    const audio = await reader.recitationAudio(dosari, 2, 255);
    assert.equal(audio.audioUrl, 'https://audio-cdn.tarteel.ai/quran/yasserAlDosari/002255.mp3');
    assert.deepEqual(audio.segments, [[0, 1, 0, 720]]);
  } finally {
    reader?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('KEY-488: titles that name another reading are recognised, and ordinary reciters are not', () => {
  for (const title of ['Abdur-Rashid Sufi [Soosi, 2020]', 'Abdur-Rashid Sufi [Abi al-Haarith an al-Kasaa\'ee]', 'Noreen Siddiq [ad-Doori an Abi Amr]', 'Abdur-Rashid Sufi [Shu\'bah an Asim]', 'Ali al-Huthaify [Qaloon]', 'Al-Husary Warsh']) assert.equal(namesOtherReading(title), true, title);
  for (const title of ['Yasser Al-Dosari', 'Yasser ad-Dussary', 'Abdur-Rahman as-Sudais', 'Ali Hajjaj Alsouasi', 'Mishari Rashid al-`Afasy', 'Adel Kalbani', 'Mohammad Al-Tablawi', 'Hani ar-Rifai', 'Khalid al-Qahtani', 'Sa`ud ash-Shuraym', 'Shakir Qasami with Aslam Athar [Pickthall Translation]']) assert.equal(namesOtherReading(title), false, title);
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
