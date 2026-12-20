import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { SqliteKnowledgeRepository } from '../../src/main/database/repositories/knowledge.repository';
import {
  computeOffsetForIndex,
  computeWindowRange,
  DEFAULT_NOTE_ROW_GAP,
  DEFAULT_NOTE_ROW_HEIGHT,
} from '../../src/renderer/libs/notes/notes-windowing';
import {
  STUDY_NOTE_KNOWLEDGE_TYPES,
  syncKnowledgeRowForNote,
  upsertSavedStudyNote,
} from '../../src/renderer/hooks/useStudyNotes';
import type { StudyNote } from '../../src/shared/study-notes';
import type { KnowledgeItemDTO } from '../../src/shared/types/knowledge';

describe('KEY-761 Notes screen performance (notes-only load, in-place save, row windowing)', () => {
  it('getAllKnowledge(STUDY_NOTE_KNOWLEDGE_TYPES) returns only notes and skips highlights, quotes, bookmarks, and questions', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrations);
    try {
      db.prepare("INSERT INTO work(id, title) VALUES ('w1', 'كتاب اختبار')").run();
      const repo = new SqliteKnowledgeRepository(db);

      repo.saveKnowledge({ id: 'n1', workId: 'w1', knowledgeType: 'note', location: 'p:1', noteContent: 'ملاحظة كتاب' });
      repo.saveKnowledge({ id: 'sn1', knowledgeType: 'study_note', title: 'ملاحظة دراسة', noteContent: 'محتوى الدراسة' });
      repo.saveKnowledge({ id: 'r1', workId: 'w1', knowledgeType: 'reading_reflection', noteContent: 'تأمل قرائي' });
      repo.saveKnowledge({ id: 'h1', workId: 'w1', knowledgeType: 'highlight', location: 'p:2', highlightText: 'تظليل' });
      repo.saveKnowledge({ id: 'q1', workId: 'w1', knowledgeType: 'quote', location: 'p:3', quoteText: 'اقتباس' });
      repo.saveKnowledge({ id: 'b1', workId: 'w1', knowledgeType: 'bookmark', location: 'p:4', bookmarkLabel: 'علامة' });
      repo.saveKnowledge({ id: 'qu1', workId: 'w1', knowledgeType: 'question', location: 'p:5', questionText: 'سؤال؟' });

      const all = repo.getAllKnowledge();
      assert.equal(all.length, 7);

      const notesOnly = repo.getAllKnowledge(STUDY_NOTE_KNOWLEDGE_TYPES);
      assert.equal(notesOnly.length, 3);
      assert.deepEqual(
        notesOnly.map((item) => item.id).sort(),
        ['n1', 'r1', 'sn1'],
      );
      assert.equal(notesOnly.find((item) => item.id === 'sn1')?.title, 'ملاحظة دراسة');
      assert.equal(notesOnly.find((item) => item.id === 'sn1')?.noteContent, 'محتوى الدراسة');
    } finally {
      db.close();
    }
  });

  it('upsertSavedStudyNote and syncKnowledgeRowForNote update saved notes in place without dropping canonical fields', () => {
    const initialSaved: StudyNote[] = [
      {
        id: 'note-1',
        title: 'Old Title',
        content: 'Old Content',
        aliases: ['alias1'],
        tags: ['fiqh'],
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];
    const initialKnowledge: KnowledgeItemDTO[] = [
      {
        id: 'note-1',
        knowledgeType: 'study_note',
        title: 'Old Title',
        noteContent: 'Old Content',
        location: 'quran:2:255',
        revision: 1,
        tags: [{ id: 'tag-1', name: 'fiqh' }],
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const updated: StudyNote = {
      id: 'note-1',
      title: 'New Title',
      content: 'Updated Content',
      aliases: ['alias1'],
      tags: ['fiqh', 'usul'],
      revision: 2,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-20T12:00:00Z',
    };

    const nextSaved = upsertSavedStudyNote(initialSaved, updated);
    assert.equal(nextSaved.length, 1);
    assert.equal(nextSaved[0].title, 'New Title');
    assert.equal(nextSaved[0].content, 'Updated Content');

    const nextKnowledge = syncKnowledgeRowForNote(initialKnowledge, updated);
    assert.equal(nextKnowledge.length, 1);
    assert.equal(nextKnowledge[0].title, 'New Title');
    assert.equal(nextKnowledge[0].noteContent, 'Updated Content');
    assert.equal(nextKnowledge[0].location, 'quran:2:255');
    assert.equal(nextKnowledge[0].revision, 2);
    assert.deepEqual(nextKnowledge[0].tags?.map((t) => t.name), ['fiqh', 'usul']);

    // Inserting a brand-new note prepends it to saved without mutating existing knowledge rows.
    const brandNew: StudyNote = {
      id: 'note-2',
      title: 'Brand New',
      content: 'Fresh body',
      aliases: [],
      tags: [],
      createdAt: '2026-12-20T12:05:00Z',
      updatedAt: '2026-12-20T12:05:00Z',
    };
    const withNew = upsertSavedStudyNote(nextSaved, brandNew);
    assert.equal(withNew.length, 2);
    assert.equal(withNew[0].id, 'note-2');
    assert.equal(syncKnowledgeRowForNote(nextKnowledge, brandNew), nextKnowledge);
  });

  it('computeWindowRange renders only visible rows + overscan for 500 notes and tracks variable heights', () => {
    const ids = Array.from({ length: 500 }, (_, i) => `n-${i}`);
    const heights = new Map<string, number>();
    heights.set('n-0', 140);
    heights.set('n-1', 90);

    // At top with 600px viewport and overscan 5: should render a small slice, not 500 rows.
    const topRange = computeWindowRange(ids, heights, 0, 600, 5);
    assert.equal(topRange.startIndex, 0);
    assert.ok(topRange.endIndex > 5 && topRange.endIndex <= 20, `expected small window at top, got ${topRange.endIndex}`);
    assert.equal(topRange.topSpacerPx, 0);
    assert.ok(topRange.bottomSpacerPx > 40_000);

    // Scrolled to middle: window shifts cleanly with accurate top + bottom spacers.
    const midOffset = computeOffsetForIndex(ids, heights, 250);
    const midRange = computeWindowRange(ids, heights, midOffset.top, 600, 5);
    assert.ok(midRange.startIndex >= 240 && midRange.startIndex <= 250);
    assert.ok(midRange.endIndex >= 255 && midRange.endIndex <= 270);
    assert.ok(midRange.topSpacerPx > 25_000);
    assert.ok(midRange.bottomSpacerPx > 20_000);

    // Exact offset accounting for custom heights on n-0 and n-1.
    const idx2 = computeOffsetForIndex(ids, heights, 2, DEFAULT_NOTE_ROW_HEIGHT, DEFAULT_NOTE_ROW_GAP);
    assert.equal(idx2.top, 140 + DEFAULT_NOTE_ROW_GAP + 90 + DEFAULT_NOTE_ROW_GAP);

    // JSDOM fallback (viewportHeight === 0) still renders top rows while staying windowed.
    const jsdomRange = computeWindowRange(ids, heights, 0, 0, 5);
    assert.equal(jsdomRange.startIndex, 0);
    assert.ok(jsdomRange.endIndex >= 6 && jsdomRange.endIndex <= 20);
  });
});
