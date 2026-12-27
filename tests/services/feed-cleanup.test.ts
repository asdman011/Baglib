import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import { FEED_CLEANUP_DEFAULT_DAYS, FEED_CLEANUP_KEEP_PER_SOURCE } from '../../src/shared/feed';

// Old-news cleanup (KEY-608): unread Feed news older than the chosen age goes; anything the reader kept or used stays.

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-11T12:00:00Z');

function setup() {
  const repo = new FeedRepository(new Database(':memory:'));
  const source = repo.upsertSource({ title: 'Journal', url: 'https://example.com', feedUrl: 'https://example.com/rss', sourceType: 'rss', domainPillar: 'dunya' });
  // Cleanup off while seeding so old items are stored, then the tests choose the age.
  repo.setCleanupDays(0);
  const ages = [0, 1, 2, 3, 4, 20, 21, 22, 23, 24, 25, 26, 40];
  repo.upsertItems(source.id, ages.map(days => ({ guid: `g${days}`, title: `Item ${days} days old`, url: `https://example.com/${days}`, publishedAt: new Date(NOW - days * DAY).toISOString() })));
  const byAge = (days: number) => repo.listItems({}).find(i => i.title === `Item ${days} days old`);
  return { repo, source, byAge };
}

test('cleanup defaults to 14 days and only accepts the offered choices', () => {
  const { repo } = setup();
  repo.setCleanupDays(undefined);
  assert.equal(repo.getCleanupDays(), FEED_CLEANUP_DEFAULT_DAYS);
  assert.equal(FEED_CLEANUP_DEFAULT_DAYS, 14);
  assert.equal(repo.setCleanupDays(7), 7);
  assert.equal(repo.setCleanupDays(3), 14, 'an unknown value falls back to the default');
  assert.equal(repo.setCleanupDays(0), 0);
});

test('unread news older than the cutoff is removed; read, saved, favourite, listed and annotated items stay', () => {
  const { repo, byAge } = setup();
  const list = repo.createList('Keep');
  repo.updateItemFlags(byAge(20)!.id, { isRead: true });
  repo.updateItemFlags(byAge(21)!.id, { isSavedLater: true });
  repo.updateItemFlags(byAge(22)!.id, { isFavorite: true });
  repo.setItemInList(byAge(23)!.id, list.id, true);
  const annotated = byAge(24)!.id;
  repo.setCleanupDays(14);
  const removed = repo.pruneOldUnread(new Set([annotated]), NOW);
  assert.equal(removed, 3, 'items 25, 26 and 40 days old');
  for (const days of [20, 21, 22, 23, 24]) assert.ok(byAge(days), `kept ${days}`);
  for (const days of [25, 26, 40]) assert.equal(byAge(days), undefined, `removed ${days}`);
  for (const days of [0, 1, 2, 3, 4]) assert.ok(byAge(days), `recent ${days} kept`);
});

test('"Never" keeps everything, and a source always keeps its newest few items', () => {
  const { repo, source, byAge } = setup();
  assert.equal(repo.pruneOldUnread(new Set(), NOW), 0);
  repo.setCleanupDays(1);
  repo.pruneOldUnread(new Set(), NOW + 365 * DAY);
  const left = repo.listItems({ sourceId: source.id });
  assert.equal(left.length, FEED_CLEANUP_KEEP_PER_SOURCE);
  assert.ok(byAge(0));
});

test('a refresh does not bring back news the cleanup removed', () => {
  const { repo, source } = setup();
  repo.setCleanupDays(14);
  repo.pruneOldUnread(new Set(), Date.now());
  const before = repo.listItems({ sourceId: source.id }).length;
  const result = repo.upsertItems(source.id, [
    { guid: 'old-again', title: 'Old again', url: 'https://example.com/old', publishedAt: new Date(Date.now() - 60 * DAY).toISOString() },
    { guid: 'fresh', title: 'Fresh', url: 'https://example.com/fresh', publishedAt: new Date().toISOString() },
  ]);
  assert.equal(result.inserted, 1);
  assert.equal(repo.listItems({ sourceId: source.id }).length, before + 1);
});

test('looking at how many items an age would remove changes nothing (KEY-860)', () => {
  const { repo, byAge } = setup();
  assert.equal(repo.oldUnreadIds(14, new Set(), NOW).length, 8);
  assert.equal(repo.oldUnreadIds(30, new Set(), NOW).length, 1);
  assert.equal(repo.oldUnreadIds(0, new Set(), NOW).length, 0);
  assert.equal(repo.getCleanupDays(), 0);
  for (const days of [20, 26, 40]) assert.ok(byAge(days));
});

test('"No" keeps the news that is already old, and what becomes old later is still removed (KEY-860)', () => {
  const { repo, source, byAge } = setup();
  repo.upsertItems(source.id, [5, 6].map(days => ({ guid: `g${days}`, title: `Item ${days} days old`, url: `https://example.com/${days}`, publishedAt: new Date(NOW - days * DAY).toISOString() })));
  assert.equal(repo.applyCleanup(7, false, new Set(), NOW), 7);
  assert.equal(repo.pruneOldUnread(new Set(), NOW), 0, 'nothing goes at once');
  assert.equal(repo.pruneOldUnread(new Set(), NOW + 3 * DAY), 2, 'items that were 5 and 6 days old have now passed a week');
  for (const days of [20, 26, 40]) assert.ok(byAge(days), `kept ${days}`);
  // A longer age applied with "No" does not take back the promise to the items kept before.
  repo.applyCleanup(14, false, new Set(), NOW);
  assert.equal(repo.pruneOldUnread(new Set(), NOW), 0);
  assert.ok(byAge(20));
});

test('"Yes" removes the news that is already old, also what was kept before (KEY-860)', () => {
  const { repo, byAge } = setup();
  repo.applyCleanup(14, false, new Set(), NOW);
  repo.applyCleanup(14, true, new Set(), NOW);
  assert.equal(repo.pruneOldUnread(new Set(), NOW), 8);
  assert.equal(byAge(20), undefined);
  assert.ok(byAge(4));
});
