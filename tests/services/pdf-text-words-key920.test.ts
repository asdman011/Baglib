import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasSplitWordCandidate,
  pageContentText,
  pdfPageText,
  rejoinSplitWords,
} from '../../src/shared/utils/pdf-page-text';
import { PDF_TEXT_VERSION } from '../../src/main/services/search/book-indexer';

const at = (str: string, x: number, y: number, width: number, size = 11) => ({
  str,
  transform: [size, 0, 0, size, x, y],
  width,
  height: size,
});

test('KEY-920: ligatures split by negative x-overlap and dummy leading spaces come out whole', () => {
  assert.equal(
    pdfPageText([
      at('we work in diff', 50, 500, 72),
      at(' erent rooms today', 119, 500, 90),
    ]),
    'we work in different rooms today',
  );

  // Justified line with 2-space word gaps + 1-space negative overlap, followed by fl and 2-space-overlap ffi.
  assert.equal(
    pdfPageText([
      at('practice refi', 50, 480, 55),
      at('  nes  skill,  fl', 102.2, 480, 78),
      at(' exibility, and effi', 177.3, 480, 88),
      at('  ciency in daily work', 259.4, 480, 102),
    ]),
    'practice refines  skill,  flexibility, and efficiency in daily work',
  );

  // ffl ligature and Unicode ligature presentation form before plainLetters.
  assert.equal(
    pdfPageText([
      at('the puzzle baff', 50, 460, 68),
      at(' led everyone', 115.1, 460, 62),
    ]),
    'the puzzle baffled everyone',
  );
  assert.equal(
    pdfPageText([
      at('she re\ufb01', 50, 440, 34),
      at(' nes drafts', 81.2, 440, 48),
    ]),
    'she re\ufb01nes drafts',
  );
});

test('KEY-920: tiny-width dummy space pieces from modern pdf.js (Easy Reading View) are removed', () => {
  // Visual gap is 0.34 pt (< 0.15 * 11) with a 0.04 pt dummy space piece.
  assert.equal(
    pageContentText({
      items: [
        at('on the fi', 50, 500, 42),
        at(' ', 92, 500, 0.04),
        at('rst page', 92.34, 500, 38),
      ],
    }),
    'on the first page',
  );

  assert.equal(
    pageContentText({
      items: [
        at('a bright fl', 50, 480, 46),
        at(' ', 96, 480, 0.03),
        at('ame rose', 96.35, 480, 40),
      ],
    }),
    'a bright flame rose',
  );

  assert.equal(
    pageContentText({
      items: [
        at('an open-', 50, 460, 40),
        at(' ', 90, 460, 0.03),
        at('ended test', 90.32, 460, 50),
      ],
    }),
    'an open-ended test',
  );
});

test('KEY-920: same-line hyphen joins, while real dashes and line-end hyphens stay untouched', () => {
  assert.equal(
    pdfPageText([
      at('an open-', 50, 500, 40),
      at(' ended question', 87.1, 500, 74),
    ]),
    'an open-ended question',
  );

  // Real dash (" - ") stays separated on both sides.
  assert.equal(
    pdfPageText([
      at('one - two', 50, 480, 50),
    ]),
    'one - two',
  );
  assert.equal(
    pdfPageText([
      at('one ', 50, 460, 20),
      at('- ', 70, 460, 8),
      at('two', 78, 460, 18),
    ]),
    'one - two',
  );

  // Word divided at the end of a line stays divided across lines.
  assert.equal(
    pdfPageText([
      at('key behav-', 50, 440, 52),
      at('iors appear here', 50, 425, 76),
    ]),
    'key behav-\niors appear here',
  );

  // Suspended hyphen with a real visual space (3.04 pt) stays apart.
  assert.equal(
    pageContentText({
      items: [
        at('print-', 50, 400, 28),
        at(' ', 78, 400, 0.28),
        at('and screen', 81.04, 400, 48),
      ],
    }),
    'print- and screen',
  );
});

