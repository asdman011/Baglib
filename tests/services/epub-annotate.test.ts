import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { annotateEpub, parseRangeCfi, snapToWords, type EpubExportMark } from '../../src/main/services/epub-annotate';

const CONTAINER = `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

function opf(version: string, layout = '') {
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="${version}" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier><dc:title>T</dc:title><dc:language>ar</dc:language>${layout}</metadata>
<manifest><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`;
}

const CH1 = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en"><head><title>One</title></head>
<body><h1>Chapter one</h1><p>The cost of goods sold is a key figure.</p><p>Second paragraph about margins.</p></body></html>`;

const CH2 = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ar" dir="rtl"><head><title>اثنان</title></head>
<body><p>الحَمْدُ لِلَّهِ رَبِّ العَالَمِينَ</p><p>بسم الله الرحمن الرحيم</p></body></html>`;

function epub(extra: Record<string, string> = {}, version = '3.0', layout = ''): Uint8Array {
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(CONTAINER),
    'OEBPS/content.opf': strToU8(opf(version, layout)),
    'OEBPS/text/ch1.xhtml': strToU8(CH1),
    'OEBPS/text/ch2.xhtml': strToU8(CH2),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  });
}

/** True when `xml` has a `<tag>` with all `attrs` (in any order) and, if given, exactly `text` inside. */
function hasTag(xml: string, tag: string, attrs: string[], text?: string): boolean {
  const re = new RegExp(`<${tag}\\s([^>]*?)/?>${text === undefined ? '' : '([^<]*)<'}`, 'gu');
  for (const match of xml.matchAll(re)) {
    if (attrs.every(attr => match[1].includes(attr)) && (text === undefined || match[2] === text)) return true;
  }
  return false;
}

const mark = (id: string, location: unknown, text: string, note = '', color: string | null = 'amber'): EpubExportMark => ({
  id, location: typeof location === 'string' ? location : JSON.stringify(location), text, note, color, createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z',
});

test('KEY-605: CFI parser reads both stored range shapes', () => {
  const three = parseRangeCfi('epubcfi(/6/4[chap01]!/4/2,/1:5,/1:25)');
  assert.deepEqual(three, { spineIndex: 1, start: [{ index: 4 }, { index: 2 }, { index: 1, offset: 5 }], end: [{ index: 4 }, { index: 2 }, { index: 1, offset: 25 }] });
  const two = parseRangeCfi('epubcfi(/6/2!/4/4/1:4,/4/4/1:23)');
  assert.equal(two?.spineIndex, 0);
  assert.deepEqual(two?.end, [{ index: 4 }, { index: 4 }, { index: 1, offset: 23 }]);
  assert.equal(parseRangeCfi('not a cfi'), null);
});

test('KEY-605: Arabic words and their vowel marks are never cut by a highlight', () => {
  const flat = 'الحَمْدُ لِلَّهِ';
  // Starts inside "الحمد" and ends between a letter and its marks: moves out to whole words.
  const [s, e] = snapToWords(flat, 2, 12);
  assert.equal(flat.slice(s, e), 'الحَمْدُ لِلَّهِ');
  assert.deepEqual(snapToWords('cost of goods', 5, 7), [5, 7]);
});

