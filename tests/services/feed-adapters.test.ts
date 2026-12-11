import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import { fetchRssAdapter } from '../../src/main/services/feed/adapters/rss.adapter';
import { normalizeYouTubeUrl, fetchYouTubeAdapter } from '../../src/main/services/feed/adapters/youtube.adapter';
import { fetchOjsAdapter } from '../../src/main/services/feed/adapters/ojs.adapter';
import { extractItemsWithSelector } from '../../src/main/services/feed/adapters/web-selector.adapter';
import { createFeedSyncScheduler } from '../../src/main/services/feed/sync-scheduler';
import { buildDesktopHeaders, conditionalFetchText } from '../../src/main/services/feed/http-fetch';
import { COOKIE_AUTOCONSENT_SCRIPT } from '../../src/main/services/feed/cookie-autoconsent';
import { FEED_BROWSER_MAX_CACHED_VIEWS } from '../../src/main/services/feed/feed-browser';
import { FEED_FAST_FETCH_PARTITION } from '../../src/main/services/feed/hidden-fetch-window';
import { isBlockedShieldUrl } from '../../src/main/services/shield/content-shield.service';

const SAMPLE_RSS_XML = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>New Scientist Home</title>
    <link>https://www.newscientist.com/</link>
    <item>
      <guid>ns-100</guid>
      <title>Fusion Milestone Reached</title>
      <link>https://www.newscientist.com/article/ns-100</link>
      <dc:creator>Staff Reporter</dc:creator>
      <pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate>
      <description><![CDATA[<p>Plasma containment improved.</p>]]></description>
    </item>
  </channel>
</rss>`;

const SAMPLE_YOUTUBE_ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <title>ورد الرقائق</title>
  <entry>
    <id>yt:video:abc12345</id>
    <yt:videoId>abc12345</yt:videoId>
    <title>تزكية النفوس — الدرس الأول</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc12345"/>
    <author><name>الشيخ</name></author>
    <published>2026-12-01T12:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/abc12345/hqdefault.jpg"/>
      <media:description>موعظة رقائق</media:description>
    </media:group>
  </entry>
</feed>`;

test('fetchRssAdapter parses RSS items and handles HTTP 304 Not Modified cleanly', async () => {
  let requests = 0;
  const fetcher = async (_url: string, init?: RequestInit) => {
    requests += 1;
    const headers = new Headers(init?.headers);
    if (headers.get('if-none-match') === '"etag-v1"') {
      return new Response(null, { status: 304 });
    }
    return new Response(SAMPLE_RSS_XML, {
      status: 200,
      headers: {
        'content-type': 'application/rss+xml; charset=utf-8',
        etag: '"etag-v1"',
        'last-modified': 'Thu, 03 Dec 2026 10:05:00 GMT',
      },
    });
  };

  const first = await fetchRssAdapter('https://www.newscientist.com/feed/home/', { fetcher });
  assert.equal(first.notModified, false);
  assert.equal(first.feedTitle, 'New Scientist Home');
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].guid, 'ns-100');
  assert.equal(first.etag, '"etag-v1"');

  const second = await fetchRssAdapter('https://www.newscientist.com/feed/home/', {
    fetcher,
    etag: first.etag,
    lastModified: first.lastModified,
  });
  assert.equal(second.notModified, true);
  assert.equal(second.items.length, 0);
  assert.equal(requests, 2);
});

