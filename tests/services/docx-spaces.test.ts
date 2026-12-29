import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { restoreDocxSpaces, wordSpacesFrom } from '../../src/main/services/pdf-editor/docx-spaces';

const PAGE = 'وهذا سطر آخر لتمام الفقرة وبيان المسافة بين السطور.\nقال: نعم. وعبد الله هنا';
const docx = (text: string) => Buffer.from(zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8(`<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`), 'word/media/a.png': new Uint8Array([1, 2, 3]) }));
const textOf = (file: Buffer) => /<w:t[^>]*>([^<]*)</.exec(strFromU8(unzipSync(file)['word/document.xml']))![1];

test('joined Arabic words are taken apart where the page has them apart (KEY-946)', () => {
  const spaced = wordSpacesFrom([PAGE]);
  assert.equal(spaced('آخرللتماماالفقرةووبياناالمسافةببيناالسطور'), 'آخر لتمام الفقرة وبيان المسافة بين السطور');
  assert.equal(spaced('آخرلتمام'), 'آخر لتمام');
});

test('nothing is touched that the page does not show exactly so', () => {
  const spaced = wordSpacesFrom([PAGE]);
  for (const same of ['السطور', 'آخرتمام', 'لتمامآخر', 'قالنعم', 'نعموعبد', 'غيرموجود', 'sentence', '2026']) assert.equal(spaced(same), same);
});

test('a word the page has as one word stays, and so does one that can be read in two ways', () => {
  assert.equal(wordSpacesFrom(['عبد الله عبدالله'])('عبدالله'), 'عبدالله');
  assert.equal(wordSpacesFrom(['ابت ثجح، ابتث جح'])('ابتثجح'), 'ابتثجح');
});

test('the Word file keeps its other parts, and an English or sound file comes back byte for byte', async () => {
  const joined = await restoreDocxSpaces(docx('آخرللتمام &amp; more'), async () => [PAGE]);
  assert.equal(textOf(joined), 'آخر لتمام &amp; more');
  assert.deepEqual([...unzipSync(joined)['word/media/a.png']], [1, 2, 3]);
  const sound = docx('آخر لتمام'), english = docx('Plain words');
  assert.equal(await restoreDocxSpaces(sound, async () => [PAGE]), sound);
  let asked = false;
  assert.equal(await restoreDocxSpaces(english, async () => { asked = true; return []; }), english);
  assert.equal(asked, false);
});
