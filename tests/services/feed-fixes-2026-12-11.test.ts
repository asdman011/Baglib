import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sanitizeReaderHtml } from '../../src/main/services/feed/reader-extract';
import { resolveTimezoneOffsetHours } from '../../src/shared/athan-calculator';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';

// Feed fixes, 2026-12-11 (KEY-607): equations in Clean Reader, feed notes without scanning the Library, one
// whole-source overview per item, and a prayer clock that no longer rebuilds a date formatter on every tick.

test('MathML equations stay in Clean Reader, with only layout markup', () => {
  const clean = sanitizeReaderHtml(
    '<p>Energy <math display="block" onclick="x()"><mrow><mi href="javascript:x">E</mi><mo>=</mo><mi>m</mi><msup><mi>c</mi><mn>2</mn></msup></mrow>' +
      '<semantics><mi>x</mi><annotation-xml encoding="text/html"><img src=x onerror=alert(1)></annotation-xml></semantics></math> holds.</p>',
  );
  assert.ok(clean.includes('<math'), clean);
  assert.ok(clean.includes('<msup>'), clean);
  assert.ok(clean.includes('display="block"'), clean);
  assert.ok(!/onclick|href|annotation|<img|onerror/i.test(clean), clean);
});

test('HTML smuggled inside an equation becomes plain text', () => {
  const clean = sanitizeReaderHtml('<math><mtext><table><style><img src=x onerror=alert(1)></style></table></mtext></math>');
  assert.ok(!/<img|<style|<table/i.test(clean), clean);
});

test('TeX equations in script tags are shown as text instead of disappearing', () => {
  const clean = sanitizeReaderHtml('<p>Let <script type="math/tex">a^2+b^2=c^2</script> hold.</p><script type="math/tex; mode=display">\\int_0^1 x\\,dx</script><script>alert(1)</script>');
  assert.ok(clean.includes('a^2+b^2=c^2'), clean);
  assert.ok(clean.includes('<div class="feed-tex" dir="ltr">'), clean);
  assert.ok(!/<script|alert/.test(clean), clean);
});

test('the prayer clock offset matches the zone, cached or not', () => {
  const summer = new Date(Date.UTC(2026, 6, 1, 12, 0, 30, 500));
  const winter = new Date(Date.UTC(2026, 0, 15, 23, 59, 59, 999));
  assert.equal(resolveTimezoneOffsetHours(winter, 'Asia/Riyadh'), 3);
  assert.equal(resolveTimezoneOffsetHours(summer, 'Asia/Riyadh'), 3);
  assert.equal(resolveTimezoneOffsetHours(winter, 'America/New_York'), -5);
  assert.equal(resolveTimezoneOffsetHours(summer, 'America/New_York'), -4);
  assert.equal(resolveTimezoneOffsetHours(summer, 'Asia/Kolkata'), 5.5);
  assert.equal(resolveTimezoneOffsetHours(summer, '+03:00'), 3);
  assert.equal(resolveTimezoneOffsetHours(summer, 'Not/AZone'), -summer.getTimezoneOffset() / 60);
});

test('feed notes are read without the Library, and an overview is saved once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-notes-'));
  process.env.BAGLIB_DATA_DIR = dir;
  const { getDatabase, closeDatabase } = await import('../../src/main/database/connection');
  try {
    const db = getDatabase();
    runMigrations(db, migrations);
    db.prepare("INSERT INTO work (id, work_type_id, title) VALUES ('w1', 'wt-book', 'كتاب')").run();
    const { SqliteKnowledgeRepository } = await import('../../src/main/database/repositories/knowledge.repository');
    const repo = new SqliteKnowledgeRepository(db);
    repo.saveKnowledge({ workId: 'w1', knowledgeType: 'note', location: '{"kind":"feed","feedItemId":"x"}', noteContent: 'book note' });
    repo.saveKnowledge({ workId: null, knowledgeType: 'note', location: '12', noteContent: 'loose note' });
    const { saveFeedKnowledge, listFeedKnowledge } = await import('../../src/main/services/feed/knowledge-bridge');
    const base = { feedItemId: 'item-1', feedItemUrl: 'https://example.org/a', feedItemTitle: 'مقال' };
    saveFeedKnowledge({ ...base, knowledgeType: 'highlight', quotedText: 'نص مظلل', color: 'amber' });
    const first = saveFeedKnowledge({ ...base, knowledgeType: 'note', noteContent: 'overview 1', anchorKind: 'overview' });
    const second = saveFeedKnowledge({ ...base, knowledgeType: 'note', noteContent: 'overview 2', anchorKind: 'overview' });
    assert.equal(second.id, first.id, 'the overview is updated in place');
    const listed = listFeedKnowledge('item-1');
    assert.equal(listed.filter((k) => k.anchorKind === 'overview').length, 1);
    assert.equal(listed.find((k) => k.anchorKind === 'overview')?.noteContent, 'overview 2');
    assert.equal(listed.length, 2, 'only the feed item\'s own records, not book or loose notes');
    assert.equal(listFeedKnowledge().length, 2);

    // A copy left by the old behaviour (a new row per save) goes to the trash on the next save.
    const { serializeFeedAnchor } = await import('../../src/main/services/feed/knowledge-bridge');
    repo.saveKnowledge({ workId: null, knowledgeType: 'note', location: serializeFeedAnchor({ ...base, anchorKind: 'overview' }), noteContent: 'stale copy' });
    saveFeedKnowledge({ ...base, knowledgeType: 'note', noteContent: 'overview 3', anchorKind: 'overview' });
    const after = listFeedKnowledge('item-1').filter((k) => k.anchorKind === 'overview');
    assert.equal(after.length, 1, JSON.stringify(after));
    assert.equal(after[0].noteContent, 'overview 3');
  } finally {
    closeDatabase();
    delete process.env.BAGLIB_DATA_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
