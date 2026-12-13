import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import { normalizeArticleUrl, saveBrowserPageAsArticle } from '../../src/main/services/feed/save-page';

// KEY-661: "Save page as article" in the integrated browser -> Read later list.

function sampleArticleHtml(title = 'A Deep Look at Quantum Knots'): string {
  const para =
    '<p>' +
    'Researchers have discovered a new invariant that connects knot theory to quantum computation in unexpected ways. '.repeat(5) +
    '</p>';
  return `<!doctype html>
    <html>
      <head>
        <title>${title}</title>
        <meta property="og:site_name" content="Example Science" />
        <meta property="og:image" content="https://example.org/images/knot.jpg" />
        <meta name="author" content="Dr. Amina Noor" />
      </head>
      <body>
        <article>
          <h1>${title}</h1>
          ${para.repeat(5)}
        </article>
      </body>
    </html>`;
}

function sampleListingHtml(): string {
  const cards = Array.from(
    { length: 12 },
    (_, i) => `<article><h3><a href="/news/${i}-story">Headline ${i}</a></h3><p>Short teaser ${i}.</p><a href="/tag/t${i}">Tag</a></article>`,
  );
  return `<!doctype html><html><head><title>Front Page</title></head><body><main>${cards.join('')}</main></body></html>`;
}

test('saves an open article page into Read later without cluttering subscribed sources', async () => {
  const repo = new FeedRepository(new Database(':memory:'));
  const url = 'https://www.bbc.com/news/articles/c0mzx7v2y1po';
  const res = await saveBrowserPageAsArticle(repo, {
    url,
    title: 'Quantum Knots',
    html: sampleArticleHtml('Quantum Knots'),
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.status, 'saved');
  assert.equal(res.item.isSavedLater, true);
  assert.equal(res.item.url, url);
  assert.equal(res.item.sourceTitle, 'Example Science');
  assert.ok((res.item.contentHtml || '').includes('knot theory'));
  assert.equal(res.item.thumbnailUrl, 'https://example.org/images/knot.jpg');

  const savedLater = repo.listItems({ smartView: 'saved_later' });
  assert.equal(savedLater.length, 1);
  assert.equal(savedLater[0]?.id, res.item.id);
  assert.equal(repo.getCounts().savedCount, 1);
  assert.equal(repo.listSources(false).length, 0, 'synthetic saved-browser source stays out of sidebar sources');
});

test('saving the same URL twice (even with tracking params) does not create a duplicate', async () => {
  const repo = new FeedRepository(new Database(':memory:'));
  const url1 = 'https://www.bbc.com/news/articles/c0mzx7v2y1po';
  const url2 = 'https://bbc.com/news/articles/c0mzx7v2y1po/?utm_source=twitter&at_medium=RSS#top';

  const first = await saveBrowserPageAsArticle(repo, { url: url1, html: sampleArticleHtml() });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.status, 'saved');

  const second = await saveBrowserPageAsArticle(repo, { url: url2, html: sampleArticleHtml() });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.status, 'already_saved');
  assert.equal(second.item.id, first.item.id);
  assert.equal(repo.listItems({ smartView: 'saved_later' }).length, 1);
});

test('saving an already-synced Feed article promotes it into Read later without duplicating', async () => {
  const repo = new FeedRepository(new Database(':memory:'));
  const source = repo.upsertSource({
    title: 'BBC News',
    url: 'https://www.bbc.com/news',
    feedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
  });
  const url = 'https://www.bbc.com/news/articles/c0mzx7v2y1po';
  repo.upsertItems(source.id, [{ guid: 'bbc-1', title: 'Synced Story', url, summary: 'Short summary' }]);
  const existing = repo.listItems({ sourceId: source.id })[0]!;
  assert.equal(existing.isSavedLater, false);

  const res = await saveBrowserPageAsArticle(repo, { url, html: sampleArticleHtml('Synced Story') });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.status, 'saved');
  assert.equal(res.item.id, existing.id);
  assert.equal(res.item.isSavedLater, true);
  assert.equal(repo.listItems({ sourceId: source.id }).length, 1);
});

test('reuses an existing subscribed source on the same host when saving a new article', async () => {
  const repo = new FeedRepository(new Database(':memory:'));
  const source = repo.upsertSource({
    title: 'Al Jazeera',
    url: 'https://www.aljazeera.com/',
    feedUrl: 'https://www.aljazeera.com/xml/rss/all.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
  });
  const url = 'https://www.aljazeera.com/news/2026/12/13/new-regional-agreement-signed';
  const res = await saveBrowserPageAsArticle(repo, { url, html: sampleArticleHtml('Regional Agreement') });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.item.sourceId, source.id);
  assert.equal(res.item.sourceTitle, 'Al Jazeera');
});

test('refuses to save homepages, section pages and listing-HTML pages', async () => {
  const repo = new FeedRepository(new Database(':memory:'));

  const homeRes = await saveBrowserPageAsArticle(repo, {
    url: 'https://www.bbc.com/news',
    html: sampleArticleHtml(),
  });
  assert.deepEqual(homeRes, { ok: false, reason: 'listing_page' });

  const sectionRes = await saveBrowserPageAsArticle(repo, {
    url: 'https://www.aljazeera.net/politics/',
    html: sampleArticleHtml(),
  });
  assert.deepEqual(sectionRes, { ok: false, reason: 'listing_page' });

  const htmlListingRes = await saveBrowserPageAsArticle(repo, {
    url: 'https://www.bbc.com/news/articles/c0mzx7v2y1po',
    html: sampleListingHtml(),
  });
  assert.deepEqual(htmlListingRes, { ok: false, reason: 'listing_page' });

  assert.equal(repo.listItems({ smartView: 'saved_later' }).length, 0);
});

test('fetches over HTTP when html is omitted and rejects invalid URLs or homepage redirects', async () => {
  const repo = new FeedRepository(new Database(':memory:'));

  const badUrl = await saveBrowserPageAsArticle(repo, { url: 'javascript:alert(1)' });
  assert.deepEqual(badUrl, { ok: false, reason: 'invalid_url' });

  const redirectFetcher = async () => {
    const r = new Response(sampleListingHtml(), { status: 200, headers: { 'content-type': 'text/html' } });
    Object.defineProperty(r, 'url', { value: 'https://www.bbc.com/news' });
    return r;
  };
  const redirected = await saveBrowserPageAsArticle(repo, {
    url: 'https://www.bbc.com/news/articles/c0mzx7v2y1po',
    fetcher: redirectFetcher,
  });
  assert.deepEqual(redirected, { ok: false, reason: 'listing_page' });

  const okFetcher = async () => new Response(sampleArticleHtml('Fetched Story'), { status: 200, headers: { 'content-type': 'text/html' } });
  const fetched = await saveBrowserPageAsArticle(repo, {
    url: 'https://www.newscientist.com/article/2459123-fetched-story/',
    fetcher: okFetcher,
  });
  assert.equal(fetched.ok, true);
  if (!fetched.ok) return;
  assert.equal(fetched.status, 'saved');
  assert.equal(fetched.item.isSavedLater, true);
});

test('normalizeArticleUrl strips tracking parameters, hash, trailing slash and www', () => {
  assert.equal(
    normalizeArticleUrl('https://www.BBC.co.uk/news/articles/c0abc123/?at_medium=RSS&utm_campaign=x#frag'),
    'bbc.co.uk/news/articles/c0abc123',
  );
});
