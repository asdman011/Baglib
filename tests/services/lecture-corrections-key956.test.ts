import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LectureSubtitles, WRITTEN_FOLDER } from '../../src/main/services/lectures/subtitles';
import { correct, withCorrections } from '../../src/shared/lecture-corrections';

const cues = [{ start: 0, end: 2, text: 'ولكن لا' }, { start: 2, end: 5, text: 'النبي صعصان كان يأكل' }, { start: 5, end: 8, text: 'كنت بتعظم النعمة' }];
const right = 'النبي صلى الله عليه وسلم كان يأكل';

test('a corrected sentence takes the place of the one a computer wrote', () => {
  const fixes = correct([], 'written', cues[1], ` ${right} `);
  assert.deepEqual(withCorrections(cues, fixes).map(cue => cue.text), [cues[0].text, right, cues[2].text]);
  assert.deepEqual(cues[1].text, 'النبي صعصان كان يأكل', 'the text itself is not changed');
});
test('correcting it again keeps the first words, and writing those takes the correction away', () => {
  const once = correct([], 'written', cues[1], right), twice = correct(once, 'written', { ...cues[1], text: right }, 'غيرها');
  assert.equal(twice.length, 1);
  assert.equal(twice[0].from, cues[1].text);
  assert.deepEqual(correct(twice, 'written', { ...cues[1], text: 'غيرها' }, cues[1].text), []);
});
test('it stays when the text is made anew and its sentences are cut differently', () => {
  const fixes = correct([], 'written', cues[1], right);
  const split = [cues[0], { start: 2.1, end: 3.4, text: 'النبي صعصان' }, { start: 3.4, end: 5.1, text: 'كان يأكل' }, cues[2]];
  assert.deepEqual(withCorrections(split, fixes).map(cue => cue.text), [cues[0].text, right, cues[2].text]);
  const long = [{ start: 0, end: 20, text: `ولكن لا ${cues[1].text} كنت بتعظم النعمة` }];
  assert.equal(withCorrections(long, fixes)[0].text, `ولكن لا ${right} كنت بتعظم النعمة`);
  const other = [{ start: 0, end: 20, text: 'كلام آخر' }];
  assert.deepEqual(withCorrections(other, fixes), other, 'words that are not there are not put in');
});
test('corrections are kept, the file is not written, and another file is left alone', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'baglib-fix-')), db = new Database(':memory:');
  db.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)');
  try {
    const folder = path.join(directory, WRITTEN_FOLDER), made = path.join(folder, 'id.vtt'), own = path.join(directory, 'own.srt'), media = path.join(directory, 'lesson.mp4');
    await mkdir(folder);
    const text = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nWelkom\n\n00:00:03.000 --> 00:00:05.000\nto all\n';
    await writeFile(made, text); await writeFile(own, text);
    const service = new LectureSubtitles(db), first = await service.load('id', media, made);
    assert.equal(first?.written, true);
    const fixed = await service.correct('id', media, first!.cues[0], 'Welcome');
    assert.deepEqual(fixed?.cues.map(cue => cue.text), ['Welcome', 'to all']);
    assert.equal((await new LectureSubtitles(db).load('id', media))?.cues[0].text, 'Welcome');
    assert.equal(await readFile(made, 'utf8'), text);
    const chosen = await service.load('id', media, own);
    assert.equal(chosen?.written, undefined);
    assert.equal(chosen?.cues[0].text, 'Welkom');
    await assert.rejects(service.correct('id', media, { start: 50, end: 60, text: '' }, 'x'));
    await assert.rejects(service.correct('id', media, chosen!.cues[0], '   '));
  } finally { db.close(); await rm(directory, { recursive: true, force: true }); }
});
