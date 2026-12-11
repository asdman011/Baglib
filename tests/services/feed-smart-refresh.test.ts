import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { FeedRepository } from '../../src/main/services/feed/feed-db';
import { createFeedSyncScheduler } from '../../src/main/services/feed/sync-scheduler';
import { decideFeedRefresh, FEED_SMART_REFRESH_INTERVAL_MS } from '../../src/main/services/feed/smart-refresh';
import { activeHeavyWork, beginHeavyWork, trackHeavyMethods } from '../../src/main/services/heavy-work';

// KEY-619: the Feed refreshes in the background only at a good moment, never during heavy work.

const calm = { heavyWork: [] as string[], cpuBusyPercent: 10, systemIdleSeconds: 0, onBattery: false, sinceLastRefreshMs: null, refreshing: false };
const HOUR = FEED_SMART_REFRESH_INTERVAL_MS;

test('the refresh decision: idle or reading yes; heavy work, a busy computer or too soon no; battery rarely', () => {
  assert.deepEqual(decideFeedRefresh({ ...calm }), { run: true, reason: 'light-activity' });
  assert.deepEqual(decideFeedRefresh({ ...calm, systemIdleSeconds: 600 }), { run: true, reason: 'idle' });
  assert.equal(decideFeedRefresh({ ...calm, heavyWork: ['ocr'] }).reason, 'heavy-work');
  assert.equal(decideFeedRefresh({ ...calm, heavyWork: ['transcription'], systemIdleSeconds: 9999 }).run, false, 'even when away');
  assert.equal(decideFeedRefresh({ ...calm, cpuBusyPercent: 85 }).reason, 'busy-computer');
  assert.equal(decideFeedRefresh({ ...calm, cpuBusyPercent: null }).run, true, 'unknown load does not block');
  assert.equal(decideFeedRefresh({ ...calm, sinceLastRefreshMs: HOUR / 2 }).reason, 'not-due');
  assert.equal(decideFeedRefresh({ ...calm, sinceLastRefreshMs: HOUR + 1 }).run, true);
  assert.equal(decideFeedRefresh({ ...calm, onBattery: true, sinceLastRefreshMs: HOUR + 1 }).reason, 'battery');
  assert.equal(decideFeedRefresh({ ...calm, onBattery: true, sinceLastRefreshMs: 4 * HOUR }).run, true);
  assert.equal(decideFeedRefresh({ ...calm, refreshing: true }).reason, 'refreshing');
});

test('heavy jobs are counted while they run, including nested and failing calls', async () => {
  class Worker {
    async inner() { return 1; }
    async outer() { await this.inner(); assert.deepEqual(activeHeavyWork(), ['ocr']); return 2; }
    async broken() { throw new Error('boom'); }
  }
  trackHeavyMethods(Worker.prototype, 'ocr', ['inner', 'outer', 'broken']);
  trackHeavyMethods(Worker.prototype, 'ocr', ['inner']);
  const w = new Worker();
  assert.equal(await w.outer(), 2);
  await assert.rejects(() => w.broken(), /boom/);
  assert.deepEqual(activeHeavyWork(), []);
  const done = beginHeavyWork('transcription');
  done();
  done();
  assert.deepEqual(activeHeavyWork(), []);
});

test('the background loop waits out heavy work, refreshes once it ends, and not again until due', async () => {
  const db = new Database(':memory:');
  try {
    const repo = new FeedRepository(db);
    repo.upsertSource({ title: 'S', url: 'https://example.com/', feedUrl: 'https://example.com/rss', sourceType: 'rss', domainPillar: 'dunya', categorySlug: 'general' });
    let fetches = 0;
    let heavy: string[] = ['transcription'];
    const scheduler = createFeedSyncScheduler(repo, {
      idleDelayMs: 5,
      fetcher: async (url: string) => {
        if (String(url).includes('/feed-registry/')) return new Response(null, { status: 404 });
        fetches += 1;
        return new Response('<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><item><title>a</title><link>https://example.com/a</link><guid>a</guid></item></channel></rss>', { status: 200, headers: { 'content-type': 'application/rss+xml' } });
      },
      smart: { readConditions: () => ({ heavyWork: heavy, cpuBusyPercent: 5, systemIdleSeconds: 0, onBattery: false }), checkMs: 10, intervalMs: 60_000 },
    });
    scheduler.startIdleSync();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(fetches, 0, 'no refresh while transcription runs');
    assert.equal(scheduler.backgroundState().lastDecision?.reason, 'heavy-work');
    heavy = [];
    for (let i = 0; i < 50 && fetches === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetches, 1, 'refreshed once the heavy work ended');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(fetches, 1, 'not again before the interval');
    assert.equal(scheduler.backgroundState().lastDecision?.reason, 'not-due');
    assert.ok(scheduler.backgroundState().lastFullRefreshAt);
    scheduler.stop();
    assert.equal(scheduler.isIdleScheduled(), false);
  } finally {
    db.close();
  }
});
