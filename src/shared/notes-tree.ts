/**
 * KEY-338: the Notes tab as folders. Each note is filed under the sources it is about:
 * Quran › surah, Sunnah › collection › chapter, Library › book, Poetry › poet › poem, Lectures › lecture, or Other.
 * A poem whose poet is not known yet (the poetry pack is not installed) stays at Poetry › poem.
 * Folder paths are '/'-joined ids, e.g. 'quran/2', 'sunnah/Bukhari/1', 'library/<workId>'.
 */
import { parseBookTarget, parseQuranTarget, savedAyahNote, studyLinks } from './study-notes';
import type { PersonalList, PersonalListItemKind } from './personal-lists';
import type { LectureSeries } from './lecture-series';
import { labelWithoutWords } from './note-source';
import { noteTargets } from './note-targets';
import { inPlace, type NotesFiling } from './notes-filing';

export type NotesRoot = 'my' | 'quran' | 'sunnah' | 'library' | 'poetry' | 'lectures' | 'courses' | 'other';
export const NOTES_ROOTS: NotesRoot[] = ['my', 'quran', 'sunnah', 'library', 'poetry', 'lectures', 'courses', 'other'];

export interface TreeNote { id: string; content: string; sourceRef?: string; workId?: string }

/**
 * KEY-817: every section has the same folder in it, "Lists": the reader's lists, with what they hold of that section. Before,
 * a saved ayah was a note among the notes, a saved hadith or poem was only in the Lists tab, and a book had neither.
 */
const LIST_KINDS: Partial<Record<NotesRoot, readonly PersonalListItemKind[]>> = { quran: ['ayah'], sunnah: ['hadith'], library: ['book', 'page'], poetry: ['poem'], lectures: ['lecture'] };
const NO_KINDS: readonly PersonalListItemKind[] = [];
export const sectionListKinds = (root: NotesRoot): readonly PersonalListItemKind[] => LIST_KINDS[root] ?? NO_KINDS;
/** `quran/lists` or `quran/lists/<id>`. */
export function sectionListsPath(path: string | null): { root: NotesRoot; list: string | null } | null {
  const [root, folder, list, more] = path?.split('/') ?? [];
  return folder === 'lists' && more === undefined && LIST_KINDS[root as NotesRoot] ? { root: root as NotesRoot, list: list ?? null } : null;
}
/** Adds the Lists folders to the counts of the folders: how many of the section's items each list holds. */
export function withSectionLists(counts: ReadonlyMap<string, number>, lists: readonly Pick<PersonalList, 'id' | 'kind' | 'counts'>[]): Map<string, number> {
  const all = new Map(counts);
  for (const [root, kinds] of Object.entries(LIST_KINDS)) {
    const held = lists.map(list => ({ list, count: kinds.reduce((sum, kind) => sum + (list.counts[kind] ?? 0), 0) })).filter(entry => entry.count);
    if (!held.length) continue;
    all.set(`${root}/lists`, held.reduce((sum, entry) => sum + entry.count, 0));
    for (const { list, count } of held) all.set(`${root}/lists/${list.id}`, count);
  }
  return all;
}
/** A note that only pointed at a saved ayah; the ayah is in the lists now (KEY-817). */
export const isSavedAyahNote = (note: { content: string; tags: readonly string[] }) => note.tags.length === 1 && note.tags[0] === 'bookmark' && savedAyahNote(note.content) !== null;

/** Where a passage target is filed, or null when it is not a source folder (e.g. a link to another note). */
export function targetFolder(target: string, series: readonly LectureSeries[] = []): string | null {
  const quran = parseQuranTarget(target);
  if (quran) return `quran/${quran.surah}`;
  const sunnah = /^sunnah:([^:]+):(\d+):/u.exec(target);
  if (sunnah) return `sunnah/${sunnah[1]}/${sunnah[2]}`;
  const book = parseBookTarget(target);
  if (book) return `library/${book.id}`;
  const poem = /^poetry:ashaar:(\d+):/u.exec(target);
  if (poem) return `poetry/${poem[1]}`;
  const lecture = /^media:([0-9a-f-]{36}):/u.exec(target);
  if (lecture) {
    const group = series.find(item => item.items.some(member => member.workId === lecture[1]));
    return group ? `lectures/series-${group.id}/${lecture[1]}` : `lectures/${lecture[1]}`;
  }
  return null;
}

