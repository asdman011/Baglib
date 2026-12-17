// KEY-729: opening a lecture no longer rewrites its transcript in the search index when nothing changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { indexLectureTranscriptIfChanged, transcriptFingerprint } from '../../src/main/services/lectures/transcript-index';

const cues = [
  { start: 0, end: 4, text: 'بسم الله الرحمن الرحيم.' },
  { start: 4.6, end: 9, text: 'الدرس الأول في تربية الطفل.' },
  { start: 9, end: 12, text: '  ' },
];

test('a transcript is indexed once, again only when its words change, and stays searchable', async () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db, migrations);
  db.prepare("INSERT INTO work (id, title) VALUES ('lec-1', 'محاضرة')").run();
  const rows = () => (db.prepare("SELECT COUNT(*) AS n FROM book_content_fts WHERE book_id = 'lec-1'").get() as { n: number }).n;
  let deletes = 0;
  const realPrepare = db.prepare.bind(db);
  (db as unknown as { prepare: typeof db.prepare }).prepare = ((sql: string) => {
    const statement = realPrepare(sql);
    if (!/DELETE FROM book_content_fts WHERE book_id/u.test(sql)) return statement;
    const run = statement.run.bind(statement);
    (statement as unknown as { run: typeof statement.run }).run = ((...args: unknown[]) => { deletes++; return run(...(args as [])); }) as typeof statement.run;
    return statement;
  }) as typeof db.prepare;

  assert.equal(await indexLectureTranscriptIfChanged(db, 'lec-1', cues), true, 'first open indexes');
  const first = rows();
  assert.ok(first > 0);
  assert.equal(await indexLectureTranscriptIfChanged(db, 'lec-1', cues), false, 'reopening with the same words skips the index');
  assert.equal(await indexLectureTranscriptIfChanged(db, 'lec-1', cues.map(cue => ({ ...cue, end: cue.end + 1 }))), false, 'end times alone do not matter');
  assert.equal(deletes, 0, 'no full-table delete, ever');
  assert.equal(rows(), first);

  assert.equal(await indexLectureTranscriptIfChanged(db, 'lec-1', [...cues, { start: 20, end: 24, text: 'والحمد لله.' }]), true, 'new words index again');
  assert.equal(rows(), first + 1, 'old rows replaced, not doubled');
  assert.equal(deletes, 0, 'old rows are removed by id, never with a full-table delete');
  const hit = db.prepare("SELECT COUNT(*) AS n FROM book_content_fts WHERE book_content_fts MATCH 'والحمد'").get() as { n: number };
  assert.equal(hit.n, 1);

  assert.equal(await indexLectureTranscriptIfChanged(db, 'lec-1', []), false);
  assert.equal(await indexLectureTranscriptIfChanged(db, '', cues), false);
  // Two opens at once index once.
  const changed = [...cues, { start: 30, end: 32, text: 'ختام الدرس.' }];
  const both = await Promise.all([indexLectureTranscriptIfChanged(db, 'lec-1', changed), indexLectureTranscriptIfChanged(db, 'lec-1', changed)]);
  assert.deepEqual(both, [true, false]);
  db.close();
});

test('the fingerprint follows the words and start times, and ignores blank cues', () => {
  const base = transcriptFingerprint(cues);
  assert.match(base, /^transcript:v1:[0-9a-f]{32}$/u);
  assert.equal(transcriptFingerprint(cues.filter(cue => cue.text.trim())), base);
  assert.notEqual(transcriptFingerprint([{ ...cues[0], text: 'كلام آخر' }, cues[1]]), base);
  assert.notEqual(transcriptFingerprint([{ ...cues[0], start: 2 }, cues[1]]), base);
});
