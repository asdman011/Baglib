import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumePendingFeedScope,
  queuePendingFeedScope,
} from '../../src/renderer/utils/feed-navigation';
import type { FeedItem } from '../../src/shared/feed';

const SAMPLE_ITEM: FeedItem = {
  id: 'item-raqaiq-1',
  sourceId: 'src-raqaiq',
  title: 'تزكية النفس',
  url: 'https://example.com/raqaiq/1',
  summary: null,
  contentHtml: null,
  contentMarkdown: null,
  author: null,
  publishedAt: null,
  fetchedAt: '2026-12-05T00:00:00Z',
  mediaType: 'article',
  durationSeconds: null,
  thumbnailUrl: null,
  isRead: false,
  isFavorite: false,
  isSavedLater: false,
  isHidden: false,
  promotedWorkId: null,
  listIds: [],
};

test('queuePendingFeedScope hands off scope and item once and clears after consumption', () => {
  assert.equal(consumePendingFeedScope(), null);

  queuePendingFeedScope({
    scope: { smartView: 'raqaiq' },
    item: SAMPLE_ITEM,
  });

  const consumed = consumePendingFeedScope();
  assert.ok(consumed);
  assert.deepEqual(consumed.scope, { smartView: 'raqaiq' });
  assert.equal(consumed.item?.id, SAMPLE_ITEM.id);
  assert.equal(consumed.item?.title, SAMPLE_ITEM.title);

  // Subsequent reads return null
  assert.equal(consumePendingFeedScope(), null);
});
