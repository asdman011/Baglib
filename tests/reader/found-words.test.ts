import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { rangesOfWords } from '../../src/renderer/libs/reader/found-words';

/** linkedom has no real ranges: what is chosen is written down instead. */
function wordsIn(html: string, query: string, options = {}) {
  const { document } = parseHTML(`<html><body><div id="page">${html}</div></body></html>`);
  const found: string[] = [];
  Object.assign(document, { createRange: () => { const at: { a?: [Text, number]; b?: [Text, number] } = {}; return { setStart: (n: Text, o: number) => { at.a = [n, o]; }, setEnd: (n: Text, o: number) => { at.b = [n, o]; found.push(at.a![0] === n ? n.data.slice(at.a![1], o) : `${at.a![0].data.slice(at.a![1])}|${n.data.slice(0, o)}`); } }; } });
  rangesOfWords(document.getElementById('page')!, query, options);
  return found;
}

test('RDR-07: the words are found on the page as in the list: without marks, over spans and lines', () => {
  assert.deepEqual(wordsIn('<span>العِلْمُ نورٌ</span><br><span>والعلم حياة</span>', 'العلم'), ['العِلْمُ', 'العلم']);
  assert.deepEqual(wordsIn('<span>a vec</span><span>tor and a Vector</span>', 'vector'), ['vec|tor', 'Vector']);
  assert.deepEqual(wordsIn('<span>linear</span><br><span>algebra</span>', 'linear algebra'), ['linear|algebra']);
  assert.deepEqual(wordsIn('<p>car</p><p>pet</p>', 'carpet'), []);
  assert.deepEqual(wordsIn('<p>Cat cat</p>', 'cat', { caseSensitive: true, normalizeArabic: false }), ['cat']);
});
