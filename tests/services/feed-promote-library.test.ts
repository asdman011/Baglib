import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';

// KEY-614: saving a Feed article to the Library brings its notes along and finds a paper's own PDF.

test('a scholarly page\'s own PDF is found from citation_pdf_url', async () => {
  const { findCitationPdfUrl } = await import('../../src/main/services/feed/knowledge-bridge');
  const html = '<html><head><meta name="citation_title" content="x"><meta content="/article/download/12/34?x=1&amp;y=2" name="citation_pdf_url"></head></html>';
  assert.equal(findCitationPdfUrl(html, 'https://journal.example.org/article/view/12'), 'https://journal.example.org/article/download/12/34?x=1&y=2');
  assert.equal(findCitationPdfUrl('<meta name="citation_pdf_url" content="javascript:alert(1)">', 'https://a.org/'), null);
  assert.equal(findCitationPdfUrl('<meta name="description" content="x.pdf">', 'https://a.org/'), null);
});

test('feed highlights and notes are copied onto the Library book once, and stay in the Feed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-feed-promote-'));
  process.env.BAGLIB_DATA_DIR = dir;
  const { getDatabase, closeDatabase } = await import('../../src/main/database/connection');
  try {
    const db = getDatabase();
    runMigrations(db, migrations);
    db.prepare("INSERT INTO work (id, work_type_id, title) VALUES ('w1', 'wt-book', 'مقال محفوظ')").run();
    const { saveFeedKnowledge, listFeedKnowledge, copyFeedKnowledgeToWork } = await import('../../src/main/services/feed/knowledge-bridge');
    const { SqliteKnowledgeRepository } = await import('../../src/main/database/repositories/knowledge.repository');
    const base = { feedItemId: 'item-9', feedItemUrl: 'https://example.org/a', feedItemTitle: 'مقال' };
    saveFeedKnowledge({ ...base, knowledgeType: 'highlight', quotedText: 'نص مظلل', color: 'green' });
    saveFeedKnowledge({ ...base, knowledgeType: 'note', noteContent: 'my thought' });
    saveFeedKnowledge({ feedItemId: 'other', feedItemUrl: 'https://example.org/b', feedItemTitle: 'b', knowledgeType: 'note', noteContent: 'not this one' });

    assert.equal(copyFeedKnowledgeToWork('item-9', 'w1'), 2);
    const onBook = new SqliteKnowledgeRepository(db).getKnowledgeByWork('w1');
    assert.equal(onBook.length, 2);
    assert.ok(onBook.some((k) => k.quotedText === 'نص مظلل' && k.color === 'green'));
    assert.ok(onBook.some((k) => k.noteContent === 'my thought'));
    assert.equal(listFeedKnowledge('item-9').length, 2, 'the Feed keeps its own records');
    assert.equal(copyFeedKnowledgeToWork('item-9', 'w1'), 0, 'saving again copies nothing twice');
    saveFeedKnowledge({ ...base, knowledgeType: 'quote', quotedText: 'later quote' });
    assert.equal(copyFeedKnowledgeToWork('item-9', 'w1'), 1, 'only the new one');
  } finally {
    closeDatabase();
    delete process.env.BAGLIB_DATA_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
