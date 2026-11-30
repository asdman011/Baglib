import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { ISettingsRepository } from '../../database/repositories/settings.repository';
import { COURSE_NOTES_SETTING, courseNoteMoment, type CourseCertificate, type CourseNoteRecord, type CourseNotesState, type CourseNotesSyncResult } from '../../../shared/course-notes';
import { MAX_PICTURE_BYTES, pictureText } from '../../../shared/note-pictures';
import type { ResearchEditorAssets } from '../../../shared/research-editor';
import { pictureIdOf, pictureSize } from '../note-pictures';
import type { StudyNotesService } from '../study-notes';
import { COURSERA_WEB, type Enrolment, type FetchLike } from './coursera-personal';

/**
 * The learner's own Coursera notes, brought into BagLib's notes (KEY-507). The notes page of Coursera reads
 * `userNotes.v1` (found in its public script, 2026-11-30): the learner's text, the moment of the lecture, the words of
 * the transcript they marked, and the snapshot they took, which is kept at the size it was taken.
 * See docs/features/feature - Course Progress Import.md §8. Only read: nothing on Coursera is changed.
 */
export interface CourseraNote {
  id: string;
  text: string;
  transcript: string;
  itemId: string;
  itemName: string;
  /** Seconds. */
  start: number | null;
  end: number | null;
  snapshotUrl: string;
  createdAt: string;
  updatedAt: string;
}

const PAGE = 50;
const MAX_PER_COURSE = 3000;
const PAUSE_MS = 300;

