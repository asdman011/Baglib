import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { SqliteSettingsRepository } from '../../src/main/database/repositories/settings.repository';
import { StudyNotesService } from '../../src/main/services/study-notes';
import { isOnlySlash, matchesStudyQuery, studyBacklinks, studyLinks, studyLinkText, studyNoteHeading } from '../../src/shared/study-notes';

test('personal study notes persist without library works; edits preserve references and creation date', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)');
  const settings = new SqliteSettingsRepository(db);
  const service = new StudyNotesService(settings);
  const content = 'تأمل — reflection\n[[quran:warsh:2:255|البقرة]]\n[[sunnah:Bukhari:1:Bukhari:1:1|حديث]]';
  const first = service.save({ title: 'الهداية', content, aliases: ['Guidance', 'Guidance'], tags: ['قرآن'] });
  assert.equal(first.workId, undefined);
  assert.deepEqual(first.aliases, ['Guidance']);
  const restored = new StudyNotesService(new SqliteSettingsRepository(db));
  assert.equal(restored.list()[0].content, content);
  const next = restored.save({ ...first, title: 'فائدة' });
  assert.equal(next.createdAt, first.createdAt);
  assert.equal(studyLinks(next.content)[0].target, 'quran:warsh:2:255');
  assert.equal(studyLinks(next.content)[1].target, 'sunnah:Bukhari:1:Bukhari:1:1');
  assert.throws(() => service.save({ ...first, id: '../bad' }));
  assert.throws(() => service.save({ ...first, content: ' ' }));
  restored.remove(first.id); assert.deepEqual(service.list(), []);
  db.close();
});

test('links derive unique backlinks, ignore code examples and reject invalid/unsafe references', () => {
  const service = new StudyNotesService({ get: () => undefined, set: () => {}, getAll: () => ({}), delete: () => true });
  const first = service.save({ title: 'First', content: 'text', aliases: [], tags: [] });
  const second = service.save({ title: 'Second', content: `${studyLinkText(`note:${first.id}`, 'Alias', true)}\n${studyLinkText(`note:${first.id}`, 'First')}\n[[quran:hafs:2:255|Verse]]`, aliases: [], tags: [] });
  assert.deepEqual(studyBacklinks([first, second], `note:${first.id}`).map(note => note.id), [second.id]);
  assert.equal(studyLinks(second.content)[0].embed, true);
  assert.deepEqual(studyLinks('`[[note:test]]`\n```\n[[note:test]]\n```\n[[javascript:alert(1)]]\n[[quran:hafs:115:1]]'), []);
  assert.equal(studyLinkText('quran:hafs:2:255', 'آية | Test'), '[[quran:hafs:2:255|آية   Test]]');
});

test('note search handles Arabic tashkeel, alef variants and mixed scripts without merging ة/ه', () => {
  assert.equal(matchesStudyQuery('إِيمَان — Faith', 'ايمان faith'), true);
  assert.equal(matchesStudyQuery('الهداية', 'الهدايه'), false);
});

test('automatic headings show the thought or reference label rather than raw link IDs', () => {
  assert.equal(studyNoteHeading('![[note:some-long-id|Guidance]]\n[[quran:hafs:2:255|البقرة]]\n\n## تأمل — Reflection'), 'تأمل — Reflection');
  assert.equal(studyNoteHeading('[[sunnah:Bukhari:1:Bukhari:1:1|حديث النيات]]'), 'حديث النيات');
});

