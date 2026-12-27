import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  thumbnailCacheKey,
  thumbnailCachePath,
  isThumbnailableImagePath,
  getOrCreateCoverThumbnail,
  COVER_THUMB_WIDTH,
  COVER_THUMB_QUALITY,
  COVER_THUMB_SMALL_WIDTH,
  thumbnailWidthFromQuery,
} from '../../src/main/services/cover-thumbnail.service';
import { formatCoverUrl } from '../../src/renderer/utils/file-path-helper';

describe('KEY-746 Cover Thumbnail Service & URL helper', () => {
  it('produces deterministic sha1 cache keys that change on path, size, or mtime changes', () => {
    const k1 = thumbnailCacheKey('C:/covers/a.jpg', 12000, 1700000000123);
    const k2 = thumbnailCacheKey('C:/covers/a.jpg', 12000, 1700000000123);
    const kDiffPath = thumbnailCacheKey('C:/covers/b.jpg', 12000, 1700000000123);
    const kDiffSize = thumbnailCacheKey('C:/covers/a.jpg', 12001, 1700000000123);
    const kDiffMtime = thumbnailCacheKey('C:/covers/a.jpg', 12000, 1700000001000);

    assert.equal(k1, k2);
    assert.match(k1, /^[0-9a-f]{40}$/u);
    assert.notEqual(k1, kDiffPath);
    assert.notEqual(k1, kDiffSize);
    assert.notEqual(k1, kDiffMtime);
    assert.equal(
      thumbnailCachePath('/tmp/thumbs', 'C:/covers/a.jpg', 12000, 1700000000123),
      path.join('/tmp/thumbs', `${k1}.jpg`)
    );
  });

  it('generates thumbnail once, serves from disk cache on subsequent requests, and invalidates on file change', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baglib-thumb-test-'));
    try {
      const srcPath = path.join(tmpRoot, 'cover.png');
      const thumbsDir = path.join(tmpRoot, 'thumbs');
      await fs.writeFile(srcPath, Buffer.from('original-image-bytes'));

      let resizeCalls = 0;
      const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
      const resizeImage = (_src: string, width: number, quality: number) => {
        resizeCalls += 1;
        assert.equal(width, COVER_THUMB_WIDTH);
        assert.equal(quality, COVER_THUMB_QUALITY);
        return fakeJpeg;
      };

      const first = await getOrCreateCoverThumbnail(srcPath, { thumbsDir, resizeImage });
      assert.ok(first);
      assert.equal(first.cached, false);
      assert.equal(first.mimeType, 'image/jpeg');
      assert.equal(resizeCalls, 1);
      const written = await fs.readFile(first.path);
      assert.deepEqual(written, fakeJpeg);

      // Second request hits cache without invoking resizer
      const second = await getOrCreateCoverThumbnail(srcPath, { thumbsDir, resizeImage });
      assert.ok(second);
      assert.equal(second.cached, true);
      assert.equal(second.path, first.path);
      assert.equal(resizeCalls, 1);

      // Modifying file content changes size/mtime -> new cache key & regenerates
      await fs.writeFile(srcPath, Buffer.from('updated-image-bytes-longer-content'));
      const third = await getOrCreateCoverThumbnail(srcPath, { thumbsDir, resizeImage });
      assert.ok(third);
      assert.equal(third.cached, false);
      assert.notEqual(third.path, first.path);
      assert.equal(resizeCalls, 2);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('KEY-859: a small list icon is made and kept apart from the card size', async () => {
    assert.equal(thumbnailWidthFromQuery('1'), COVER_THUMB_WIDTH);
    assert.equal(thumbnailWidthFromQuery('small'), COVER_THUMB_SMALL_WIDTH);
    assert.equal(thumbnailWidthFromQuery('9000'), null);
    assert.equal(formatCoverUrl('C:\\covers\\book.jpg', { thumb: 'small' }), 'baglib-asset://C:/covers/book.jpg?thumb=small');
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baglib-thumb-small-'));
    try {
      const srcPath = path.join(tmpRoot, 'cover.png'), thumbsDir = path.join(tmpRoot, 'thumbs'), widths: number[] = [];
      await fs.writeFile(srcPath, Buffer.from('original'));
      const resizeImage = (_src: string, width: number) => { widths.push(width); return Buffer.from([0xff, 0xd8, width % 256]); };
      const card = await getOrCreateCoverThumbnail(srcPath, { thumbsDir, resizeImage });
      const icon = await getOrCreateCoverThumbnail(srcPath, { thumbsDir, resizeImage, width: COVER_THUMB_SMALL_WIDTH });
      assert.deepEqual(widths, [COVER_THUMB_WIDTH, COVER_THUMB_SMALL_WIDTH]);
      assert.notEqual(card?.path, icon?.path);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('falls back cleanly (returns null) when source is missing, unsupported extension, or resizer fails', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baglib-thumb-fallback-'));
    try {
      const thumbsDir = path.join(tmpRoot, 'thumbs');

      // Missing file
      const missing = await getOrCreateCoverThumbnail(path.join(tmpRoot, 'missing.jpg'), {
        thumbsDir,
        resizeImage: () => Buffer.from([0xff, 0xd8]),
      });
      assert.equal(missing, null);

      // Non-raster / unsupported extensions (PDF, SVG, TXT)
      const pdfFile = path.join(tmpRoot, 'book.pdf');
      const svgFile = path.join(tmpRoot, 'icon.svg');
      await fs.writeFile(pdfFile, Buffer.from('%PDF-1.4'));
      await fs.writeFile(svgFile, Buffer.from('<svg></svg>'));
      assert.equal(isThumbnailableImagePath(pdfFile), false);
      assert.equal(isThumbnailableImagePath(svgFile), false);
      assert.equal(await getOrCreateCoverThumbnail(pdfFile, { thumbsDir }), null);
      assert.equal(await getOrCreateCoverThumbnail(svgFile, { thumbsDir }), null);

      // Resizer throws or returns null / empty buffer
      const corruptImg = path.join(tmpRoot, 'corrupt.jpg');
      await fs.writeFile(corruptImg, Buffer.from('not-really-a-jpeg'));
      assert.equal(await getOrCreateCoverThumbnail(corruptImg, { thumbsDir, resizeImage: () => null }), null);
      assert.equal(await getOrCreateCoverThumbnail(corruptImg, { thumbsDir, resizeImage: () => Buffer.alloc(0) }), null);
      assert.equal(
        await getOrCreateCoverThumbnail(corruptImg, {
          thumbsDir,
          resizeImage: () => {
            throw new Error('decode failed');
          },
        }),
        null
      );
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('formatCoverUrl appends thumb=1 only for local baglib-asset URLs when thumb is requested', () => {
    assert.equal(formatCoverUrl('C:\\covers\\book.jpg'), 'baglib-asset://C:/covers/book.jpg');
    assert.equal(formatCoverUrl('C:\\covers\\book.jpg', { thumb: true }), 'baglib-asset://C:/covers/book.jpg?thumb=1');
    assert.equal(formatCoverUrl('baglib-asset://C:/covers/book.jpg', { thumb: true }), 'baglib-asset://C:/covers/book.jpg?thumb=1');
    assert.equal(formatCoverUrl('baglib-asset://C:/covers/book.jpg?thumb=1', { thumb: true }), 'baglib-asset://C:/covers/book.jpg?thumb=1');
    // Remote and inline URLs must stay untouched
    assert.equal(formatCoverUrl('https://example.com/cover.jpg', { thumb: true }), 'https://example.com/cover.jpg');
    assert.equal(formatCoverUrl('http://example.com/cover.jpg', { thumb: true }), 'http://example.com/cover.jpg');
    assert.equal(formatCoverUrl('data:image/png;base64,AA', { thumb: true }), 'data:image/png;base64,AA');
    assert.equal(formatCoverUrl('blob:http://localhost/123', { thumb: true }), 'blob:http://localhost/123');
  });
});
