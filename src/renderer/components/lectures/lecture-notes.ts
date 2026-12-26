import { studyLinks, type StudyNote } from '../../../shared/study-notes';
import { notePictures, type NotePicture } from '../../../shared/note-pictures';
import { lectureNoteParts } from '../../../shared/lecture-note';
import type { SubtitleCue } from '../../../shared/subtitles';
import type { LectureSection } from '../../../shared/lectures';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';

/** A note at its moment in a lecture. */
export interface LectureNote { note: StudyNote; seconds: number; /** The picture of the moment it was written with. */ shot?: string; picture?: NotePicture; words: string; /** Its words can be changed in their place; any other note is edited in Notes. */ simple: boolean }

/** The notes that name this lecture, by moment. A note that names several moments stands at each of them. */
export function notesOfLecture(notes: readonly StudyNote[], lectureId: string): LectureNote[] {
  return notes.flatMap(note => {
    if (!note.content.includes(`media:${lectureId}:`)) return [];
    const parts = lectureNoteParts(note.content, lectureId), seen = new Set<number>();
    return studyLinks(note.content).filter(link => link.target.startsWith(`media:${lectureId}:`)).flatMap(link => {
      const [, , time, shot] = link.target.split(':'), seconds = Number(time);
      if (!Number.isFinite(seconds) || seen.has(seconds)) return [];
      seen.add(seconds);
      const words = parts ? parts.words : note.content.replace(new RegExp(`!?\\[\\[(?:[^:\\]|]+::)?media:${lectureId}:[^\\]]+\\]\\]\\s*`, 'gu'), '');
      return [{ note, seconds, shot: shot || undefined, picture: parts ? notePictures(parts.moment)[0] : undefined, words: words.trim(), simple: !!parts }];
    });
  }).sort((first, second) => first.seconds - second.seconds);
}

/** The sentence that is said at a moment: the last one that has begun. */
export function saidAt(cues: readonly SubtitleCue[], seconds: number): number {
  let low = 0, high = cues.length;
  while (low < high) { const middle = (low + high) >> 1; if (cues[middle].start <= seconds + 0.05) low = middle + 1; else high = middle; }
  return low - 1;
}

const plain = (value: string) => normalizeArabicText(value, { normalizeTaaMarbuta: false }).toLowerCase();
export const matches = (query: string) => { const search = plain(query).trim(); return search ? (value: string) => plain(value).includes(search) : () => true; };

export type LectureRow =
  | { kind: 'section'; key: string; index: number; section: LectureSection }
  | { kind: 'cue'; key: string; index: number; cue: SubtitleCue }
  | { kind: 'note'; key: string; entry: LectureNote };

/** What is said, under the names of the sections, with each note after the sentence it was written at. */
export function lectureRows(tab: 'said' | 'notes', cues: readonly SubtitleCue[], sections: readonly LectureSection[], notes: readonly LectureNote[], query: string): LectureRow[] {
  const fits = matches(query);
  const noteRows = notes.filter(entry => fits(entry.words)).map((entry): LectureRow & { at: number } => {
    const said = saidAt(cues, entry.seconds);
    return { kind: 'note', key: `n-${entry.note.id}-${entry.seconds}`, entry, at: said >= 0 ? cues[said].start : entry.seconds };
  });
  if (tab === 'notes') return noteRows;
  const order = { section: 0, cue: 1, note: 2 };
  return [
    ...(query.trim() ? [] : sections.map((section, index) => ({ kind: 'section' as const, key: `s-${index}`, index, section, at: section.start }))),
    ...cues.map((cue, index) => ({ kind: 'cue' as const, key: `c-${index}`, index, cue, at: cue.start })).filter(row => fits(row.cue.text)),
    ...noteRows,
  ].sort((first, second) => first.at - second.at || order[first.kind] - order[second.kind]);
}

/** The parts of the timeline: one for each section, or the whole lecture as one. */
export function timelineParts(sections: readonly LectureSection[], duration: number, now: number): { title: string; start: number; length: number; done: number }[] {
  if (!duration) return [{ title: '', start: 0, length: 1, done: 0 }];
  const inside = sections.filter(section => section.start < duration);
  const starts = inside.length && inside[0].start > 0 ? [{ title: '', start: 0 }, ...inside] : inside.length ? inside : [{ title: '', start: 0 }];
  return starts.map((part, index) => {
    const length = Math.max(0.001, (starts[index + 1]?.start ?? duration) - part.start);
    return { title: part.title, start: part.start, length, done: Math.max(0, Math.min(1, (now - part.start) / length)) };
  });
}
