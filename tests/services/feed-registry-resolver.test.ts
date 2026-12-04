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
  assert.equal(ecoHome.candidates[0]?.feedUrl, 'https://www.economist.com/latest/rss.xml');
  assert.ok(ecoHome.candidates.some((c) => c.feedUrl === 'https://www.economist.com/the-world-this-week/rss.xml'));
  assert.ok(ecoHome.candidates.some((c) => c.feedUrl === 'https://www.economist.com/science-and-technology/rss.xml'));

  const ecoRssAlias = await resolveFeedSource('https://www.economist.com/rss');
  assert.equal(ecoRssAlias.candidates[0]?.feedUrl, 'https://www.economist.com/latest/rss.xml');
  assert.ok(!ecoRssAlias.candidates.some((c) => c.feedUrl.includes('/rss/rss.xml')));

  const ecoHelpAlias = await resolveFeedSource('https://www.economist.com/help/rss');
  assert.equal(ecoHelpAlias.candidates[0]?.feedUrl, 'https://www.economist.com/latest/rss.xml');

  const ecoBusiness = await resolveFeedSource('https://www.economist.com/business');
  assert.equal(ecoBusiness.candidates[0]?.feedUrl, 'https://www.economist.com/business/rss.xml');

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
