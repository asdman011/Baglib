import { replacePictures } from './note-pictures';

/** Notes taken on an online course, kept as BagLib notes (KEY-507). */
export const COURSE_NOTES_SETTING = 'courses.coursera.notes.v1';

export interface CourseNoteRecord {
  courseId: string;
  itemId: string;
  itemName: string;
  start: number | null;
  end: number | null;
  /** What the learner wrote on Coursera, as it was when last brought. */
  text: string;
  url: string;
  /** Stored picture of the snapshot, or null. */
  snapshot: string | null;
  snapshotUrl: string;
  remoteHash: string;
  contentHash: string;
  remoteUpdatedAt: string;
}
/** The certificate or specialization a course is part of, and its place there. */
export interface CourseCertificate { id: string; name: string; position: number }
export interface CourseNotesState {
  syncedAt: string | null;
  courses: Record<string, { name: string; slug: string; syncedAt: string; certificate?: CourseCertificate | null }>;
  /** By BagLib note id. */
  notes: Record<string, CourseNoteRecord>;
}
export interface CourseNotesSyncResult {
  courses: number;
  found: number;
  added: number;
  updated: number;
  /** Changed on both sides: both texts are in the note. */
  merged: number;
  snapshots: number;
  snapshotsMissing: number;
  failedCourses: number;
}

const clock = (value: number): string => {
  const total = Math.max(0, Math.trunc(value));
  const pad = (part: number) => String(part).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  return hours ? `${hours}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}` : `${Math.floor(total / 60)}:${pad(total % 60)}`;
};
/** `1:05` or `1:05–1:40`; empty when the note has no moment. */
export const courseNoteMoment = (start: number | null, end: number | null): string =>
  start === null ? '' : end !== null && end > start ? `${clock(start)}–${clock(end)}` : clock(start);

/** The page of a lecture at a moment of it. */
export function courseMomentUrl(url: string, seconds: number): string {
  try { const address = new URL(url); address.searchParams.set('t', String(Math.max(0, Math.trunc(seconds)))); return address.href.replace(/\(/gu, '%28').replace(/\)/gu, '%29'); } catch { return url; }
}

/** A page of a course on Coursera, opened in BagLib's own Coursera tab. */
export function isCourseraPage(url: string): boolean {
  try { const address = new URL(url); return address.protocol === 'https:' && address.hostname === 'www.coursera.org' && !address.username; } catch { return false; }
}
/** The course a Coursera address belongs to. */
export const courseSlugOf = (url: string): string | null => /coursera\.org\/learn\/([\w-]+)/u.exec(url)?.[1] ?? null;

/** The name of a course's page, without the site's own name after it. */
export const coursePageName = (title: string): string => title.replace(/\s*[|–-]\s*Coursera\s*$/iu, '').replace(/[[\]]/gu, '').trim();

/** What stands before one's own words in a note written beside a course: the words taken from the page, then the page (KEY-824). */
export function courseNoteLead(text: string, title: string, url: string): string {
  const quote = text.trim().split(/\r?\n/u).map(line => `> ${line}`.trimEnd()).join('\n');
  return `${text.trim() ? `${quote}\n` : ''}— [${title}](${url.replace(/\(/gu, '%28').replace(/\)/gu, '%29')})`;
}
/** A note of that kind, taken apart again; null for any other note. */
export function splitCourseNote(content: string): { lead: string; words: string; url: string } | null {
  const found = /^((?:>[^\n]*\n)*— \[[^\]\n]*\]\((https?:\/\/[^)\s]+)\))(?:\s*\n|$)/u.exec(content);
  return found ? { lead: found[1], words: content.slice(found[0].length).trim(), url: found[2] } : null;
}
/** What the user wrote in such a note, without its pictures and their moments (KEY-831). */
export const courseNoteOwnWords = (words: string): string => replacePictures(words, () => '').replace(/^\[▶[^\n]*$/gmu, '').trim();
const pageOf = (url: string): string => { try { const address = new URL(url); return address.origin + address.pathname.replace(/\/$/u, ''); } catch { return ''; } };
/** Whether a note was written beside this page. */
export const courseNoteOfPage = (content: string, url: string): boolean => {
  const page = splitCourseNote(content)?.url;
  return !!page && pageOf(url) !== '' && pageOf(page) === pageOf(url);
};
