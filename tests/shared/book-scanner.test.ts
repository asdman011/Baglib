import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chosenCover, judgeScan, matchShamela, mergeFields, missingFields, onlineCoverWorse, readCover, titleSimilarity,
  usableOnlineCover, volumeKey, wordNumber, yearFrom, type CoverLine,
} from '../../src/shared/book-scanner';

const lines = (...rows: [string, number][]): CoverLine[] => {
  let y = 0;
  return rows.map(([text, height]) => { const line = { text, height, y }; y += height + 10; return line; });
};

test('an Arabic cover gives title, author, muhaqqiq, volume, edition, publisher and year', () => {
  const reading = readCover(lines(
    ['فتح الباري', 90],
    ['بشرح صحيح البخاري', 50],
    ['للحافظ ابن حجر العسقلاني', 30],
    ['تحقيق: عبد القادر شيبة الحمد', 22],
    ['الجزء الثالث', 26],
    ['الطبعة الأولى ١٤٢١هـ - ٢٠٠١م', 18],
    ['دار طيبة للنشر', 20],
  ));
  const fields = reading.fields;
  assert.equal(fields.title, 'فتح الباري');
  assert.equal(fields.subtitle, 'بشرح صحيح البخاري');
  assert.deepEqual(fields.authors, ['ابن حجر العسقلاني']);
  assert.equal(fields.muhaqqiq, 'عبد القادر شيبة الحمد');
  assert.equal(fields.volumeNumber, '3');
  assert.equal(fields.edition, 'الطبعة الأولى');
  assert.equal(fields.editionNumber, 1);
  assert.equal(fields.publicationYear, 2001);
  assert.equal(fields.yearLabel, '1421هـ - 2001م');
  assert.equal(fields.publisher, 'دار طيبة للنشر');
  assert.equal(fields.language, 'العربية');
});

test('an English cover gives title, author, edition, volume and publisher', () => {
  const fields = readCover(lines(
    ['THE HISTORY OF', 70], ['THE DECLINE AND FALL', 68], ['Volume II', 24], ['Edward Gibbon', 30], ['Second Edition', 16], ['Penguin Books', 14],
  )).fields;
  assert.equal(fields.title, 'THE HISTORY OF THE DECLINE AND FALL');
  assert.deepEqual(fields.authors, ['Edward Gibbon']);
  assert.equal(fields.volumeNumber, '2');
  assert.equal(fields.editionNumber, 2);
  assert.equal(fields.publisher, 'Penguin Books');
  assert.equal(fields.language, 'English');
});

test('a rights page adds the edition, total volumes and translator without touching the title', () => {
  const reading = readCover(lines(['الأمير', 80], ['نيكولو مكيافيلي', 30]), lines(['ترجمة: أكرم مؤمن', 12], ['الطبعة الثالثة', 12], ['في ثلاثة مجلدات', 12]));
  const fields = reading.fields;
  assert.equal(fields.title, 'الأمير');
  assert.deepEqual(fields.translators, ['أكرم مؤمن']);
  assert.equal(fields.editionNumber, 3);
  assert.equal(fields.totalVolumes, 3);
});

test('a marker alone on its line takes the next line (نظم وشرح, تحقيق, الناشر)', () => {
  const fields = readCover(lines(['شرح', 40], ['لغة المحدث', 90], ['منظومة في علم مصطلح الحديث', 40], ['نظم وشرح', 16], ['أبي معاذ طارق بن عوض الله', 22], ['الناشر', 14], ['مكتبة ابن تيمية', 22])).fields;
  assert.equal(fields.title, 'شرح لغة المحدث');
  assert.deepEqual(fields.authors, ['أبي معاذ طارق بن عوض الله']);
  assert.equal(fields.publisher, 'مكتبة ابن تيمية');
  const tahafut = readCover(lines(['تهافت الفلاسفة', 70], ['للإمام الغزالى', 26], ['تحقيق', 14], ['سليمان دنيا', 26], ['دار المعارف بمصر', 22])).fields;
  assert.deepEqual(tahafut.authors, ['الغزالى']);
  assert.equal(tahafut.muhaqqiq, 'سليمان دنيا');
  assert.equal(tahafut.publisher, 'دار المعارف بمصر');
});