test('YouTube adapter normalizes playlists, @handles via UULF Shorts exclusion, and extracts video thumbnails', async () => {
  const pl = await normalizeYouTubeUrl(
    'https://www.youtube.com/playlist?list=PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC',
  );
  assert.ok(pl);
  assert.equal(
    pl.feedUrl,
    'https://www.youtube.com/feeds/videos.xml?playlist_id=PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC',
  );

  const handleResolved = await normalizeYouTubeUrl('https://www.youtube.com/@scholarly', {
    excludeShorts: true,
    fetcher: async () =>
      new Response('<html><meta itemprop="channelId" content="UC1234567890ABCDEFGHIJ"></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
  });
  assert.ok(handleResolved);
  assert.equal(
    handleResolved.feedUrl,
    'https://www.youtube.com/feeds/videos.xml?playlist_id=UULF1234567890ABCDEFGHIJ',
  );

  const videos = await fetchYouTubeAdapter(pl.feedUrl, {
    fetcher: async () =>
      new Response(SAMPLE_YOUTUBE_ATOM, {
        status: 200,
        headers: { 'content-type': 'application/atom+xml' },
      }),
  });
  assert.equal(videos.items.length, 1);
  assert.equal(videos.items[0].mediaType, 'video');
  assert.equal(videos.items[0].thumbnailUrl, 'https://i.ytimg.com/vi/abc12345/hqdefault.jpg');
});

test('OJS adapter normalizes article/view links to PDF download URLs and falls back to issue archive HTML scraping', async () => {
  const archiveHtml = `
    <html><body>
      <a href="https://ijasat.com/index.php/Arabic/issue/view/12">Issue 12</a>
    </body></html>`;
  const issueHtml = `
    <html><body>
      <div class="obj_article_summary">
        <h3 class="title"><a href="https://ijasat.com/index.php/Arabic/article/view/77">بحث علمي محكم</a></h3>
        <div class="meta"><div class="authors">د. أحمد</div><div class="published">2026-11-20</div></div>
        <a class="obj_galley_link pdf" href="https://ijasat.com/index.php/Arabic/article/view/77/91">PDF</a>
      </div>
    </body></html>`;

  const res = await fetchOjsAdapter(
    'https://ijasat.com/index.php/Arabic',
    'https://ijasat.com/index.php/Arabic/gateway/plugin/WebFeedGatewayPlugin/rss2',
    null,
    {
      fetcher: async (url) => {
        if (url.includes('WebFeedGatewayPlugin')) {
          return new Response('<html>not xml</html>', { status: 404 });
        }
        if (url.includes('/issue/archive')) {
          return new Response(archiveHtml, { status: 200, headers: { 'content-type': 'text/html' } });
        }
        return new Response(issueHtml, { status: 200, headers: { 'content-type': 'text/html' } });
      },
    },
  );

  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].mediaType, 'pdf_paper');
  assert.equal(res.items[0].mediaUrl, 'https://ijasat.com/index.php/Arabic/article/download/77/91');
});

test('Cheerio web selector extracts repeating article items reliably', () => {
  const html = `
    <html><head><title>Tafsir Center</title></head><body>
      <article class="article-item">
        <h2><a href="/articles/10">مقاصد السور القرآنية</a></h2>
        <p>دراسة تحليلية في التفسير</p>
        <span class="author">باحث قرآني</span>
      </article>
      <article class="article-item">
        <h2><a href="/articles/11">التناسب البياني</a></h2>
        <p>ملخص موجز</p>
      </article>
    </body></html>`;

  const extracted = extractItemsWithSelector(html, 'https://tafsir.net/articles', {
    itemSelector: 'article.article-item',
    titleSelector: 'h2 a',
    linkSelector: 'h2 a',
    summarySelector: 'p',
    authorSelector: '.author',
  });
  assert.equal(extracted.items.length, 2);
  assert.equal(extracted.items[0].url, 'https://tafsir.net/articles/10');
  assert.equal(extracted.items[0].author, 'باحث قرآني');
});

test('createFeedSyncScheduler makes zero startup fetches and respects concurrency cap = 2', async () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    for (let i = 0; i < 4; i++) {
      repo.upsertSource({
        title: `Source ${i}`,
        url: `https://example.com/${i}`,
        feedUrl: `https://example.com/rss/${i}`,
        sourceType: 'rss',
        domainPillar: 'dunya',
        categorySlug: 'general',
      });
    }

    let calls = 0;
    let registryCalls = 0;
    let inFlight = 0;
    let maxInFlight = 0;

    const scheduler = createFeedSyncScheduler(repo, {
      idleDelayMs: 600_000,
      maxConcurrent: 2,
      fetcher: async (url: string) => {
        // KEY-616: the daily suggested-source list check runs after a refresh; count it apart from the sources.
        if (String(url).includes('/feed-registry/')) {
          registryCalls += 1;
          return new Response(null, { status: 404 });
        }
        calls += 1;
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        return new Response(SAMPLE_RSS_XML, {
          status: 200,
          headers: { 'content-type': 'application/rss+xml' },
        });
      },
    });

    scheduler.startIdleSync();
    assert.equal(calls, 0, 'Must never perform network fetches immediately at boot');
    scheduler.stop();

    const syncResult = await scheduler.refreshAll();
    assert.equal(calls, 4);
    assert.equal(registryCalls, 2, 'the source list and site recipes are checked once after the refresh');
    assert.equal(syncResult.syncedCount, 4);
    assert.ok(maxInFlight <= 2, `Expected max 2 concurrent fetches, got ${maxInFlight}`);
  } finally {
    db.close();
  }
});

