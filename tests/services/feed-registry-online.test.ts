import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// KEY-616: the suggested-source list updates itself online, with ETags, and never breaks on a bad download.

test('online source list: newer replaces bundled, 304 keeps it, bad or older lists are ignored, off means off', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-registry-'));
  process.env.BAGLIB_DATA_DIR = dir;
  const registry = await import('../../src/main/services/feed/registry');
  const { getFeedRepository, closeFeedDatabase } = await import('../../src/main/services/feed/feed-db');
  registry.setOnlineRegistryCacheFileForTests(path.join(dir, 'registry-online.json'));
  try {
    const repo = getFeedRepository();
    const bundled = registry.loadBundledManifests();
    const entry = {
      catalog_id: 'online-new', title_ar: 'مصدر جديد', title_en: 'New source', url: 'https://new.example.org/',
      feed_url: 'https://new.example.org/feed', source_type: 'rss', domain_pillar: 'dunya', category_slug: 'science',
      interest_tags: ['physics'], language: 'en', is_default_bundle: false, recipe_id: null,
    };
    const broken = { ...entry, catalog_id: 'bad', feed_url: 'javascript:alert(1)' };
    const newer = { version: bundled.catalog.version + 1, updated_at: '2026-12-11T00:00:00.000Z', sources: [...bundled.catalog.sources, entry, broken] };
    const calls: { url: string; etag: string | null }[] = [];
    let serve: 'newer' | 'same' | 'down' | 'junk' = 'newer';
    const fetcher = async (url: string, init?: RequestInit) => {
      const etag = new Headers(init?.headers).get('if-none-match');
      calls.push({ url, etag });
      if (serve === 'down') throw new Error('offline');
      if (serve === 'junk') return new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      if (url.endsWith('/recipes.json')) return new Response(JSON.stringify(bundled.recipes), { status: 200, headers: { etag: '"r1"' } });
      if (serve === 'same' && etag === '"c1"') return new Response(null, { status: 304 });
      return new Response(JSON.stringify(newer), { status: 200, headers: { 'content-type': 'application/json', etag: '"c1"' } });
    };

    const first = await registry.syncRemoteRegistryIfDue(repo, 'en', fetcher, true);
    assert.equal(first.checked, true);
    assert.equal(first.changed, true);
    assert.ok(calls[0].url.startsWith(registry.DEFAULT_FEED_REGISTRY_URL), 'uses BagLib\'s published list by default');
    const after = registry.loadBundledManifests().catalog;
    assert.ok(after.sources.some((s) => s.catalog_id === 'online-new'), 'the new source is offered');
    assert.ok(!after.sources.some((s) => s.catalog_id === 'bad'), 'a malformed entry is dropped');
    assert.equal(registry.getRegistryStatus(repo).origin, 'online');

    // Not due again within a day.
    calls.length = 0;
    assert.equal((await registry.syncRemoteRegistryIfDue(repo, 'en', fetcher)).checked, false);
    assert.equal(calls.length, 0);

    // Unchanged list answers 304 to the saved ETag and the list stays.
    serve = 'same';
    const same = await registry.syncRemoteRegistryIfDue(repo, 'en', fetcher, true);
    assert.equal(same.changed, false);
    assert.equal(calls.find((c) => c.url.endsWith('/catalog.json'))?.etag, '"c1"');
    assert.ok(registry.loadBundledManifests().catalog.sources.some((s) => s.catalog_id === 'online-new'));

    // Offline or junk: the last good list stays and the check is reported as failed.
    serve = 'down';
    assert.equal((await registry.syncRemoteRegistryIfDue(repo, 'en', fetcher, true)).failed, true);
    serve = 'junk';
    assert.equal((await registry.syncRemoteRegistryIfDue(repo, 'en', fetcher, true)).failed, true);
    assert.ok(registry.loadBundledManifests().catalog.sources.some((s) => s.catalog_id === 'online-new'));
    assert.equal(registry.getRegistryStatus(repo).lastCheckFailed, true);

    // Switched off: the daily check does nothing (a manual check still works).
    registry.setRegistryAutoUpdate(repo, false);
    repo.saveOnboardingState({ lastRegistrySyncAt: null });
    calls.length = 0;
    assert.equal((await registry.syncRemoteRegistryIfDue(repo, 'en', fetcher)).checked, false);
    assert.equal(calls.length, 0);
    assert.equal(registry.getRegistryStatus(repo).autoUpdate, false);
  } finally {
    registry.setOnlineRegistryCacheFileForTests(null);
    closeFeedDatabase?.();
    delete process.env.BAGLIB_DATA_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an older online list never replaces a newer bundled one', async () => {
  const registry = await import('../../src/main/services/feed/registry');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-registry-old-'));
  const file = path.join(dir, 'c.json');
  registry.setOnlineRegistryCacheFileForTests(file);
  try {
    const bundled = registry.loadBundledManifests();
    fs.writeFileSync(file, JSON.stringify({ catalog: { version: 0, updated_at: '2020-01-01T00:00:00Z', sources: [] } }));
    assert.equal(registry.loadBundledManifests().catalog.sources.length, bundled.catalog.sources.length);
    assert.equal(registry.sanitizeCatalogManifest({ sources: 'x' }), null);
    assert.equal(registry.sanitizeRecipesManifest(null), null);
  } finally {
    registry.setOnlineRegistryCacheFileForTests(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
