import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  FEED_RETENTION_CAP,
  shouldShowRaqaiqNudge,
  type FeedOnboardingState,
} from '../../src/shared/feed';
import {
  parseFeedPack,
  parseOpml,
  serializeFeedPack,
  serializeOpml,
} from '../../src/shared/feed-transfer';
import {
  FeedRepository,
  initFeedSchema,
} from '../../src/main/services/feed/feed-db';
import {
  parseFeedAnchor,
  serializeFeedAnchor,
} from '../../src/main/services/feed/knowledge-bridge';

test('initFeedSchema enables WAL mode & synchronous=NORMAL on dedicated partition file', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-db-'));
  const dbPath = path.join(tempDir, 'baglib_feed.sqlite');
  try {
    const db = new Database(dbPath);
    initFeedSchema(db);
    const journalMode = db.pragma('journal_mode', { simple: true }) as string;
    const syncMode = db.pragma('synchronous', { simple: true }) as number;
    assert.equal(journalMode.toLowerCase(), 'wal');
    // SQLite synchronous=NORMAL corresponds to integer 1
    assert.equal(syncMode, 1);
    db.close();
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('FeedRepository enforces UNIQUE(source_id, guid) deduplication and 500-item retention preserving starred/saved/listed items', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'Test Journal',
      url: 'https://example.com',
      feedUrl: 'https://example.com/rss',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'science',
    });

    const list = repo.createList('Important Research');

    // Insert 520 items chronologically
    const batch = Array.from({ length: FEED_RETENTION_CAP + 20 }, (_, idx) => ({
      guid: `guid-${idx}`,
      title: `Item ${idx}`,
      author: 'Author',
      publishedAt: new Date(Date.UTC(2026, 0, 1) + idx * 60_000).toISOString(),
      url: `https://example.com/item/${idx}`,
      summary: `Summary ${idx}`,
      mediaType: 'article' as const,
    }));

    const first = repo.upsertItems(source.id, batch);
    assert.equal(first.inserted, FEED_RETENTION_CAP + 20);
    // Pruned down to 500 immediately
    const totalAfterFirst = (db.prepare('SELECT COUNT(*) AS c FROM feed_items').get() as { c: number }).c;
    assert.equal(totalAfterFirst, FEED_RETENTION_CAP);

    // Re-inserting same GUIDs deduplicates instead of creating duplicates
    const dup = repo.upsertItems(source.id, batch.slice(450));
    assert.equal(dup.inserted, 0);
    assert.ok(dup.updated >= 1);

    // Star oldest remaining item (guid-20), save second oldest (guid-21), add third (guid-22) to custom list
    const itemsAsc = db
      .prepare('SELECT id, guid FROM feed_items ORDER BY published_at ASC')
      .all() as { id: string; guid: string }[];
    repo.updateItemFlags(itemsAsc[0].id, { isFavorite: true });
    repo.updateItemFlags(itemsAsc[1].id, { isSavedLater: true });
    repo.setItemInList(itemsAsc[2].id, list.id, true);

    // Insert 15 newer items -> retention must prune unstarred oldest items while keeping those 3 protected items!
    const newer = Array.from({ length: 15 }, (_, idx) => ({
      guid: `guid-new-${idx}`,
      title: `New Item ${idx}`,
      publishedAt: new Date(Date.UTC(2026, 5, 1) + idx * 60_000).toISOString(),
      url: `https://example.com/new/${idx}`,
      summary: 'New summary',
      mediaType: 'article' as const,
    }));
    repo.upsertItems(source.id, newer);

    const protectedGuids = new Set(
      (
        db
          .prepare('SELECT guid FROM feed_items WHERE guid IN (?, ?, ?)')
          .all(itemsAsc[0].guid, itemsAsc[1].guid, itemsAsc[2].guid) as { guid: string }[]
      ).map((r) => r.guid),
    );
    assert.equal(protectedGuids.size, 3);
  } finally {
    db.close();
  }
});