test('numbers in words, scripts and Roman numerals', () => {
  assert.equal(wordNumber('٣'), 3);
  assert.equal(wordNumber('الخامس'), 5);
  assert.equal(wordNumber('الحادي عشر'), 11);
  assert.equal(wordNumber('iv'), 4);
  assert.equal(volumeKey('الثاني'), '2');
  assert.deepEqual(yearFrom('١٤٢٥هـ'), { label: '1425هـ', gregorian: undefined });
  assert.deepEqual(yearFrom('Printed 2016'), { label: '2016', gregorian: 2016 });
});

test('titles compare across tashkeel, alef forms and the article', () => {
  assert.ok(titleSimilarity('رِيَاضُ الصَّالِحِين', 'رياض الصالحين') > 0.95);
  assert.ok(titleSimilarity('إحياء علوم الدين', 'احياء علوم الدين') > 0.95);
  assert.ok(titleSimilarity('تهافت الفلاسفة', 'رياض الصالحين') < 0.2);
});

test('only agreeing evidence is ready; a weak or missing match asks for a look', () => {
  assert.equal(judgeScan({ readTitle: 'x', lineCount: 3, matchedBy: 'isbn', fields: { title: 'x' } }).status, 'ready');
  const weak = judgeScan({ readTitle: 'تهافت الفلاسفة', lineCount: 3, matchedBy: 'catalogue', matchTitle: 'رياض الصالحين', fields: { title: 'رياض الصالحين' } });
  assert.deepEqual(weak.reasons, ['weak-match']);
  assert.deepEqual(judgeScan({ lineCount: 0, matchedBy: 'none', fields: {} }).reasons, ['no-text', 'no-title']);
  const dup = judgeScan({ readTitle: 'a b', lineCount: 2, matchedBy: 'isbn', fields: { title: 'a b' }, duplicate: { workId: 'w', title: 'a b', physical: false, how: 'isbn' } });
  assert.deepEqual(dup.reasons, ['duplicate']);
});

test('catalogue data fills gaps, keeps the cover edition and never overwrites what the reader typed', () => {
  const merged = mergeFields({ title: 'رياض الصالحن', edition: 'الطبعة الثانية' }, { title: 'رياض الصالحين', edition: 'الطبعة الأولى', publisher: 'دار السلام', authors: ['النووي'] }, ['publisher'], { publisher: 'مكتبتي' });
  assert.equal(merged.title, 'رياض الصالحين');
  assert.equal(merged.edition, 'الطبعة الثانية');
  assert.equal(merged.publisher, 'مكتبتي');
  assert.deepEqual(merged.authors, ['النووي']);
  assert.deepEqual(missingFields(merged), ['publicationYear', 'language', 'isbn']);
});

test('covers: online by default, photo when chosen or when no online cover exists', () => {
  const photo = { path: 'p.jpg', size: { width: 1200, height: 1800 } };
  const online = { path: 'o.jpg', size: { width: 400, height: 600 } };
  assert.equal(chosenCover({ photo, onlineCover: online }, 'online'), online);
  assert.equal(chosenCover({ photo, onlineCover: online, coverChoice: 'photo' }, 'online'), photo);
  assert.equal(chosenCover({ photo }, 'online'), photo);
  assert.ok(usableOnlineCover(online.size));
  assert.ok(!usableOnlineCover({ width: 1, height: 1 }));
  assert.ok(!usableOnlineCover({ width: 600, height: 300 }));
  assert.ok(onlineCoverWorse(online.size, photo.size));
  assert.ok(!onlineCoverWorse({ width: 1000, height: 1500 }, photo.size));
});

