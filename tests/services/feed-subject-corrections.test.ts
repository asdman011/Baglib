import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  FEED_SUBJECT_CORRECTIONS_CAP,
  FeedRepository,
  initFeedSchema,
} from '../../src/main/services/feed/feed-db';
import {
  backfillFeedSubjectsOnceSync,
  reclassifySourceItems,
} from '../../src/main/services/feed/subject-service';

test('categories_json is stored on insert and update, capped, migrated idempotently, and used by reclassifySourceItems and backfill', () => {
  const db = new Database(':memory:');
  // Simulate pre-KEY-676 feed_items table without categories_json
  db.exec(`
    CREATE TABLE feed_sources (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      feed_url TEXT NOT NULL,
      source_type TEXT NOT NULL,
      domain_pillar TEXT NOT NULL DEFAULT 'akhirah',
      category_slug TEXT NOT NULL DEFAULT 'general',
      selector_config_json TEXT,
      etag TEXT,
      last_modified TEXT,
      last_fetched_at TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      is_raqaiq_wird INTEGER NOT NULL DEFAULT 0,
      catalog_id TEXT,
      origin TEXT NOT NULL DEFAULT 'user_custom',
      recipe_id TEXT,
      recipe_version INTEGER NOT NULL DEFAULT 0,
      is_dismissed INTEGER NOT NULL DEFAULT 0,
      health_status TEXT NOT NULL DEFAULT 'ok',
      last_error TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE feed_items (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES feed_sources(id) ON DELETE CASCADE,
      guid TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT,
      published_at TEXT,
      url TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      content_html TEXT,
      content_markdown TEXT,
      media_url TEXT,
      media_type TEXT NOT NULL DEFAULT 'article',
      thumbnail_url TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_saved_later INTEGER NOT NULL DEFAULT 0,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      fetched_at TEXT NOT NULL,
      UNIQUE(source_id, guid)
    );
  `);

  // Running initFeedSchema twice must be idempotent and add categories_json
  initFeedSchema(db);
  initFeedSchema(db);
  const cols = db.prepare('PRAGMA table_info(feed_items)').all() as Array<{ name: string }>;
  assert.ok(cols.some((c) => c.name === 'categories_json'));

  const repo = new FeedRepository(db);
  const src = repo.upsertSource({
    title: 'New Scientist',
    url: 'https://www.newscientist.com/',
    feedUrl: 'https://www.newscientist.com/feed/home/',
    sourceType: 'rss',
    domainPillar: 'dunya',
    categorySlug: 'science',
    subjectMode: 'single',
  });

  // 1. Insert with categories (including >20 entries and >80 char string)
  const manyCategories = [
    '  ' + 'X'.repeat(100) + '  ',
    ...Array.from({ length: 25 }, (_, i) => `Tag-${i + 1}`),
  ];
  repo.upsertItems(src.id, [
    {
      guid: 'ns-capped',
      title: 'Capped tags test',
      url: 'https://www.newscientist.com/article/ns-capped',
      summary: 'Testing category caps.',
      categories: manyCategories,
    },
    {
      guid: 'ns-1',
      title: 'A surprising discovery in the lab',
      url: 'https://www.newscientist.com/article/2400001-surprising-discovery/',
      summary: 'Researchers reported an unexpected result.',
      categories: ['General'],
    },
  ]);

  const cappedRow = db
    .prepare('SELECT categories_json FROM feed_items WHERE guid = ?')
    .get('ns-capped') as { categories_json: string | null };
  const parsedCapped = JSON.parse(cappedRow.categories_json!) as string[];
  assert.equal(parsedCapped.length, 20);
  assert.equal(parsedCapped[0].length, 80);

  // 2. Update ns-1 with category "Physics" -> stored on update
  repo.upsertItems(src.id, [
    {
      guid: 'ns-1',
      title: 'A surprising discovery in the lab',
      url: 'https://www.newscientist.com/article/2400001-surprising-discovery/',
      summary: 'Researchers reported an unexpected result.',
      categories: ['Physics'],
    },
  ]);

  const unlockedBefore = repo.listUnlockedItemsBySource(src.id);
  const ns1Unlocked = unlockedBefore.find((i) => i.title === 'A surprising discovery in the lab');
  assert.deepEqual(ns1Unlocked?.categories, ['Physics']);

  // 3. Backfill uses stored categories_json
  const withoutSubjects = repo.listItemsWithoutSubjects(50, '');
  const ns1Without = withoutSubjects.find((i) => i.title === 'A surprising discovery in the lab');
  assert.deepEqual(ns1Without?.categories, ['Physics']);

  // Switch source to mixed and run reclassifySourceItems -> becomes physics via feed_tag
  repo.updateSourceMeta(src.id, { subjectMode: 'mixed' });
  const reclassified = reclassifySourceItems(repo, src.id);
  assert.ok(reclassified >= 1);

  const ns1AfterReclassify = repo.listItems({}).find((i) => i.guid === 'ns-1')!;
  assert.equal(ns1AfterReclassify.subjects?.length, 1);
  assert.equal(ns1AfterReclassify.subjects?.[0].subject, 'physics');
  assert.equal(ns1AfterReclassify.subjects?.[0].origin, 'feed_tag');
  assert.equal(ns1AfterReclassify.subjects?.[0].evidence, 'Physics');

  // 4. Verify backfillFeedSubjectsOnceSync also passes feedCategories
  repo.upsertItems(src.id, [
    {
      guid: 'ns-backfill',
      title: 'Another mysterious finding',
      url: 'https://www.newscientist.com/article/2400002-mysterious-finding/',
      summary: 'No keywords in title or summary.',
      categories: ['Physics'],
    },
  ]);
  const backfilled = backfillFeedSubjectsOnceSync(repo);
  assert.ok(backfilled >= 1);
  const nsBackfill = repo.listItems({}).find((i) => i.guid === 'ns-backfill')!;
  assert.equal(nsBackfill.subjects?.[0]?.subject, 'physics');
  assert.equal(nsBackfill.subjects?.[0]?.origin, 'feed_tag');

  db.close();
});

