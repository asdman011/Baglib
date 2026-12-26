import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { LectureLibrary } from '../../src/main/services/lectures/lecture-library';
import { LectureSeriesRepository } from '../../src/main/database/repositories/lecture-series.repository';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { OnlineLectures } from '../../src/main/services/lectures/online-lectures';
import { isYouTubePlayerRequest } from '../../src/main/services/shield/content-shield.service';
import { isOnlineLecture, readOnlineAddress } from '../../src/shared/online-lectures';
import { nearestRate } from '../../src/shared/lectures';

const LIST = 'PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC';
const id = (n: number) => `video-${String(n).padStart(5, '0')}`;

/** YouTube as far as BagLib asks it: names and pictures. `lost` videos are gone, `kept` ones are for YouTube only. */
function fixture() {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db, migrations);
  const youtube = { titles: new Map<string, string>([[LIST, 'شرح الأربعين']]), lost: new Set<string>(), kept: new Set<string>(), down: false, asked: [] as string[], atOnce: 0, most: 0 };
  const fetcher = async (address: string): Promise<Response> => {
    youtube.asked.push(address);
    youtube.most = Math.max(youtube.most, ++youtube.atOnce);
    await new Promise(resolve => setTimeout(resolve, 1));
    youtube.atOnce--;
    if (youtube.down) throw new Error('no internet');
    if (address.startsWith('https://i.ytimg.com/')) return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, address.length]));
    const url = new URL(new URL(address).searchParams.get('url')!), name = url.searchParams.get('list') ?? url.searchParams.get('v')!;
    if (youtube.kept.has(name)) return new Response('Unauthorized', { status: 401 });
    if (youtube.lost.has(name)) return new Response('Not Found', { status: 404 });
    return Response.json({ title: youtube.titles.get(name) ?? `Lesson ${name}`, author_name: 'قناة العلم', thumbnail_url: `https://i.ytimg.com/vi/${name}/hqdefault.jpg` });
  };
  const covers: string[] = [];
  const online = new OnlineLectures(db, fetcher, bytes => { covers.push(bytes.toString('hex')); return `C:/covers/${covers.length}.jpg`; }, 0);
  return { db, youtube, online, library: new LectureLibrary(db), series: new LectureSeriesRepository(db), works: new SqliteWorkRepository(db) };
}

test('an address names a playlist, a video or both; anything else is refused', () => {
  assert.deepEqual(readOnlineAddress(`https://www.youtube.com/playlist?list=${LIST}`), { videoId: null, playlistId: LIST });
  assert.deepEqual(readOnlineAddress(` youtube.com/watch?v=lIHL1w6x1iM&list=${LIST}&index=2 `), { videoId: 'lIHL1w6x1iM', playlistId: LIST });
  assert.deepEqual(readOnlineAddress('https://youtu.be/lIHL1w6x1iM?t=40'), { videoId: 'lIHL1w6x1iM', playlistId: null });
  assert.deepEqual(readOnlineAddress('https://www.youtube.com/watch?v=lIHL1w6x1iM&list=RDlIHL1w6x1iM'), { videoId: 'lIHL1w6x1iM', playlistId: null }, 'a mix is made for one viewer only');
  for (const wrong of ['', 'lecture', 'https://example.com/watch?v=lIHL1w6x1iM', 'https://www.youtube.com/@channel', 'https://youtube.com.example.com/watch?v=lIHL1w6x1iM']) assert.equal(readOnlineAddress(wrong), null, wrong);
});

test('a playlist becomes a series in its order, with names, pictures and a source without a file', async () => {
  const { db, online, library, series, works, youtube } = fixture();
  const told: number[] = [], ids = Array.from({ length: 12 }, (_, n) => id(12 - n));
  youtube.lost.add(ids[3]); youtube.kept.add(ids[4]);
  const added = await online.addPlaylist(LIST, ids, progress => told.push(progress.done));
  assert.equal(added.left, 2);
  assert.deepEqual(told, ids.map((_, n) => n + 1));
  assert.ok(youtube.most <= 6, 'YouTube is asked a few things at a time');
  const [group] = series.list(), wanted = ids.filter((_, n) => n !== 3 && n !== 4);
  assert.equal(group.name, 'شرح الأربعين');
  assert.equal(group.playlist?.playlistId, LIST);
  const lectures = new Map(library.list().map(item => [item.id, item]));
  assert.deepEqual(group.items.map(item => lectures.get(item.workId)!.online!.videoId), wanted);
  const first = lectures.get(group.items[0].workId)!;
  assert.deepEqual([first.path, first.kind, first.missing, first.online!.channel, first.online!.state], ['', 'video', false, 'قناة العلم', 'available']);
  const book = works.getById(first.id)!;
  assert.ok(isOnlineLecture(book) && book.coverImage?.startsWith('C:/covers/') && book.speaker === 'قناة العلم');
  assert.equal(book.recordingUrl, `https://www.youtube.com/watch?v=${wanted[0]}`);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM file_source_detail').get() as { n: number }).n, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM source').get() as { n: number }).n, 10);
});

