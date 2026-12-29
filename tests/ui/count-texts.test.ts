import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { translations } from '../../src/renderer/translations';
import { formatCountText, selectPluralCategory } from '../../src/shared/count-format';
import { formatVolumesCount } from '../../src/renderer/components/library/library-filter-model';

const MULTI_FORM_KEY_SUFFIX = /(Zero|One|Two|Few|Many|Other|_zero|_one|_two|_few|_many|_other)$/u;

/**
 * Placeholders that represent a single entity's name, identifier, 1-based ordinal/index,
 * percentage, or pre-formatted value rather than a cardinal count of a following noun.
 */
const NON_COUNT_PLACEHOLDERS = new Set([
  'name', 'title', 'label', 'provider', 'engine', 'source', 'format', 'lang', 'region', 'column',
  'query', 'phrase', 'word', 'root', 'text', 'detail', 'message', 'error', 'path', 'redirect',
  'email', 'date', 'time', 'interval', 'speed', 'size', 'used', 'received', 'downloaded', 'percent',
  'score', 'coverage', 'threshold', 'rate', 'angle', 'first', 'last', 'from', 'to', 'range', 'number',
  'page', 'current', 'index', 'step', 'position', 'priority', 'order', 'level', 'volume', 'surah',
  'ayah', 'juz', 'chapter', 'portion', 'reference', 'relation', 'kind', 'action', 'origin', 'color',
  'key', 'dir', 'unit', 'packages', 'resources', 'resource', 'names', 'titles', 'deps', 'cycle',
  'folder', 'deck', 'list', 'pathway', 'prerequisite', 'section', 'file', 'filename', 'version',
  'year', 'prayer', 'day', 'collection', 'book',
  'hours', 'minutes', 'fajr', // whole phrases («ساعتان») and clock times, not bare numbers
]);

/**
 * Words that can legally follow a numeric count placeholder in Arabic without being a bare counted noun:
 * prepositions, conjunctions, fixed technical unit symbols, or predicate adjectives/participles.
 */
const AR_ALLOWED_AFTER_COUNT = new Set([
  'من', 'إلى', 'في', 'على', 'عن', 'مع', 'حتى', 'أو', 'ثم', 'فقط', 'بلا', 'دون', 'بعد', 'قبل', 'عبر',
  'مقابل', 'بين', 'تحت', 'فوق', 'نحو', 'خلال', 'منها', 'منهم', 'لها', 'له', 'اليوم', 'هو', 'عدد',
  'ص', 'ث', 'د', 'س', 'م.ب', 'ك.ب', 'م.ث', 'ميبيبايت', 'بايت', 'ملّي', 'هـ',
  'متطابقة', 'مختلفة', 'ناقصة', 'زائدة', 'جديدة', 'محدَّثة', 'موجود', 'موجودة', 'مفتوح', 'مهدور', 'أخرى', 'خرجت', 'لليوم', 'للمراجعة',
]);

/**
 * Words that can legally follow a numeric count placeholder in English without being a bare counted noun:
 * prepositions, conjunctions, auxiliary verbs, fixed unit abbreviations, or predicate participles/adjectives.
 */
const EN_ALLOWED_AFTER_COUNT = new Set([
  'of', 'in', 'to', 'from', 'for', 'with', 'on', 'at', 'by', 'and', 'or', 'as', 'is', 'are', 'was', 'were',
  'will', 'can', 'could', 'did', 'does', 'has', 'have', 'had', 'not', 'no', 'left', 'done', 'selected', 'heard',
  'added', 'updated', 'skipped', 'failed', 'finished', 'completed', 'open', 'wasted', 'remaining', 'overdue',
  'same', 'different', 'missing', 'extra', 'new', 'existing', 'other', 'without', 'per', 'today', 'the', 'known',
  'p', 's', 'min', 'h', 'MB', 'KB', 'MiB', 'ms', 'bytes', 'AH',
]);