test('KEY-605: EPUB copy colours highlights, links notes to an added chapter, and keeps a hidden full copy', () => {
  const input = epub();
  const marks = [
    // English, three-part CFI into the first paragraph: "cost of goods"
    mark('m1', { cfi: 'epubcfi(/6/2!/4/4,/1:4,/1:17)', text: 'cost of goods' }, 'cost of goods', 'Check the formula', 'sky'),
    // Overlaps m1: "goods sold"
    mark('m2', { cfi: 'epubcfi(/6/2!/4/4,/1:12,/1:22)', text: 'goods sold' }, 'goods sold', '', 'rose'),
    // Arabic, two-part CFI starting mid-word ("مْدُ" of "الحَمْدُ"): snapped to the whole word
    mark('m3', { cfi: 'epubcfi(/6/4!/4/2/1:4,/4/2/1:8)', text: 'مْدُ' }, 'مْدُ', 'ملاحظة عربية'),
    // A stale position: found again by its words in the right chapter
    mark('m4', { cfi: 'epubcfi(/6/4!/4/4/1:0,/4/4/1:3)', sectionIndex: 1, text: 'الرحمن الرحيم' }, 'الرحمن الرحيم'),
    // Words no longer in the book: listed in the notes chapter only
    mark('m5', { cfi: 'epubcfi(/6/2!/4/6/1:0,/4/6/1:5)', text: 'vanished words' }, 'vanished words', 'still kept'),
  ];
  const result = annotateEpub(input, marks, 'ar');
  assert.ok(result.output);
  assert.equal(result.placed, 4);
  assert.equal(result.notesOnly, 1);

  const out = unzipSync(result.output!);
  // mimetype stays the first, uncompressed entry
  const raw = Buffer.from(result.output!);
  assert.equal(raw.readUInt32LE(0), 0x04034b50);
  assert.equal(raw.readUInt16LE(8), 0, 'mimetype is stored');
  assert.equal(raw.subarray(30, 38).toString(), 'mimetype');

  const ch1 = strFromU8(out['OEBPS/text/ch1.xhtml']);
  assert.ok(hasTag(ch1, 'span', ['data-baglib-id="m1"', 'class="baglib-hl baglib-c-sky"'], 'cost of '));
  assert.ok(hasTag(ch1, 'span', ['data-baglib-id="m1 m2"', 'class="baglib-hl baglib-c-rose"'], 'goods'), 'the overlap is one flat span naming both marks');
  assert.ok(hasTag(ch1, 'a', ['epub:type="noteref"', 'class="baglib-noteref"', 'id="baglib-ref-1"', 'href="../baglib-notes.xhtml#baglib-note-1"'], '[1]'));
  assert.ok(ch1.indexOf('>goods</span>') < ch1.indexOf('>[1]</a>') && ch1.indexOf('>[1]</a>') < ch1.indexOf('> sold</span>'), 'the note link follows its mark');
  assert.match(ch1, /href="..\/baglib-annotations.css"/u);
  assert.ok(!ch1.includes('vanished'), 'nothing invented in the text');

  const ch2 = strFromU8(out['OEBPS/text/ch2.xhtml']);
  assert.ok(hasTag(ch2, 'span', ['data-baglib-id="m3"', 'class="baglib-hl baglib-c-amber"'], 'الحَمْدُ'), 'Arabic word kept whole with its marks');
  assert.ok(hasTag(ch2, 'span', ['data-baglib-id="m4"'], 'الرحمن الرحيم'));

  const notes = strFromU8(out['OEBPS/baglib-notes.xhtml']);
  assert.match(notes, /dir="rtl"/u);
  assert.match(notes, /<aside epub:type="footnote" id="baglib-note-1"/u);
  assert.match(notes, /Check the formula/u);
  assert.match(notes, /لم يُعثر على موضعها في النص/u);
  assert.match(notes, /still kept/u);

  const pkg = strFromU8(out['OEBPS/content.opf']);
  assert.ok(hasTag(pkg, 'item', ['id="baglib-notes"', 'href="baglib-notes.xhtml"', 'media-type="application/xhtml+xml"']));
  assert.ok(hasTag(pkg, 'itemref', ['idref="baglib-notes"']));
  assert.ok(pkg.lastIndexOf('idref="baglib-notes"') > pkg.lastIndexOf('idref="c2"'), 'the notes chapter is read last');
  assert.match(strFromU8(out['OEBPS/baglib-annotations.css']), /\.baglib-c-sky \{ background-color: rgba\(14, 165, 233, 0\.35\)/u);

  const hidden = JSON.parse(strFromU8(out['META-INF/baglib-annotations.json']));
  assert.equal(hidden.type, 'AnnotationCollection');
  assert.equal(hidden.items.length, 5);
  assert.equal(hidden.items[0].target.selector[0].value, 'epubcfi(/6/2!/4/4,/1:4,/1:17)');
  assert.equal(hidden.items[4]['baglib:placedInText'], false);
  assert.deepEqual(hidden.items.map((item: { 'baglib:noteNumber': number }) => item['baglib:noteNumber']), [1, 2, 4, 5, 3], 'notes are numbered in reading order');
  assert.ok(notes.indexOf('id="baglib-note-1"') < notes.indexOf('id="baglib-note-2"') && notes.indexOf('id="baglib-note-4"') < notes.indexOf('id="baglib-note-5"'));

  // Same marks → same bytes, so folder and ZIP exports match.
  assert.deepEqual(annotateEpub(input, marks, 'ar').output, result.output);
});

test('KEY-605: EPUB 2 gets plain links, fixed-layout gets no inline links, protected books stay unchanged', () => {
  const marks = [mark('m1', { cfi: 'epubcfi(/6/2!/4/4,/1:4,/1:17)' }, 'cost of goods', 'n')];
  const v2 = unzipSync(annotateEpub(epub({}, '2.0'), marks, 'en').output!);
  const ch1 = strFromU8(v2['OEBPS/text/ch1.xhtml']);
  assert.ok(!ch1.includes('epub:type'), 'EPUB 2 has no epub:type');
  assert.match(ch1, /class="baglib-noteref"/u);
  assert.match(strFromU8(v2['OEBPS/baglib-notes.xhtml']), /<div id="baglib-note-1"/u);

  const fixed = unzipSync(annotateEpub(epub({}, '3.0', '<meta property="rendition:layout">pre-paginated</meta>'), marks, 'en').output!);
  const fixedCh1 = strFromU8(fixed['OEBPS/text/ch1.xhtml']);
  assert.match(fixedCh1, /baglib-hl/u);
  assert.ok(!fixedCh1.includes('baglib-noteref'), 'fixed pages must not reflow');

  const drm = annotateEpub(epub({ 'META-INF/encryption.xml': '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>' }), marks, 'en');
  assert.equal(drm.output, null);
  assert.equal(drm.reason, 'protected');
  const fontsOnly = annotateEpub(epub({ 'META-INF/encryption.xml': '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></EncryptedData></encryption>' }), marks, 'en');
  assert.ok(fontsOnly.output, 'font obfuscation alone is not copy protection');

  assert.equal(annotateEpub(strToU8('not a zip'), marks, 'en').reason, 'unreadable');
  assert.equal(annotateEpub(epub(), [], 'en').reason, 'no-marks');
});
