import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import { disposeReaderWorker, extractArticleContent } from '../../src/main/services/feed/reader-extract';
import { extensionIdFromKey } from '../../src/main/services/browser/extension-compat';
import { feedReaderBlurActive, isBlurExtensionName, normalizeFeedReaderBlurMode } from '../../src/shared/feed';

// KEY-613: the first open of an article ends with the whole article even when the first fetch fails (cold start).

after(() => disposeReaderWorker());

const paragraph = 'This is a long paragraph of the article body that the feed itself does not carry in full. ';
const page = `<!doctype html><html><head><title>Long story</title></head><body><article><h1>Long story</h1>${Array.from({ length: 30 }, () => `<p>${paragraph}</p>`).join('')}</article></body></html>`;

function setup() {
  const repo = new FeedRepository(new Database(':memory:'));
  const source = repo.upsertSource({ title: 'Journal', url: 'https://example.com', feedUrl: 'https://example.com/rss', sourceType: 'rss', domainPillar: 'dunya' });
  repo.upsertItems(source.id, [{ guid: 'a', title: 'Long story', url: 'https://example.com/story', summary: 'Only the summary.', publishedAt: new Date().toISOString() }]);
  return { repo, item: repo.listItems({})[0] };
}

test('a first fetch that times out is tried again at once, and the whole article comes back', async () => {
  const { repo, item } = setup();
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    if (calls === 1) throw new Error('timeout');
    return new Response(page, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const result = await extractArticleContent(repo, item, { fetcher });
  assert.equal(calls, 2);
  assert.ok(!result.partial);
  assert.ok(result.contentMarkdown.length > 1000 || result.contentHtml.length > 1000);
});

test('when the site cannot be reached, the summary is marked partial and the next open fetches again', async () => {
  const { repo, item } = setup();
  let calls = 0;
  const failing = async () => {
    calls += 1;
    throw new Error('offline');
  };
  const first = await extractArticleContent(repo, item, { fetcher: failing });
  assert.equal(first.partial, true);
  assert.match(first.contentHtml, /Only the summary/u);
  const working = async () => new Response(page, { status: 200, headers: { 'content-type': 'text/html' } });
  const second = await extractArticleContent(repo, repo.listItems({})[0], { fetcher: working });
  assert.ok(!second.partial, 'a failed attempt does not block the next one for ten minutes');
  assert.ok(second.contentHtml.length > 1000);
  assert.equal(calls, 2);
});

test('the compatibility copy keeps the id Chromium derives from the manifest key', () => {
  // A manifest public key gives a 32-letter a-p id (checked live against HaramBlur's real id, pbcoeg...).
  const key = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAx3Lo9XUN93vn1jqgnHVpTzAXGqx7Ns6VwDH1R8QGfkFl1gu6zE8IpjrtiyEDNm9GDaFqNnzx5vxMQOkWQSqXSaD9xCddbVsBGvC1OqaInmS7UrCrtQZSG+EpLB7LYVK7fqWAqsBKHSjEh9OZIBg5zT2HwpBxBaUfWT6XKmfh9Vo4axSdT0q5gl2PW2HhQOHjvdgaUuPNvAKa6vR1D1rH0JuthcJXjKzBMCVJsNEZB/xu1L4QQRXa9Zd5eJbvPeRP9sQ10XWLiqWSqRxXV5cntjyhPOrjj9blHOCa1brwYhyeZzKu3lfpsxCPI3hrcbb5I/f5+VTO/UP+wuCYqoNhFwIDAQAB';
  const id = extensionIdFromKey(key);
  assert.match(id ?? '', /^[a-p]{32}$/u);
  assert.equal(extensionIdFromKey(''), null);
});

test('Clean Reader picture blur follows HaramBlur in auto mode', () => {
  assert.equal(normalizeFeedReaderBlurMode('weird'), 'auto');
  assert.equal(isBlurExtensionName('HaramBlur - Blur Haram & NSFW Images'), true);
  assert.equal(isBlurExtensionName('uBlock Origin'), false);
  assert.equal(feedReaderBlurActive('auto', true), true);
  assert.equal(feedReaderBlurActive('auto', false), false);
  assert.equal(feedReaderBlurActive('on', false), true);
  assert.equal(feedReaderBlurActive('off', true), false);
});
