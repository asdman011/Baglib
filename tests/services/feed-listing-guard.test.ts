import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import { isListingOrHomeUrl, isListingPage, looksLikeListingHtml } from '../../src/main/services/feed/listing-guard';
import { createFeedSyncScheduler } from '../../src/main/services/feed/sync-scheduler';
import { extractItemsWithSelector } from '../../src/main/services/feed/adapters/web-selector.adapter';
import { extractArticleContent } from '../../src/main/services/feed/reader-extract';

// KEY-660: a source's homepage or a section page must never be stored as a Feed article.

const SOURCES = {
  bbc: 'https://www.bbc.com/news',
  newScientist: 'https://www.newscientist.com/',
  aljazeera: 'https://www.aljazeera.com/',
  aljazeeraAr: 'https://www.aljazeera.net/',
};

test('homepages and section pages of BBC, New Scientist and Al Jazeera are listings', () => {
  const listings: Array<[string, string]> = [
    ['https://www.bbc.com/news', SOURCES.bbc],
    ['https://www.bbc.co.uk/news', SOURCES.bbc],
    ['https://www.bbc.com/', SOURCES.bbc],
    ['https://www.bbc.co.uk/news/world', SOURCES.bbc],
    ['https://www.bbc.co.uk/news/world/middle_east', SOURCES.bbc],
    ['https://www.bbc.co.uk/news/science_and_environment', SOURCES.bbc],
    ['https://www.bbc.com/sport', SOURCES.bbc],
    ['https://www.newscientist.com/', SOURCES.newScientist],
    ['https://www.newscientist.com/subject/space/', SOURCES.newScientist],
    ['https://www.newscientist.com/section/news/', SOURCES.newScientist],
    ['https://www.aljazeera.com/', SOURCES.aljazeera],
    ['https://www.aljazeera.com/news/', SOURCES.aljazeera],
    ['https://www.aljazeera.com/middle-east/', SOURCES.aljazeera],
    ['https://www.aljazeera.com/tag/israel-palestine-conflict/', SOURCES.aljazeera],
    ['https://www.aljazeera.com/where/mozambique/', SOURCES.aljazeera],
    ['https://www.aljazeera.net/', SOURCES.aljazeeraAr],
    ['https://www.aljazeera.net/news/', SOURCES.aljazeeraAr],
    ['https://www.aljazeera.net/politics/', SOURCES.aljazeeraAr],
    ['https://www.aljazeera.net/tag/%D8%BA%D8%B2%D8%A9/', SOURCES.aljazeeraAr],
  ];
  for (const [url, source] of listings) assert.equal(isListingOrHomeUrl(url, source), true, url);
});

test('real article links of the same sources are kept', () => {
  const articles: Array<[string, string]> = [
    ['https://www.bbc.com/news/articles/c0mzx7v2y1po', SOURCES.bbc],
    ['https://www.bbc.co.uk/news/world-middle-east-67039975', SOURCES.bbc],
    ['https://www.bbc.co.uk/sport/football/articles/cx2e8w1j3yzo', SOURCES.bbc],
    ['https://www.bbc.co.uk/news/live/c4gx1n2kz3eo', SOURCES.bbc],
    ['https://www.newscientist.com/article/2459123-a-new-kind-of-black-hole-has-been-spotted/', SOURCES.newScientist],
    ['https://www.aljazeera.com/news/2026/12/13/un-says-aid-trucks-reached-gaza', SOURCES.aljazeera],
    ['https://www.aljazeera.com/features/2026/12/12/inside-the-race', SOURCES.aljazeera],
    [
      'https://www.aljazeera.net/news/2026/12/13/%D8%A7%D9%84%D8%A3%D9%85%D9%85-%D8%A7%D9%84%D9%85%D8%AA%D8%AD%D8%AF%D8%A9-%D8%AA%D9%82%D9%88%D9%84',
      SOURCES.aljazeeraAr,
    ],
    ['https://www.aljazeera.net/politics/2026/12/12/%D8%BA%D8%B2%D8%A9-%D8%A7%D9%84%D9%8A%D9%88%D9%85', SOURCES.aljazeeraAr],
  ];
  for (const [url, source] of articles) assert.equal(isListingOrHomeUrl(url, source), false, url);
});

