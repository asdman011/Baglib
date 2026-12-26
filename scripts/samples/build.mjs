// Builds the small sample datasets committed under samples/, so a fresh clone shows real content (2026-12-03).
// Needs the full local datasets (they are not in Git). Usage: node scripts/samples/build.mjs
//   - Quran: every local QUL resource for Hafs, without Warsh, recitations, the TTF copy of the fonts or the SVG mushaf.
//   - Sunnah: an-Nawawi's Forty from the merged research database (same schema, same file name).
//   - Poetry: the ten Mu'allaqat from Al-Bayan, as a version-1 poetry pack.
//   - Books: two scanned classical Arabic books (from tests/real-files), public domain. The Forty is in the Sunnah only.
// Uses Node's built-in node:sqlite, so no dependency is added.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createGunzip, gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'samples');
const step = name => console.log(`[samples] ${name}`);

// ---- Quran -------------------------------------------------------------------------------------------------------
const QUL = 'QUL Developer Resources';
const qulSource = path.join(root, 'repos', 'Quran', QUL);
const qulTarget = path.join(out, 'quran', QUL);
const skip = relative => /(^|[\\/])Warsh([\\/]|$)/u.test(relative) || relative.startsWith('3-Recitations and segments data')
  || /Hafs[\\/]Font[\\/]ttf\.zip$/u.test(relative) || /ligature-basd-svg\.zip$/u.test(relative);
