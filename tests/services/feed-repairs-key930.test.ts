import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import { createFeedSyncScheduler } from '../../src/main/services/feed/sync-scheduler';

test('KEY-931: removing a custom source keeps starred, Read later, and listed articles, deletes unkept ones, and re-adding works', async () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'My Custom Journal',
      url: 'https://custom-journal.example.com',
      feedUrl: 'https://custom-journal.example.com/rss.xml',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'science',
      origin: 'user_custom',
    });
    repo.recordFetchSuccess(source.id, { etag: '"etag-old-1"', lastModified: 'Mon, 01 Dec 2026 00:00:00 GMT' });

    const list = repo.createList('Weekend Study');
    repo.upsertItems(source.id, [
      { guid: 'g-star', title: 'Starred Paper', url: 'https://custom-journal.example.com/1', summary: 'S1' },
      { guid: 'g-later', title: 'Saved Paper', url: 'https://custom-journal.example.com/2', summary: 'S2' },
      { guid: 'g-list', title: 'Listed Paper', url: 'https://custom-journal.example.com/3', summary: 'S3' },
      { guid: 'g-plain-unread', title: 'Plain Unread', url: 'https://custom-journal.example.com/4', summary: 'S4' },
      { guid: 'g-plain-read', title: 'Plain Read', url: 'https://custom-journal.example.com/5', summary: 'S5' },
    ]);

    const allBefore = repo.listItems({ smartView: 'all' });
    const byGuid = new Map(allBefore.map((it) => [it.guid, it]));
    const starred = byGuid.get('g-star')!;
    const later = byGuid.get('g-later')!;
    const listed = byGuid.get('g-list')!;
    const plainUnread = byGuid.get('g-plain-unread')!;
    const plainRead = byGuid.get('g-plain-read')!;

    repo.updateItemFlags(starred.id, { isFavorite: true });
    repo.updateItemFlags(later.id, { isSavedLater: true });
    repo.setItemInList(listed.id, list.id, true);
    repo.updateItemFlags(plainRead.id, { isRead: true });

    const summary = repo.getSourceRemovalSummary(source.id);
    assert.deepEqual(summary, {
      starredCount: 1,
      savedLaterCount: 1,
      listedCount: 1,
      totalKeptCount: 3,
      unkeptCount: 2,
    });

    const removed = repo.removeSource(source.id);
    assert.equal(removed, true);

    // Source disappears from active sources list
    assert.equal(repo.listSources(false).length, 0);

    // Unkept items are deleted from feed_items and FTS index
    assert.equal(repo.getItem(plainUnread.id), null);
    assert.equal(repo.getItem(plainRead.id), null);
    const ftsLeft = (db.prepare('SELECT COUNT(*) AS n FROM feed_items_fts').get() as { n: number }).n;
    assert.equal(ftsLeft, 3);

    // Kept items stay readable with the source name under Favorites, Read later, and Reading List
    const favItems = repo.listItems({ smartView: 'favorites' });
    assert.equal(favItems.length, 1);
    assert.equal(favItems[0].id, starred.id);
    assert.equal(favItems[0].sourceTitle, 'My Custom Journal');

    const savedItems = repo.listItems({ smartView: 'saved_later' });
    assert.equal(savedItems.length, 1);
    assert.equal(savedItems[0].id, later.id);
    assert.equal(savedItems[0].sourceTitle, 'My Custom Journal');

    const listedItems = repo.listItems({ listId: list.id });
    assert.equal(listedItems.length, 1);
    assert.equal(listedItems[0].id, listed.id);
    assert.equal(listedItems[0].sourceTitle, 'My Custom Journal');

    // Active streams no longer show items from the removed source
    assert.equal(repo.listItems({ smartView: 'all' }).length, 0);
    assert.equal(repo.listItems({ smartView: 'all_unread' }).length, 0);

    // Counts reflect kept favorites/saved and 0 active unread
    const countsAfter = repo.getCounts();
    assert.equal(countsAfter.favoritesCount, 1);
    assert.equal(countsAfter.savedCount, 1);
    assert.equal(countsAfter.totalUnread, 0);
    assert.equal(countsAfter.totalItems, 0);
    assert.equal(repo.listLists().find((l) => l.id === list.id)?.itemCount, 1);

    // Scheduler no longer fetches the dismissed source
    const fetchedUrls: string[] = [];
    const scheduler = createFeedSyncScheduler(repo, {
      fetcher: async (url) => {
        fetchedUrls.push(url);
        return { status: 200, text: '', headers: {}, finalUrl: url };
      },
    });
    const syncAfterRemove = await scheduler.refreshAll();
    assert.equal(fetchedUrls.some((u) => u.includes('custom-journal.example.com')), false);
    assert.equal(syncAfterRemove.syncedCount, 0);

    // Re-adding the exact same address reactivates the source cleanly and resets stale ETag
    const readded = repo.upsertSource({
      title: 'My Custom Journal',
      url: 'https://custom-journal.example.com',
      feedUrl: 'https://custom-journal.example.com/rss.xml',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'science',
      origin: 'user_custom',
      enabled: true,
      isDismissed: false,
    });
    assert.equal(readded.id, source.id);
    assert.equal(readded.enabled, true);
    assert.equal(readded.isDismissed, false);
    assert.equal(readded.etag, null);
    assert.equal(readded.lastModified, null);
    assert.equal(repo.listSources(false).length, 1);

    // Previously kept articles still have their flags and list links; re-fetched unkept articles insert cleanly
    const reinsert = repo.upsertItems(readded.id, [
      { guid: 'g-star', title: 'Starred Paper', url: 'https://custom-journal.example.com/1', summary: 'S1' },
      { guid: 'g-plain-unread', title: 'Plain Unread', url: 'https://custom-journal.example.com/4', summary: 'S4' },
    ]);
    assert.equal(reinsert.inserted, 1);
    assert.equal(reinsert.updated, 1);
    assert.equal(repo.getItem(starred.id)?.isFavorite, true);
    assert.equal(repo.getItem(later.id)?.isSavedLater, true);
    assert.ok(repo.getItem(listed.id)?.listIds?.includes(list.id));
  } finally {
    db.close();
  }
});

