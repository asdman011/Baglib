// Reading sessions hold real reading: not an open book, not another tab, not the same time twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { READING_PAUSE_MS, ReadingSegments, type ReadingSegment } from '../../src/shared/reading-segments';
import { createTestDatabase } from '../helpers/test-db';
import { ReadingLogService } from '../../src/main/services/reading-log';
import { StudyInsightsService } from '../../src/main/services/statistics/study-insights.service';

test('a session ends at the last sign of reading, and counts the pages left behind', () => {
  const found: ReadingSegment[] = [];
  const segments = new ReadingSegments(segment => found.push(segment));
  segments.sign(0, 100);
  segments.sign(60_000, 101);
  segments.sign(120_000, 102);
  segments.sign(121_000, 101);
  segments.check(120_000 + READING_PAUSE_MS / 2);
  assert.equal(found.length, 0, 'still reading');
  segments.check(8 * 3_600_000);
  assert.deepEqual(found, [{ startedAt: 0, endedAt: 121_000, pages: 2, from: 100, to: 101 }], 'the night is not counted');
  segments.end();
  assert.equal(found.length, 1, 'ended once');
  // A sign after a pause starts a new session even when nothing checked in between.
  segments.sign(10_000_000, 5);
  segments.sign(10_030_000, 5);
  segments.sign(20_000_000, 6);
  segments.end();
  assert.deepEqual(found.slice(1).map(segment => [segment.endedAt - segment.startedAt, segment.pages]), [[30_000, 0]], 'a glance is not a session');
});

test('earlier page times stay in the log, joined, and are not counted inside a session', () => {
  const db = createTestDatabase();
  try {
    db.exec("INSERT INTO work(id,title) VALUES('b','كتاب'); INSERT INTO reading_book_stat(id,title) VALUES('b','كتاب')");
    const at = (text: string) => Date.parse(text) / 1000;
    const dwell = (page: number, start: string, seconds: number) => db.prepare('INSERT INTO reading_page_stat(id_book,page,start_time,duration,total_pages) VALUES(?,?,?,?,100)').run('b', page, at(start), seconds);
    dwell(1, '2026-10-01T10:00:00Z', 60); dwell(2, '2026-10-01T10:01:00Z', 120); dwell(2, '2026-10-01T10:05:00Z', 30);
    dwell(3, '2026-10-02T09:00:00Z', 90);
    dwell(4, '2026-11-01T08:00:10Z', 100); dwell(5, '2026-11-01T08:02:00Z', 100);
    db.prepare("INSERT INTO reading_session(id,work_id,started_at,ended_at,pages_read) VALUES('s','b','2026-11-01T08:00:00.000Z','2026-11-01T08:10:00.000Z',2)").run();
    // Sessions once saved without a start say nothing about time.
    db.prepare("INSERT INTO reading_session(id,work_id,started_at,ended_at,pages_read) VALUES('old','b',NULL,'2026-10-01T10:30:00.000Z',9)").run();
    const log = new ReadingLogService(db).read('b');
    assert.deepEqual(log.sessions.map(session => [session.startedAt, session.seconds, session.pages]), [['2026-11-01T08:00:00.000Z', 600, 2], ['2026-10-02T09:00:00.000Z', 90, 1], ['2026-10-01T10:00:00.000Z', 210, 2]]);
    assert.deepEqual([log.seconds, log.pages, log.firstRead], [900, 5, '2026-10-01T10:00:00.000Z']);
    const summary = new StudyInsightsService(db).summary(new Date('2026-11-01T12:00:00Z'));
    assert.deepEqual([summary.seconds, summary.sessionCount, summary.secondsPerSession], [900, 1, 600]);
  } finally { db.close(); }
});