/** The poem id of a poetry target, or null. */
export function poemOfTarget(target: string): string | null {
  return /^poetry:ashaar:(\d+):/u.exec(target)?.[1] ?? null;
}

/** Where a target is filed, with poems moved under their poet when the poet is known (KEY-703). */
export function filedFolder(target: string, series: readonly LectureSeries[] = [], filing?: NotesFiling): string | null {
  const folder = targetFolder(target, series);
  const poem = folder?.startsWith('poetry/') ? poemOfTarget(target) : null;
  const poet = poem ? filing?.poets?.get(poem) : undefined;
  return poet ? `poetry/poet-${poet.id}/${poem}` : folder;
}

/** Every folder a note belongs in; a note about nothing in particular goes under Other. */
export function noteFolders(note: TreeNote, series: readonly LectureSeries[] = [], filing?: NotesFiling): string[] {
  const folders = new Set(noteTargets(note).map(target => filedFolder(target, series, filing)).filter((folder): folder is string => !!folder));
  if (note.workId) folders.add(`library/${note.workId}`);
  for (const path of filing?.folders.get(note.id) ?? []) folders.add(path);
  return folders.size ? [...folders] : ['other'];
}

export function inFolder(folders: string[], path: string): boolean {
  return folders.some(folder => folder === path || folder.startsWith(path + '/'));
}

/** Note counts for every folder and every ancestor ('quran', 'quran/2', ...); each note counts once per folder. */
export function folderCounts(notes: TreeNote[], series: readonly LectureSeries[] = [], filing?: NotesFiling): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    const paths = new Set<string>();
    for (const folder of noteFolders(note, series, filing)) {
      const parts = folder.split('/');
      for (let depth = 1; depth <= parts.length; depth++) paths.add(parts.slice(0, depth).join('/'));
    }
    for (const path of paths) counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  for (const path of filing?.known ?? []) if (!counts.has(path)) counts.set(path, 0);
  return counts;
}

export function notesInFolder<Note extends TreeNote>(notes: Note[], path: string | null, series: readonly LectureSeries[] = [], filing?: NotesFiling): Note[] {
  if (!path) return notes;
  return notes.filter(note => inFolder(noteFolders(note, series, filing), path));
}

/** The child folder ids under a path that hold notes, in a natural order (surahs and chapters by number). */
export function childFolders(counts: Map<string, number>, path: string, filing?: NotesFiling): string[] {
  return inPlace(naturalFolders(counts, path, filing), filing?.placed?.[path]);
}
/** The first folders, in the reader's order. */
export const rootFolders = (filing?: NotesFiling): NotesRoot[] => inPlace(NOTES_ROOTS, filing?.placed?.['']) as NotesRoot[];
function naturalFolders(counts: Map<string, number>, path: string, filing?: NotesFiling): string[] {
  const depth = path.split('/').length + 1;
  const children = [...counts.keys()].filter(key => key.startsWith(path + '/') && key.split('/').length === depth);
  // Folders with names of their own go by the place they have, and then by name.
  if (filing && /^(?:my|courses)(?:\/|$)/u.test(path)) return children.sort((a, b) => (filing.order.get(a) ?? 1e9) - (filing.order.get(b) ?? 1e9) || (filing.labels.get(a) ?? a).localeCompare(filing.labels.get(b) ?? b, undefined, { numeric: true }));
  // Poets go by name (KEY-703); a poem whose poet is unknown comes after them.
  if (path === 'poetry' && filing?.poets?.size) {
    const names = new Map([...filing.poets.values()].map(poet => [`poetry/poet-${poet.id}`, poet.name]));
    return children.sort((a, b) => {
      if (a === 'poetry/lists' || b === 'poetry/lists') return a === b ? 0 : a === 'poetry/lists' ? -1 : 1;
      const x = names.get(a), y = names.get(b);
      if (x && y) return x.localeCompare(y, 'ar');
      return x ? -1 : y ? 1 : Number(a.split('/').pop()) - Number(b.split('/').pop());
    });
  }
  // The order of the lists is the reader's own, and their folder stands before the others.
  if (path.endsWith('/lists')) return children;
  return children.sort((a, b) => {
    const x = a.split('/').pop()!, y = b.split('/').pop()!;
    if (x === 'lists' || y === 'lists') return x === y ? 0 : x === 'lists' ? -1 : 1;
    const nx = Number(x), ny = Number(y);
    return Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : x.localeCompare(y);
  });
}