step('Quran');
fs.rmSync(qulTarget, { recursive: true, force: true });
for (const entry of fs.readdirSync(qulSource, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const relative = path.relative(qulSource, path.join(entry.parentPath, entry.name));
  if (skip(relative)) continue;
  fs.mkdirSync(path.dirname(path.join(qulTarget, relative)), { recursive: true });
  fs.copyFileSync(path.join(qulSource, relative), path.join(qulTarget, relative));
}

// ---- A subset of a SQLite database, with the same schema --------------------------------------------------------
function subset(source, target, copy) {
  fs.rmSync(target, { force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec(`ATTACH DATABASE '${source.replaceAll("'", "''")}' AS src`);
  const objects = db.prepare("SELECT type, name, sql FROM src.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all();
  const shadow = new Set(objects.filter(o => /CREATE VIRTUAL TABLE/iu.test(o.sql)).flatMap(o => ['data', 'idx', 'content', 'docsize', 'config'].map(s => `${o.name}_${s}`)));
  for (const o of objects.filter(o => o.type === 'table' && !shadow.has(o.name))) db.exec(o.sql);
  copy(db);
  for (const o of objects.filter(o => o.type === 'index')) db.exec(o.sql);
  db.exec('DETACH DATABASE src');
  db.exec('VACUUM');
  const check = db.prepare('PRAGMA integrity_check').get();
  db.close();
  if (Object.values(check)[0] !== 'ok') throw new Error(`integrity check failed: ${target}`);
}

// ---- Sunnah: an-Nawawi's Forty ------------------------------------------------------------------------------------
step('Sunnah');
const SUNNAH = 'sunnah_merged_quranlab_v1.sqlite';
const sunnahTarget = path.join(out, 'sunnah', SUNNAH);
let forty = [];
subset(path.join(root, 'tools', 'hadith-alignment', 'data', 'output', SUNNAH), sunnahTarget, db => {
  const ids = db.prepare("SELECT id FROM src.hadiths WHERE book_key = 'Nawawi40' ORDER BY id").all().map(r => r.id);
  if (ids.length < 40) throw new Error('Nawawi40 not found');
  const list = ids.join(',');
  db.exec(`INSERT INTO hadiths SELECT * FROM src.hadiths WHERE id IN (${list})`);
  db.exec(`INSERT INTO hadiths_fts(rowid, book_key, Hadith_number, Chapter_Arabic, Section_Arabic, Arabic_Matn_Norm, Arabic_Isnad_Norm, Arabic_Tafseel_Norm, English_Hadith)
    SELECT rowid, book_key, Hadith_number, Chapter_Arabic, Section_Arabic, Arabic_Matn_Norm, Arabic_Isnad_Norm, Arabic_Tafseel_Norm, English_Hadith FROM src.hadiths_fts WHERE rowid IN (${list})`);
  for (const table of ['hadith_narrators', 'grading_judgments', 'hadith_grading_summary', 'hadith_crosswalk', 'quran_hadith_root_bridge', 'source_book_rows']) {
    db.exec(`INSERT INTO ${table} SELECT * FROM src.${table} WHERE hadith_id IN (${list})`);
  }
  db.exec(`INSERT INTO rijal_narrators SELECT * FROM src.rijal_narrators WHERE rijal_id IN (SELECT rijal_id FROM hadith_narrators)`);
  for (const table of ['merge_metadata', 'grade_terms', 'grader_mappings', 'source_registry']) db.exec(`INSERT INTO ${table} SELECT * FROM src.${table}`);
  db.exec(`INSERT OR REPLACE INTO merge_metadata(key, value) VALUES ('sample', 'Nawawi40 only; built by scripts/samples/build.mjs')`);
  forty = db.prepare(`SELECT Hadith_number AS number, Chapter_Arabic AS chapter, Arabic_Hadith AS text, English_Hadith AS english FROM hadiths ORDER BY CAST(Hadith_number AS INTEGER)`).all();
});

// ---- Poetry: the ten Mu'allaqat ---------------------------------------------------------------------------------
step('Poetry');
// Imru' al-Qais, Tarafa, Zuhayr, Labid, Amr ibn Kulthum, Antara, al-Harith ibn Hilliza, al-A'sha, al-Nabigha, Abid ibn al-Abras.
const MUALLAQAT = [12271, 65193, 40220, 16578, 11714, 4045, 3483, 7507, 62742, 66554];
// The full corpus: the file named in BAGLIB_POETRY_SQLITE, or the shipped pack unpacked for this run only.
const unpacked = path.join(root, '.baglib-data', `samples-poetry-${process.pid}.sqlite`);
process.on('exit', () => fs.rmSync(unpacked, { force: true }));
if (!process.env.BAGLIB_POETRY_SQLITE) await pipeline(fs.createReadStream(path.join(root, '.baglib-data', 'poetry-pack', 'bayan_poetry-v1.sqlite.gz')), createGunzip(), fs.createWriteStream(unpacked));
const poetrySource = process.env.BAGLIB_POETRY_SQLITE || unpacked;
const packDir = path.join(out, 'poetry-pack');
const poetryDb = path.join(packDir, 'bayan_poetry.sqlite');
subset(poetrySource, poetryDb, db => {
  const list = MUALLAQAT.join(',');
  db.exec(`INSERT INTO poets SELECT * FROM src.poets WHERE id IN (SELECT poet_id FROM src.poems WHERE id IN (${list}))`);
  db.exec(`INSERT INTO poems SELECT * FROM src.poems WHERE id IN (${list})`);
  db.exec('UPDATE poets SET poem_count = (SELECT count(*) FROM poems WHERE poems.poet_id = poets.id)');
  db.exec(`INSERT INTO poems_fts(rowid, title_normalized, poet_name_normalized, search_text_normalized) SELECT rowid, title_normalized, poet_name_normalized, search_text_normalized FROM src.poems_fts WHERE rowid IN (${list})`);
  if (db.prepare('SELECT count(*) AS n FROM poems').get().n !== MUALLAQAT.length) throw new Error('a Mu\'allaqa is missing');
});
const raw = fs.readFileSync(poetryDb);
fs.writeFileSync(path.join(packDir, 'bayan_poetry-v1.sqlite.gz'), gzipSync(raw, { level: 9 }));
fs.writeFileSync(path.join(packDir, 'bayan_poetry-v1.pack.json'), `${JSON.stringify({ format: 'baglib-poetry-pack', version: 1, dataset: 'bayan_poetry', file: 'bayan_poetry-v1.sqlite.gz', compression: 'gzip', bytes: raw.length, sha256: createHash('sha256').update(raw).digest('hex'), rows: MUALLAQAT.length, createdAt: new Date().toISOString() }, null, 2)}\n`);
fs.rmSync(poetryDb);

// ---- Books -------------------------------------------------------------------------------------------------------
// The Forty is a Sunnah dataset (above), not a book. The books are two classical scanned Arabic books, with covers
// (covers/*.jpg, named in books.json) from their first page.
step('Books');
const books = path.join(out, 'books');
const manifest = fs.readFileSync(path.join(books, 'books.json'));
fs.rmSync(books, { recursive: true, force: true });
fs.mkdirSync(path.join(books, 'covers'), { recursive: true });
fs.writeFileSync(path.join(books, 'books.json'), manifest);
const pdftoppm = path.join(root, '.baglib-data', 'pdf-engine', 'poppler', 'poppler-26.09.0', 'Library', 'bin', 'pdftoppm.exe');
for (const [file, cover] of [['تفسير الموعذتين لابن تيمية.pdf', 'muawwidhatayn'], ['تهافت الفلاسفة.pdf', 'tahafut']]) {
  fs.copyFileSync(path.join(root, 'tests', 'real-files', 'pdf', 'ar', 'scanned-image-only', file), path.join(books, file));
  execFileSync(pdftoppm, ['-jpeg', '-jpegopt', 'quality=82', '-scale-to', '480', '-f', '1', '-l', '1', '-singlefile', path.join(books, file), path.join(books, 'covers', cover)]);
}

const size = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).reduce((sum, e) => sum + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
console.log(JSON.stringify({ quranMB: +(size(qulTarget) / 1e6).toFixed(1), sunnahKB: Math.round(fs.statSync(sunnahTarget).size / 1024), poetryKB: Math.round(size(packDir) / 1024), booksMB: +(size(books) / 1e6).toFixed(1), hadiths: forty.length }));
