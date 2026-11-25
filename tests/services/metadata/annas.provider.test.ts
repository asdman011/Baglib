import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { annasProvider, AnnasProvider } from '../../../src/main/services/metadata/annas.provider';

describe("Anna's Archive Provider", () => {
  const provider = new AnnasProvider();

  describe('HTML Card Parsing and Extraction', () => {
    it('parses valid Anna Archive HTML cards into structured records', () => {
      const sampleHtml = `
        <div class="search-results">
          <a href="/md5/a1b2c3d4e5f60718293a4b5c6d7e8f90" class="custom-a block mr-2 sm:mr-4 hover:opacity-80">
            <img src="/covers/a1b2c3d4e5f60718293a4b5c6d7e8f90.jpg" />
          </a>
          <div class="max-w-full">
            <h3 class="font-bold">Clean Architecture: A Craftsman Guide</h3>
            <span class="italic">Robert C. Martin</span>
            <div class="text-gray-800">English [en] · EPUB · 14.2MB · 2017</div>
            <a href="/md5/a1b2c3d4e5f60718293a4b5c6d7e8f90">View</a>
          </div>

          <a href="/md5/11223344556677889900aabbccddeeff" class="custom-a block mr-2 sm:mr-4 hover:opacity-80">
            <img src="https://cdn.annas.org/covers/1122.jpg" />
          </a>
          <div class="max-w-full">
            <h3 class="font-bold">Designing Data-Intensive Applications</h3>
            <span class="italic">Martin Kleppmann</span>
            <div class="text-gray-800">English [en] · PDF · 8.5MB · 2016</div>
            <a href="/md5/11223344556677889900aabbccddeeff">View</a>
          </div>
        </div>
      `;

      const results = provider.parseHtml(sampleHtml, 'https://annas-archive.gl', 10);
      assert.strictEqual(results.length, 2);

      // First item
      assert.strictEqual(results[0]?.title, 'Clean Architecture: A Craftsman Guide');
      assert.strictEqual(results[0]?.author, 'Robert C. Martin');
      assert.strictEqual(results[0]?.format, 'EPUB');
      assert.strictEqual(results[0]?.fileSize, '14.2MB');
      assert.strictEqual(results[0]?.year, 2017);
      assert.strictEqual(results[0]?.md5, 'a1b2c3d4e5f60718293a4b5c6d7e8f90');
      assert.strictEqual(results[0]?.detailUrl, 'https://annas-archive.gl/md5/a1b2c3d4e5f60718293a4b5c6d7e8f90');

      // Second item
      assert.strictEqual(results[1]?.title, 'Designing Data-Intensive Applications');
      assert.strictEqual(results[1]?.author, 'Martin Kleppmann');
      assert.strictEqual(results[1]?.format, 'PDF');
      assert.strictEqual(results[1]?.fileSize, '8.5MB');
      assert.strictEqual(results[1]?.year, 2016);
      assert.strictEqual(results[1]?.coverUrl, 'https://cdn.annas.org/covers/1122.jpg');
    });

    it('parses the live card layout (cover link first, title link second) — KEY-462', () => {
      // Shape of the live search page observed 2026-11-25; the old parser returned the cover markup as the title.
      const card = (md5: string, title: string, author: string, publisher: string, meta: string) => `
        <div class="flex  pt-3 pb-3 border-b last:border-b-0 border-gray-100">
          <a href="/md5/${md5}" class="custom-a block mr-2 sm:mr-4 hover:opacity-80">
            <div class="w-20"><img class="w-full" src="https://archive.org/download/x/__ia_thumb.jpg" alt="">
              <div class="hidden js-aarecord-list-fallback-cover"><div class="font-bold" data-content="${title}"></div><div class="font-bold" data-content="${author}"></div></div>
            </div>
          </a>
          <div class="max-w-full overflow-hidden flex flex-col justify-around"><div>
            <div class="text-[9px] text-gray-500 font-mono">ia/file.pdf</div>
            <a href="/md5/${md5}" class="line-clamp-[3] js-vim-focus custom-a font-semibold text-lg">${title}</a><a href="/search?q=a" class="block custom-a text-sm"><span class="icon-[mdi--user-edit] text-base align-sub"></span> ${author}</a><a href="/search?q=p" class="block custom-a text-sm"><span class="icon-[mdi--company] text-base align-sub"></span> ${publisher}</a>
          </div>
          <div class="text-gray-800 font-semibold text-sm">${meta} · <a href="#">Save<script>var x = '<a href="/md5/ffffffffffffffffffffffffffffffff">x</a>';</script></a></div>
          <div class="hidden">base score: 1</div></div>
        </div>`;
      const html = card('e27f46860de65ba2be6e2b11ac3d2a98', 'Muqaddimah - Volume 1: An Introduction to History', 'Franz Rosenthal, Ibn Khaldun', 'Independently Published, 2020', 'English [en] · PDF · 18.6MB · 2020 · 📗&nbsp;Book (unknown) · 🚀/ia/zlib')
        + card('0e3b89595e1d41b3991912c56f604ca2', 'مقدمة ابن خلدون', 'عبد الرحمن بن خلدون', 'دار الفكر, 2004', 'Arabic [ar] · EPUB · 2.4MB · 2004 · 📘 Book (non-fiction) · Description mentions English [en] translations');
      const results = provider.parseHtml(html, 'https://annas-archive.gl', 10);
      assert.deepStrictEqual(results.map(r => [r.md5, r.title, r.author, r.publisher, r.format, r.fileSize, r.year, r.language]), [
        ['e27f46860de65ba2be6e2b11ac3d2a98', 'Muqaddimah - Volume 1: An Introduction to History', 'Franz Rosenthal, Ibn Khaldun', 'Independently Published', 'PDF', '18.6MB', 2020, 'English'],
        ['0e3b89595e1d41b3991912c56f604ca2', 'مقدمة ابن خلدون', 'عبد الرحمن بن خلدون', 'دار الفكر', 'EPUB', '2.4MB', 2004, 'Arabic'],
      ]);
      assert.equal(results[0]?.coverUrl, 'https://archive.org/download/x/__ia_thumb.jpg');
    });

    it('returns empty array when HTML contains no cards', () => {
      const results = provider.parseHtml('<html><body>No records found</body></html>', 'https://annas-archive.gl');
      assert.deepStrictEqual(results, []);
    });

    it('respects maxResults limit', () => {
      const repeatedHtml = `
        <a href="/md5/11111111111111111111111111111111"></a><h3>Book 1</h3><div class="meta">PDF · 1MB</div>
        <a href="/md5/22222222222222222222222222222222"></a><h3>Book 2</h3><div class="meta">PDF · 2MB</div>
        <a href="/md5/33333333333333333333333333333333"></a><h3>Book 3</h3><div class="meta">PDF · 3MB</div>
      `;
      const results = provider.parseHtml(repeatedHtml, 'https://annas-archive.gl', 2);
      assert.strictEqual(results.length, 2);
    });
  });
});
