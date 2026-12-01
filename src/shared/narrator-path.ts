/** How two narrators are connected by the teachers and students the rijal books give them (KEY-536). */
export interface NarratorPerson { id: string; name: string; tier: string; deathYear: number | null; tabaqah: string }
/** `relation` says what this person is to the one before: their teacher or their student. */
export interface NarratorStep extends NarratorPerson { relation: 'start' | 'teacher' | 'student' }
export interface NarratorShared { total: number; items: NarratorPerson[] }
export interface NarratorConnection { path: NarratorStep[] | null; partial: boolean; skipped: number; teachers: NarratorShared; students: NarratorShared; first: NarratorPerson; second: NarratorPerson }

export interface Neighbours { teachers: readonly string[]; students: readonly string[]; tabaqah?: string | null; deathYear?: number | null }
export interface PathFound { ids: string[]; partial: boolean }

const TABAQAH_TERMS: ReadonlyArray<[RegExp, number | null]> = [
  // Match 11..19 before 1..10 so "الثانية عشرة" is 12, not 2, and >12 is rejected.
  [/^(?:ال)?ثاني(?:ه|ة)?\s+عشر(?:ه|ة)?$/u, 12],
  [/^(?:(?:ال)?حادي(?:ه|ة)?|احدى)\s+عشر(?:ه|ة)?$/u, 11],
  [/^(?:ال)?(?:ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع)(?:ه|ة)?\s+عشر(?:ه|ة)?$/u, null],
  [/^(?:ال)?عاشر(?:ه|ة)?$/u, 10],
  [/^(?:ال)?تاسع(?:ه|ة)?$/u, 9],
  [/^(?:ال)?ثامن(?:ه|ة)?$/u, 8],
  [/^(?:ال)?سابع(?:ه|ة)?$/u, 7],
  [/^(?:ال)?سادس(?:ه|ة)?$/u, 6],
  [/^(?:ال)?خامس(?:ه|ة)?$/u, 5],
  [/^(?:ال)?رابع(?:ه|ة)?$/u, 4],
  [/^(?:ال)?ثالث(?:ه|ة)?$/u, 3],
  [/^(?:ال)?ثاني(?:ه|ة)?$/u, 2],
  [/^(?:(?:ال)?صحاب(?:يه|ية|ي|ه|ة)|(?:ال)?اول(?:ى|ي)?)$/u, 1],
];

const TABAQAH_SCAN = /(?:ال)?(?:ثاني(?:ه|ة)?|حادي(?:ه|ة)?|احدى|ثالث(?:ه|ة)?|رابع(?:ه|ة)?|خامس(?:ه|ة)?|سادس(?:ه|ة)?|سابع(?:ه|ة)?|ثامن(?:ه|ة)?|تاسع(?:ه|ة)?)\s+عشر(?:ه|ة)?|(?:ال)?(?:صحاب(?:يه|ية|ي|ه|ة)|اول(?:ى|ي)?|ثاني(?:ه|ة)?|ثالث(?:ه|ة)?|رابع(?:ه|ة)?|خامس(?:ه|ة)?|سادس(?:ه|ة)?|سابع(?:ه|ة)?|ثامن(?:ه|ة)?|تاسع(?:ه|ة)?|عاشر(?:ه|ة)?)/gu;