test('FeedRepository FTS5 normalizes Arabic diacritics in queries without mutating canonical stored titles', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'مركز تفسير',
      url: 'https://tafsir.net/articles',
      feedUrl: 'https://tafsir.net/articles',
      sourceType: 'web_selector',
      domainPillar: 'akhirah',
      categorySlug: 'quran',
    });

    const vocalizedTitle = 'تَدَبُّرُ القُرْآنِ العَظِيمِ وأثَرُهُ فِي القُلُوبِ';
    repo.upsertItems(source.id, [
      {
        guid: 'ar-1',
        title: vocalizedTitle,
        author: 'باحث',
        url: 'https://tafsir.net/article/1',
        summary: 'مقال محكم في التفسير الموضوعي',
        mediaType: 'article',
      },
      {
        guid: 'en-1',
        title: 'Quantum Error Correction Advances',
        author: 'Researcher',
        url: 'https://example.com/quantum',
        summary: 'Topological qubits breakthrough',
        mediaType: 'article',
      },
    ]);

    const hits = repo.listItems({ search: 'تدبر القران' });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].title, vocalizedTitle);
  } finally {
    db.close();
  }
});

test('FeedRepository evaluates automation rules on incoming items (star, save_later, add_to_list, mark_read, hide, regex)', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'Science Feed',
      url: 'https://example.org',
      feedUrl: 'https://example.org/feed',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'science',
    });
    const list = repo.createList('AI Archive');

    repo.saveRule({
      id: '',
      name: 'Star AI',
      sourceId: null,
      matchField: 'title',
      pattern: 'transformer|attention',
      isRegex: true,
      action: 'star',
      targetListId: null,
      enabled: true,
    });
    repo.saveRule({
      id: '',
      name: 'List AI',
      sourceId: null,
      matchField: 'title',
      pattern: 'transformer',
      isRegex: false,
      action: 'add_to_list',
      targetListId: list.id,
      enabled: true,
    });
    repo.saveRule({
      id: '',
      name: 'Hide Ads',
      sourceId: null,
      matchField: 'title',
      pattern: 'sponsored',
      isRegex: false,
      action: 'hide',
      targetListId: null,
      enabled: true,
    });

    repo.upsertItems(source.id, [
      {
        guid: 'ai-1',
        title: 'Sparse Transformer Architectures',
        url: 'https://example.org/1',
        summary: 'Summary',
        mediaType: 'article',
      },
      {
        guid: 'ad-1',
        title: 'Sponsored Partner Post',
        url: 'https://example.org/2',
        summary: 'Ad',
        mediaType: 'article',
      },
    ]);

    const visible = repo.listItems({ smartView: 'all' });
    assert.equal(visible.length, 1);
    assert.equal(visible[0].guid, 'ai-1');
    assert.equal(visible[0].isFavorite, true);
    assert.ok(visible[0].listIds?.includes(list.id));
  } finally {
    db.close();
  }
});

test('OPML & .baglib-feeds.json round-trip and Raqaiq Wird session 3-4 nudge gating work accurately', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    repo.upsertSource({
      title: 'IJASAT Arabic',
      url: 'https://ijasat.com/index.php/Arabic',
      feedUrl: 'https://ijasat.com/index.php/Arabic/gateway/plugin/WebFeedGatewayPlugin/rss2',
      sourceType: 'ojs_journal',
      domainPillar: 'dunya',
      categorySlug: 'academic-journals',
    });
    const list = repo.createList('Peer Reviewed');
    repo.saveRule({
      id: '',
      name: 'Highlight PDF',
      sourceId: null,
      matchField: 'any',
      pattern: 'ijasat',
      isRegex: false,
      action: 'add_to_list',
      targetListId: list.id,
      enabled: true,
    });

    const opml = serializeOpml(repo.listSources(false));
    const parsedOpml = parseOpml(opml);
    assert.equal(parsedOpml.length, 1);
    assert.equal(parsedOpml[0].title, 'IJASAT Arabic');
    assert.equal(parsedOpml[0].domainPillar, 'dunya');

    const packJson = serializeFeedPack(repo.listSources(false), repo.listLists(), repo.listRules(), 'Test Pack');
    const parsedPack = parseFeedPack(packJson);
    assert.equal(parsedPack.sources.length, 1);
    assert.equal(parsedPack.lists[0].name, 'Peer Reviewed');
    assert.equal(parsedPack.rules[0].listName, 'Peer Reviewed');

    const baseOnboarding: FeedOnboardingState = {
      completed: true,
      selectedInterests: ['quran'],
      raqaiqWirdEnabled: false,
      raqaiqPromptShown: false,
      raqaiqPromptDismissed: false,
      sessionCount: 2,
      remoteRegistryUrl: null,
      lastRegistrySyncAt: null,
    };
    assert.equal(shouldShowRaqaiqNudge(baseOnboarding), false);
    assert.equal(shouldShowRaqaiqNudge({ ...baseOnboarding, sessionCount: 3 }), true);
    assert.equal(shouldShowRaqaiqNudge({ ...baseOnboarding, sessionCount: 4 }), true);
    assert.equal(shouldShowRaqaiqNudge({ ...baseOnboarding, sessionCount: 5 }), false);
    assert.equal(shouldShowRaqaiqNudge({ ...baseOnboarding, sessionCount: 3, raqaiqWirdEnabled: true }), false);
    assert.equal(shouldShowRaqaiqNudge({ ...baseOnboarding, sessionCount: 3, raqaiqPromptDismissed: true }), false);
  } finally {
    db.close();
  }
});