test('other article shapes stay articles (journals, YouTube, blogs, query ids)', () => {
  assert.equal(isListingOrHomeUrl('https://ijasat.com/index.php/ijasat_ar/article/view/123'), false);
  assert.equal(isListingOrHomeUrl('https://www.youtube.com/watch?v=abc123'), false);
  assert.equal(isListingOrHomeUrl('https://example.org/?p=4512'), false);
  assert.equal(isListingOrHomeUrl('https://example.org/posts/hello-world'), false);
  assert.equal(isListingOrHomeUrl('https://www.quantamagazine.org/the-math-of-knots-20261212/'), false);
  assert.equal(isListingOrHomeUrl('https://tafsir.net/article/5521/some-title'), false);
  assert.equal(isListingOrHomeUrl('https://tafsir.net/articles/10', 'https://tafsir.net/articles'), false);
  assert.equal(isListingOrHomeUrl('https://nonrss.example.com/essays/1', 'https://nonrss.example.com/essays'), false);
  assert.equal(isListingOrHomeUrl('https://example.org/news/page/2', 'https://example.org/news'), true);
  assert.equal(isListingOrHomeUrl('not a url'), false, 'a non-web guid is not judged');
});

test('the source URL itself is always a listing, even with tracking query params', () => {
  assert.equal(isListingOrHomeUrl('https://blog.example.org/journal/', 'https://blog.example.org/journal'), true);
  assert.equal(isListingOrHomeUrl('https://blog.example.org/my-great-journal?utm_source=rss', 'https://blog.example.org/my-great-journal'), true);
  assert.equal(isListingOrHomeUrl('https://www.bbc.com/news?at_medium=RSS&at_campaign=rss', SOURCES.bbc), true);
  assert.equal(isListingOrHomeUrl('https://example.org/?p=4512', 'https://example.org/'), false);
});

function listingHtml(): string {
  const cards = Array.from({ length: 12 }, (_, i) => `<article><h3><a href="/news/${i}-story">Headline ${i}</a></h3><p>Short teaser ${i}.</p><a href="/tag/x${i}">Tag</a></article>`);
  return `<html><body><main>${cards.join('')}</main></body></html>`;
}

function articleHtml(): string {
  const para = '<p>' + 'This is a long paragraph of real article text that explains the story in detail. '.repeat(6) + '</p>';
  return `<html><body><article><h1>Title</h1>${para.repeat(8)}<h2>Background</h2>${para.repeat(4)}<a href="/a">link</a></article></body></html>`;
}

test('content check: a page of many headlines and links is a listing, an article is not', () => {
  assert.equal(looksLikeListingHtml(listingHtml()), true);
  assert.equal(looksLikeListingHtml(articleHtml()), false);
  assert.equal(looksLikeListingHtml(''), false);
  assert.equal(isListingPage({ url: 'https://www.bbc.com/news/articles/c0mzx7v2y1po', html: listingHtml() }), true);
  assert.equal(isListingPage({ url: 'https://www.bbc.com/news/articles/c0mzx7v2y1po', html: articleHtml() }), false);
});

test('cleanup hides synced homepage items but never saved, favourite, listed or annotated ones', () => {
  const repo = new FeedRepository(new Database(':memory:'));
  repo.setCleanupDays(0);
  const source = repo.upsertSource({ title: 'BBC', url: 'https://www.bbc.com/news', feedUrl: 'https://feeds.bbci.co.uk/news/rss.xml', sourceType: 'rss', domainPillar: 'dunya' });
  const now = new Date().toISOString();
  repo.upsertItems(source.id, [
    { guid: 'home', title: 'BBC News', url: 'https://www.bbc.com/news', publishedAt: now },
    { guid: 'section', title: 'World', url: 'https://www.bbc.co.uk/news/world', publishedAt: now },
    { guid: 'saved', title: 'Saved home', url: 'https://www.bbc.com/news/', publishedAt: now },
    { guid: 'fav', title: 'Fav home', url: 'https://www.bbc.com/', publishedAt: now },
    { guid: 'noted', title: 'Noted home', url: 'https://www.bbc.co.uk/news/uk', publishedAt: now },
    { guid: 'listed', title: 'Listed home', url: 'https://www.bbc.co.uk/sport', publishedAt: now },
    { guid: 'article', title: 'Article', url: 'https://www.bbc.com/news/articles/c0mzx7v2y1po', publishedAt: now },
  ]);
  const byTitle = (t: string) => repo.listItems({}).find((i) => i.title === t);
  repo.updateItemFlags(byTitle('Saved home')!.id, { isSavedLater: true });
  repo.updateItemFlags(byTitle('Fav home')!.id, { isFavorite: true });
  const list = repo.createList('Keep');
  repo.setItemInList(byTitle('Listed home')!.id, list.id, true);
  const noted = byTitle('Noted home')!.id;

  const hidden = repo.hideListingItems(isListingOrHomeUrl, new Set([noted]));
  assert.equal(hidden, 2, 'only the plain homepage and section items');
  assert.equal(byTitle('BBC News'), undefined);
  assert.equal(byTitle('World'), undefined);
  for (const t of ['Saved home', 'Fav home', 'Noted home', 'Listed home', 'Article']) assert.ok(byTitle(t), `kept ${t}`);
});