test('correction survives pruneOldUnread and pruneSourceItems after its article is deleted', () => {
  const db = new Database(':memory:');
  const repo = new FeedRepository(db);
  repo.setCleanupDays(14);

  const src = repo.upsertSource({
    title: 'BBC News',
    url: 'https://www.bbc.com/news',
    feedUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
    categorySlug: 'world_affairs',
  });

  const longSummary = 'S'.repeat(850);
  const oldDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const recentDate = new Date().toISOString();

  // Insert 12 recent items so the old item is outside FEED_CLEANUP_KEEP_PER_SOURCE (10)
  const batch = [
    {
      guid: 'old-unread-guid',
      title: 'Old unread article to be pruned',
      url: 'https://www.bbc.com/news/articles/old-1',
      summary: longSummary,
      publishedAt: oldDate,
      categories: ['World'],
      subjects: [{ subject: 'world_affairs' as const, origin: 'keyword' as const, evidence: 'world' }],
    },
    ...Array.from({ length: 12 }, (_, idx) => ({
      guid: `recent-${idx}`,
      title: `Recent item ${idx}`,
      url: `https://www.bbc.com/news/articles/recent-${idx}`,
      summary: 'Recent summary',
      publishedAt: recentDate,
    })),
  ];
  repo.upsertItems(src.id, batch);

  const oldItem = repo.listItems({}).find((i) => i.guid === 'old-unread-guid')!;
  repo.setUserItemSubjects(oldItem.id, ['history']);

  // 1. pruneOldUnread deletes oldItem from feed_items (and cascades feed_item_subjects)
  const prunedOld = repo.pruneOldUnread(new Set());
  assert.equal(prunedOld, 1);
  assert.equal(repo.getItem(oldItem.id), null);
  const cascadedCount = (
    db.prepare('SELECT COUNT(*) AS n FROM feed_item_subjects WHERE item_id = ?').get(oldItem.id) as { n: number }
  ).n;
  assert.equal(cascadedCount, 0);

  // Correction must still exist in feed_subject_corrections with summary <= 600 chars
  const correctionsAfterOld = repo.listSubjectCorrections();
  assert.equal(correctionsAfterOld.length, 1);
  assert.equal(correctionsAfterOld[0].itemGuid, 'old-unread-guid');
  assert.equal(correctionsAfterOld[0].sourceId, src.id);
  assert.equal(correctionsAfterOld[0].sourceTitle, 'BBC News');
  assert.equal(correctionsAfterOld[0].summary.length, 600);
  assert.deepEqual(correctionsAfterOld[0].categories, ['World']);
  assert.deepEqual(correctionsAfterOld[0].userSubjects, ['history']);

  // 2. Now correct another item and delete it via pruneSourceItems(src.id, 5)
  const targetItem = repo.listItems({}).find((i) => i.guid === 'recent-11')!;
  // Make recent-11 the oldest remaining item so pruneSourceItems(src.id, 5) deletes it
  db.prepare('UPDATE feed_items SET published_at = ? WHERE id = ?').run(
    new Date(Date.now() - 1000 * 60 * 60).toISOString(),
    targetItem.id,
  );
  repo.setUserItemSubjects(targetItem.id, ['economics']);

  const prunedCap = repo.pruneSourceItems(src.id, 5);
  assert.ok(prunedCap >= 1);
  assert.equal(repo.getItem(targetItem.id), null);

  const correctionsAfterCap = repo.listSubjectCorrections();
  assert.equal(correctionsAfterCap.length, 2);
  const capCorrection = correctionsAfterCap.find((c) => c.itemGuid === 'recent-11');
  assert.ok(capCorrection);
  assert.deepEqual(capCorrection.userSubjects, ['economics']);

  db.close();
});

