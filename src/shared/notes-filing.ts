/**
 * Folders of the Notes tab that do not come from a passage (KEY-511): the user's own folders, and the courses a note was
 * taken on, under their certificate. Kept in settings; a note stays where its passages file it as well.
 */
import { courseSlugOf, type CourseNotesState } from './course-notes';

export const NOTE_FOLDERS_SETTING = 'notes.folders.v1';
const MAX_FOLDERS = 2000;
const MAX_DEPTH = 8;

export interface NoteFolder { id: string; name: string; parent: string | null }
export interface NoteFoldersState {
  folders: NoteFolder[];
  /** Folder ids by note id. */
  notes: Record<string, string[]>;
  /** KEY-819: the places the reader gave to folders, by the folder they are in ('' for the first level). */
  order?: Record<string, string[]>;
}
export const NO_NOTE_FOLDERS: NoteFoldersState = { folders: [], notes: {} };

export interface NotesFiling {
  /** Folder paths by note id. */
  folders: Map<string, string[]>;
  labels: Map<string, string>;
  /** Folders that are shown although they hold no note. */
  known: string[];
  /** Place of a folder among its siblings. */
  order: Map<string, number>;
  /** Place of a note in its course. */
  position: Map<string, number>;
  /** The reader's own order of the folders in a folder ('' for the first level). */
  placed?: Readonly<Record<string, readonly string[]>>;
  /** Poet of each poem by poem id, so poetry notes are filed Poetry › poet › poem (KEY-703). */
  poets?: ReadonlyMap<string, { id: string; name: string }>;
}

export function readNoteFolders(value: unknown): NoteFoldersState {
  const saved = value as Partial<NoteFoldersState> | null;
  if (!saved || !Array.isArray(saved.folders) || !saved.notes || typeof saved.notes !== 'object') return { folders: [], notes: {} };
  const folders = saved.folders.filter(folder => folder && typeof folder.id === 'string' && /^[\w-]{1,64}$/u.test(folder.id) && typeof folder.name === 'string' && folder.name.trim()).slice(0, MAX_FOLDERS)
    .map(folder => ({ id: folder.id, name: folder.name, parent: typeof folder.parent === 'string' ? folder.parent : null }));
  const ids = new Set(folders.map(folder => folder.id));
  const notes: Record<string, string[]> = {};
  for (const [note, list] of Object.entries(saved.notes)) {
    const kept = Array.isArray(list) ? list.filter(id => ids.has(id)) : [];
    if (kept.length) notes[note] = [...new Set(kept)];
  }
  const order: Record<string, string[]> = {};
  for (const [parent, list] of Object.entries(saved.order && typeof saved.order === 'object' ? saved.order : {})) {
    const kept = Array.isArray(list) ? [...new Set(list.filter(path => typeof path === 'string' && path.length < 600))].slice(0, MAX_FOLDERS) : [];
    if (kept.length) order[parent] = kept;
  }
  return { folders: folders.map(folder => (folder.parent && ids.has(folder.parent) && folder.parent !== folder.id ? folder : { ...folder, parent: null })), notes, ...(Object.keys(order).length ? { order } : {}) };
}

/** Folders in the reader's order. One the reader never placed keeps to the folder it naturally comes after. */
export function inPlace(natural: readonly string[], chosen: readonly string[] | undefined): string[] {
  if (!chosen?.length) return [...natural];
  const all = new Set(natural), out = chosen.filter(path => all.has(path)), there = new Set(out);
  natural.forEach((path, index) => {
    if (there.has(path)) return;
    const before = natural.slice(0, index).reverse().find(item => there.has(item));
    out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, path);
    there.add(path);
  });
  return out;
}
/** Puts `path` before `next` among the folders beside it (`shown`, as they stand now), or last. */
export function placeFolder(state: NoteFoldersState, parent: string, shown: readonly string[], path: string, next: string | null): NoteFoldersState {
  if (path === next || !shown.includes(path)) return state;
  const list = shown.filter(item => item !== path), at = next === null ? list.length : list.indexOf(next);
  if (at < 0) return state;
  list.splice(at, 0, path);
  return { ...state, order: { ...state.order, [parent]: list } };
}

/** `my/<id>/<id>`; null when the folder is not there. */
export function noteFolderPath(state: NoteFoldersState, id: string): string | null {
  const parts: string[] = [];
  for (let at: string | null = id; at;) {
    const folder = state.folders.find(item => item.id === at);
    if (!folder || parts.includes(folder.id) || parts.length >= MAX_DEPTH) return null;
    parts.unshift(folder.id);
    at = folder.parent;
  }
  return parts.length ? `my/${parts.join('/')}` : null;
}
/** The user's folder a path stands for. */
export const noteFolderOf = (path: string | null): string | null => (path?.startsWith('my/') ? path.slice(path.lastIndexOf('/') + 1) : null);