test('sync scheduler drops homepage, section, feed-url and listing-html entries', async () => {
  const repo = new FeedRepository(new Database(':memory:'));
  repo.setCleanupDays(0);
  const feedUrl = 'https://www.newscientist.com/feed/home/';
  const source = repo.upsertSource({
    title: 'New Scientist',
    url: SOURCES.newScientist,
    feedUrl,
    sourceType: 'rss',
    domainPillar: 'dunya',
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
      <channel>
        <title>New Scientist</title>
        <item><title>Home</title><link>https://www.newscientist.com/</link><guid>g1</guid></item>
        <item><title>Space</title><link>https://www.newscientist.com/subject/space/</link><guid>g2</guid></item>
        <item><title>Missing link fallback</title><link></link><guid>g3</guid></item>
        <item><title>Listing body</title><link>https://www.newscientist.com/article/2459999-listing-body/</link><guid>g4</guid><content:encoded><![CDATA[${listingHtml()}]]></content:encoded></item>
        <item><title>Real story</title><link>https://www.newscientist.com/article/2459123-a-new-kind-of-black-hole/</link><guid>g5</guid><description>Summary</description></item>
      </channel>
    </rss>`;
  const fetcher = async () => new Response(xml, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  const scheduler = createFeedSyncScheduler(repo, { fetcher, idleDelayMs: 1e9 });
  await scheduler.refreshSources([repo.getSource(source.id)!]);
  scheduler.stop();
  const stored = repo.listItems({ sourceId: source.id });
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.title, 'Real story');
});

test('web selector adapter drops section links and keeps article links', () => {
  const html = `<html><body><main>
    <article><h3><a href="https://www.bbc.co.uk/news/world">World section</a></h3></article>
    <article><h3><a href="https://www.bbc.com/news/articles/c0mzx7v2y1po">Real BBC story</a></h3></article>
  </main></body></html>`;
  const res = extractItemsWithSelector(html, 'https://www.bbc.com/news', {
    itemSelector: 'article',
    titleSelector: 'h3 a',
    linkSelector: 'a',
  });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0]?.url, 'https://www.bbc.com/news/articles/c0mzx7v2y1po');
});

test('reader extraction rejects redirect to homepage and keeps feed summary', async () => {
  const repo = new FeedRepository(new Database(':memory:'));
  const source = repo.upsertSource({
    title: 'BBC News',
    url: SOURCES.bbc,
    feedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
  });
  repo.upsertItems(source.id, [
    {
      guid: 'redir-1',
      title: 'Removed story',
      url: 'https://www.bbc.com/news/articles/c0mzx7v2y1po',
      summary: 'Original feed summary kept safely.',
      publishedAt: new Date().toISOString(),
    },
  ]);
  const item = repo.listItems({ sourceId: source.id })[0]!;
  const fetcher = async () => {
    const res = new Response(listingHtml(), { status: 200, headers: { 'content-type': 'text/html' } });
    Object.defineProperty(res, 'url', { value: 'https://www.bbc.com/news' });
    return res;
  };
  const extracted = await extractArticleContent(repo, item, { fetcher, forceRefresh: true });
  assert.match(extracted.contentHtml, /Original feed summary kept safely/);
  assert.equal(looksLikeListingHtml(extracted.contentHtml), false);
});
