import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { PathwayService } from '../../src/main/services/pathways';

// KEY-862: "Add to pathway" from the menu of a book, a lecture, a course or a deck, and Undo.
function fixture() {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db, migrations);
  const works = new SqliteWorkRepository(db), service = new PathwayService(db);
  const pathway = service.save({ name: 'أصول الفقه', description: '', kind: 'curriculum', outline: '# الأدلة\nالإجماع\n# الاجتهاد\nشروط المجتهد' });
  const tagsOf = (id: string) => ({
    links: (db.prepare('SELECT t.name FROM work_tag w JOIN tag t ON t.id=w.tag_id WHERE w.work_id=? ORDER BY t.name').all(id) as { name: string }[]).map(row => row.name),
    kept: JSON.parse((db.prepare('SELECT metadata_json AS json FROM work WHERE id=?').get(id) as { json: string | null }).json ?? '{}').tags ?? [],
  });
  return { db, service, pathway, tagsOf, book: (title: string, tags: string[] = []) => works.addBook({ title, author: 'A', format: 'physical', tags } as never).id, count: (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n };
}

test('a book goes to the present stage, once, and Undo leaves everything as it was', () => {
  const { db, service, pathway, tagsOf, book, count } = fixture();
  try {
    const id = book('الورقات', ['متون']), reference = `book:${id}`, before = { tags: tagsOf(id), items: count('pathway_item'), tagRows: count('tag') };
    service.setDone(service.get(pathway.id).items[0].id, true);
    assert.deepEqual(service.holding(reference), []);
    const placed = service.place({ pathwayId: pathway.id, reference, title: 'الورقات' });
    assert.equal(placed.section, 'الاجتهاد'); assert.equal(placed.tag, 'made'); assert.deepEqual(service.holding(`${reference}#p=4`), [pathway.id]);
    assert.ok(tagsOf(id).links.includes('أصول الفقه'));
    assert.equal(service.place({ pathwayId: pathway.id, reference, title: 'الورقات' }).itemId, null, 'not twice');
    service.unplace(placed);
    assert.deepEqual({ tags: tagsOf(id), items: count('pathway_item'), tagRows: count('tag') }, before);
  } finally { db.close(); }
});

test('Undo keeps a tag the book had before, and one that other books use', () => {
  const { db, service, pathway, tagsOf, book } = fixture();
  try {
    const own = book('A', ['أصول الفقه']), other = book('B');
    service.unplace(service.place({ pathwayId: pathway.id, reference: `book:${own}`, title: 'A' }));
    assert.deepEqual(tagsOf(own).kept, ['أصول الفقه']);
    const placed = service.place({ pathwayId: pathway.id, reference: `book:${other}`, title: 'B' });
    assert.equal(placed.tag, 'linked'); service.unplace(placed);
    assert.deepEqual(tagsOf(other).links, []); assert.deepEqual(tagsOf(own).kept, ['أصول الفقه']);
  } finally { db.close(); }
});

test('a deck and a course become steps of their own, and Undo takes the planner task with them', () => {
  const { db, service, pathway, count } = fixture();
  try {
    const now = '2020-01-01T00:00:00.000Z', tasks = count('study_task');
    db.prepare('INSERT INTO deck (id,name,parent_id,created_at,updated_at) VALUES (?,?,?,?,?)').run('usul', 'Terms of usul', null, now, now);
    for (const id of ['1', '2', '3']) { db.prepare('INSERT INTO knowledge (id) VALUES (?)').run(id); db.prepare('INSERT INTO deck_card (deck_id,knowledge_id,added_at) VALUES (?,?,?)').run('usul', id, now); }
    const deck = service.place({ pathwayId: pathway.id, reference: 'deck:usul', title: 'Terms of usul' }), course = service.place({ pathwayId: pathway.id, reference: 'course:logic', title: 'Logic', total: 5 });
    const parts = service.get(pathway.id).items.flatMap(item => item.parts ?? []);
    assert.deepEqual(parts.map(part => [part.reference, part.unit, part.end]), [['deck:usul', 'cards', 3], ['course:logic', 'parts', 5]]);
    assert.deepEqual(service.holding('course:logic'), [pathway.id]);
    service.unplace(deck); service.unplace(course);
    assert.equal(count('study_task'), tasks); assert.equal(count('pathway_step_part'), 0); assert.equal(service.get(pathway.id).items.length, 2);
    assert.throws(() => service.place({ pathwayId: 'no-such', reference: 'deck:usul', title: 'x' }));
  } finally { db.close(); }
});