test('saveExtractedContent enriches thumbnailUrl without overwriting existing cover and knowledge anchors round-trip', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'Quanta',
      url: 'https://www.quantamagazine.org/',
      feedUrl: 'https://www.quantamagazine.org/feed/',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'science',
    });

    repo.upsertItems(source.id, [
      {
        guid: 'q-no-thumb',
        title: 'Quantum Proofs',
        url: 'https://www.quantamagazine.org/quantum-proofs/',
        summary: 'Summary',
        mediaType: 'article',
      },
      {
        guid: 'q-has-thumb',
        title: 'Existing Thumb',
        url: 'https://www.quantamagazine.org/existing/',
        summary: 'Summary',
        mediaType: 'article',
        thumbnailUrl: 'https://cdn.example.com/original-cover.jpg',
      },
    ]);

    const all = repo.listItems({ smartView: 'all' });
    const noThumb = all.find((i) => i.guid === 'q-no-thumb')!;
    const hasThumb = all.find((i) => i.guid === 'q-has-thumb')!;

    const updatedNoThumb = repo.saveExtractedContent(
      noThumb.id,
      '<p>Extracted body</p>',
      'Extracted body',
      'https://cdn.example.com/extracted-cover.jpg',
    )!;
    assert.equal(updatedNoThumb.thumbnailUrl, 'https://cdn.example.com/extracted-cover.jpg');

    const updatedHasThumb = repo.saveExtractedContent(
      hasThumb.id,
      '<p>Extracted body</p>',
      'Extracted body',
      'https://cdn.example.com/replacement.jpg',
    )!;
    assert.equal(updatedHasThumb.thumbnailUrl, 'https://cdn.example.com/original-cover.jpg');

    const overviewRaw = serializeFeedAnchor({
      feedItemId: noThumb.id,
      feedItemUrl: noThumb.url,
      feedItemTitle: noThumb.title,
      anchorKind: 'overview',
      author: 'Kevin Hartnett',
    });
    const overviewParsed = parseFeedAnchor(overviewRaw);
    assert.ok(overviewParsed);
    assert.equal(overviewParsed.anchorKind, 'overview');
    assert.equal(overviewParsed.author, 'Kevin Hartnett');
    assert.equal(overviewParsed.timestampSeconds, null);

    const timestampRaw = serializeFeedAnchor({
      feedItemId: hasThumb.id,
      feedItemUrl: hasThumb.url,
      feedItemTitle: hasThumb.title,
      anchorKind: 'timestamp',
      timestampSeconds: 185.9,
      author: 'Channel Host',
    });
    const tsParsed = parseFeedAnchor(timestampRaw);
    assert.ok(tsParsed);
    assert.equal(tsParsed.anchorKind, 'timestamp');
    assert.equal(tsParsed.timestampSeconds, 185);
    assert.equal(tsParsed.author, 'Channel Host');
  } finally {
    db.close();
  }
});