test('auto_subjects_json records pre-correction subjects and is preserved on a second correction; correcting to none records empty user_subjects_json', () => {
  const db = new Database(':memory:');
  const repo = new FeedRepository(db);
  const src = repo.upsertSource({
    title: 'Quanta Magazine',
    url: 'https://www.quantamagazine.org/',
    feedUrl: 'https://www.quantamagazine.org/feed/',
    sourceType: 'rss',
    domainPillar: 'dunya',
    categorySlug: 'science',
  });

  repo.upsertItems(src.id, [
    {
      guid: 'quanta-1',
      title: 'A new theorem on prime gaps',
      url: 'https://www.quantamagazine.org/prime-gaps-2026/',
      summary: 'Mathematicians prove a new bound.',
      categories: ['Physics'],
      subjects: [
        { subject: 'physics', origin: 'feed_tag', evidence: 'Physics' },
        { subject: 'cs_ai', origin: 'keyword', evidence: 'algorithm' },
      ],
    },
  ]);

  const item = repo.listItems({}).find((i) => i.guid === 'quanta-1')!;

  // First correction: user sets ['math']
  repo.setUserItemSubjects(item.id, ['math']);

  let row = db
    .prepare('SELECT auto_subjects_json, user_subjects_json FROM feed_subject_corrections WHERE source_id = ? AND item_guid = ?')
    .get(src.id, 'quanta-1') as { auto_subjects_json: string; user_subjects_json: string };

  assert.deepEqual(JSON.parse(row.auto_subjects_json), [
    { subject: 'physics', origin: 'feed_tag', evidence: 'Physics' },
    { subject: 'cs_ai', origin: 'keyword', evidence: 'algorithm' },
  ]);
  assert.deepEqual(JSON.parse(row.user_subjects_json), ['math']);

  // Second correction: user changes to ['math', 'physics']
  // auto_subjects_json must still be what the sorter originally said, and row count stays 1
  repo.setUserItemSubjects(item.id, ['math', 'physics']);

  const countAfterSecond = (
    db.prepare('SELECT COUNT(*) AS n FROM feed_subject_corrections').get() as { n: number }
  ).n;
  assert.equal(countAfterSecond, 1);

  row = db
    .prepare('SELECT auto_subjects_json, user_subjects_json FROM feed_subject_corrections WHERE source_id = ? AND item_guid = ?')
    .get(src.id, 'quanta-1') as { auto_subjects_json: string; user_subjects_json: string };
  assert.deepEqual(JSON.parse(row.auto_subjects_json), [
    { subject: 'physics', origin: 'feed_tag', evidence: 'Physics' },
    { subject: 'cs_ai', origin: 'keyword', evidence: 'algorithm' },
  ]);
  assert.deepEqual(JSON.parse(row.user_subjects_json), ['math', 'physics']);

  // Third correction: user clears subjects ("none of these") -> user_subjects_json is '[]'
  repo.setUserItemSubjects(item.id, []);
  row = db
    .prepare('SELECT auto_subjects_json, user_subjects_json FROM feed_subject_corrections WHERE source_id = ? AND item_guid = ?')
    .get(src.id, 'quanta-1') as { auto_subjects_json: string; user_subjects_json: string };
  assert.equal(row.user_subjects_json, '[]');
  assert.deepEqual(JSON.parse(row.auto_subjects_json), [
    { subject: 'physics', origin: 'feed_tag', evidence: 'Physics' },
    { subject: 'cs_ai', origin: 'keyword', evidence: 'algorithm' },
  ]);
  assert.deepEqual(repo.listSubjectCorrections()[0].userSubjects, []);

  db.close();
});

