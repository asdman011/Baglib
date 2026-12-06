import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import {
  applyCatalogAndRecipesMerge,
  loadBundledManifests,
} from '../../src/main/services/feed/registry';
import {
  detectArticleListSelector,
  previewWebSelector,
  resolveFeedSource,
} from '../../src/main/services/feed/resolver';
import { extractItemsWithSelector } from '../../src/main/services/feed/adapters/web-selector.adapter';
import {
  extractCoverImageUrl,
  isLikelyTruncatedContent,
  sanitizeReaderHtml,
} from '../../src/main/services/feed/reader-extract';

test('Registry non-destructive merge upgrades recipes without clobbering custom sources or dismissed entries', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const { catalog, recipes } = loadBundledManifests();
    assert.ok(catalog.sources.length >= 5);
    assert.ok(recipes.recipes.some((r) => r.recipe_id === 'tafsir-articles'));

    repo.saveOnboardingState({ completed: true, raqaiqWirdEnabled: false });

    const customSource = repo.upsertSource({
      title: 'My Custom Tafsir Title',
      url: 'https://tafsir.net/articles',
      feedUrl: 'https://tafsir.net/articles',
      sourceType: 'web_selector',
      domainPillar: 'akhirah',
      categorySlug: 'custom-quran',
      origin: 'user_custom',
      recipeId: 'tafsir-articles',
      recipeVersion: 1,
      selectorConfigJson: JSON.stringify({
        itemSelector: '.old',
        titleSelector: 'a',
        linkSelector: 'a',
      }),
    });

    const dismissed = repo.upsertSource({
      title: 'New Scientist',
      url: 'https://www.newscientist.com/',
      feedUrl: 'https://www.newscientist.com/feed/home/',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'science-news',
      catalogId: 'newscientist-home',
      origin: 'developer_default',
      isDismissed: true,
    });

    const upgradedRecipes = {
      ...recipes,
      recipes: recipes.recipes.map((r) =>
        r.recipe_id === 'tafsir-articles'
          ? {
              ...r,
              version: 2,
              selector_config: {
                itemSelector: 'article.new-v2',
                titleSelector: 'h2 a',
                linkSelector: 'h2 a',
              },
            }
          : r,
      ),
    };

    const mergeRes = applyCatalogAndRecipesMerge(repo, catalog, upgradedRecipes, 'ar');
    assert.equal(mergeRes.updatedRecipes, 1);

    const updatedCustom = repo.getSource(customSource.id)!;
    assert.equal(updatedCustom.title, 'My Custom Tafsir Title');
    assert.equal(updatedCustom.recipeVersion, 2);
    assert.ok(updatedCustom.selectorConfigJson?.includes('article.new-v2'));

    // Dismissed default source stays dismissed
    assert.equal(repo.getSource(dismissed.id)!.isDismissed, true);
  } finally {
    db.close();
  }
});

