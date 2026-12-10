/**
 * KEY-595: in-word and close-form highlighting, and the rank-first, counted, lecture-aware
 * "Inside books" search.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { highlightInlineText, highlightSnippetParts } from '../../src/shared/global-search';
import { createTestDatabase } from '../helpers/test-db';
import { ContentFtsRepository } from '../../src/main/database/repositories/content-fts.repository';

const marked = (parts: { text: string; hit: boolean }[]) => parts.filter(p => p.hit).map(p => p.text.trim());

describe('KEY-595 highlighting', () => {
  it('marks the query inside longer words and close forms', () => {
    assert.deepEqual(marked(highlightInlineText('seafood and foods are food', 'food')), ['food', 'food', 'food']);
    // Neighbouring hits join into one mark; every one of the three words is covered.
    assert.deepEqual(marked(highlightSnippetParts('قال عبدالله والله ما حلفت بالله', 'الله')), ['الله والله', 'بالله']);
    assert.ok(marked(highlightSnippetParts('زادهم إيمانهم ثباتا', 'الإيمان')).some(t => t.includes('إيمان')));
  });
  it('keeps Uthmani words highlighted', () => {
    assert.ok(marked(highlightSnippetParts('لِيَزۡدَادُوٓاْ إِيمَٰنٗا مَّعَ إِيمَٰنِهِمۡ وَٱلۡإِيمَٰنِ', 'الإيمان')).length > 0);
  });
  it('close forms: word endings only on long words, «ال» only when three letters remain', () => {
    assert.deepEqual(marked(highlightInlineText('he reads books', 'reading')), ['read']);
    assert.deepEqual(marked(highlightInlineText('a fool', 'food')), []);
    assert.deepEqual(marked(highlightSnippetParts('من الم نشرح', 'الم')), ['الم']);
  });
});

describe('KEY-595 Inside books search', () => {
  const seed = () => {
    const db = createTestDatabase();
    db.exec(`
      INSERT OR IGNORE INTO work_type (id, name, icon) VALUES ('wt-book', 'كتاب', 'book');
      INSERT INTO work (id, work_type_id, title) VALUES ('b1', 'wt-book', 'كتاب أول'), ('b2', 'wt-book', 'كتاب ثان');
    `);
    const repo = new ContentFtsRepository(db);
    const pages = (n: number, text: (i: number) => string) => Array.from({ length: n }, (_, i) => ({ pageNumber: i + 1, locationCfiOrPage: String(i + 1), chapterTitle: '', content: text(i) }));
    repo.indexBook('b1', pages(30, i => (i % 3 === 0 ? 'الله الله الله نور السماوات' : 'كلام عن العلم والله أعلم')));
    repo.indexBook('b2', pages(10, () => 'نص لا صلة له'));
    return repo;
  };
  it('pages through all hits in rank order and counts them', () => {
    const repo = seed();
    const first = repo.searchLibrary('الله', { query: 'الله', limit: 10, offset: 0 });
    const second = repo.searchLibrary('الله', { query: 'الله', limit: 10, offset: 10 });
    const rest = repo.searchLibrary('الله', { query: 'الله', limit: 50, offset: 20 });
    assert.equal(first.length + second.length + rest.length, 30);
    const keys = new Set([...first, ...second, ...rest].map(r => `${r.bookId}:${r.pageNumber}`));
    assert.equal(keys.size, 30);
    assert.equal(repo.countLibrary('الله', { query: 'الله' }), 30);
    assert.equal(repo.countLibrary('الله', { query: 'الله' }, 5), 5);
    // Pages that say it three times rank first.
    assert.ok(first.slice(0, 5).every(r => (r.pageNumber - 1) % 3 === 0));
  });
  it('answers the lectures scope at once when there are no lectures', () => {
    const repo = seed();
    assert.deepEqual(repo.searchLibrary('الله', { query: 'الله', scope: 'lectures' }), []);
    assert.equal(repo.searchLibrary('الله', { query: 'الله', scope: 'books', limit: 100 }).length, 30);
  });
});
