import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FEED_LISTING_CLEANUP_META, FeedRepository } from '../../src/main/services/feed/feed-db';
import {
  isCleanupListingItem,
  isListingOrHomeUrl,
  isListingPage,
  looksLikeListingHtml,
  shouldDropSyncedItem,
} from '../../src/main/services/feed/listing-guard';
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

test('media and document file links are never listings', () => {
  const mediaFiles = [
    'https://cdn.example.com/audio/episode42.mp3',
    'https://cdn.example.com/audio/episode42.m4a',
    'https://cdn.example.com/video/lecture.mp4',
    'https://example.org/papers/manuscript.pdf',
    'https://example.org/books/tafsir.epub',
    'https://cdn.example.com/Episode42.MP3',
    'https://example.org/notes/summary.txt',
  ];
  for (const url of mediaFiles) {
    assert.equal(isListingOrHomeUrl(url, 'https://example.org/'), false, url);
  }
  assert.equal(isListingOrHomeUrl('https://example.org/news/index.html', 'https://example.org/'), true);
  assert.equal(isListingOrHomeUrl('https://example.org/feed.xml', 'https://example.org/feed.xml'), true);
});

test('video and audio hosts keep content items and only flag bare home or channel pages', () => {
  const kept = [
    'https://www.youtube.com/watch?v=abcdefgh',
    'https://www.youtube.com/shorts/abcdefgh',
    'https://www.youtube.com/live/abcdefgh',
    'https://youtu.be/abcdefgh',
    'https://vimeo.com/123456789',
    'https://vimeo.com/channels/staffpicks/123456789',
    'https://open.spotify.com/episode/abcdefgh',
    'https://open.spotify.com/track/abcdefgh',
    'https://soundcloud.com/artist/episode',
    'https://on.soundcloud.com/abcde',
    'https://podcasts.apple.com/us/podcast/my-show/id123456?i=10006123',
    'https://podcasts.apple.com/us/podcast/my-show/id123456',
  ];
  for (const url of kept) {
    assert.equal(isListingOrHomeUrl(url), false, `expected kept: ${url}`);
  }

  const listings = [
    'https://www.youtube.com/',
    'https://www.youtube.com/@SomeChannel',
    'https://www.youtube.com/channel/UCabcdefgh',
    'https://www.youtube.com/shorts/',
    'https://youtu.be/',
    'https://vimeo.com/',
    'https://vimeo.com/somechannel',
    'https://vimeo.com/channels/staffpicks',
    'https://open.spotify.com/',
    'https://open.spotify.com/show/abcdefgh',
    'https://soundcloud.com/',
    'https://soundcloud.com/someartist',
    'https://podcasts.apple.com/',
    'https://podcasts.apple.com/us/channel/my-channel/id123456',
  ];
  for (const url of listings) {
    assert.equal(isListingOrHomeUrl(url), true, `expected listing: ${url}`);
  }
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

function digestHtml(): string {
  const sections = Array.from(
    { length: 8 },
    (_, i) =>
      `<h3><a href="https://external.example.org/story-${i}">Digest item ${i + 1}</a></h3>` +
      `<p>Brief note on item ${i + 1} with a <a href="https://external.example.org/ref-${i}">source link</a>.</p>`,
  );
  return `<html><body><article><h1>Weekly Digest</h1>${sections.join('')}</article></body></html>`;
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

test('podcast and video sources skip the URL check entirely during sync', () => {
  const ytSource = {
    url: 'https://www.youtube.com/@SomeChannel',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC123',
    sourceType: 'youtube_playlist',
    categorySlug: 'videos',
  };
  assert.equal(
    shouldDropSyncedItem({ url: 'https://www.youtube.com/shorts/abcdefgh', mediaType: 'video' }, ytSource),
    false,
  );
  assert.equal(
    shouldDropSyncedItem({ url: 'https://www.youtube.com/@SomeChannel', mediaType: 'video' }, ytSource),
    false,
  );

  const podcastSource = {
    url: 'https://podcast.example.org/',
    feedUrl: 'https://podcast.example.org/feed.xml',
    sourceType: 'rss',
    categorySlug: 'podcasts',
  };
  assert.equal(
    shouldDropSyncedItem({ url: 'https://podcast.example.org/latest', mediaType: 'article' }, podcastSource),
    false,
  );
  assert.equal(
    shouldDropSyncedItem(
      { url: 'https://example.org/latest', mediaType: 'audio' },
      { url: 'https://example.org/', feedUrl: 'https://example.org/rss', sourceType: 'rss', categorySlug: 'general' },
    ),
    false,
  );
});

test('digest article with 8 short h3 sections is kept during sync', async () => {
  const repo = new FeedRepository(new Database(':memory:'));
  repo.setCleanupDays(0);
  const source = repo.upsertSource({
    title: 'Weekly Newsletter',
    url: 'https://newsletter.example.org/',
    feedUrl: 'https://newsletter.example.org/feed.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
      <channel>
        <title>Weekly Newsletter</title>
        <item>
          <title>Weekly Digest #42</title>
          <link>https://newsletter.example.org/issues/2026-12-13-weekly-digest</link>
          <guid>digest-42</guid>
          <content:encoded><![CDATA[${digestHtml()}]]></content:encoded>
        </item>
      </channel>
    </rss>`;
  const fetcher = async () => new Response(xml, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  const scheduler = createFeedSyncScheduler(repo, { fetcher, idleDelayMs: 1e9 });
  await scheduler.refreshSources([repo.getSource(source.id)!]);
  scheduler.stop();

  const stored = repo.listItems({ sourceId: source.id });
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.title, 'Weekly Digest #42');
});

test('one-time cleanup hides only same-host homepage, feed URL and pure section items, logs count, and runs once per profile', () => {
  const repo = new FeedRepository(new Database(':memory:'));
  repo.setCleanupDays(0);
  const source = repo.upsertSource({
    title: 'BBC',
    url: 'https://www.bbc.com/news',
    feedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
  });
  const ytSource = repo.upsertSource({
    title: 'YT Channel',
    url: 'https://www.youtube.com/@SomeChannel',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC123',
    sourceType: 'youtube_playlist',
    domainPillar: 'dunya',
  });
  const now = new Date().toISOString();
  repo.upsertItems(source.id, [
    { guid: 'home', title: 'BBC News', url: 'https://www.bbc.com/news', publishedAt: now },
    { guid: 'feed', title: 'BBC Feed', url: 'https://feeds.bbci.co.uk/news/rss.xml', publishedAt: now },
    { guid: 'section', title: 'World', url: 'https://www.bbc.com/news/world', publishedAt: now },
    { guid: 'other-host', title: 'Other host section', url: 'https://other.example.org/world', publishedAt: now },
    { guid: 'podcast-mp3', title: 'Podcast episode', url: 'https://cdn.example.com/audio/episode42.mp3', publishedAt: now },
    { guid: 'yt-short', title: 'YouTube short', url: 'https://www.youtube.com/shorts/abcdefgh', publishedAt: now },
    { guid: 'saved', title: 'Saved home', url: 'https://www.bbc.com/news/', publishedAt: now },
    { guid: 'fav', title: 'Fav home', url: 'https://www.bbc.com/', publishedAt: now },
    { guid: 'noted', title: 'Noted home', url: 'https://www.bbc.com/news/uk', publishedAt: now },
    { guid: 'listed', title: 'Listed home', url: 'https://www.bbc.com/sport', publishedAt: now },
    { guid: 'article', title: 'Article', url: 'https://www.bbc.com/news/articles/c0mzx7v2y1po', publishedAt: now },
  ]);
  repo.upsertItems(ytSource.id, [
    { guid: 'yt-1', title: 'Short from YT source', url: 'https://www.youtube.com/shorts/abcdefgh', mediaType: 'video', publishedAt: now },
  ]);
  const byTitle = (t: string) => repo.listItems({}).find((i) => i.title === t);
  repo.updateItemFlags(byTitle('Saved home')!.id, { isSavedLater: true });
  repo.updateItemFlags(byTitle('Fav home')!.id, { isFavorite: true });
  const list = repo.createList('Keep');
  repo.setItemInList(byTitle('Listed home')!.id, list.id, true);
  const noted = byTitle('Noted home')!.id;

  const logs: string[] = [];
  const hidden = repo.hideListingItemsOnce(isCleanupListingItem, new Set([noted]), (m) => logs.push(m));
  assert.equal(hidden, 3, 'only same-host homepage, feed URL and pure section items');
  assert.equal(logs.length, 1);
  assert.match(logs[0]!, /3/);
  assert.equal(repo.getMeta<boolean>(FEED_LISTING_CLEANUP_META, false), true);
  assert.equal(byTitle('BBC News'), undefined);
  assert.equal(byTitle('BBC Feed'), undefined);
  assert.equal(byTitle('World'), undefined);
  for (const t of [
    'Other host section',
    'Podcast episode',
    'YouTube short',
    'Short from YT source',
    'Saved home',
    'Fav home',
    'Noted home',
    'Listed home',
    'Article',
  ]) {
    assert.ok(byTitle(t), `kept ${t}`);
  }

  // Second run on the same profile must be a no-op even if a new listing item exists.
  repo.upsertItems(source.id, [
    { guid: 'later-home', title: 'Later home', url: 'https://www.bbc.com/', publishedAt: now },
  ]);
  const secondHidden = repo.hideListingItemsOnce(isCleanupListingItem, new Set([noted]), (m) => logs.push(m));
  assert.equal(secondHidden, 0);
  assert.equal(logs.length, 1, 'did not run or log a second time');
  assert.ok(byTitle('Later home'), 'second call did not hide items');
});

test('sync scheduler drops homepage, section, feed-url and same-host non-article listing-html entries', async () => {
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
        <item><title>Listing body</title><link>https://www.newscientist.com/a/b/c/d</link><guid>g4</guid><content:encoded><![CDATA[${listingHtml()}]]></content:encoded></item>
        <item><title>Podcast episode</title><link>https://cdn.example.com/audio/episode42.mp3</link><guid>g5</guid><description>Audio</description></item>
        <item><title>Real story</title><link>https://www.newscientist.com/article/2459123-a-new-kind-of-black-hole/</link><guid>g6</guid><description>Summary</description></item>
      </channel>
    </rss>`;
  const fetcher = async () => new Response(xml, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  const scheduler = createFeedSyncScheduler(repo, { fetcher, idleDelayMs: 1e9 });
  await scheduler.refreshSources([repo.getSource(source.id)!]);
  scheduler.stop();
  const stored = repo.listItems({ sourceId: source.id });
  assert.equal(stored.length, 2);
  assert.deepEqual(
    stored.map((s) => s.title).sort(),
    ['Podcast episode', 'Real story'],
  );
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
