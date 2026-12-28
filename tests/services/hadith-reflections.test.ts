/** KEY-902: what the user writes on a hadith is a note of the library, and the old ones are brought over without loss. */
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { KnowledgeHistoryService } from '../../src/main/services/knowledge-history';
import { PersonalCommentaryService } from '../../src/main/services/personal-commentary';
import { validCommentaryReference, validateCommentary, type CommentaryInput } from '../../src/shared/personal-commentary';
import { commentaryTarget } from '../../src/shared/note-targets';
import { HadithReflectionNote, moveHadithReflections } from '../../src/renderer/libs/hadith-reflections';
import { collectAnnotationsForTarget } from '../../src/renderer/utils/share-with-annotations';
import { FakeDropbox } from '../helpers/fake-clouds';
import { backupLibrary } from '../helpers/backup-library';

const OLD = 'baglib:sunnah:reflection:', AT = 'sunnah:Bukhari:1:Bukhari:1:3';
let store: Map<string, string>, db: Database.Database, service: PersonalCommentaryService, changes: number, broken: string;

/** The window as it is in the app: its store, and the library behind the same checks as the main process makes. */
function windowOver(database: Database.Database) {
  service = new PersonalCommentaryService(database);
  const asked = <T,>(work: () => T) => async () => work();
  const commentary = {
    list: (reference: string) => asked(() => { if (broken === 'list') throw new Error('closed'); if (!validCommentaryReference(reference)) throw new Error('invalid-request'); return service.list(reference); })(),
    save: (input: CommentaryInput) => asked(() => { if (broken === 'save') throw new Error('full'); const checked = validateCommentary(input); return service.save(broken === 'cut' ? { ...checked, text: checked.text.slice(0, 3) } : checked); })(),
    remove: (id: string) => asked(() => service.remove(id))(),
  };
  Object.assign(globalThis, {
    localStorage: { get length() { return store.size; }, key: (index: number) => [...store.keys()][index] ?? null, getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) },
    window: { electronAPI: { commentary }, dispatchEvent: () => { changes++; return true; } },
  });
}

beforeEach(() => {
  store = new Map(); changes = 0; broken = '';
  db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db, migrations);
  windowOver(db);
});

test('the words of the old store are in the library after the move, exactly, and the old copy is gone', async () => {
  const words = '  إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ — my own thought\n\nسطر ثانٍ 🌙\n';
  store.set(`${OLD}Bukhari:1:3`, words); store.set(`${OLD}Muslim:0:12`, 'second'); store.set(`${OLD}Muslim:2:1`, ' \n'); store.set('other', 'stays');
  await moveHadithReflections();
  assert.deepEqual(service.list(AT).map(entry => [entry.reference, entry.kind, entry.text]), [[AT, 'reflection', words]]);
  assert.equal(service.list('sunnah:Muslim:0:Muslim:0:12')[0].text, 'second');
  assert.deepEqual([...store], [['other', 'stays']]);
  assert.equal(changes, 1);
  await moveHadithReflections();
  assert.equal(service.list(AT).length, 1);
  assert.equal(service.search('النيات').length, 1, 'the search finds it');
  assert.equal(commentaryTarget(db.prepare("SELECT location FROM knowledge WHERE location LIKE '%Bukhari%'").pluck().get() as string), AT, 'Notes leads back to the hadith');
});

test('the old copy stays until the new one is written and read back', async () => {
  for (const fault of ['save', 'list', 'cut']) {
    store = new Map([[`${OLD}Bukhari:1:3`, 'كلماتي هنا']]); broken = fault; windowOver(db);
    await moveHadithReflections();
    assert.equal(store.get(`${OLD}Bukhari:1:3`), 'كلماتي هنا', fault);
    broken = '';
    assert.deepEqual(service.list(AT), [], fault);
  }
  await moveHadithReflections();
  assert.equal(service.list(AT)[0].text, 'كلماتي هنا');
  assert.equal(store.size, 0);
});

