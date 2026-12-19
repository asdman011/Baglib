import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as fflate from 'fflate';
import {
  downloadAndCacheCover,
  extractFeedCoverCandidates,
  persistBundledCoverFallback,
} from '../../src/main/services/feed/knowledge-bridge';
import { CoverResolverService } from '../../src/main/services/metadata/cover-resolver.service';
import { DigitalImportPipelineService } from '../../src/main/services/digital/digital-import-pipeline.service';
import { formatCoverUrl } from '../../src/renderer/utils/file-path-helper';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { WorkRepository } from '../../src/main/database/repositories/work.repository';

function createMinimalDocx(title: string): Uint8Array {
  return fflate.zipSync({
    '[Content_Types].xml': fflate.strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>'
    ),
    '_rels/.rels': fflate.strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>'
    ),
    'docProps/core.xml': fflate.strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>Test Author</dc:creator></cp:coreProperties>`
    ),
    'word/document.xml': fflate.strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${title}</w:t></w:r></w:p></w:body></w:document>`
    ),
  });
}

describe('KEY-747: Feed article covers & DOCX first-page covers', () => {
  it('extractFeedCoverCandidates extracts og:image, first article image, and thumbnailUrl in priority order', () => {
    const pageHtml = '<html><head><meta property="og:image" content="/hero.jpg"></head><body><img src="/inline.png"></body></html>';
    const bodyHtml = '<article><p>Hello</p><img src="https://cdn.example.org/first-body.png"></article>';

    const c1 = extractFeedCoverCandidates(
      { url: 'https://example.org/post/1', thumbnailUrl: 'https://example.org/thumb.jpg', contentHtml: bodyHtml },
      null,
      [pageHtml, bodyHtml]
    );
    assert.deepEqual(c1, [
      'https://example.org/hero.jpg',
      'https://cdn.example.org/first-body.png',
      'https://example.org/thumb.jpg',
    ]);

    // When og:image is absent, falls back to first article image
    const c2 = extractFeedCoverCandidates(
      { url: 'https://example.org/post/2', thumbnailUrl: null, contentHtml: bodyHtml },
      null,
      []
    );
    assert.deepEqual(c2, ['https://cdn.example.org/first-body.png']);

    // When article has no images at all, returns empty array
    const c3 = extractFeedCoverCandidates(
      { url: 'https://example.org/post/3', thumbnailUrl: null, contentHtml: '<p>Plain text article</p>' },
      null,
      []
    );
    assert.deepEqual(c3, []);
  });

  it('downloadAndCacheCover writes image bytes and returns a local filesystem path (not file://)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-cover-'));
    try {
      // Valid JPEG header bytes (>= 12 bytes)
      const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00]);
      let receivedReferer = '';
      const saved = await downloadAndCacheCover(
        ['https://example.org/lead.jpg'],
        'feed-item-42',
        tmpDir,
        {
          referer: 'https://example.org/article',
          fetcher: async (_url, init) => {
            receivedReferer = (init.headers as Record<string, string>)?.['Referer'] || '';
            return new Response(jpegBytes, { status: 200, headers: { 'content-type': 'image/jpeg' } });
          },
        }
      );
      assert.ok(saved, 'cover path should be returned');
      assert.equal(saved.startsWith('file://'), false, 'must NOT return file:// URL blocked by webSecurity');
      assert.equal(path.isAbsolute(saved), true);
      assert.equal(fs.existsSync(saved), true);
      assert.equal(receivedReferer, 'https://example.org/article');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('persistBundledCoverFallback saves the first valid bundled article image as a local cover path', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-bundled-'));
    try {
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48]);
      const saved = persistBundledCoverFallback(
        [{ originalUrl: 'https://example.org/a.png', localPath: 'OEBPS/images/1.png', mimeType: 'image/png', data: pngBytes }],
        'feed-item-99',
        tmpDir
      );
      assert.ok(saved);
      assert.equal(saved.startsWith('file://'), false);
      assert.equal(fs.existsSync(saved), true);
      assert.equal(saved.endsWith('.png'), true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('formatCoverUrl converts legacy file:/// cover URLs (including percent-encoded Arabic) to baglib-asset://', () => {
    assert.equal(
      formatCoverUrl('file:///C:/Users/me/covers/feed-1.jpg'),
      'baglib-asset://C:/Users/me/covers/feed-1.jpg'
    );
    assert.equal(
      formatCoverUrl('file:///C:/Users/me/covers/%D9%85%D9%82%D8%A7%D9%84.jpg', { thumb: true }),
      'baglib-asset://C:/Users/me/covers/مقال.jpg?thumb=1'
    );
    assert.equal(
      formatCoverUrl('file:///home/user/covers/a.png', { thumb: true }),
      'baglib-asset:///home/user/covers/a.png?thumb=1'
    );
  });

  it('CoverResolverService.extractPdfCover converts .docx files to PDF before rendering page 1', async () => {
    const calls: string[] = [];
    const resolver = new CoverResolverService(
      async (pdfPath, page) => {
        calls.push(`render:${pdfPath}:${page}`);
        return { coverUrl: 'C:/covers/docx-page-1.jpg', currentPage: page, totalPages: 4, documentPages: 4 };
      },
      async (docxPath) => {
        calls.push(`docxToPdf:${docxPath}`);
        return { pdfPath: 'C:/cache/converted.pdf' };
      }
    );

    const result = await resolver.extractPdfCover('C:/docs/notes.docx', 1);
    assert.equal(result.verified, true);
    assert.equal(result.coverUrl, 'C:/covers/docx-page-1.jpg');
    assert.deepEqual(calls, ['docxToPdf:C:/docs/notes.docx', 'render:C:/cache/converted.pdf:1']);
  });

  it('DigitalImportPipelineService imports a .docx file with a first-page cover from its converted PDF', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-docx-import-'));
    process.env.BAGLIB_DATA_DIR = tmpDir;
    const { getDatabase, closeDatabase } = await import('../../src/main/database/connection');
    try {
      const db = getDatabase();
      runMigrations(db, migrations);
      const repo = new WorkRepository(db);

      const docxPath = path.join(tmpDir, 'study-notes.docx');
      fs.writeFileSync(docxPath, createMinimalDocx('مذكرة الإحصاء الرياضي'));

      const fakeCoverPath = path.join(tmpDir, 'docx-p1.jpg');
      fs.writeFileSync(fakeCoverPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0]));

      const seen: string[] = [];
      const pipeline = new DigitalImportPipelineService(
        repo,
        undefined,
        undefined,
        undefined,
        undefined,
        async (pdfPath) => {
          seen.push(`pdfCover:${pdfPath}`);
          return { coverUrl: fakeCoverPath, documentPages: 7 };
        },
        async (srcDocx) => {
          seen.push(`docx2pdf:${srcDocx}`);
          return { pdfPath: path.join(tmpDir, 'converted.pdf') };
        }
      );

      const imported = await pipeline.importFile({ filePath: docxPath });
      assert.equal(imported.success, true);
      assert.equal(imported.format, 'DOCX');
      assert.ok(imported.workId);
      assert.equal(imported.extractedMetadata?.hasCover, true);
      assert.deepEqual(seen, [
        `docx2pdf:${docxPath}`,
        `pdfCover:${path.join(tmpDir, 'converted.pdf')}`,
      ]);

      const stored = repo.getById(imported.workId!);
      assert.ok(stored);
      assert.equal(stored.coverImage, fakeCoverPath);
      assert.equal(stored.pagesCount, 7);

      // Even if DOCX cover conversion fails, DOCX import still succeeds cleanly without crashing
      const docxPath2 = path.join(tmpDir, 'fallback-notes.docx');
      fs.writeFileSync(docxPath2, createMinimalDocx('Fallback Doc'));
      const fallbackPipeline = new DigitalImportPipelineService(
        repo,
        undefined,
        undefined,
        undefined,
        undefined,
        async () => ({ coverUrl: fakeCoverPath }),
        async () => {
          throw new Error('conversion unavailable');
        }
      );
      const imported2 = await fallbackPipeline.importFile({ filePath: docxPath2 });
      assert.equal(imported2.success, true);
      assert.equal(imported2.format, 'DOCX');
    } finally {
      closeDatabase();
      delete process.env.BAGLIB_DATA_DIR;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
