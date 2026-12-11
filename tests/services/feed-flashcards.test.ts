import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { feedKnowledgeCard } from '../../src/main/services/feed/feed-cards';
import type { FeedKnowledgeAnchor } from '../../src/shared/feed';

// KEY-618: Feed highlights and notes become spaced-repetition review cards.

const base: FeedKnowledgeAnchor = {
  id: 'k1', knowledgeType: 'highlight', quotedText: '', noteContent: '', color: 'amber', feedItemId: 'i1',
  feedItemUrl: 'https://example.org/a', feedItemTitle: 'مقال عن الصبر', createdAt: '2026-12-11T00:00:00Z',
};

test('each Feed record becomes a card that asks you to recall it', () => {
  const long = 'الصبر نصف الإيمان وهو مفتاح الفرج وقد قال العلماء إن الصبر ثلاثة أنواع صبر على الطاعة وصبر عن المعصية';
  const passage = feedKnowledgeCard({ ...base, quotedText: long });
  assert.equal(passage?.back, long);
  assert.ok(passage?.front.endsWith('…') && long.startsWith(passage.front.replace(' …', '')), 'opening words on the front');
  assert.equal(passage?.sourceKind, 'note');
  assert.equal(passage?.sourceRef, 'feed-knowledge:k1');
  assert.equal(passage?.sourceLabel, 'مقال عن الصبر');
  assert.deepEqual(
    [feedKnowledgeCard({ ...base, quotedText: 'Short line', noteContent: 'why it matters' })?.front, feedKnowledgeCard({ ...base, quotedText: 'Short line', noteContent: 'why it matters' })?.back],
    ['Short line', 'why it matters'],
  );
  assert.equal(feedKnowledgeCard({ ...base, quotedText: 'Short line' })?.front, '«مقال عن الصبر»');
  assert.equal(feedKnowledgeCard({ ...base, knowledgeType: 'note', noteContent: 'idea', anchorKind: 'timestamp', timestampSeconds: 3725 })?.front, '«مقال عن الصبر» · 1:02:05');
  assert.equal(feedKnowledgeCard({ ...base }), null);
});

test('cards go into the named review deck once; making them again adds only new ones', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-cards-'));
  process.env.BAGLIB_DATA_DIR = dir;
  const { getDatabase, closeDatabase } = await import('../../src/main/database/connection');
  try {
    const db = getDatabase();
    runMigrations(db, migrations);
    const { makeFeedFlashcards } = await import('../../src/main/services/feed/feed-cards');
    const { CardDeckService } = await import('../../src/main/services/card-decks');
    const entries = [
      { ...base, id: 'a', quotedText: 'Patience is half of faith', noteContent: 'remember this' },
      { ...base, id: 'b', knowledgeType: 'note' as const, noteContent: 'a thought' },
      { ...base, id: 'c' },
    ];
    const first = makeFeedFlashcards(db, entries, 'الخلاصات');
    assert.equal(first.added, 2);
    assert.equal(first.alreadyMade, 0);
    const deck = new CardDeckService(db).list().find((d) => d.name === 'الخلاصات');
    assert.equal(deck?.cards, 2);
    const due = db.prepare(`SELECT COUNT(*) AS n FROM deck_card dc JOIN deck d ON d.id = dc.deck_id WHERE d.id = ?`).get(deck!.id) as { n: number };
    assert.equal(due.n, 2);
    const again = makeFeedFlashcards(db, [...entries, { ...base, id: 'd', quotedText: 'new one', noteContent: 'n' }], 'الخلاصات');
    assert.equal(again.added, 1);
    assert.equal(again.alreadyMade, 2);
    assert.equal(new CardDeckService(db).list().find((d) => d.name === 'الخلاصات')?.cards, 3);
  } finally {
    closeDatabase();
    delete process.env.BAGLIB_DATA_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
