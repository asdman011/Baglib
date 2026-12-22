import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_TEMPLATES, inertNoteHtml, noteHtmlDocument, noteTemplateMarkdown } from '../../src/shared/note-export-html';
import { translations } from '../../src/renderer/translations';

// KEY-776: the notes log exports a note as a web page or a PDF, and starts it from the Editor's templates.
const editorHtml = '<html><body><div style="width: 70vw; margin: 60px auto;"><h1>Untitled</h1><div dir="auto"><p dir="auto">نص</p><div class="affine-block-children-container" style="padding-left: 26px;"></div></div></div></body></html>';

test('a note becomes one page in its reading direction, with its own title', () => {
  const ar = noteHtmlDocument('ملاحظة <1>', editorHtml, 'ar');
  assert.match(ar, /<html lang="ar" dir="rtl">/u);
  assert.match(ar, /<title>ملاحظة &lt;1&gt;<\/title>/u);
  assert.match(ar, /<h1>ملاحظة &lt;1&gt;<\/h1>/u);
  assert.doesNotMatch(ar, /Untitled|70vw|padding-left/u);
  assert.match(ar, /padding-inline-start: 26px/u);
  assert.match(noteHtmlDocument('', '<p>x</p>', 'en'), /<html lang="en" dir="ltr">[\s\S]*<title>Note<\/title>/u);
});

test('nothing in an exported note can run', () => {
  const html = inertNoteHtml('<p onclick="x()">a</p><script>alert(1)</script><iframe src="x"></iframe><a href="javascript:alert(1)">l</a><img src="a.png" onerror="y()">');
  assert.doesNotMatch(html, /onclick|onerror|<script|<iframe|javascript:/iu);
  assert.match(html, /<p>a<\/p>/u);
  assert.match(html, /<img src="a.png">/u);
});

test("the Editor's templates start a note with their headings, in both languages", () => {
  assert.ok(NOTE_TEMPLATES.length >= 4);
  for (const template of NOTE_TEMPLATES) {
    for (const lang of ['ar', 'en'] as const) {
      const markdown = noteTemplateMarkdown(template, lang);
      assert.equal((markdown.match(/^## /gmu) || []).length, template.chapters.length);
      assert.ok(translations[lang][template.titleKey as keyof typeof translations.en], template.titleKey);
    }
  }
});

test('Arabic and English text for the new notes-log tools', () => {
  for (const key of ['noteDuplicate', 'noteDuplicateSuffix', 'noteDuplicated', 'noteExportPdfDone', 'noteExportFailed', 'noteTemplateHint', 'noteTemplateApplied', 'noteCanvasTools', 'noteArrangeNoSources',
    'researchTemplates', 'researchExportPdf', 'researchExportHtml', 'editorFitToScreen', 'researchZoomIn', 'researchZoomOut', 'editorArrangeSources', 'editorUndoArrange', 'editorInsertKanban', 'editorArrangeSuccess'] as const) {
    assert.ok(translations.ar[key] && translations.en[key], key);
  }
});