/**
 * Scans a single translation key's Arabic and English templates and returns any bare counted-noun violations.
 */
export function findBareCountNounViolations(key: string, arText: string, enText: string): string[] {
  if (MULTI_FORM_KEY_SUFFIX.test(key)) return [];
  const violations: string[] = [];

  // 1. Arabic: `{count} <ArabicWord>` or `{{count}} <ArabicWord>` (or attached like `بـ{count} بطاقة`)
  for (const match of arText.matchAll(/\{\{?([a-zA-Z0-9_]+)\}?\}\s*([\p{Script=Arabic}\p{M}]+(?:\.[\p{Script=Arabic}\p{M}]+)?)/gu)) {
    const [, placeholder, word] = match;
    if (NON_COUNT_PLACEHOLDERS.has(placeholder)) continue;
    if (AR_ALLOWED_AFTER_COUNT.has(word)) continue;
    violations.push(`ar: "${match[0]}" in ${key} (${arText})`);
  }

  // 2. Arabic fraction followed by bare noun: `من {total} <ArabicWord>` or `من أصل {total} <ArabicWord>`
  for (const match of arText.matchAll(/من\s+(?:أصل\s+)?\{\{?([a-zA-Z0-9_]+)\}?\}\s+([\p{Script=Arabic}\p{M}]+(?:\.[\p{Script=Arabic}\p{M}]+)?)/gu)) {
    const [, placeholder, word] = match;
    if (NON_COUNT_PLACEHOLDERS.has(placeholder)) continue;
    if (AR_ALLOWED_AFTER_COUNT.has(word)) continue;
    violations.push(`ar-fraction: "${match[0]}" in ${key} (${arText})`);
  }

  // 3. English: `{count} <EnglishWord>`
  for (const match of enText.matchAll(/\{\{?([a-zA-Z0-9_]+)\}?\}\s+([A-Za-z]+(?:\([sS]\))?)/gu)) {
    const [, placeholder, word] = match;
    if (NON_COUNT_PLACEHOLDERS.has(placeholder)) continue;
    if (EN_ALLOWED_AFTER_COUNT.has(word)) continue;
    violations.push(`en: "${match[0]}" in ${key} (${enText})`);
  }

  // 4. English fraction followed by bare noun: `of {total} <EnglishWord>`
  for (const match of enText.matchAll(/\bof\s+\{\{?([a-zA-Z0-9_]+)\}?\}\s+([A-Za-z]+(?:\([sS]\))?)/gu)) {
    const [, placeholder, word] = match;
    if (NON_COUNT_PLACEHOLDERS.has(placeholder)) continue;
    if (EN_ALLOWED_AFTER_COUNT.has(word)) continue;
    violations.push(`en-fraction: "${match[0]}" in ${key} (${enText})`);
  }

  // 5. English awkward `(s)` pluralization like `card(s)`, `page(s)`, `result(s)`
  for (const match of enText.matchAll(/\b[A-Za-z]+\(s\)/gu)) {
    violations.push(`en-(s): "${match[0]}" in ${key} (${enText})`);
  }

  return violations;
}

