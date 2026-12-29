import type { SubtitleCue } from './subtitles';

/** A sentence of a lecture's text that the person corrected (KEY-956). It is kept beside the text, never in its file. */
export interface LectureCorrection {
  /** Which text it belongs to: the one a computer wrote, or the name of the file that was chosen. */
  of: string;
  start: number;
  end: number;
  /** What stood there. */
  from: string;
  text: string;
}
export const LECTURE_CORRECTIONS_KEY = 'media.lecture-corrections.v1';
/** The text that Baglib writes from the sound. */
export const WRITTEN_BY_BAGLIB = 'written';
export const MAX_CORRECTION = 2000;

const middle = (cue: SubtitleCue) => (cue.start + cue.end) / 2;

/**
 * Puts the corrected sentences in the text. When the text is made anew its sentences can begin and end elsewhere: all that
 * now stand in the time of a corrected one give way to it, and in a longer one only the wrong words are replaced.
 */
export function withCorrections(cues: readonly SubtitleCue[], corrections: readonly LectureCorrection[]): SubtitleCue[] {
  let result = [...cues];
  for (const fix of corrections) {
    const inside = (cue: SubtitleCue) => middle(cue) >= fix.start && middle(cue) <= fix.end;
    const first = result.findIndex(inside);
    if (first >= 0) {
      const rest = result.filter(cue => !inside(cue));
      rest.push({ start: fix.start, end: fix.end, text: fix.text });
      result = rest.sort((a, b) => a.start - b.start);
      continue;
    }
    const around = result.findIndex(cue => cue.start <= fix.end && cue.end >= fix.start && cue.text.includes(fix.from));
    if (around >= 0) result[around] = { ...result[around], text: result[around].text.replace(fix.from, () => fix.text) };
  }
  return result;
}

/** The corrections after one sentence was changed. The words that stood there first are remembered; writing them again takes the correction away. */
export function correct(corrections: readonly LectureCorrection[], of: string, cue: SubtitleCue, text: string): LectureCorrection[] {
  const same = (fix: LectureCorrection) => fix.of === of && Math.abs(fix.start - cue.start) < 0.01 && Math.abs(fix.end - cue.end) < 0.01;
  const from = corrections.find(same)?.from ?? cue.text, words = text.trim();
  const rest = corrections.filter(fix => !same(fix));
  return words === from ? rest : [...rest, { of, start: cue.start, end: cue.end, from, text: words }];
}