test('KEY-715: a note keeps its canvas beside its Markdown, and the canvas goes with the note', async () => {
  const { migrations } = await import('../../src/main/database/migrations');
  const { runMigrations } = await import('../../src/main/database/migrator');
  const { noteMarkdownHash } = await import('../../src/shared/study-notes');
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db, migrations);
  const service = new StudyNotesService(new SqliteSettingsRepository(db), db);
  const note = service.save({ title: 'لوحة', content: 'نص الملاحظة', aliases: [], tags: [] });
  assert.equal(service.getCanvas(note.id), null, 'no canvas until one is used');

  const snapshot = JSON.stringify({ type: 'page', meta: { id: 'doc' }, blocks: { flavour: 'affine:page', children: [] } });
  const hash = noteMarkdownHash(note.content);
  service.saveCanvas(note.id, { snapshot, markdownHash: hash, mode: 'edgeless' });
  const kept = service.getCanvas(note.id);
  assert.equal(kept?.snapshot, snapshot);
  assert.equal(kept?.mode, 'edgeless');
  assert.equal(kept?.markdownHash, hash);
  // The note's text, and so search and export, are unchanged.
  assert.equal(service.list(note.id)[0].content, 'نص الملاحظة');

  // Saved again: one row, updated.
  service.saveCanvas(note.id, { snapshot, markdownHash: hash, mode: 'page' });
  assert.equal(service.getCanvas(note.id)?.mode, 'page');
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM study_note_canvas').get() as { n: number }).n, 1);

  // Bad input is refused, and a canvas needs an existing note.
  assert.throws(() => service.saveCanvas(note.id, { snapshot: 'not json', markdownHash: hash, mode: 'page' }), /invalid-canvas/);
  assert.throws(() => service.saveCanvas(note.id, { snapshot, markdownHash: 'x', mode: 'page' }), /invalid-canvas/);
  assert.throws(() => service.saveCanvas(note.id, { snapshot, markdownHash: hash, mode: 'other' as 'page' }), /invalid-canvas/);
  assert.throws(() => service.saveCanvas('missing-note', { snapshot, markdownHash: hash, mode: 'page' }), /invalid-note/);
  assert.throws(() => service.getCanvas('../bad'), /invalid-note/);

  // The hash changes with the text and ignores trailing blank lines.
  assert.notEqual(noteMarkdownHash('a'), noteMarkdownHash('b'));
  assert.equal(noteMarkdownHash('a\n\n'), noteMarkdownHash('a'));

  // Deleting the note for good takes its canvas with it.
  db.prepare('DELETE FROM knowledge WHERE id=?').run(note.id);
  assert.equal(service.getCanvas(note.id), null);
  db.close();
});

test('KEY-715: a note written from a passage in the reader keeps a canvas too', async () => {
  const { migrations } = await import('../../src/main/database/migrations');
  const { runMigrations } = await import('../../src/main/database/migrator');
  const { noteMarkdownHash } = await import('../../src/shared/study-notes');
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db, migrations);
  const service = new StudyNotesService(new SqliteSettingsRepository(db), db);
  const insert = db.prepare('INSERT INTO knowledge(id, knowledge_type, location) VALUES(?, ?, ?)');
  for (const type of ['note', 'reading_reflection', 'quote']) insert.run('from-' + type, type, '1');
  const canvas = { snapshot: '{}', markdownHash: noteMarkdownHash('نص'), mode: 'edgeless' as const };
  service.saveCanvas('from-note', canvas);
  service.saveCanvas('from-reading_reflection', canvas);
  assert.equal(service.getCanvas('from-note')?.mode, 'edgeless');
  assert.deepEqual(service.canvasIds().sort(), ['from-note', 'from-reading_reflection']);
  assert.throws(() => service.saveCanvas('from-quote', canvas), /invalid-note/);
  // Editing the note afterwards keeps its canvas.
  service.save({ id: 'from-note', title: 'من القارئ', content: 'نص', aliases: [], tags: [] });
  assert.equal(service.getCanvas('from-note')?.mode, 'edgeless');
  db.close();
});

test('NOT-18: a "/" that was given up is no note, anything more is', () => {
  for (const text of ['/', '/quran', ' /حديث\n']) assert.equal(isOnlySlash(text), true, text);
  for (const text of ['/quran mercy', 'and/or', '/a\nb', '//', '/1', '']) assert.equal(isOnlySlash(text), false, text);
});
