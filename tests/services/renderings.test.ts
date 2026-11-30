import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arabicForms, englishForms, renderingLabel, renderingQuery, validRenderingQuery } from '../../src/shared/renderings';

test('KEY-533: one word, and its language', () => {
  assert.deepEqual(renderingQuery(' «الصَّبْر»، '), { text: 'الصَّبْر', language: 'ar' });
  assert.deepEqual(renderingQuery('patience.'), { text: 'patience', language: 'en' });
  for (const none of ['', 'two words', '12', 'a', 'x'.repeat(41), 'صبر جميل', '日本']) assert.equal(renderingQuery(none), null, none);
  assert.ok(validRenderingQuery({ text: 'صبر', language: 'ar' }) && !validRenderingQuery({ text: 'صبر', language: 'en' }) && !validRenderingQuery(null) && !validRenderingQuery({ text: 5, language: 'ar' }));
});

test('KEY-533: the forms a word is looked for in', () => {
  const forms = arabicForms('الصَّبْر');
  for (const form of ['صبر', 'الصبر', 'بالصبر', 'والصبر', 'للصبر', 'صبرا', 'وصبرا']) assert.ok(forms.includes(form), form);
  assert.ok(!forms.includes('صابر') && !arabicForms('ال').includes(''));
  assert.deepEqual(arabicForms('ل'), ['ل']);
  assert.deepEqual(englishForms('prayers'), ['prayers', 'prayer']);
  assert.deepEqual(englishForms('mercy'), ['mercy', 'mercies']);
  assert.deepEqual(englishForms('mercies'), ['mercies', 'mercy']);
  assert.deepEqual(englishForms('witness'), ['witness', 'witnesses']);
});

test('KEY-533: a meaning as a heading', () => {
  assert.equal(renderingLabel('so through patience'), 'patience');
  assert.equal(renderingLabel('(is) patience.'), 'patience');
  assert.equal(renderingLabel('(Allah)'), 'Allah');
  assert.equal(renderingLabel('from'), 'from');
  assert.equal(renderingLabel('and of'), 'of');
});
