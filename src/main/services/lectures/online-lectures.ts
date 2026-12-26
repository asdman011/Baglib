import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { LectureSeriesRepository } from '../../database/repositories/lecture-series.repository';
import { SqliteWorkRepository } from '../../database/repositories/work.repository';
import { EpubCoverExtractor } from '../metadata/epub-cover-extractor.service';
import {
  isPlaylistId, isVideoId, ONLINE_CHECK_DAYS, ONLINE_LECTURE_SOURCE, PLAYLIST_LIMIT, playlistAddress, videoAddress,
  type OnlineAddress, type OnlineAdded, type OnlineFound, type OnlineLectureState, type OnlineProgress,
} from '../../../shared/online-lectures';

const PROVIDER = 'youtube';
/** How many questions stand with YouTube at once. */
const AT_ONCE = 6;
const TRIES = 3;
const WAIT_MS = 15_000;
const MAX_PICTURE = 3 * 1024 * 1024;

export type OnlineFetch = (address: string, init: { signal: AbortSignal }) => Promise<Response>;
interface Described { title: string; channel: string; picture: string | null }
type Answer = { state: 'available'; about: Described } | { state: 'gone' | 'blocked' };
interface Row { workId: string; sourceId: string; videoId: string; title: string; workTitle: string; channel: string | null; thumbnail: string | null; state: OnlineLectureState }

/** Runs the work for each item, a few at a time, in the order given. */
async function each<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) { const at = next++; results[at] = await work(items[at]); }
  }));
  return results;
}

/**
 * KEY-835: lectures that play from YouTube. Which videos a playlist has comes from YouTube's own player, which the reader sees while adding; the
 * names and pictures come from its public description of each video (oEmbed), without a key and without an account. The video is never fetched.
 */
export class OnlineLectures {
  constructor(private db: Database, private fetcher: OnlineFetch, private keepPicture = (bytes: Buffer, type: string) => EpubCoverExtractor.persistCoverBuffer(bytes, type), private pause = 700) {}

