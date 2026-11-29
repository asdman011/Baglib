/** A piece of sound: when it starts on the audio clock, the seconds of it left out at its start, and its speed. */
export interface ScheduledSound { startAt: number; offset: number; duration: number; rate: number }

/** The same sounds at another speed from `now` on: what was heard is not repeated, and nothing overlaps or is dropped. */
export function rescheduleSounds<T extends ScheduledSound>(sounds: readonly T[], now: number, rate: number): { sounds: T[]; end: number } {
  let at = now;
  const next: T[] = [];
  for (const sound of [...sounds].sort((a, b) => a.startAt - b.startAt)) {
    const offset = Math.min(sound.duration, sound.offset + Math.max(0, now - sound.startAt) * sound.rate);
    if (sound.duration - offset < 0.001) continue;
    if (next.length === 0) at = Math.max(now, sound.startAt);
    next.push({ ...sound, startAt: at, offset, rate });
    at += (sound.duration - offset) / rate;
  }
  return { sounds: next, end: at };
}