test('refreshing one source while another sync runs still fetches that source (review 2026-12-07)', async () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const a = repo.upsertSource({ title: 'A', url: 'https://a.example/', feedUrl: 'https://a.example/rss', sourceType: 'rss', domainPillar: 'dunya', categorySlug: 'general' });
    const b = repo.upsertSource({ title: 'B', url: 'https://b.example/', feedUrl: 'https://b.example/rss', sourceType: 'rss', domainPillar: 'dunya', categorySlug: 'general' });
    const fetched: string[] = [];
    const scheduler = createFeedSyncScheduler(repo, {
      idleDelayMs: 600_000,
      fetcher: async (url) => {
        fetched.push(url);
        await new Promise((r) => setTimeout(r, 15));
        return new Response(SAMPLE_RSS_XML, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
      },
    });
    const first = scheduler.refreshSourceById(a.id);
    const second = scheduler.refreshSourceById(b.id);
    const sameAgain = scheduler.refreshSourceById(a.id);
    const [r1, r2] = await Promise.all([first, second, sameAgain]);
    assert.equal(r1.syncedCount, 1);
    assert.equal(r2.syncedCount, 1, 'the second source was synced, not handed the first sync result');
    assert.deepEqual(fetched.filter((u) => u.includes('a.example')).length, 1, 'a covered request does not refetch');
    assert.ok(fetched.some((u) => u.includes('b.example')));
  } finally {
    db.close();
  }
});

test('HTTP fetch hardening sends desktop Chromium headers, follows 301/302/307 redirects, and reports HTTP 403 cleanly', async () => {
  const headers = buildDesktopHeaders('application/rss+xml', { etag: '"v1"' });
  assert.ok(headers['User-Agent'].includes('Chrome/'));
  assert.equal(headers['Sec-Fetch-Dest'], 'document');
  assert.equal(headers['If-None-Match'], '"v1"');

  let hops = 0;
  const redirectRes = await conditionalFetchText('http://example.com/old-feed', {
    allowHiddenBrowserFallback: false,
    fetcher: async (url) => {
      hops += 1;
      if (url === 'http://example.com/old-feed') {
        return new Response(null, {
          status: 301,
          headers: { location: 'https://www.example.com/new-feed' },
        });
      }
      if (url === 'https://www.example.com/new-feed') {
        return new Response(null, {
          status: 307,
          headers: { location: '/final-feed.xml' },
        });
      }
      return new Response('<rss/>', {
        status: 200,
        headers: { 'content-type': 'application/rss+xml' },
      });
    },
  });
  assert.equal(redirectRes.status, 200);
  assert.equal(hops, 3);
  assert.equal(redirectRes.permanentRedirectUrl, 'https://www.example.com/new-feed');
  assert.equal(redirectRes.finalUrl, 'https://www.example.com/final-feed.xml');

  await assert.rejects(
    () =>
      conditionalFetchText('https://paywalled.example.com/rss.xml', {
        allowHiddenBrowserFallback: false,
        fetcher: async () => new Response('Forbidden', { status: 403 }),
      }),
    /http-403/,
  );

  assert.equal(FEED_BROWSER_MAX_CACHED_VIEWS, 3);
  assert.ok(COOKIE_AUTOCONSENT_SCRIPT.includes('onetrust-reject-all-handler'));
  assert.ok(COOKIE_AUTOCONSENT_SCRIPT.includes('CybotCookiebotDialogBodyButtonDecline'));
  assert.ok(COOKIE_AUTOCONSENT_SCRIPT.includes('didomi-notice-disagree-button'));
  assert.ok(COOKIE_AUTOCONSENT_SCRIPT.includes('consent.youtube.com'));
  assert.equal(FEED_FAST_FETCH_PARTITION, 'persist:baglib-feed-fastfetch');
  assert.equal(isBlockedShieldUrl('https://www.example.com/track/article-title'), false);
  assert.equal(isBlockedShieldUrl('https://track.example.com/pixel.js'), true);
  assert.equal(isBlockedShieldUrl('https://doubleclick.net/ad.js'), true);
});