const words = (value: unknown): string => {
  if (typeof value === 'string') return value;
  // Coursera's rich text: { typeName, definition: { value } }.
  const inner = (value as { definition?: { value?: unknown } } | null)?.definition?.value;
  return typeof inner === 'string' ? inner : '';
};
const plainText = (value: string): string => (/<[a-z/][^>]*>/iu.test(value)
  ? value.replace(/<\/(?:p|text|li|heading)>|<br\s*\/?>/giu, '\n').replace(/<[^>]+>/gu, '').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&amp;/gu, '&')
  : value).replace(/\r\n?/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();
const seconds = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value / 1000 : null;
const iso = (value: unknown): string => {
  const date = new Date(typeof value === 'number' || typeof value === 'string' ? value : NaN);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

export function parseCourseraNotes(payload: unknown): CourseraNote[] {
  const elements = (payload as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) return [];
  return elements.flatMap((raw): CourseraNote[] => {
    const item = raw as Record<string, unknown> | null;
    const id = typeof item?.id === 'string' ? item.id : '';
    const definition = ((item?.details as Record<string, unknown> | undefined)?.definition ?? {}) as Record<string, unknown>;
    if (!id) return [];
    const note: CourseraNote = {
      id,
      text: plainText(words(item!.userText)).slice(0, 100_000),
      transcript: plainText(words(definition.transcriptText)).slice(0, 20_000),
      itemId: typeof definition.itemId === 'string' && /^[\w-]{1,100}$/u.test(definition.itemId) ? definition.itemId : '',
      itemName: typeof definition.itemName === 'string' ? definition.itemName.replace(/\s+/gu, ' ').trim().slice(0, 200) : '',
      start: seconds(definition.noteStartTs) ?? seconds(definition.captureTs),
      end: seconds(definition.noteEndTs),
      snapshotUrl: typeof definition.snapshotUrl === 'string' && /^https?:\/\//u.test(definition.snapshotUrl) ? definition.snapshotUrl : '',
      createdAt: iso(item!.createdAt),
      updatedAt: iso(item!.updatedAt),
    };
    return note.text || note.transcript || note.snapshotUrl ? [note] : [];
  });
}

/** The notes of one course, or null when Coursera did not give them. */
export async function readCourseraNotes(fetcher: FetchLike, base: string, courseId: string, pause = PAUSE_MS): Promise<CourseraNote[] | null> {
  const found = new Map<string, CourseraNote>();
  for (let start = 0; start < MAX_PER_COURSE;) {
    const response = await fetcher(`${base}/api/userNotes.v1?q=courseWithContentSort&courseId=${encodeURIComponent(courseId)}&start=${start}&limit=${PAGE}&fields=userText,createdAt,updatedAt,details`, { method: 'GET', headers: { Accept: 'application/json' } }).catch(() => null);
    if (response && (response.status === 401 || response.status === 403)) throw new Error('coursera-sign-in-required');
    if (!response?.ok || !/json/iu.test(response.headers.get('content-type') ?? '')) return null;
    const body = await response.json().catch(() => null) as { elements?: unknown[]; paging?: { next?: unknown; total?: unknown } } | null;
    if (!body || !Array.isArray(body.elements)) return null;
    for (const note of parseCourseraNotes(body)) found.set(note.id, note);
    const next = Number(body.paging?.next);
    if (!body.elements.length || !Number.isSafeInteger(next) || next <= start || Number(body.paging?.total) && next >= Number(body.paging?.total)) break;
    start = next;
    if (pause) await new Promise(resolve => setTimeout(resolve, pause));
  }
  return [...found.values()];
}

/**
 * The certificate each course is part of. Coursera's catalogue lists the certificates of a course (`s12nIds`), often more
 * than one: the one the learner is enrolled in is taken, else the one that holds most of the learner's courses.
 * A course whose only tie is a guess between several is left on its own. Null when Coursera did not answer.
 */
export async function readCertificates(fetcher: FetchLike, base: string, courseIds: string[], pause = PAUSE_MS): Promise<Map<string, CourseCertificate> | null> {
  const read = async (path: string): Promise<{ elements?: unknown; linked?: Record<string, unknown> } | null> => {
    const response = await fetcher(`${base}${path}`, { method: 'GET', headers: { Accept: 'application/json' } }).catch(() => null);
    if (!response?.ok || !/json/iu.test(response.headers.get('content-type') ?? '')) return null;
    return await response.json().catch(() => null) as { elements?: unknown; linked?: Record<string, unknown> } | null;
  };
  const rows = (value: unknown) => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object') as Record<string, unknown>[] : []);
  const certificates = new Map<string, { id: string; name: string; courseIds: string[] }>();
  const of = new Map<string, string[]>();
  for (let start = 0; start < courseIds.length; start += 40) {
    const body = await read(`/api/courses.v1?ids=${courseIds.slice(start, start + 40).map(encodeURIComponent).join(',')}&fields=s12nIds,onDemandSpecializations.v1(name,courseIds)&includes=s12nIds`);
    if (!body) return null;
    for (const course of rows(body.elements)) if (typeof course.id === 'string' && Array.isArray(course.s12nIds)) of.set(course.id, course.s12nIds.filter((id): id is string => typeof id === 'string'));
    for (const item of rows(body.linked?.['onDemandSpecializations.v1'])) {
      const name = typeof item.name === 'string' ? item.name.replace(/\s+/gu, ' ').trim().slice(0, 200) : '';
      if (typeof item.id === 'string' && name) certificates.set(item.id, { id: item.id, name, courseIds: Array.isArray(item.courseIds) ? item.courseIds.filter((id): id is string => typeof id === 'string') : [] });
    }
    if (pause && start + 40 < courseIds.length) await new Promise(resolve => setTimeout(resolve, pause));
  }
  const memberships = await read('/api/onDemandSpecializationMemberships.v1?q=me&limit=100');
  const enrolled = new Set(rows(memberships?.elements).flatMap(item => [typeof item.s12nId === 'string' ? item.s12nId : '', typeof item.id === 'string' ? item.id.slice(item.id.indexOf('~') + 1) : '']).filter(Boolean));
  const own = new Set(courseIds);
  const found = new Map<string, CourseCertificate>();
  for (const course of courseIds) {
    const candidates = (of.get(course) ?? []).flatMap(id => certificates.get(id) ?? []);
    const score = (item: { id: string; courseIds: string[] }) => (enrolled.has(item.id) ? 1000 : 0) + item.courseIds.filter(id => own.has(id)).length;
    const best = [...candidates].sort((a, b) => score(b) - score(a) || a.id.length - b.id.length)[0];
    if (!best) continue;
    // Two editions of one certificate have the same name.
    if (score(best) < 2 && new Set(candidates.map(item => item.name)).size > 1) continue;
    const position = best.courseIds.indexOf(course);
    found.set(course, { id: best.id, name: best.name, position: position < 0 ? 999 : position });
  }
  return found;
}

export const courseNoteId = (remoteId: string): string => `coursera-${createHash('sha256').update(remoteId).digest('hex').slice(0, 32)}`;
const hash = (value: string): string => createHash('sha256').update(value).digest('hex').slice(0, 24);

export const lectureUrl = (slug: string, itemId: string, start: number | null): string =>
  !slug ? `${COURSERA_WEB}/my-learning` : itemId ? `${COURSERA_WEB}/learn/${encodeURIComponent(slug)}/lecture/${encodeURIComponent(itemId)}${start ? `?t=${Math.trunc(start)}` : ''}` : `${COURSERA_WEB}/learn/${encodeURIComponent(slug)}/home/notes`;

const label = (value: string) => value.replace(/[[\]]/gu, ' ').replace(/\s+/gu, ' ').trim();

/** A Coursera note as the Markdown of a BagLib note. `picture` is the Markdown of its snapshot. */
export function courseNoteMarkdown(note: CourseraNote, slug: string, courseName: string, picture: string | null): string {
  const moment = [label(note.itemName) || label(courseName), courseNoteMoment(note.start, note.end)].filter(Boolean).join(' · ');
  return [
    `[▶ ${moment}](${lectureUrl(slug, note.itemId, note.start)})`,
    picture,
    note.transcript && note.transcript.split('\n').map(line => `> ${line}`.trimEnd()).join('\n'),
    note.text,
  ].filter(Boolean).join('\n\n');
}

export const readCourseNotesState = (settings: Pick<ISettingsRepository, 'get'>): CourseNotesState => {
  const saved = settings.get<CourseNotesState>(COURSE_NOTES_SETTING);
  return saved && typeof saved === 'object' && saved.notes && typeof saved.notes === 'object' ? saved : { syncedAt: null, courses: {}, notes: {} };
};

export interface CourseNotesDeps {
  db: Database;
  settings: Pick<ISettingsRepository, 'get' | 'set'>;
  notes: Pick<StudyNotesService, 'list' | 'save'>;
  assets: ResearchEditorAssets;
  base: string;
  fetcher: FetchLike;
  /** Bytes of a snapshot; null when they cannot be had now. */
  snapshot(url: string): Promise<{ bytes: Buffer; type: string } | null>;
  /** The heading over Coursera's newer text in a note the user changed in BagLib. */
  changedLabel: string;
  pause?: number;
  progress?(done: number, total: number): void;
}

/**
 * Brings the notes of these courses. A note changed only on Coursera is brought up to date; one changed in BagLib keeps
 * the user's text, and Coursera's newer text is put under it. A note deleted in BagLib does not come back, and one
 * deleted on Coursera stays in BagLib.
 */
export async function syncCourseNotes(courses: (Enrolment & { name: string })[], deps: CourseNotesDeps, all = courses): Promise<CourseNotesSyncResult> {
  const state = readCourseNotesState(deps.settings);
  const result: CourseNotesSyncResult = { courses: 0, found: 0, added: 0, updated: 0, merged: 0, snapshots: 0, snapshotsMissing: 0, failedCourses: 0 };
  const certificates = await readCertificates(deps.fetcher, deps.base, all.map(course => course.courseId), deps.pause ?? PAUSE_MS).catch(() => null);
  const deleted = deps.db.prepare('SELECT deleted_at FROM knowledge WHERE id=?');
  for (const [index, course] of courses.entries()) {
    deps.progress?.(index, courses.length);
    const remote = await readCourseraNotes(deps.fetcher, deps.base, course.courseId, deps.pause ?? PAUSE_MS);
    if (!remote) { result.failedCourses++; continue; }
    result.courses++;
    state.courses[course.courseId] = { name: course.name, slug: course.slug, syncedAt: new Date().toISOString(), certificate: certificates ? certificates.get(course.courseId) ?? null : state.courses[course.courseId]?.certificate };
    for (const note of remote) {
      result.found++;
      const id = courseNoteId(note.id);
      const known = state.notes[id];
      const row = deleted.get(id) as { deleted_at: string | null } | undefined;
      if (row?.deleted_at || (known && !row)) continue;
      const remoteHash = hash(JSON.stringify([note.text, note.transcript, note.itemId, note.itemName, note.start, note.end, note.snapshotUrl.split('?')[0], course.slug]));
      if (known?.remoteHash === remoteHash && (known.snapshot || !note.snapshotUrl)) continue;
      let snapshot: string | null = known?.snapshotUrl === note.snapshotUrl.split('?')[0] ? known?.snapshot ?? null : null;
      let picture: string | null = null;
      if (note.snapshotUrl) {
        const existing = snapshot ? await deps.assets.get(snapshot) : null;
        const taken = existing ? { bytes: Buffer.from(existing.bytes), type: existing.type } : await deps.snapshot(note.snapshotUrl);
        if (taken && taken.bytes.length > 0 && taken.bytes.length <= MAX_PICTURE_BYTES) {
          snapshot = pictureIdOf(taken.bytes);
          if (!existing) { await deps.assets.set(snapshot, { bytes: new Uint8Array(taken.bytes), type: taken.type }); result.snapshots++; }
          picture = pictureText({ id: snapshot, caption: [note.itemName, courseNoteMoment(note.start, null)].filter(Boolean).join(' · '), ...pictureSize(taken.bytes) });
        } else { snapshot = null; result.snapshotsMissing++; }
      }
      const content = courseNoteMarkdown(note, course.slug, course.name, picture);
      const title = (note.text.split('\n').find(line => line.trim()) || [note.itemName || course.name, courseNoteMoment(note.start, null)].filter(Boolean).join(' · ')).trim().slice(0, 200);
      const current = row ? deps.notes.list(id)[0] : undefined;
      const own = current && known && hash(current.content) !== known.contentHash;
      if (known?.remoteHash === remoteHash && !picture) continue;
      let saved = content;
      if (current && own) {
        // Only a snapshot that came late, or the same words: the user's text is complete already.
        if (known!.remoteHash === remoteHash && picture && current.content.includes(`baglib-image:${snapshot}`)) continue;
        saved = `${current.content.trimEnd()}\n\n---\n\n**${deps.changedLabel}**\n\n${content}\n`;
        result.merged++;
      } else if (current) result.updated++;
      else result.added++;
      const tags = [...new Set([...(current?.tags ?? []), 'Coursera', course.name.trim().slice(0, 200)].filter(Boolean))].slice(0, 50);
      const written = deps.notes.save({ id, title: current ? own ? current.title : title : title, content: saved, aliases: current?.aliases ?? [], tags, ...(current ? { workId: current.workId, expectedRevision: current.revision } : {}) });
      const record: CourseNoteRecord = {
        courseId: course.courseId, itemId: note.itemId, itemName: note.itemName, start: note.start, end: note.end, text: note.text, url: lectureUrl(course.slug, note.itemId, note.start),
        snapshot, snapshotUrl: note.snapshotUrl.split('?')[0], remoteHash, contentHash: hash(written.content), remoteUpdatedAt: note.updatedAt || note.createdAt,
      };
      state.notes[id] = record;
    }
    // After each course, so a sync that is cut off keeps what it brought.
    deps.settings.set(COURSE_NOTES_SETTING, state);
  }
  if (result.courses) { state.syncedAt = new Date().toISOString(); deps.settings.set(COURSE_NOTES_SETTING, state); }
  deps.progress?.(courses.length, courses.length);
  return result;
}
