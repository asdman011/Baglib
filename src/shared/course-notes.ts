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

/** A page of a course on Coursera, opened in BagLib's own Coursera tab. */
export function isCourseraPage(url: string): boolean {
  try { const address = new URL(url); return address.protocol === 'https:' && address.hostname === 'www.coursera.org' && !address.username; } catch { return false; }
}
/** The course a Coursera address belongs to. */
export const courseSlugOf = (url: string): string | null => /coursera\.org\/learn\/([\w-]+)/u.exec(url)?.[1] ?? null;
