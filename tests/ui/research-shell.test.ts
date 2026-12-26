import test from 'node:test';
import assert from 'node:assert/strict';
import { extractDocumentHeadings } from '../../src/shared/manuscript-headings';
import { MANUSCRIPT_TEMPLATES } from '../../src/shared/manuscript-templates';
import { translations } from '../../src/renderer/translations';

test('extractDocumentHeadings extracts page title and nested headings with correct levels', () => {
  const snapshot = JSON.stringify({
    type: 'page',
    meta: { id: 'doc-1', title: 'مقدمة البحث — Research Introduction', createDate: 12345678, tags: [] },
    blocks: {
      type: 'block',
      id: 'page-block',
      flavour: 'affine:page',
      version: 2,
      props: {
        title: { '$blocksuite:internal:text$': true, delta: [{ insert: 'مقدمة البحث — Research Introduction' }] },
      },
      children: [
        { type: 'block', id: 'surface-block', flavour: 'affine:surface', version: 5, props: {}, children: [] },
        {
          type: 'block',
          id: 'note-block',
          flavour: 'affine:note',
          version: 1,
          props: {},
          children: [
            {
              type: 'block',
              id: 'h1-block',
              flavour: 'affine:paragraph',
              version: 1,
              props: {
                type: 'h1',
                text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'المبحث الأول: الإطار النظري' }] },
              },
            },
            {
              type: 'block',
              id: 'p-block',
              flavour: 'affine:paragraph',
              version: 1,
              props: {
                type: 'text',
                text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'نص عادي للمبحث الأول' }] },
              },
            },
            {
              type: 'block',
              id: 'h2-block',
              flavour: 'affine:paragraph',
              version: 1,
              props: {
                type: 'h2',
                text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'المطلب الأول: تعريف المفاهيم' }] },
              },
            },
            {
              type: 'block',
              id: 'h3-block',
              flavour: 'affine:paragraph',
              version: 1,
              props: {
                type: 'h3',
                text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'الفرع الأول: الرأي الراجح' }] },
              },
            },
          ],
        },
      ],
    },
  });

  const headings = extractDocumentHeadings(snapshot);
  assert.equal(headings.length, 4);

  assert.equal(headings[0].id, 'page-block');
  assert.equal(headings[0].level, 1);
  assert.equal(headings[0].text, 'مقدمة البحث — Research Introduction');

  assert.equal(headings[1].id, 'h1-block');
  assert.equal(headings[1].level, 1);
  assert.equal(headings[1].text, 'المبحث الأول: الإطار النظري');

  assert.equal(headings[2].id, 'h2-block');
  assert.equal(headings[2].level, 2);
  assert.equal(headings[2].text, 'المطلب الأول: تعريف المفاهيم');

  assert.equal(headings[3].id, 'h3-block');
  assert.equal(headings[3].level, 3);
  assert.equal(headings[3].text, 'الفرع الأول: الرأي الراجح');
});

test('extractDocumentHeadings handles invalid or empty snapshots gracefully', () => {
  assert.deepEqual(extractDocumentHeadings(''), []);
  assert.deepEqual(extractDocumentHeadings('invalid json'), []);
  assert.deepEqual(extractDocumentHeadings('{}'), []);
  assert.deepEqual(extractDocumentHeadings('{"blocks":{}}'), []);
});

test('MANUSCRIPT_TEMPLATES defines 4 scholarly templates with complete bilingual structure', () => {
  assert.equal(MANUSCRIPT_TEMPLATES.length, 4);

  const ids = MANUSCRIPT_TEMPLATES.map(t => t.id);
  assert.deepEqual(ids, ['research-paper', 'book-chapter', 'thematic-study', 'critical-edition']);

  for (const tpl of MANUSCRIPT_TEMPLATES) {
    assert.ok(tpl.titleKey in translations.ar);
    assert.ok(tpl.titleKey in translations.en);
    assert.ok(tpl.descKey in translations.ar);
    assert.ok(tpl.descKey in translations.en);

    assert.ok(tpl.defaultTitle.ar.length > 0);
    assert.ok(tpl.defaultTitle.en.length > 0);
    assert.ok(tpl.chapters.length >= 4);

    for (const ch of tpl.chapters) {
      assert.ok(ch.ar.length > 0);
      assert.ok(ch.en.length > 0);
    }
  }
});