test('its place, its order and its removal are those of every lecture', async () => {
  const { online, library, series } = fixture();
  await online.addPlaylist(LIST, [id(1), id(2), id(3)]);
  const [group] = series.list(), [a, b, c] = group.items.map(item => item.workId);
  library.saveProgress(b, { position: 61.5, rate: nearestRate(0.25), completed: false });
  library.saveDuration(b, 600);
  assert.deepEqual(library.progress(b), { position: 61.5, rate: 0.5, completed: false });
  series.reorder(group.id, [c, a, b]);
  assert.deepEqual(series.list()[0].items.map(item => item.workId), [c, a, b]);
  series.assign(a, null);
  library.remove(c);
  assert.deepEqual(series.list()[0].items.map(item => item.workId), [b]);
  await assert.rejects(library.relink(b, 'C:/some/file.mp4'));
});

test('looking for new videos adds them at the end, once, and does not bring back what was removed', async () => {
  const { online, library, series, youtube } = fixture();
  youtube.lost.add(id(3));
  const { seriesId } = await online.addPlaylist(LIST, [id(1), id(2), id(3)]);
  library.remove(series.list()[0].items[0].workId);
  const again = await online.refresh(seriesId!, [id(4), id(1), id(2)]);
  assert.deepEqual([again.lectureIds.length, again.left], [1, 0]);
  const names = () => { const all = new Map(library.list().map(item => [item.id, item])); return series.list()[0].items.map(item => all.get(item.workId)!.online!.videoId); };
  assert.deepEqual(names(), [id(2), id(4)]);
  assert.equal((await online.refresh(seriesId!, [id(1), id(2), id(4)])).lectureIds.length, 0);
  youtube.lost.delete(id(3));
  await online.addPlaylist(LIST, [id(1), id(2), id(3), id(4)]);
  assert.deepEqual(names(), [id(2), id(4), id(3)], 'one that was private is taken when it opens');
  assert.equal(series.list().length, 1, 'the same playlist stays one series');
});

test('one video is one lecture, also when a playlist has it too', async () => {
  const { online, library, series } = fixture();
  const alone = await online.addVideo(id(7));
  assert.equal(alone.seriesId, null);
  assert.equal((await online.find({ playlistId: null, videoId: id(7) })).known, alone.lectureIds[0]);
  await online.addPlaylist(LIST, [id(6), id(7)]);
  assert.equal(library.list().length, 2);
  assert.equal(series.list()[0].items.length, 2);
  assert.equal((await online.find({ playlistId: LIST, videoId: null })).known, series.list()[0].id);
});

test('without the internet nothing is written, and a refusal says why', async () => {
  const { online, library, series, youtube } = fixture();
  youtube.down = true;
  await assert.rejects(online.addPlaylist(LIST, [id(1)]), /online-unreachable/u);
  assert.deepEqual([library.list().length, series.list().length], [0, 0]);
  youtube.down = false; youtube.lost.add(id(1)); youtube.kept.add(id(2));
  await assert.rejects(online.find({ playlistId: null, videoId: id(1) }), /online-gone/u);
  await assert.rejects(online.find({ playlistId: null, videoId: id(2) }), /online-blocked/u);
  for (const wrong of [[], ['x'], Array.from({ length: 201 }, (_, n) => id(n)), 'no']) await assert.rejects(online.addPlaylist(LIST, wrong), /invalid-request/u);
  await assert.rejects(online.addPlaylist('WL', [id(3)]), /invalid-request/u);
});

test('after thirty days names and pictures are asked again; what the user changed stays, and a lost video keeps its lecture', async () => {
  const { db, online, library, works, youtube } = fixture();
  await online.addPlaylist(LIST, [id(1), id(2), id(3)]);
  const [a, b, c] = library.list();
  assert.equal(await online.renewOld(), 0, 'what is new is left alone');
  library.update(b.id, { title: 'My own name' });
  youtube.titles.set(id(1), 'A better name'); youtube.titles.set(id(2), 'Another name'); youtube.lost.add(id(3));
  assert.equal(await online.renewOld(Date.now() + 31 * 86_400_000), 3);
  const after = library.list();
  assert.deepEqual(after.map(item => [item.title, item.online!.state]), [['A better name', 'available'], ['My own name', 'available'], [c.title, 'gone']]);
  assert.notEqual(works.getById(a.id)!.coverImage, undefined);
  youtube.down = true;
  db.prepare("UPDATE online_source_detail SET checked_at='2020-01-01T00:00:00.000Z'").run();
  assert.equal(await online.renewOld(), 0);
  youtube.down = false; youtube.lost.clear();
  assert.equal(await online.check(c.id), 'available');
});

test("the ad blocker leaves YouTube's own player alone, and only that", () => {
  const player = { url: 'https://www.youtube-nocookie.com/embed/lIHL1w6x1iM', parent: { url: 'app://-/', parent: null } };
  assert.ok(isYouTubePlayerRequest('', { url: 'https://ads.example.com/frame', parent: player }));
  assert.ok(isYouTubePlayerRequest('https://www.youtube-nocookie.com/', null));
  assert.ok(!isYouTubePlayerRequest('https://www.youtube.com/watch?v=lIHL1w6x1iM', { url: 'https://example.com/', parent: null }));
  assert.ok(!isYouTubePlayerRequest(undefined, null));
});