/** Turns an Arabic `tabaqah` string into class 1..12, or null if unknown or ambiguous. */
export function tabaqahClass(tabaqah: string | null | undefined): number | null {
  if (!tabaqah) return null;
  const norm = tabaqah.replace(/[\u064B-\u065F\u0670\u0640]/gu, '').replace(/[أإآ]/gu, 'ا').replace(/ة/gu, 'ه').replace(/ى/gu, 'ى');
  const found = new Set<number>();
  for (const match of norm.matchAll(TABAQAH_SCAN)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /\p{L}/u.test(norm[start - 1])) continue;
    if (end < norm.length && /\p{L}/u.test(norm[end])) continue;
    const token = match[0].replace(/\s+/gu, ' ');
    for (const [pattern, cls] of TABAQAH_TERMS) {
      if (pattern.test(token)) {
        if (cls === null) return null;
        found.add(cls);
        break;
      }
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

export interface NarratorChronology { tabaqah?: string | null; deathYear?: number | null }

/** Whether `teacher` teaching `student` is chronologically and generationally plausible. */
export function plausibleTeacher(teacher: NarratorChronology, student: NarratorChronology): boolean {
  const tClass = tabaqahClass(teacher.tabaqah);
  const sClass = tabaqahClass(student.tabaqah);
  if (tClass !== null && sClass !== null) {
    // A teacher cannot be more than one class later than their student.
    if (tClass - sClass > 1) return false;
    // Direct transmission across more than five classes is implausible.
    if (sClass - tClass > 5) return false;
    // Ibn Hajar's sixth class met no Companion.
    if (tClass === 1 && sClass >= 6) return false;
  }
  const tDeath = teacher.deathYear ?? null;
  const sDeath = student.deathYear ?? null;
  if (tDeath !== null && sDeath !== null) {
    // Student died more than 90 years after teacher: too late to have heard from them.
    if (sDeath - tDeath > 90) return false;
    // Teacher died more than 60 years after student: unborn or too young before student died.
    if (tDeath - sDeath > 60) return false;
  }
  return true;
}

/** Validates a link between two narrators, rejecting bidirectional contradictions and implausible chronology. */
export function plausibleEdge(aId: string, a: Neighbours, bId: string, b: Neighbours): 'a-teaches-b' | 'b-teaches-a' | null {
  const aTeachesB = a.students.includes(bId) || b.teachers.includes(aId);
  const bTeachesA = a.teachers.includes(bId) || b.students.includes(aId);
  // Same pair listed in both directions (each way, in either entry) is contradictory.
  if (aTeachesB && bTeachesA) return null;
  if (bTeachesA) return plausibleTeacher(b, a) ? 'b-teaches-a' : null;
  if (aTeachesB) return plausibleTeacher(a, b) ? 'a-teaches-b' : null;
  return null;
}

/**
 * The shortest way between two, from both ends at once. A relation counts when either book entry gives it: `read` returns
 * what one entry says, and the books do not always say it on both sides, so the two ends are read as one way each.
 * Gives up, and says so, after `most` people.
 */
export function narratorPath(from: string, to: string, read: (id: string) => Neighbours, most = 20_000): PathFound {
  if (from === to) return { ids: [from], partial: false };
  const sides = [{ before: new Map<string, string | null>([[from, null]]), edge: [from] }, { before: new Map<string, string | null>([[to, null]]), edge: [to] }];
  let seen = 2;
  while (sides[0].edge.length && sides[1].edge.length) {
    const own = sides[0].edge.length <= sides[1].edge.length ? 0 : 1;
    const side = sides[own], other = sides[1 - own];
    const next: string[] = [];
    for (const id of side.edge) {
      const idInfo = read(id);
      for (const each of [...idInfo.teachers, ...idInfo.students]) {
        if (side.before.has(each)) continue;
        if (!plausibleEdge(id, idInfo, each, read(each))) continue;
        side.before.set(each, id);
        if (other.before.has(each)) {
          const half = (map: Map<string, string | null>): string[] => { const ids: string[] = []; for (let at: string | null | undefined = each; at; at = map.get(at)) ids.push(at); return ids; };
          return { ids: [...half(sides[0].before).reverse(), ...half(sides[1].before).slice(1)], partial: false };
        }
        next.push(each);
        if (++seen > most) return { ids: [], partial: true };
      }
    }
    side.edge = next;
  }
  return { ids: [], partial: false };
}

/** What the second is to the first. */
export function narratorRelation(first: string, second: string, read: (id: string) => Neighbours): 'teacher' | 'student' {
  return read(first).teachers.includes(second) || read(second).students.includes(first) ? 'teacher' : 'student';
}

/** Whether two could have met: known death years more than a long life apart say they could not. Null when a year is not known. */
export const LONG_LIFE = 90;
export function livedTogether(first: number | null, second: number | null): boolean | null {
  return first === null || second === null ? null : Math.abs(first - second) <= LONG_LIFE;
}