test('KEY-920: two real words never join, even after ff/fi/fl or negative overlap with a real space', () => {
  assert.equal(
    pdfPageText([at('of', 10, 500, 10), at(' life', 20, 500, 20)]),
    'of life',
  );
  assert.equal(
    pdfPageText([at('if', 10, 480, 8), at(' I', 18, 480, 8)]),
    'if I',
  );
  assert.equal(
    pdfPageText([at('staff', 10, 460, 22), at(' in', 32, 460, 14)]),
    'staff in',
  );
  assert.equal(
    pdfPageText([at('off', 10, 440, 14), at(' it', 24, 440, 12)]),
    'off it',
  );
  assert.equal(
    pageContentText({
      items: [at('staff', 10, 420, 22), at(' ', 32, 420, 0.28), at('in', 35.04, 420, 10)],
    }),
    'staff in',
  );
  // Tight-tracked small font real space (0.10 em gap) stays two words.
  assert.equal(
    pageContentText({
      items: [at('off', 10, 410, 10, 7), at(' ', 20, 410, 0.1, 7), at('a', 20.69, 410, 4, 7)],
    }),
    'off a',
  );

  // Negative overlap of 1 space width (-3.0 pt) with 2 leading spaces in a 1-space line: 1 real space remains.
  assert.equal(
    pdfPageText([
      at('ideas off', 50, 400, 42),
      at('  the wall in front', 89, 400, 85),
    ]),
    'ideas off the wall in front',
  );

  // Negative overlap of 1 space width (-3.0 pt) with 4 leading spaces in a 2-space justified line: 2 real spaces remain.
  assert.equal(
    pdfPageText([
      at('ward  off', 50, 380, 44),
      at('    danger', 91, 380, 46),
    ]),
    'ward  off  danger',
  );

  // The same in a line stretched wider, where the one dummy space is 0.38 em wide: the real space remains.
  assert.equal(
    pdfPageText([
      at('better  to  bluff', 49.5, 370, 144.17),
      at('    than  fold', 189.48, 370, 90),
    ]),
    'better  to  bluff  than  fold',
  );

  // Non-ligature negative overlap (e.g. italic-to-roman switch) never drops a space.
  assert.equal(
    pdfPageText([
      at('book of Terms', 50, 360, 66),
      at(' by authors', 114.2, 360, 52),
    ]),
    'book of Terms by authors',
  );
});

test('KEY-920: position-verified inside-piece repair joins broken ligatures and hyphens without touching real spaces', () => {
  const legacyPage = [
    'an open- ended and hide- and- seek game',
    'we defi ned our fi rst off er clearly',
    'of life, if I, staff in, off it, print- and screen, one - two',
    'key behav-',
    'iors remain split',
  ].join('\n');

  const positionPage = [
    'an open-ended and hide-and-seek game',
    'we defined our first offer clearly',
    'of life, if I, staff in, off it, print- and screen, one - two',
    'key behav-',
    'iors remain split',
  ].join('\n');

  assert.equal(rejoinSplitWords(legacyPage, positionPage), positionPage);

  // Candidate detection triggers on inside-piece splits, not on clean Arabic or clean English pages.
  assert.equal(hasSplitWordCandidate([at('open- ended', 50, 500, 46)], 'open- ended'), true);
  assert.equal(hasSplitWordCandidate([at('defi ned', 50, 500, 40)], 'defi ned'), true);
  assert.equal(hasSplitWordCandidate([at('بسم الله الرحمن الرحيم', 50, 500, 100)], 'بسم الله الرحمن الرحيم'), false);
  assert.equal(hasSplitWordCandidate([at('clean English line', 50, 500, 90)], 'clean English line'), false);
});

test('KEY-920: Arabic RTL lines remain unchanged and PDF_TEXT_VERSION is raised for background re-indexing', () => {
  assert.equal(
    pdfPageText([at('المعيار', 60, 100, 30), at(' ', 58, 100, 2), at('رقم', 40, 100, 18)]),
    'المعيار رقم',
  );
  assert.ok(PDF_TEXT_VERSION >= 6, 'PDF_TEXT_VERSION must be raised above 5 so indexed books are re-read');
});