describe('Count texts & Arabic/English grammatical number forms (KEY-503)', () => {
  it('has zero bare counted nouns next to count placeholders across all keys in translations.ts', () => {
    const ar = translations.ar as Record<string, string>;
    const en = translations.en as Record<string, string>;
    const allViolations: string[] = [];

    for (const key of Object.keys(en)) {
      const arVal = String(ar[key] ?? '');
      const enVal = String(en[key] ?? '');
      allViolations.push(...findBareCountNounViolations(key, arVal, enVal));
    }

    assert.deepEqual(
      allViolations,
      [],
      `Found bare counted nouns next to count placeholders:\n${allViolations.join('\n')}`
    );
  });

  it('detects newly introduced bare counted nouns in Arabic and English by rule', () => {
    assert.ok(
      findBareCountNounViolations('testBadAr', 'وُجد {count} موضعًا في {pages} صفحة.', 'Places: {count}').length >= 2,
      'must flag "{count} موضعًا" and "{pages} صفحة"'
    );
    assert.ok(
      findBareCountNounViolations('testBadEn', 'الصفحات: {count}', '{count} pages').length >= 1,
      'must flag "{count} pages"'
    );
    assert.ok(
      findBareCountNounViolations('testBadParenS', 'البطاقات: {count}', 'Found {count} card(s)').length >= 1,
      'must flag "card(s)"'
    );
    assert.deepEqual(
      findBareCountNounViolations('testGood', 'المواضع: {count} · الصفحات: {pages}.', 'Places found: {count} · Pages: {pages}.'),
      [],
      'form-free wording passes cleanly'
    );
  });

  it('formats all six Arabic plural categories (0, 1, 2, 3, 11, 100) and English forms via count-format helper', () => {
    assert.equal(selectPluralCategory(0, 'ar'), 'zero');
    assert.equal(selectPluralCategory(1, 'ar'), 'one');
    assert.equal(selectPluralCategory(2, 'ar'), 'two');
    assert.equal(selectPluralCategory(3, 'ar'), 'few');
    assert.equal(selectPluralCategory(11, 'ar'), 'many');
    assert.equal(selectPluralCategory(100, 'ar'), 'other');

    const placeForms = {
      ar: {
        zero: 'لا مواضع',
        one: 'موضع واحد',
        two: 'موضعان',
        few: '{count} مواضع',
        many: '{count} موضعًا',
        other: '{count} موضع',
      },
      en: {
        zero: 'No places',
        one: '{count} place',
        other: '{count} places',
      },
    };

    assert.equal(formatCountText(0, 'ar', placeForms), 'لا مواضع');
    assert.equal(formatCountText(1, 'ar', placeForms), 'موضع واحد');
    assert.equal(formatCountText(2, 'ar', placeForms), 'موضعان');
    assert.equal(formatCountText(3, 'ar', placeForms), '3 مواضع');
    assert.equal(formatCountText(11, 'ar', placeForms), '11 موضعًا');
    assert.equal(formatCountText(100, 'ar', placeForms), '100 موضع');

    assert.equal(formatCountText(0, 'en', placeForms), 'No places');
    assert.equal(formatCountText(1, 'en', placeForms), '1 place');
    assert.equal(formatCountText(2, 'en', placeForms), '2 places');
    assert.equal(formatCountText(3, 'en', placeForms), '3 places');
    assert.equal(formatCountText(11, 'en', placeForms), '11 places');
    assert.equal(formatCountText(100, 'en', placeForms), '100 places');

    // Verify formatVolumesCount across 0, 1, 2, 3, 11, 100
    assert.equal(formatVolumesCount(0, 'ar'), 'لا مجلدات');
    assert.equal(formatVolumesCount(1, 'ar'), 'مجلد واحد');
    assert.equal(formatVolumesCount(2, 'ar'), 'مجلدان');
    assert.ok(formatVolumesCount(3, 'ar').endsWith('مجلدات'));
    assert.ok(formatVolumesCount(11, 'ar').endsWith('مجلدًا'));
    assert.ok(formatVolumesCount(100, 'ar').endsWith('مجلد'));

    assert.equal(formatVolumesCount(0, 'en'), 'No volumes');
    assert.equal(formatVolumesCount(1, 'en'), '1 volume');
    assert.equal(formatVolumesCount(2, 'en'), '2 volumes');
    assert.equal(formatVolumesCount(3, 'en'), '3 volumes');
    assert.equal(formatVolumesCount(11, 'en'), '11 volumes');
    assert.equal(formatVolumesCount(100, 'en'), '100 volumes');
  });

  it('has no double braces, which would leave braces around the value', () => {
    for (const language of ['ar', 'en'] as const) {
      assert.deepEqual(Object.entries(translations[language]).filter(([, text]) => /\{\{\w+\}\}/u.test(text)).map(([key]) => key), []);
    }
  });
});