const named = (name: string) => name.replace(/\s+/gu, ' ').trim().slice(0, 120);
export function addNoteFolder(state: NoteFoldersState, id: string, name: string, parent: string | null): NoteFoldersState {
  const clean = named(name);
  if (!clean || state.folders.length >= MAX_FOLDERS || state.folders.some(folder => folder.id === id)) return state;
  const under = parent ? noteFolderPath(state, parent) : 'my';
  if (!under || under.split('/').length > MAX_DEPTH) return state;
  return { ...state, folders: [...state.folders, { id, name: clean, parent }] };
}
export function renameNoteFolder(state: NoteFoldersState, id: string, name: string): NoteFoldersState {
  const clean = named(name);
  return clean ? { ...state, folders: state.folders.map(folder => (folder.id === id ? { ...folder, name: clean } : folder)) } : state;
}
/** Removes a folder and the folders in it. The notes stay. */
export function removeNoteFolder(state: NoteFoldersState, id: string): NoteFoldersState {
  const gone = new Set([id]);
  for (let before = 0; before !== gone.size;) { before = gone.size; for (const folder of state.folders) if (folder.parent && gone.has(folder.parent)) gone.add(folder.id); }
  return readNoteFolders({ folders: state.folders.filter(folder => !gone.has(folder.id)), notes: state.notes, order: state.order });
}
/** Puts back what `removeNoteFolder` took from `before`; whatever else was changed since then stays as it is. */
export function restoreNoteFolder(state: NoteFoldersState, before: NoteFoldersState, id: string): NoteFoldersState {
  const left = new Set(removeNoteFolder(before, id).folders.map(folder => folder.id)), have = new Set(state.folders.map(folder => folder.id));
  const back = before.folders.filter(folder => !left.has(folder.id) && !have.has(folder.id)), ids = new Set(back.map(folder => folder.id));
  const notes = { ...state.notes };
  for (const [note, list] of Object.entries(before.notes)) { const mine = list.filter(folder => ids.has(folder)); if (mine.length) notes[note] = [...(notes[note] ?? []), ...mine]; }
  return readNoteFolders({ folders: [...state.folders, ...back], notes, order: state.order });
}
export function fileNote(state: NoteFoldersState, note: string, folder: string, filed: boolean): NoteFoldersState {
  if (!state.folders.some(item => item.id === folder)) return state;
  const list = (state.notes[note] ?? []).filter(id => id !== folder);
  if (filed) list.push(folder);
  const notes = { ...state.notes };
  if (list.length) notes[note] = list; else delete notes[note];
  return { ...state, notes };
}

/** Where a course is: under its certificate when it has one. */
export function courseFolder(state: CourseNotesState | null, courseId: string): string {
  const certificate = state?.courses[courseId]?.certificate;
  const own = courseId.replace(/[^\w-]/gu, '-');
  return certificate ? `courses/certificate-${certificate.id.replace(/[^\w-]/gu, '-')}/${own}` : `courses/${own}`;
}

export function notesFiling(notes: { id: string; content: string }[], mine: NoteFoldersState, courses: CourseNotesState | null): NotesFiling {
  const filing: NotesFiling = { folders: new Map(), labels: new Map(), known: [], order: new Map(), position: new Map(), ...(mine.order ? { placed: mine.order } : {}) };
  const put = (note: string, path: string) => filing.folders.set(note, [...filing.folders.get(note) ?? [], path]);
  for (const folder of mine.folders) {
    const path = noteFolderPath(mine, folder.id);
    if (path) { filing.labels.set(path, folder.name); filing.known.push(path); }
  }
  for (const [id, course] of Object.entries(courses?.courses ?? {})) {
    const path = courseFolder(courses, id);
    filing.labels.set(path, course.name);
    if (course.certificate) { filing.labels.set(path.slice(0, path.lastIndexOf('/')), course.certificate.name); filing.order.set(path, course.certificate.position); }
  }
  const bySlug = new Map(Object.entries(courses?.courses ?? {}).map(([id, course]) => [course.slug, id]));
  const placed: { id: string; name: string; start: number }[] = [];
  for (const note of notes) {
    for (const folder of mine.notes[note.id] ?? []) { const path = noteFolderPath(mine, folder); if (path) put(note.id, path); }
    const record = courses?.notes[note.id];
    const slug = record ? null : courseSlugOf(note.content);
    if (!record && !slug) continue;
    const courseId = record?.courseId ?? bySlug.get(slug!) ?? `slug-${slug}`;
    const path = courseFolder(courses, courseId);
    if (!filing.labels.has(path)) filing.labels.set(path, slug ?? courseId);
    put(note.id, path);
    placed.push({ id: note.id, name: record?.itemName ?? '￿', start: record?.start ?? 0 });
  }
  placed.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || a.start - b.start).forEach((item, index) => filing.position.set(item.id, index));
  return filing;
}
