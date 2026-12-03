// Builds the small sample datasets committed under samples/, so a fresh clone shows real content (2026-12-03).
// Needs the full local datasets (they are not in Git). Usage: node scripts/samples/build.mjs
//   - Quran: every local QUL resource for Hafs, without Warsh, recitations, the TTF copy of the fonts or the SVG mushaf.
//   - Sunnah: an-Nawawi's Forty from the merged research database (same schema, same file name).
//   - Poetry: the ten Mu'allaqat from Al-Bayan, as a version-1 poetry pack.
//   - Books: two scanned classical Arabic books (from tests/real-files), the Forty as an Arabic PDF with a text layer,
//     and the Forty as an English EPUB with the Arabic beside each hadith. All public domain.
// Uses Node's built-in node:sqlite, so no dependency is added.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { zipSync, strToU8 } from 'fflate';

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
const poetrySource = process.env.BAGLIB_POETRY_SQLITE || path.join(root, '.baglib-data', 'key297-profile', 'partitions', 'bayan_poetry.sqlite');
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
step('Books');
const books = path.join(out, 'books');
fs.mkdirSync(books, { recursive: true });
for (const file of ['تفسير الموعذتين لابن تيمية.pdf', 'تهافت الفلاسفة.pdf']) fs.copyFileSync(path.join(root, 'tests', 'real-files', 'pdf', 'ar', 'scanned-image-only', file), path.join(books, file));
const escape = text => String(text ?? '').replace(/[&<>]/gu, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const font = path.join(root, 'src', 'renderer', 'public', 'assets', 'poetry-fonts', 'amiri.ttf').replaceAll('\\', '/');
const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>الأربعون النووية</title><style>
@font-face { font-family: Amiri; src: url("file:///${font}"); }
@page { size: A5; margin: 18mm 16mm; @bottom-center { content: counter(page); font-family: Amiri; } }
body { font-family: Amiri, serif; font-size: 13pt; line-height: 2; text-align: justify; }
h1 { text-align: center; font-size: 24pt; margin-top: 40mm; } .by { text-align: center; } h2 { font-size: 15pt; break-after: avoid; margin-top: 8mm; }
section { break-inside: auto; } .title { break-after: page; }
</style></head><body><div class="title"><h1>الأربعون النووية</h1><p class="by">للإمام يحيى بن شرف النووي (ت ٦٧٦ هـ)</p></div>
${forty.map(h => `<section><h2>الحديث ${escape(h.number)}${h.chapter && !h.chapter.includes('الأربعون') ? ` — ${escape(h.chapter)}` : ''}</h2><p>${escape(h.text).replace(/\n/gu, '<br>')}</p></section>`).join('\n')}
</body></html>`;
const htmlFile = path.join(books, '.forty.html');
fs.writeFileSync(htmlFile, html);
execFileSync(path.join(root, '.baglib-data', 'pdf-engine', 'weasyprint', 'weasyprint.exe'), [htmlFile, path.join(books, 'الأربعون النووية.pdf')], { stdio: 'inherit' });
fs.rmSync(htmlFile);

// Covers (covers/*.jpg, named in books.json): the first page of each PDF, and a drawn cover for the English EPUB,
// which the EPUB also carries as its cover image.
const engine = path.join(root, '.baglib-data', 'pdf-engine');
const pdftoppm = path.join(engine, 'poppler', 'poppler-26.09.0', 'Library', 'bin', 'pdftoppm.exe');
const covers = path.join(books, 'covers');
fs.mkdirSync(covers, { recursive: true });
const firstPage = (pdf, name) => execFileSync(pdftoppm, ['-jpeg', '-jpegopt', 'quality=82', '-scale-to', '480', '-f', '1', '-l', '1', '-singlefile', pdf, path.join(covers, name)]);
firstPage(path.join(books, 'الأربعون النووية.pdf'), 'forty-ar');
firstPage(path.join(books, 'تفسير الموعذتين لابن تيمية.pdf'), 'muawwidhatayn');
firstPage(path.join(books, 'تهافت الفلاسفة.pdf'), 'tahafut');
const coverHtml = path.join(books, '.cover.html'), coverPdf = path.join(books, '.cover.pdf');
fs.writeFileSync(coverHtml, `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
@font-face { font-family: Amiri; src: url("file:///${font}"); }
@page { size: 120mm 180mm; margin: 0; }
body { margin: 0; width: 120mm; height: 180mm; background: #123b33; color: #f3ead2; font-family: Amiri, serif; text-align: center; }
.frame { position: absolute; inset: 8mm; border: 1.2mm double #c9a85a; }
.ar { margin-top: 30mm; font-size: 30pt; direction: rtl; } h1 { font-size: 23pt; font-weight: normal; margin: 8mm 10mm 0; line-height: 1.25; }
.by { margin-top: 12mm; font-size: 12pt; color: #d9c79a; } .note { position: absolute; bottom: 20mm; width: 100%; font-size: 10pt; color: #b9c9bf; }
</style></head><body><div class="frame"></div><div class="ar">الأربعون النووية</div><h1>An-Nawawi&#8217;s<br/>Forty Hadith</h1><div class="by">Imam Yahya ibn Sharaf an-Nawawi</div><div class="note">Arabic text with an English translation</div></body></html>`);
execFileSync(path.join(engine, 'weasyprint', 'weasyprint.exe'), [coverHtml, coverPdf], { stdio: 'inherit' });
firstPage(coverPdf, 'forty-en');
fs.rmSync(coverHtml); fs.rmSync(coverPdf);

// The Forty in English with the Arabic, as an EPUB 3 (one chapter per hadith).
const xhtml = (title, body, lang = 'en') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}"><head><title>${escape(title)}</title><link rel="stylesheet" href="style.css"/></head><body>${body}</body></html>`;
const chapters = forty.map(h => ({ id: `h${h.number}`, title: `Hadith ${h.number}`, body: `<h2>Hadith ${escape(h.number)}</h2><p class="ar" lang="ar" dir="rtl">${escape(h.text).replace(/\n/gu, '<br/>')}</p>${String(h.english ?? '').split(/\n+/u).filter(Boolean).map(p => `<p>${escape(p)}</p>`).join('')}` }));
const files = {
  mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
  'OEBPS/style.css': strToU8('body { font-family: serif; line-height: 1.6; } h1, h2 { text-align: center; } .ar { font-size: 1.25em; line-height: 2; text-align: right; } .by { text-align: center; font-style: italic; }'),
  'OEBPS/title.xhtml': strToU8(xhtml("An-Nawawi's Forty Hadith", '<h1>An-Nawawi&#8217;s Forty Hadith</h1><p class="by">Imam Yahya ibn Sharaf an-Nawawi (d. 676 AH)</p><p class="by">Arabic text with an English translation</p>')),
  'OEBPS/nav.xhtml': strToU8(xhtml('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${chapters.map(c => `<li><a href="${c.id}.xhtml">${c.title}</a></li>`).join('')}</ol></nav>`)),
  'OEBPS/content.opf': strToU8(`<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:baglib:sample:nawawi-forty-en</dc:identifier><dc:title>An-Nawawi's Forty Hadith</dc:title><dc:creator>Yahya ibn Sharaf an-Nawawi</dc:creator><dc:language>en</dc:language><meta name="cover" content="cover"/><meta property="dcterms:modified">2026-12-03T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/><item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>${chapters.map(c => `<item id="${c.id}" href="${c.id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine><itemref idref="title"/><itemref idref="nav"/>${chapters.map(c => `<itemref idref="${c.id}"/>`).join('')}</spine></package>`),
};
for (const c of chapters) files[`OEBPS/${c.id}.xhtml`] = strToU8(xhtml(c.title, c.body));
files['OEBPS/cover.jpg'] = [fs.readFileSync(path.join(covers, 'forty-en.jpg')), { level: 0 }];
fs.writeFileSync(path.join(books, "An-Nawawi's Forty Hadith (Arabic and English).epub"), zipSync(files, { level: 9 }));

const size = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).reduce((sum, e) => sum + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
console.log(JSON.stringify({ quranMB: +(size(qulTarget) / 1e6).toFixed(1), sunnahKB: Math.round(fs.statSync(sunnahTarget).size / 1024), poetryKB: Math.round(size(packDir) / 1024), booksMB: +(size(books) / 1e6).toFixed(1), hadiths: forty.length }));