test('KEY-931: removing a custom source with zero kept articles deletes the source row and allows re-adding', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'Temporary Feed',
      url: 'https://temp.example.com',
      feedUrl: 'https://temp.example.com/feed',
      sourceType: 'rss',
      domainPillar: 'dunya',
      origin: 'user_custom',
    });
    repo.upsertItems(source.id, [
      { guid: 't-1', title: 'Disposable', url: 'https://temp.example.com/1', summary: 'tmp' },
    ]);

    assert.equal(repo.getSourceRemovalSummary(source.id).totalKeptCount, 0);
    assert.equal(repo.removeSource(source.id), true);
    assert.equal(repo.getSource(source.id), null);
    assert.equal(repo.listSources(true).length, 0);

    const addedAgain = repo.upsertSource({
      title: 'Temporary Feed',
      url: 'https://temp.example.com',
      feedUrl: 'https://temp.example.com/feed',
      sourceType: 'rss',
      domainPillar: 'dunya',
      origin: 'user_custom',
      enabled: true,
      isDismissed: false,
    });
    assert.equal(addedAgain.isDismissed, false);
    assert.equal(repo.listSources(false).length, 1);
  } finally {
    db.close();
  }
});

test('KEY-931: Undo of markAllReadWithIds restores exactly the articles that were unread', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'Study Source',
      url: 'https://study.example.com',
      feedUrl: 'https://study.example.com/rss',
      sourceType: 'rss',
      domainPillar: 'akhirah',
    });
    repo.upsertItems(source.id, [
      { guid: 'r1', title: 'Already Read 1', url: 'https://study.example.com/r1' },
      { guid: 'r2', title: 'Already Read 2', url: 'https://study.example.com/r2' },
      { guid: 'u1', title: 'Unread 1', url: 'https://study.example.com/u1' },
      { guid: 'u2', title: 'Unread 2', url: 'https://study.example.com/u2' },
      { guid: 'u3', title: 'Unread 3', url: 'https://study.example.com/u3' },
    ]);

    const byGuid = new Map(repo.listItems({ smartView: 'all' }).map((it) => [it.guid, it]));
    repo.updateItemFlags(byGuid.get('r1')!.id, { isRead: true });
    repo.updateItemFlags(byGuid.get('r2')!.id, { isRead: true });

    const markedIds = repo.markAllReadWithIds({ sourceId: source.id });
    assert.equal(markedIds.length, 3);
    assert.deepEqual(
      [...markedIds].sort(),
      [byGuid.get('u1')!.id, byGuid.get('u2')!.id, byGuid.get('u3')!.id].sort(),
    );
    assert.equal(repo.getCounts().totalUnread, 0);

    // Undo restores ONLY u1, u2, u3 — r1 and r2 stay read
    const restored = repo.markItemsUnread(markedIds);
    assert.equal(restored, 3);
    assert.equal(repo.getItem(byGuid.get('r1')!.id)?.isRead, true);
    assert.equal(repo.getItem(byGuid.get('r2')!.id)?.isRead, true);
    assert.equal(repo.getItem(byGuid.get('u1')!.id)?.isRead, false);
    assert.equal(repo.getItem(byGuid.get('u2')!.id)?.isRead, false);
    assert.equal(repo.getItem(byGuid.get('u3')!.id)?.isRead, false);
    assert.equal(repo.getCounts().totalUnread, 3);
  } finally {
    db.close();
  }
});

test('KEY-931: an article with only a note stays readable when its source is removed', () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    const source = repo.upsertSource({
      title: 'Small Journal', url: 'https://small.example.com', feedUrl: 'https://small.example.com/rss.xml',
      sourceType: 'rss', domainPillar: 'dunya', categorySlug: 'science', origin: 'user_custom',
    });
    repo.upsertItems(source.id, [
      { guid: 'noted', title: 'With a note', url: 'https://small.example.com/1', summary: 'S1' },
      { guid: 'plain', title: 'Without', url: 'https://small.example.com/2', summary: 'S2' },
    ]);
    const items = repo.listItems({ smartView: 'all' });
    const noted = items.find(item => item.guid === 'noted')!, plain = items.find(item => item.guid === 'plain')!;
    assert.equal(repo.removeSource(source.id, new Set([noted.id])), true);
    assert.equal(repo.getItem(noted.id)?.sourceTitle, 'Small Journal');
    assert.equal(repo.getItem(plain.id), null);
    assert.equal(repo.listSources(false).length, 0);
  } finally {
    db.close();
  }
});
