/** How two narrators are connected by the teachers and students the rijal books give them (KEY-536). */
export interface NarratorPerson { id: string; name: string; tier: string; deathYear: number | null; tabaqah: string }
/** `relation` says what this person is to the one before: their teacher or their student. */
export interface NarratorStep extends NarratorPerson { relation: 'start' | 'teacher' | 'student' }
export interface NarratorShared { total: number; items: NarratorPerson[] }
export interface NarratorConnection { path: NarratorStep[] | null; partial: boolean; teachers: NarratorShared; students: NarratorShared; first: NarratorPerson; second: NarratorPerson }

export interface Neighbours { teachers: readonly string[]; students: readonly string[] }
export interface PathFound { ids: string[]; partial: boolean }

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
      const { teachers, students } = read(id);
      for (const each of [...teachers, ...students]) {
        if (side.before.has(each)) continue;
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
