import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { SubtitleCue } from '../../../shared/subtitles';
import { ContentFtsRepository } from '../../database/repositories/content-fts.repository';
import { BookTextStatusRepository } from '../../database/repositories/book-text-status.repository';

/** A stable fingerprint of the words and times of a transcript, recorded with the lecture's search text. */
export function transcriptFingerprint(cues: readonly SubtitleCue[]): string {
  const hash = createHash('sha256');
  for (const cue of cues) {
    const text = cue.text?.trim();
    if (text) hash.update(`${Math.floor(cue.start)}\u0000${text}\u0001`);
  }
  return `transcript:v1:${hash.digest('hex').slice(0, 32)}`;
}

const running = new Map<string, Promise<boolean>>();

/**
 * KEY-729: put a lecture's transcript into the search index only when it differs from what is already there.
 * Re-indexing used to delete the lecture's old rows with `DELETE ... WHERE book_id = ?`, which scans the whole
 * full-text table (book_id is UNINDEXED) and froze the app for seconds every time a lecture was opened.
 * Now:
 * - the fingerprint is kept in `book_text_status` (the lecture is a Work), so an unchanged transcript costs one
 *   small lookup;
 * - when it did change, the old rows are found in small slices that let the app breathe, then replaced in one
 *   short transaction;
 * - calls for the same lecture wait for each other, so two opens never index twice.
 * Resolves true when the index was written.
 */
export function indexLectureTranscriptIfChanged(db: Database, lectureId: string, cues: readonly SubtitleCue[]): Promise<boolean> {
  const words = cues.filter(cue => cue.text && cue.text.trim());
  if (!lectureId || words.length === 0) return Promise.resolve(false);
  const before = running.get(lectureId) ?? Promise.resolve(false);
  const next = before.catch(() => false).then(async () => {
    const status = new BookTextStatusRepository(db);
    const fingerprint = transcriptFingerprint(words);
    if (status.get(lectureId)?.fileFingerprint === fingerprint) return false;
    const fts = new ContentFtsRepository(db);
    const old = [...(await fts.pageRowsAsync(lectureId, undefined, 4000)).values()].flat();
    db.transaction(() => {
      fts.deleteRows(old);
      fts.indexLectureTranscript(lectureId, words, { fresh: true });
      status.upsert({
        workId: lectureId, status: 'searchable', pagesWithText: words.length, pageCount: words.length,
        fileFingerprint: fingerprint, checkedAt: new Date().toISOString(),
      });
    })();
    return true;
  });
  running.set(lectureId, next);
  void next.finally(() => { if (running.get(lectureId) === next) running.delete(lectureId); }).catch(() => {});
  return next;
}
