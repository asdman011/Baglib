import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { searchPoetry } from '../../src/main/services/poetry/queries';
import { MUALLAQAT } from '../../src/shared/muallaqat';

test("KEY-811: the collection is the ten Mu'allaqat in their usual order, and nothing else of their poets", () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE poets(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT, language TEXT DEFAULT 'ar', era TEXT, location TEXT);
    CREATE TABLE poems(id INTEGER PRIMARY KEY, poet_id INTEGER, title TEXT, language TEXT DEFAULT 'ar', layout_type TEXT DEFAULT 'bayt', meter TEXT, theme TEXT, language_variant TEXT, verse_count INTEGER DEFAULT 2, verses_json TEXT DEFAULT '[]', source_url TEXT)`);
  assert.deepEqual(searchPoetry(db, { collection: 'muallaqat' }).items, []);
  // The numbers run the other way, as they may in another pack.
  MUALLAQAT.forEach((entry, index) => {
    db.prepare('INSERT INTO poets(id,slug,name) VALUES(?,?,?)').run(index + 1, entry.poet, `poet ${index}`);
    db.prepare('INSERT INTO poems(id,poet_id,title,source_url) VALUES(?,?,?,?)').run(100 - index, index + 1, `ode ${index}`, entry.poem);
    db.prepare('INSERT INTO poems(poet_id,title,source_url) VALUES(?,?,?)').run(index + 1, 'another poem', `https://example.org/${index}`);
  });
  const found = searchPoetry(db, { collection: 'muallaqat' });
  assert.deepEqual(found.items.map(item => item.title), MUALLAQAT.map((_, index) => `ode ${index}`));
  assert.equal(found.next, null);
  assert.throws(() => searchPoetry(db, { collection: 'other' as 'muallaqat' }));
  db.close();
});