test('Shamela matching needs the title; the author breaks ties', () => {
  const books = [
    { id: 1, title: 'رياض الصالحين', author: 'النووي', volumes: 1, pages: 400 },
    { id: 2, title: 'رياض الصالحين من كلام سيد المرسلين', author: 'غيره', volumes: 1, pages: 300 },
    { id: 3, title: 'تهافت الفلاسفة', author: 'الغزالي', volumes: 1, pages: 200 },
  ];
  assert.equal(matchShamela('رياض الصالحين', 'الإمام النووي', books)?.book.id, 1);
  assert.equal(matchShamela('تَهافُت الفَلاسِفة', undefined, books)?.book.id, 3);
  assert.equal(matchShamela('كتاب مجهول تماما', undefined, books), null);
});

test('OCR noise is never a title, and names repeat only once', async () => {
  const { plausibleText, uniqueNames } = await import('../../src/shared/book-scanner');
  assert.equal(plausibleText('١ 0 | تحضتا اا'), false);
  assert.equal(plausibleText('ذأ خضت هك ا ا'), false);
  assert.equal(plausibleText('il'), false);
  assert.equal(plausibleText('الح'), false);
  assert.equal(plausibleText('0 باتكك ل'), false);
  assert.equal(plausibleText('الأمير و الفقير'), true);
  assert.equal(plausibleText('تهافت الفلاسفة'), true);
  assert.equal(plausibleText('Fundamentals of Cost Accounting'), true);
  const reading = readCover(lines(['١ 0 | تحضتا اا', 90], ['ذأ خضت هك ا ا', 30]));
  assert.equal(reading.fields.title, undefined);
  assert.equal(reading.lines.length, 2, 'what OCR read is still shown to the reader');
  assert.deepEqual(uniqueNames(['William N. Lanen', 'Shannon Anderson', 'William N Lanen', 'Lanen, William N., author']), ['William N. Lanen', 'Shannon Anderson']);
  assert.deepEqual(uniqueNames(['Lanen, William N., author', 'الغزالي، أبو حامد']), ['William N. Lanen', 'الغزالي، أبو حامد']);
});

test('the OCR copy of a dark cover is inverted to dark text on white and stretched', async () => {
  const { ocrPixels } = await import('../../src/renderer/utils/scan-photo');
  // A dark cover (value 20) with light lettering (value 200).
  const data = new Uint8ClampedArray([20, 20, 20, 255, 20, 20, 20, 255, 20, 20, 20, 255, 200, 200, 200, 255]);
  ocrPixels(data);
  assert.equal(data[0], 255, 'background becomes white');
  assert.equal(data[12], 0, 'lettering becomes black');
  const light = new Uint8ClampedArray([240, 240, 240, 255, 240, 240, 240, 255, 30, 30, 30, 255]);
  ocrPixels(light);
  assert.equal(light[0], 255);
  assert.equal(light[8], 0, 'a light cover is not inverted');
});

test('KEY-629: Gemini answers are checked field by field before they reach a scan', async () => {
  const { visionFields, validIsbn, visionLines } = await import('../../src/shared/book-scanner');
  assert.equal(validIsbn('978-0-14-044915-0'), '9780140449150');
  assert.equal(validIsbn('٩٧٨٠١٤٠٤٤٩١٥٠'), '9780140449150', 'Arabic-Indic digits');
  assert.equal(validIsbn('9780140449151'), undefined, 'a wrong check digit is dropped');
  assert.equal(validIsbn('0-306-40615-2'), '0306406152');
  const fields = visionFields({
    title: ' تهافت الفلاسفة ', authors: ['تأليف: أبو حامد الغزالي', 'أبو حامد الغزالي'], muhaqqiq: 'تحقيق سليمان دنيا',
    edition: 'الطبعة السادسة', editionNumber: 6, yearAsPrinted: '١٤٠٧هـ', gregorianYear: 3020, language: 'AR', isbn: '1234567890',
    volumeNumber: 'الجزء الثاني', totalVolumes: 0, injected: 'ignored', publisher: '—',
  });
  assert.equal(fields.title, 'تهافت الفلاسفة');
  assert.deepEqual(fields.authors, ['أبو حامد الغزالي'], 'label words removed, repeats merged');
  assert.equal(fields.muhaqqiq, 'سليمان دنيا');
  assert.equal(fields.editionNumber, 6);
  assert.equal(fields.yearLabel, '١٤٠٧هـ');
  assert.equal(fields.publicationYear, undefined, 'an impossible year is dropped');
  assert.equal(fields.language, 'ar');
  assert.equal(fields.isbn, undefined, 'an ISBN with a bad check digit is dropped');
  assert.equal(fields.volumeNumber, '2');
  assert.equal(fields.totalVolumes, undefined);
  assert.equal(fields.publisher, undefined, 'punctuation is not a publisher');
  assert.equal('injected' in fields, false);
  assert.deepEqual(visionFields('not an object'), {});
  assert.deepEqual(visionLines(fields).slice(0, 2), ['تهافت الفلاسفة', 'أبو حامد الغزالي']);
});