test('4-stage resolveFeedSource handles platforms, HTML <link> discovery, probe fallback, and custom selector preview', async () => {
  // Stage 1: arXiv
  const arxiv = await resolveFeedSource('https://arxiv.org/list/math.NT/recent');
  assert.equal(arxiv.candidates[0]?.feedUrl, 'https://rss.arxiv.org/rss/math.NT');

  // Stage 1: YouTube playlist
  const yt = await resolveFeedSource(
    'https://www.youtube.com/playlist?list=PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC',
  );
  assert.equal(yt.candidates[0]?.sourceType, 'youtube_playlist');

  // Stage 2: HTML <link rel="alternate">
  const htmlDisc = await resolveFeedSource('https://scholar-blog.example.com/', {
    fetcher: async () =>
      new Response(
        '<html><head><title>Scholar Blog</title><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body></body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
  });
  assert.equal(htmlDisc.candidates[0]?.feedUrl, 'https://scholar-blog.example.com/feed.xml');

  // Stage 3: Custom selector preview on non-RSS site
  const preview = await previewWebSelector(
    'https://nonrss.example.com/essays',
    {
      itemSelector: '.essay-card',
      titleSelector: 'h3 a',
      linkSelector: 'h3 a',
    },
    async () =>
      new Response(
        '<html><body><div class="essay-card"><h3><a href="/essays/1">Essay One</a></h3></div></body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
  );
  assert.equal(preview.count, 1);
  assert.equal(preview.items[0].title, 'Essay One');
});

test('sanitizeReaderHtml strips script tags, inline event handlers, and javascript URIs', () => {
  const dirty =
    '<article><p onclick="alert(1)">Clean Paragraph</p><script>evil()</script><a href="javascript:steal()">Bad Link</a><a href="https://example.com">Good</a></article>';
  const clean = sanitizeReaderHtml(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('onclick'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(clean.includes('Clean Paragraph'));
  assert.ok(clean.includes('https://example.com'));
});

test('Reader pipeline detects truncated 1-paragraph RSS snippets, resolves lazy/relative images, and extracts cover images', () => {
  assert.equal(
    isLikelyTruncatedContent('<p>One short intro paragraph.</p><p><a href="https://example.com">Source</a></p>', 'One short intro paragraph.\nSource'),
    true,
  );
  const longText = 'Scholarly analysis paragraph with deep quantitative context and citation details. '.repeat(20);
  assert.equal(
    isLikelyTruncatedContent(`<p>${longText}</p>`, longText),
    false,
  );

  const lazyHtml = `
    <article>
      <picture>
        <source srcset="/img/hero-400.webp 400w, /img/hero-1200.webp 1200w" />
        <img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="Hero" />
      </picture>
      <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" data-lazy-src="media/diagram.png" />
      <img data-src="https://cdn.example.com/chart.png" />
    </article>`;
  const cleaned = sanitizeReaderHtml(lazyHtml, 'https://www.quantamagazine.org/story-one/');
  assert.ok(cleaned.includes('https://www.quantamagazine.org/img/hero-1200.webp'));
  assert.ok(cleaned.includes('https://www.quantamagazine.org/story-one/media/diagram.png'));
  assert.ok(cleaned.includes('https://cdn.example.com/chart.png'));

  const coverFromOg = extractCoverImageUrl(
    '<html><head><meta property="og:image" content="/assets/og-cover.jpg" /></head></html>',
    'https://www.quantamagazine.org/story-one/',
  );
  assert.equal(coverFromOg, 'https://www.quantamagazine.org/assets/og-cover.jpg');

  const coverFromYt = extractCoverImageUrl('', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(coverFromYt, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
});

test('Autonomous resolver supports Economist RSS sections, Medium, comment-feed deprioritization, and non-RSS article list detection', async () => {
  const ecoHome = await resolveFeedSource('https://www.economist.com/');
  assert.ok(ecoHome.candidates.some((c) => c.feedUrl === 'https://www.economist.com/the-world-this-week/rss.xml'));
  assert.ok(ecoHome.candidates.some((c) => c.feedUrl === 'https://www.economist.com/science-and-technology/rss.xml'));

  const ecoSection = await resolveFeedSource('https://www.economist.com/leaders');
  assert.equal(ecoSection.candidates[0]?.feedUrl, 'https://www.economist.com/leaders/rss.xml');

  const medium = await resolveFeedSource('https://medium.com/@scholarly_writer');
  assert.equal(medium.candidates[0]?.feedUrl, 'https://medium.com/feed/@scholarly_writer');

  // WordPress comments feed appears first in HTML, but primary content feed must outrank/replace it
  const wpSite = await resolveFeedSource('https://wp-journal.example.org/', {
    fetcher: async () =>
      new Response(
        `<html><head>
          <title>WP Scholarly Journal</title>
          <link rel="alternate" type="application/rss+xml" title="WP Journal Comments Feed" href="https://wp-journal.example.org/comments/feed/" />
          <link rel="alternate" type="application/rss+xml" title="WP Journal Feed" href="https://wp-journal.example.org/feed/" />
        </head><body></body></html>`,
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
  });
  assert.equal(wpSite.candidates.length, 1);
  assert.equal(wpSite.candidates[0].feedUrl, 'https://wp-journal.example.org/feed/');

  // Non-RSS archive page without <link rel="alternate"> or /feed endpoints auto-detects repeating articles
  const archiveHtml = `
    <html><head><title>Essays Archive</title></head><body>
      <main>
        <ul>
          <li><a href="/essays/first-scholarly-essay">On Classical Rhetoric and Method</a></li>
          <li><a href="/essays/second-scholarly-essay">Notes on Manuscript Preservation</a></li>
          <li><a href="/essays/third-scholarly-essay">Comparative Historiography Today</a></li>
          <li><a href="/essays/fourth-scholarly-essay">Syntax and Semantic Structure</a></li>
        </ul>
      </main>
    </body></html>`;
  const detected = detectArticleListSelector(archiveHtml, 'https://archive.example.org/essays');
  assert.ok(detected);
  assert.ok(detected.sampleCount >= 4);

  const nonRssResolved = await resolveFeedSource('https://archive.example.org/essays', {
    fetcher: async (u) => {
      if (u === 'https://archive.example.org/essays') {
        return new Response(archiveHtml, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  assert.equal(nonRssResolved.requiresCustomSelector, false);
  assert.equal(nonRssResolved.candidates[0]?.sourceType, 'web_selector');
});

test('Modern news card HTML extracts headlines while stripping inline scripts and nav/footer noise', () => {
  const newsHtml = `
    <html><head><title>Example News</title></head><body>
      <header><nav><ul>
        <li><a href="/account/settings">Settings</a></li>
        <li><a href="/newsletters">Newsletters</a></li>
        <li><a href="/privacy">Privacy Policy</a></li>
      </ul></nav></header>
      <main>
        <div class="zone-grid">
          <div data-component-name="card">
            <a href="/2026/12/05/world/story-one"><script>function imgErr(){}</script><span>Photo Credit</span></a>
            <span class="container__headline-text">Major Research Breakthrough Announced in Alexandria Library Archive</span>
            <p>Scholars digitized over five thousand classical manuscripts this quarter.</p>
          </div>
          <div data-component-name="card">
            <a href="/2026/12/05/science/story-two"><span>Getty Images</span></a>
            <span class="container__headline-text">New Telescope Data Reveals Early Galaxy Structure and Formation</span>
            <p>Observations challenge previous timeline assumptions.</p>
          </div>
          <div data-component-name="card">
            <a href="/2026/12/05/culture/story-three"><span>Reuters</span></a>
            <span class="container__headline-text">International Book Fair Opens With Record Multilingual Attendance</span>
            <p>Publishers from sixty countries presented new critical editions.</p>
          </div>
          <div data-component-name="card">
            <a href="/2026/12/05/history/story-four"><span>Staff</span></a>
            <span class="container__headline-text">Restored Astrolabe Treatise Shows Eleventh-Century Precision Work</span>
            <p>Detailed diagrams were recovered using multispectral imaging.</p>
          </div>
        </div>
      </main>
    </body></html>`;

  const detected = detectArticleListSelector(newsHtml, 'https://news.example.com/');
  assert.ok(detected);
  assert.equal(detected.selectorConfig.itemSelector, '[data-component-name="card"]');
  const extracted = extractItemsWithSelector(newsHtml, 'https://news.example.com/', detected.selectorConfig);
  assert.equal(extracted.items.length, 4);
  assert.equal(extracted.items[0].title, 'Major Research Breakthrough Announced in Alexandria Library Archive');
  assert.ok(!extracted.items.some((it) => it.url.includes('/account/') || it.url.includes('/newsletters')));
  assert.ok(!extracted.items.some((it) => it.title.includes('imgErr')));
});

test('updateSourceMeta updates editable source fields and resets conditional cache when feed target changes', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const created = repo.upsertSource({
      title: 'Initial Source',
      url: 'https://example.org',
      feedUrl: 'https://example.org/rss.xml',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'general',
      origin: 'user_custom',
    });
    repo.recordFetchSuccess(created.id, { etag: '"v1"', lastModified: 'Mon, 01 Dec 2026 00:00:00 GMT' });

    const updated = repo.updateSourceMeta(created.id, {
      title: 'Edited Web Feed',
      url: 'https://example.org/articles',
      feedUrl: 'https://example.org/articles',
      sourceType: 'web_selector',
      domainPillar: 'akhirah',
      categorySlug: 'edited-cat',
      selectorConfigJson: JSON.stringify({ itemSelector: 'article', titleSelector: 'h2', linkSelector: 'a' }),
      bypassExtensions: true,
    });
    assert.ok(updated);
    assert.equal(updated.title, 'Edited Web Feed');
    assert.equal(updated.url, 'https://example.org/articles');
    assert.equal(updated.feedUrl, 'https://example.org/articles');
    assert.equal(updated.sourceType, 'web_selector');
    assert.equal(updated.domainPillar, 'akhirah');
    assert.equal(updated.categorySlug, 'edited-cat');
    assert.equal(updated.bypassExtensions, true);
    assert.equal(updated.etag, null);
    assert.equal(updated.lastModified, null);
  } finally {
    db.close();
  }
});

test('raqaiq smartView with unreadOnly returns only raqaiq items, and hide rules filter comma-separated keywords retroactively', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const dunya = repo.upsertSource({
      title: 'Dunya News',
      url: 'https://dunya.example.com',
      feedUrl: 'https://dunya.example.com/rss',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'news',
      isRaqaiqWird: false,
    });
    const raqaiq = repo.upsertSource({
      title: 'Raqaiq Wird',
      url: 'https://raqaiq.example.com',
      feedUrl: 'https://raqaiq.example.com/rss',
      sourceType: 'rss',
      domainPillar: 'raqaiq',
      categorySlug: 'raqaiq',
      isRaqaiqWird: true,
    });

    repo.upsertItems(dunya.id, [
      {
        guid: 'd1',
        url: 'https://dunya.example.com/1',
        title: 'Latest movie actor interview',
        summary: 'Cinema coverage',
        mediaType: 'article',
      },
      {
        guid: 'd2',
        url: 'https://dunya.example.com/2',
        title: 'Science discovery',
        summary: 'Research summary',
        mediaType: 'article',
      },
    ]);
    repo.upsertItems(raqaiq.id, [
      {
        guid: 'r1',
        url: 'https://raqaiq.example.com/1',
        title: 'Heart softening reminder',
        summary: 'Dhikr and reflection',
        mediaType: 'article',
      },
    ]);

    const raqaiqUnread = repo.listItems({ smartView: 'raqaiq', unreadOnly: true });
    assert.equal(raqaiqUnread.length, 1);
    assert.equal(raqaiqUnread[0].sourceId, raqaiq.id);
    assert.equal(raqaiqUnread[0].title, 'Heart softening reminder');

    repo.saveRule({
      name: 'Block cinema',
      sourceId: null,
      matchField: 'any',
      pattern: 'actor, movie',
      isRegex: false,
      action: 'hide',
      targetListId: null,
      enabled: true,
    });

    const visible = repo.listItems({});
    assert.equal(visible.length, 2);
    assert.ok(!visible.some((item) => item.title.includes('movie')));
  } finally {
    db.close();
  }
});

test('sanitizeReaderHtml keeps safe video iframes and video tags while removing ad iframes', () => {
  const html = `
    <p>Article text</p>
    <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
    <iframe src="https://ads.tracker.example/banner.html"></iframe>
    <video poster="/poster.jpg"><source src="/clip.mp4" type="video/mp4" /></video>
  `;
  const clean = sanitizeReaderHtml(html, 'https://newsletter.example.com/post');
  assert.ok(clean.includes('youtube.com/embed/dQw4w9WgXcQ'));
  assert.ok(!clean.includes('ads.tracker.example'));
  assert.ok(clean.includes('https://newsletter.example.com/clip.mp4'));
  assert.ok(clean.includes('https://newsletter.example.com/poster.jpg'));
});