  private async ask(address: string): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      const response = await this.fetcher(address, { signal: AbortSignal.timeout(WAIT_MS) }).catch(() => null);
      if (response && response.status !== 429 && response.status < 500) return response;
      if (attempt === TRIES) throw new Error('online-unreachable');
      await new Promise(resolve => setTimeout(resolve, this.pause * attempt));
    }
  }

  private async describe(address: string): Promise<Answer> {
    const response = await this.ask(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(address)}`);
    // 401: its owner allows it on YouTube only. Anything else that is refused is private, removed or never was.
    if (!response.ok) return { state: response.status === 401 ? 'blocked' : 'gone' };
    const said = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!said || typeof said.title !== 'string') throw new Error('online-unreachable');
    const picture = typeof said.thumbnail_url === 'string' && /^https:\/\/i\d*\.ytimg\.com\//u.test(said.thumbnail_url) ? said.thumbnail_url : null;
    return { state: 'available', about: { title: said.title.replace(/\s+/gu, ' ').trim().slice(0, 300), channel: typeof said.author_name === 'string' ? said.author_name.trim().slice(0, 200) : '', picture } };
  }

  /** The picture, kept with the covers. A lecture without one is still a lecture. */
  private async picture(address: string | null): Promise<string | null> {
    if (!address) return null;
    try {
      const response = await this.ask(address);
      if (!response.ok) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8, webp = bytes.subarray(8, 12).toString('latin1') === 'WEBP';
      if (!jpeg && !webp || bytes.length > MAX_PICTURE) return null;
      return this.keepPicture(bytes, jpeg ? 'image/jpeg' : 'image/webp') ?? null;
    } catch { return null; }
  }

  private rows(where: string, ...values: unknown[]): Row[] {
    return this.db.prepare(`SELECT w.id AS workId, o.source_id AS sourceId, o.external_id AS videoId, o.title, w.title AS workTitle, o.channel, o.thumbnail_path AS thumbnail, o.state
      FROM online_source_detail o JOIN source s ON s.id=o.source_id JOIN edition e ON e.id=s.edition_id JOIN work w ON w.id=e.work_id
      WHERE w.deleted_at IS NULL AND o.provider='${PROVIDER}' AND ${where}`).all(...values) as Row[];
  }

  private playlistOf(playlistId: string): string | null {
    return (this.db.prepare(`SELECT series_id AS id FROM online_playlist WHERE provider='${PROVIDER}' AND external_id=?`).get(playlistId) as { id: string } | undefined)?.id ?? null;
  }

  async find(address: OnlineAddress): Promise<OnlineFound> {
    const { playlistId, videoId } = address ?? {};
    if (playlistId ? !isPlaylistId(playlistId) : !isVideoId(videoId)) throw new Error('invalid-request');
    const answer = await this.describe(playlistId ? playlistAddress(playlistId) : videoAddress(videoId!));
    if (answer.state !== 'available') throw new Error(answer.state === 'blocked' ? 'online-blocked' : 'online-gone');
    const { title, channel } = answer.about;
    return playlistId ? { kind: 'playlist', id: playlistId, title, channel, known: this.playlistOf(playlistId) }
      : { kind: 'video', id: videoId!, title, channel, known: this.rows('o.external_id=?', videoId)[0]?.workId ?? null };
  }

  private validIds(ids: unknown): string[] {
    if (!Array.isArray(ids) || !ids.length || ids.length > PLAYLIST_LIMIT || !ids.every(isVideoId)) throw new Error('invalid-request');
    return [...new Set(ids)];
  }

  /** Makes a lecture of every video that may be shown here; one that is already a lecture is not made twice. Nothing is written until all is known. */
  private async bring(ids: string[], seriesId: () => string | null, onProgress?: (progress: OnlineProgress) => void): Promise<OnlineAdded> {
    let done = 0;
    const told = await each(ids, async videoId => {
      const here = this.rows('o.external_id=?', videoId)[0];
      const answer = here ? null : await this.describe(videoAddress(videoId));
      const cover = answer?.state === 'available' ? await this.picture(answer.about.picture) : null;
      onProgress?.({ done: ++done, total: ids.length });
      return { videoId, here: here?.workId ?? null, about: answer?.state === 'available' ? answer.about : null, cover };
    });
    return this.db.transaction((): OnlineAdded => {
      const series = seriesId(), order = new LectureSeriesRepository(this.db), lectureIds: string[] = [], brought: string[] = [];
      let left = 0;
      for (const item of told) {
        if (!item.here && !item.about) { left++; continue; }
        const workId = item.here ?? this.create(item.videoId, item.about!, item.cover);
        lectureIds.push(workId); brought.push(item.videoId);
        // A lecture the user has put into another series stays there.
        if (series && !(item.here && this.db.prepare('SELECT 1 FROM lecture_series_item WHERE work_id=?').get(workId))) order.assign(workId, series);
      }
      if (series) {
        // One that is private today may be open another day, so it is not counted as known.
        const known = this.db.prepare('SELECT known_ids AS ids FROM online_playlist WHERE series_id=?').get(series) as { ids: string };
        this.db.prepare('UPDATE online_playlist SET known_ids=?, checked_at=? WHERE series_id=?').run(JSON.stringify([...new Set([...JSON.parse(known.ids) as string[], ...brought])]), new Date().toISOString(), series);
      }
      return { seriesId: series, lectureIds, left };
    })();
  }

  private create(videoId: string, about: Described, cover: string | null): string {
    const works = new SqliteWorkRepository(this.db), id = randomUUID(), now = new Date().toISOString();
    works.addBook({
      id, title: about.title, workType: 'lecture', bookType: 'digital', author: about.channel || undefined, speaker: about.channel || undefined, coverImage: cover ?? undefined,
      recordingUrl: videoAddress(videoId), onlineSource: ONLINE_LECTURE_SOURCE, language: /[\u0600-\u06ff]/u.test(about.title) ? 'ar' : 'en',
    });
    const { sourceId } = this.db.prepare('SELECT s.id AS sourceId FROM source s JOIN edition e ON e.id=s.edition_id WHERE e.work_id=?').get(id) as { sourceId: string };
    // There is no file: its place is taken by the video's own row.
    this.db.prepare('DELETE FROM file_source_detail WHERE source_id=? AND file_path IS NULL').run(sourceId);
    this.db.prepare(`INSERT INTO online_source_detail(source_id,provider,external_id,title,channel,thumbnail_path,state,checked_at) VALUES (?,'${PROVIDER}',?,?,?,?,'available',?)`)
      .run(sourceId, videoId, about.title, about.channel || null, cover, now);
    return id;
  }

  async addVideo(videoId: unknown): Promise<OnlineAdded> {
    if (!isVideoId(videoId)) throw new Error('invalid-request');
    const added = await this.bring([videoId], () => null);
    if (!added.lectureIds.length) throw new Error('online-gone');
    return added;
  }

  async addPlaylist(playlistId: unknown, videoIds: unknown, onProgress?: (progress: OnlineProgress) => void): Promise<OnlineAdded> {
    if (!isPlaylistId(playlistId)) throw new Error('invalid-request');
    const ids = this.validIds(videoIds), known = this.playlistOf(playlistId);
    if (known) return this.refresh(known, ids, onProgress);
    const answer = await this.describe(playlistAddress(playlistId));
    if (answer.state !== 'available') throw new Error('online-gone');
    return this.bring(ids, () => {
      const { id } = new LectureSeriesRepository(this.db).create(answer.about.title.slice(0, 200) || playlistId);
      this.db.prepare(`INSERT INTO online_playlist(series_id,provider,external_id,known_ids,checked_at) VALUES (?,'${PROVIDER}',?,'[]',?)`).run(id, playlistId, new Date().toISOString());
      return id;
    }, onProgress);
  }

  /** New videos go to the end of the series. What the user removed does not come back, and nothing here is taken away. */
  async refresh(seriesId: string, videoIds: unknown, onProgress?: (progress: OnlineProgress) => void): Promise<OnlineAdded> {
    const row = this.db.prepare('SELECT known_ids AS ids FROM online_playlist WHERE series_id=?').get(seriesId) as { ids: string } | undefined;
    if (!row) throw new Error('invalid-request');
    const known = new Set(JSON.parse(row.ids) as string[]), fresh = this.validIds(videoIds).filter(id => !known.has(id));
    return this.bring(fresh, () => seriesId, onProgress);
  }

  /** Asks about one lecture again: its name and picture are renewed unless the user changed them. */
  private async renew(row: Row): Promise<OnlineLectureState> {
    const answer = await this.describe(videoAddress(row.videoId)), now = new Date().toISOString();
    if (answer.state !== 'available') {
      this.db.prepare('UPDATE online_source_detail SET state=?, checked_at=? WHERE source_id=?').run(answer.state, now, row.sourceId);
      return answer.state;
    }
    const { title, channel } = answer.about, cover = await this.picture(answer.about.picture) ?? row.thumbnail;
    this.db.transaction(() => {
      this.db.prepare("UPDATE online_source_detail SET state='available', title=?, channel=?, thumbnail_path=?, checked_at=? WHERE source_id=?").run(title, channel || null, cover, now, row.sourceId);
      if (title !== row.title && row.workTitle === row.title) this.db.prepare('UPDATE work SET title=? WHERE id=?').run(title, row.workId);
      if (cover === row.thumbnail) return;
      const work = this.db.prepare('SELECT metadata_json AS metadata FROM work WHERE id=?').get(row.workId) as { metadata: string | null };
      const metadata = JSON.parse(work.metadata || '{}') as { coverImage?: string };
      if (metadata.coverImage && metadata.coverImage !== row.thumbnail) return;
      this.db.prepare('UPDATE work SET metadata_json=? WHERE id=?').run(JSON.stringify({ ...metadata, coverImage: cover }), row.workId);
    })();
    return 'available';
  }

  async check(lectureId: string): Promise<OnlineLectureState> {
    const [row] = this.rows('w.id=?', lectureId);
    if (!row) throw new Error('invalid-request');
    return this.renew(row);
  }

  /** Renews what was last asked about more than thirty days ago; without the internet it stays as it is. */
  async renewOld(now = Date.now()): Promise<number> {
    const old = this.rows('o.checked_at < ?', new Date(now - ONLINE_CHECK_DAYS * 86_400_000).toISOString());
    let renewed = 0, reachable = true;
    await each(old, async row => {
      if (!reachable) return;
      try { await this.renew(row); renewed++; } catch { reachable = false; }
    });
    return renewed;
  }
}