test('a one-word OCR reading never makes a long catalogue title "ready" (real photo, 2026-12-12)', async () => {
  const { judgeScan, sameTitle, uniqueNames } = await import('../../src/shared/book-scanner');
  assert.equal(sameTitle('Liesl,', 'Liesl Ritts v. Alez Azar'), false);
  assert.equal(sameTitle('Guns, Germs, and Steel', 'Guns, germs, and steel : the fates of human societies'), true);
  assert.equal(sameTitle('رياض الصالحين', 'رياض الصالحين'), true);
  const judged = judgeScan({ readTitle: 'Liesl,', lineCount: 4, matchedBy: 'catalogue', matchTitle: 'Liesl Ritts v. Alez Azar', matchAuthor: 'Unknown', fields: { title: 'Liesl,' } });
  assert.equal(judged.status, 'review');
  assert.ok(judged.reasons.includes('weak-match'));
  assert.equal(uniqueNames(['Unknown']), undefined);
  assert.deepEqual(uniqueNames(['Unknown', 'مجهول', 'Jared Diamond']), ['Jared Diamond']);
});

test('KEY-629: the scanner uses a saved Gemini key whatever the main AI provider is', async () => {
  const { visionKey, visionConsented, visionModel } = await import('../../src/shared/book-scanner');
  assert.equal(visionKey({ provider: 'custom', geminiApiKey: ' g-key ' }), 'g-key');
  assert.equal(visionKey({ provider: 'custom', apiKey: 'openai-key' }), '', 'another provider\'s key is never sent to Google');
  assert.equal(visionKey({ provider: 'gemini', apiKey: 'g2' }), 'g2');
  assert.equal(visionConsented({ provider: 'custom', remoteConsent: 'custom|https://api.groq.com/openai/v1' }), false);
  assert.equal(visionConsented({ provider: 'custom', visionConsent: 'gemini' }), true);
  assert.equal(visionConsented({ provider: 'gemini', remoteConsent: 'gemini' }), true);
  assert.equal(visionModel('gemini-pro-latestgemini-flash-lite-latestgemini-flash-lite-latest'), 'gemini-flash-lite-latest');
  assert.equal(visionModel('models/gemini-3.6-flash'), 'gemini-3.6-flash');
  assert.equal(visionModel(undefined), 'gemini-flash-lite-latest');
});

test('KEY-629: a Gemini reading keeps the printed title; the catalogue only fills gaps (real photos, 2026-12-12)', async () => {
  const { mergeFields, uniqueNames, displayName } = await import('../../src/shared/book-scanner');
  const gemini = { title: 'شرح ابن عقيل', volumeNumber: '1' };
  const catalogue = { title: 'مخطوطة شرح ابن عقيل على الألفية', language: 'ar', authors: ['ابن عقيل'] };
  assert.deepEqual(mergeFields(gemini, catalogue, [], {}, true), { title: 'شرح ابن عقيل', volumeNumber: '1', language: 'ar', authors: ['ابن عقيل'] });
  assert.equal(mergeFields(gemini, catalogue).title, catalogue.title, 'OCR readings still take the catalogue title');
  assert.equal(displayName('Diamond, Jared M., author, 1937-'), 'Jared M. Diamond');
  assert.equal(displayName('Jared M. author Diamond'), 'Jared M. Diamond');
  assert.equal(uniqueNames(['Unknown Author', 'غير معروف']), undefined);
});