test('feed_subject_corrections is trimmed to the newest 5,000 rows after each write', () => {
  const db = new Database(':memory:');
  const repo = new FeedRepository(db);
  const src = repo.upsertSource({
    title: 'Trim Test Source',
    url: 'https://example.com/',
    feedUrl: 'https://example.com/rss.xml',
    sourceType: 'rss',
    domainPillar: 'dunya',
    categorySlug: 'general',
  });

  // Seed 5,000 historical corrections directly inside one transaction
  const insertSeed = db.prepare(`
    INSERT INTO feed_subject_corrections (
      id, item_guid, source_id, source_title, url, title, summary,
      categories_json, auto_subjects_json, user_subjects_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '[]', '["history"]', ?)
  `);
  const baseMs = Date.parse('2025-01-01T00:00:00.000Z');
  db.transaction(() => {
    for (let i = 0; i < FEED_SUBJECT_CORRECTIONS_CAP; i++) {
      insertSeed.run(
        `seed-${i}`,
        `seed-guid-${i}`,
        src.id,
        src.title,
        `https://example.com/p/${i}`,
        `Seed ${i}`,
        '',
        new Date(baseMs + i * 1000).toISOString(),
      );
    }
  })();

  assert.equal(
    (db.prepare('SELECT COUNT(*) AS n FROM feed_subject_corrections').get() as { n: number }).n,
    FEED_SUBJECT_CORRECTIONS_CAP,
  );

  // Add 3 new items and correct them -> table must stay capped at 5,000
  repo.upsertItems(src.id, [
    { guid: 'new-1', title: 'New 1', url: 'https://example.com/new/1', summary: '' },
    { guid: 'new-2', title: 'New 2', url: 'https://example.com/new/2', summary: '' },
    { guid: 'new-3', title: 'New 3', url: 'https://example.com/new/3', summary: '' },
  ]);
  for (const item of repo.listItems({})) {
    repo.setUserItemSubjects(item.id, ['physics']);
  }

  const finalCount = (
    db.prepare('SELECT COUNT(*) AS n FROM feed_subject_corrections').get() as { n: number }
  ).n;
  assert.equal(finalCount, FEED_SUBJECT_CORRECTIONS_CAP);

  // Oldest 3 seeded rows (seed-guid-0, 1, 2) must be trimmed; newest 3 must remain
  const oldestRemaining = db
    .prepare("SELECT item_guid FROM feed_subject_corrections WHERE item_guid IN ('seed-guid-0', 'seed-guid-1', 'seed-guid-2')")
    .all();
  assert.equal(oldestRemaining.length, 0);

  const newestRemaining = db
    .prepare("SELECT item_guid FROM feed_subject_corrections WHERE item_guid IN ('new-1', 'new-2', 'new-3')")
    .all();
  assert.equal(newestRemaining.length, 3);

  db.close();
});

test('Arabic titles and categories round-trip unchanged in feed_items and feed_subject_corrections', () => {
  const db = new Database(':memory:');
  const repo = new FeedRepository(db);
  const src = repo.upsertSource({
    title: 'الجزيرة نت',
    url: 'https://www.aljazeera.net/',
    feedUrl: 'https://www.aljazeera.net/rss.xml',
    sourceType: 'rss',
    domainPillar: 'akhirah',
    categorySlug: 'general',
    subjectMode: 'mixed',
  });

  const arabicTitle = 'مَسْأَلَةٌ فِي الفِقْهِ وَأُصُولِهِ المُعَاصِرَةِ';
  const arabicSummary = 'دراسةٌ مُوجزةٌ حول القواعد الفقهيّة وتطبيقاتها.';
  const arabicCategories = ['فِقْهٌ', 'اقتصاد إسلامي', 'الرقائق والآداب'];

  repo.upsertItems(src.id, [
    {
      guid: 'ar-guid-1',
      title: arabicTitle,
      url: 'https://www.aljazeera.net/articles/ar-guid-1',
      summary: arabicSummary,
      categories: arabicCategories,
      subjects: [{ subject: 'fiqh', origin: 'feed_tag', evidence: 'فِقْهٌ' }],
    },
  ]);

  const unlocked = repo.listUnlockedItemsBySource(src.id);
  assert.equal(unlocked.length, 1);
  assert.equal(unlocked[0].title, arabicTitle);
  assert.deepEqual(unlocked[0].categories, arabicCategories);

  const item = repo.listItems({}).find((i) => i.guid === 'ar-guid-1')!;
  repo.setUserItemSubjects(item.id, ['fiqh', 'economics']);

  const corrections = repo.listSubjectCorrections();
  assert.equal(corrections.length, 1);
  assert.equal(corrections[0].sourceTitle, 'الجزيرة نت');
  assert.equal(corrections[0].title, arabicTitle);
  assert.equal(corrections[0].summary, arabicSummary);
  assert.deepEqual(corrections[0].categories, arabicCategories);
  assert.deepEqual(corrections[0].autoSubjects, [{ subject: 'fiqh', origin: 'feed_tag', evidence: 'فِقْهٌ' }]);
  assert.deepEqual(corrections[0].userSubjects, ['fiqh', 'economics']);

  db.close();
});