/** The first link label a note gives a folder, used to name poems and lectures (titles live in other stores). */
export function folderLabels(notes: TreeNote[], series: readonly LectureSeries[] = [], filing?: NotesFiling): Map<string, string> {
  const labels = new Map<string, string>(filing?.labels);
  for (const group of series) {
    labels.set(`lectures/series-${group.id}`, group.name);
    for (const item of group.items) labels.set(`lectures/series-${group.id}/${item.workId}`, item.title);
  }
  for (const poet of filing?.poets?.values() ?? []) labels.set(`poetry/poet-${poet.id}`, poet.name);
  for (const note of notes) for (const link of studyLinks(note.content)) {
    const folder = filedFolder(link.target, series, filing);
    if (!folder || labels.has(folder) || !link.label || link.label === link.target) continue;
    const label = labelWithoutWords(link.target, link.label).replace(/\s*·\s*\d+:\d+(?::\d+)?\s*$/u, '').trim();
    // An untitled poem's link carries only its poet's name; under the poet's folder that adds nothing.
    const poet = /^poetry\/poet-([^/]+)\/\d+$/u.exec(folder)?.[1];
    if (poet && labels.get(`poetry/poet-${poet}`) === label) continue;
    labels.set(folder, label);
  }
  return labels;
}

/** Sort order inside a folder: by ayah/hadith/verse position, then newest first. */
export function notePosition(note: TreeNote, path: string, series: readonly LectureSeries[] = [], filing?: NotesFiling): number {
  if (path.startsWith('courses/')) return filing?.position.get(note.id) ?? Number.MAX_SAFE_INTEGER;
  for (const target of noteTargets(note)) {
    const folder = filedFolder(target, series, filing);
    if (!folder || !(folder === path || folder.startsWith(path + '/') || path.startsWith(folder))) continue;
    const quran = parseQuranTarget(target);
    if (quran) return quran.surah * 1000 + quran.from;
    const verse = /^poetry:ashaar:\d+:(\d+):/u.exec(target);
    if (verse) return Number(verse[1]);
    const moment = /^media:[0-9a-f-]{36}:(\d+)/u.exec(target);
    if (moment) return Number(moment[1]);
  }
  return Number.MAX_SAFE_INTEGER;
}


/** Keep a remembered lecture folder selected when its series membership changes. */
export function resolveLectureFolder(folder: string | null, series: readonly LectureSeries[]): string | null {
  if (!folder?.startsWith('lectures/')) return folder;
  const parts = folder.split('/');
  const lectureId = parts[parts.length - 1];
  if (/^[0-9a-f-]{36}$/u.test(lectureId)) return targetFolder(`media:${lectureId}:0`, series);
  if (parts.length === 2 && parts[1].startsWith('series-') && !series.some(item => `series-${item.id}` === parts[1])) return 'lectures';
  return folder;
}
