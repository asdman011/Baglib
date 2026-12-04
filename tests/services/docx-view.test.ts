import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as fflate from 'fflate';
import { DigitalFileValidatorService } from '../../src/main/services/digital/digital-file-validator.service';
import { docxToPrintableHtml, extractDocxCoreMetadata, extractDocxPlainText } from '../../src/shared/docx-view';

function buildMinimalDocx(options?: {
  coreXml?: string;
  stylesXml?: string;
  relsXml?: string;
  documentXml?: string;
  extraFiles?: Record<string, Uint8Array>;
}): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': fflate.strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>'
    ),
    '_rels/.rels': fflate.strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>'
    ),
    'word/document.xml': fflate.strToU8(
      options?.documentXml ??
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Hello world</w:t></w:r></w:p>' +
      '</w:body></w:document>'
    ),
  };
  if (options?.coreXml) files['docProps/core.xml'] = fflate.strToU8(options.coreXml);
  if (options?.stylesXml) files['word/styles.xml'] = fflate.strToU8(options.stylesXml);
  if (options?.relsXml) files['word/_rels/document.xml.rels'] = fflate.strToU8(options.relsXml);
  if (options?.extraFiles) {
    for (const [k, v] of Object.entries(options.extraFiles)) files[k] = v;
  }
  return fflate.zipSync(files);
}

describe('DOCX support & view-only printable rendering', () => {
  it('validates .docx files via DigitalFileValidatorService and rejects non-ZIP .docx payloads', async () => {
    const validator = DigitalFileValidatorService.getInstance();
    assert.equal(validator.isFormatSupported('.docx'), true);
    assert.equal(validator.isFormatSupported('DOCX'), true);
    assert.ok(validator.getSupportedFormats().includes('DOCX'));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-docx-val-'));
    try {
      const validPath = path.join(tmpDir, 'valid.docx');
      const invalidPath = path.join(tmpDir, 'fake.docx');
      fs.writeFileSync(validPath, buildMinimalDocx());
      fs.writeFileSync(invalidPath, Buffer.from('not a zip file'));

      const validRes = await validator.validateFile(validPath);
      assert.equal(validRes.isValid, true);
      assert.equal(validRes.format, 'DOCX');

      const invalidRes = await validator.validateFile(invalidPath);
      assert.equal(invalidRes.isValid, false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('extracts metadata, Arabic RTL & English LTR text, tables, lists, images, and escapes HTML', () => {
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const docxBytes = buildMinimalDocx({
      coreXml:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
        '<dc:title>كتاب الأصول &lt;script&gt;alert(1)&lt;/script&gt;</dc:title>' +
        '<dc:creator>الإمام الشافعي</dc:creator>' +
        '<dc:subject>أصول الفقه</dc:subject>' +
        '<dc:language>ar</dc:language>' +
        '</cp:coreProperties>',
      stylesXml:
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:outlineLvl w:val="0"/></w:style>' +
        '</w:styles>',
      relsXml:
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>' +
        '</Relationships>',
      documentXml:
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' +
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:bidi/></w:pPr><w:r><w:t>مقدمة الكتاب</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr><w:bidi/></w:pPr><w:r><w:rPr><w:b/><w:i/><w:u w:val="single"/></w:rPr><w:t>نقطة مهمة &lt;tag&gt;</w:t></w:r></w:p>' +
        '<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p><w:r><w:t>Column A</w:t></w:r></w:p></w:tc></w:tr>' +
        '<w:tr><w:tc><w:p><w:r><w:t>Row Value</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
        '<w:p><w:r><w:br w:type="page"/></w:r><w:r><a:blip r:embed="rIdImg1"/></w:r></w:p>' +
        '</w:body></w:document>',
      extraFiles: {
        'word/media/image1.png': new Uint8Array(tinyPng),
      },
    });

    const core = extractDocxCoreMetadata(docxBytes);
    assert.equal(core.title, 'كتاب الأصول <script>alert(1)</script>');
    assert.equal(core.creator, 'الإمام الشافعي');
    assert.equal(core.language, 'ar');

    const plain = extractDocxPlainText(docxBytes);
    assert.match(plain, /مقدمة الكتاب/u);
    assert.match(plain, /Column A/);

    const html = docxToPrintableHtml(docxBytes);
    assert.ok(html.includes('<html lang="ar" dir="rtl">'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('<h1 dir="rtl">مقدمة الكتاب</h1>'));
    assert.ok(html.includes('<u><em><strong>نقطة مهمة &lt;tag&gt;</strong></em></u>'));
    assert.ok(html.includes('<table class="docx-table">'));
    assert.ok(html.includes('<th><p dir="rtl">Column A</p></th>'));
    assert.ok(html.includes('docx-page-break'));
    assert.ok(html.includes('data:image/png;base64,'));
  });
});