test('a note that is there already is neither replaced nor doubled', async () => {
  service.save({ reference: AT, kind: 'reflection', text: 'newer' });
  store.set(`${OLD}Bukhari:1:3`, 'older');
  await moveHadithReflections();
  assert.deepEqual(service.list(AT).map(entry => entry.text).sort(), ['newer', 'older']);
  store.set(`${OLD}Bukhari:1:3`, 'older');
  await moveHadithReflections();
  assert.equal(service.list(AT).length, 2);
  assert.equal(store.size, 0);
});

test('a very long text is kept whole, and a key that names no hadith is left alone', async () => {
  const long = Array.from({ length: 30_000 }, (_, index) => `كلمة${index}`).join(' ');
  store.set(`${OLD}Bukhari:1:3`, long); store.set(`${OLD}Unknown:1:3`, 'x');
  await moveHadithReflections();
  const parts = db.prepare("SELECT COALESCE(s.content,n.content) FROM knowledge k LEFT JOIN study_note_detail s ON s.knowledge_id=k.id LEFT JOIN note_detail n ON n.knowledge_id=k.id ORDER BY k.rowid").pluck().all() as string[];
  assert.equal(parts.join(''), long);
  assert.deepEqual([...store.keys()], [`${OLD}Unknown:1:3`]);
});

test('the box reads, writes on, survives a change made in Notes, and gives its note to the trash', async () => {
  const note = new HadithReflectionNote(AT);
  assert.equal(await note.read(), '');
  await note.save('one'); await note.save('one two');
  assert.equal(service.list(AT).length, 1);
  assert.equal(await new HadithReflectionNote(AT).read(), 'one two');
  const [entry] = service.list(AT);
  service.save({ id: entry.id, reference: AT, kind: 'reflection', text: 'from Notes', expectedRevision: entry.revision });
  await note.save('one two three');
  assert.deepEqual(service.list(AT).map(item => [item.id, item.text]), [[entry.id, 'one two three']]);
  assert.ok(new KnowledgeHistoryService(db).list(entry.id).length >= 4, 'the words from Notes are in its history');
  service.remove(entry.id);
  await note.save('again');
  assert.deepEqual(service.list(AT).map(item => item.text), ['again']);
  assert.equal(await note.remove(), true);
  assert.deepEqual(service.list(AT), []);
  // Only this hadith: 1:3 is not 1:30.
  service.save({ reference: 'sunnah:Bukhari:1:Bukhari:1:30', kind: 'reflection', text: 'other' });
  assert.equal(await note.read(), '');
});

test('sharing the hadith takes the reflection from the library, once', async () => {
  service.save({ reference: AT, kind: 'reflection', text: 'shared words' });
  const shared = await collectAnnotationsForTarget({ target: AT, hadithId: 'Bukhari:1:3' }, 'en', key => key, { allKnowledge: [], notes: [] });
  assert.deepEqual(shared.comments, ['shared words']);
});

test('a backup carries the reflection to an empty library', async t => {
  const remote = new FakeDropbox(), app = backupLibrary(t, remote);
  app.options.advanced = true; app.cloud.setAppId('dropbox', 'stand-in-app'); app.options.advanced = false;
  windowOver(app.db);
  store.set(`${OLD}Bukhari:1:3`, 'تأمّل يبقى');
  await moveHadithReflections();
  await app.cloud.connect('dropbox', 'en', '');
  const item = await app.cloud.backup('dropbox', () => {});
  app.db.prepare('DELETE FROM knowledge').run();
  assert.deepEqual(new PersonalCommentaryService(app.db).list(AT), []);
  await app.cloud.restore('dropbox', item.id, () => {});
  app.restart();
  assert.equal(new PersonalCommentaryService(app.db).list(AT)[0].text, 'تأمّل يبقى');
});

test('only a real hadith address is taken', () => {
  for (const good of [AT, `${AT}#w2-4`, 'hadith:9']) assert.ok(validCommentaryReference(good), good);
  for (const bad of ['sunnah:Bukhari', 'sunnah:Bukhari:1:', 'sunnah:Bukhari:1:a b', 'sunnah:Bukhari:1:x%']) assert.ok(!validCommentaryReference(bad), bad);
});
