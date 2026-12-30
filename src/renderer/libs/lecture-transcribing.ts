import type { Lecture } from '../../shared/lectures';
import type { LectureTranscribing, WhisperLanguage } from '../../shared/transcription';
import { decodeAndTranscribeMedia } from '../utils/audio-transcribe-decoder';

/**
 * KEY-839: writing down what is said in lectures that were added.
 * Nothing starts by itself: the reader is asked when lectures come in, unless they settled it once for all in that
 * question or in the settings. What is chosen is done one after another, also while the reader is somewhere else.
 */
export interface LectureToTranscribe {
  id: string; title: string; path: string;
  /** Its length in seconds, when it is known. */
  duration?: number;
  /** LEC-02: the reader pressed for this one: it is written down also when it has a text already. */
  again?: boolean;
}
export interface TranscribingLecture extends LectureToTranscribe { state: 'waiting' | 'working' | 'done' | 'failed' | 'stopped'; percent: number }
export interface LectureTranscribingState {
  /** The lectures the reader is being asked about. */
  asked: LectureToTranscribe[];
  /** LEC-02: the reader asked for it on the lecture itself, so there is nothing to settle for the next ones. */
  wanted: boolean;
  /** Chosen in this round, in their order; empty when nothing is going on and the end was seen. */
  queue: TranscribingLecture[];
}

/** Told when the text of a lecture is there, with its id. */
export const LECTURE_TRANSCRIBED_EVENT = 'baglib:lecture-transcribed';
/** More than this many are asked about without looking for a text of theirs first; each is looked at when its turn comes. */
const LOOKED_AT = 30;

let state: LectureTranscribingState = { asked: [], wanted: false, queue: [] };
let language: WhisperLanguage = 'auto';
let stop: AbortController | null = null;
const listeners = new Set<() => void>();
const change = (next: Partial<LectureTranscribingState>) => { state = { ...state, ...next }; for (const listener of listeners) listener(); };
const mark = (id: string, changes: Partial<TranscribingLecture>) => change({ queue: state.queue.map(item => item.id === id ? { ...item, ...changes } : item) });

export const lectureTranscribing = {
  state: () => state,
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
};

const SPEED_KEY = 'baglib.transcribe-speed.v1';
/** Seconds it will take for so much sound, from how fast this computer was the last time; null before the first time. */
export function transcribingTime(seconds: number | undefined): number | null {
  let speed = 0;
  try { speed = Number(window.localStorage?.getItem(SPEED_KEY)); } catch { /* No store: no guess. */ }
  return seconds && seconds > 0 && speed > 0 ? seconds / speed : null;
}

/** LEC-02: the same question for one lecture, from its page, its card or its menu. */
export function askTranscription(lecture: Pick<Lecture, 'id' | 'title' | 'path' | 'duration'>): void {
  const { id, title, path, duration } = lecture;
  change({ asked: [{ id, title, path, duration, again: true }], wanted: true });
}

const hasText = (id: string) => window.electronAPI.lectures.subtitles(id).then(found => !!found?.cues.length, () => false);

/** After lectures were added. Says nothing when transcription is not installed, or when they bring their own text. */
export async function offerTranscription(added: readonly Pick<Lecture, 'id' | 'title' | 'path' | 'online' | 'missing' | 'duration'>[]): Promise<void> {
  const files = added.filter(lecture => lecture.path && !lecture.online && !lecture.missing && !state.queue.some(item => item.id === lecture.id && (item.state === 'waiting' || item.state === 'working')));
  const api = window.electronAPI.transcription;
  if (!files.length || !api) return;
  try {
    const [status, settings] = await Promise.all([api.status(), api.getSettings()]);
    if (!status.available || settings.lectures === 'never') return;
    const without: LectureToTranscribe[] = [];
    for (const { id, title, path, duration } of files) if (files.length > LOOKED_AT || !await hasText(id)) without.push({ id, title, path, duration });
    if (!without.length) return;
    if (settings.lectures === 'always') transcribeLectures(without, settings.language);
    else change({ asked: [...state.asked.filter(item => !without.some(next => next.id === item.id)), ...without], wanted: false });
  } catch { /* Transcription is switched off: there is nothing to ask. */ }
}

/** The reader's answer: which of them to write down, none for "no", and whether it holds from now on. */
export function answerTranscription(chosen: readonly string[], spoken: WhisperLanguage, always: boolean): void {
  const picked = state.asked.filter(item => chosen.includes(item.id));
  change({ asked: [], wanted: false });
  const lectures: LectureTranscribing = picked.length ? 'always' : 'never';
  if (always || picked.length) void window.electronAPI.transcription?.saveSettings({ ...(picked.length ? { language: spoken } : {}), ...(always ? { lectures } : {}) }).catch(() => {});
  if (picked.length) transcribeLectures(picked, spoken);
}

export function transcribeLectures(lectures: readonly LectureToTranscribe[], spoken: WhisperLanguage): void {
  language = spoken;
  const running = state.queue.some(item => item.state === 'waiting' || item.state === 'working');
  const kept = running ? state.queue.filter(item => !lectures.some(next => next.id === item.id)) : [];
  change({ queue: [...kept, ...lectures.map(lecture => ({ ...lecture, state: 'waiting' as const, percent: 0 }))] });
  if (!stop) void work();
}

async function work(): Promise<void> {
  const control = stop = new AbortController();
  for (let next = state.queue.find(item => item.state === 'waiting'); next && !control.signal.aborted; next = state.queue.find(item => item.state === 'waiting')) {
    const { id, path, again } = next;
    mark(id, { state: 'working' });
    try {
      if (again || !await hasText(id)) {
        const began = Date.now();
        const made = await decodeAndTranscribeMedia({
          lectureId: id, filePath: path, language, signal: control.signal,
          onProgress: progress => { if (progress.stage === 'transcribing') mark(id, { percent: progress.percentage }); },
        });
        const took = (Date.now() - began) / 1000;
        try { if (made.audioDurationSeconds > 0 && took > 0) window.localStorage?.setItem(SPEED_KEY, String(made.audioDurationSeconds / took)); } catch { /* Only the guess of next time is lost. */ }
      }
      mark(id, { state: 'done', percent: 100 });
      window.dispatchEvent(new CustomEvent(LECTURE_TRANSCRIBED_EVENT, { detail: id }));
    } catch {
      mark(id, { state: control.signal.aborted ? 'stopped' : 'failed' });
    }
  }
  if (stop === control) stop = null;
}

/** Ends the one that is being written down, and those that wait. What is done stays. */
export function stopTranscribing(): void {
  const running = stop;
  stop = null;
  change({ queue: state.queue.map(item => item.state === 'waiting' || item.state === 'working' ? { ...item, state: 'stopped' } : item) });
  running?.abort();
}

/** The reader saw how it ended. */
export function dismissTranscribing(): void {
  if (!state.queue.some(item => item.state === 'waiting' || item.state === 'working')) change({ queue: [] });
}
