export interface MediaPlaybackState {
  playing: boolean;
  now: number;
  duration: number;
  volume: number;
  muted: boolean;
  rate: number;
  fullscreen: boolean;
  captions: boolean;
  hasCaptions: boolean;
}

export const INITIAL_MEDIA_PLAYBACK_STATE: MediaPlaybackState = {
  playing: false,
  now: 0,
  duration: 0,
  volume: 1,
  muted: false,
  rate: 1,
  fullscreen: false,
  captions: false,
  hasCaptions: false,
};

export interface MediaPlaybackSource {
  paused: boolean;
  ended: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  textTracks?: ArrayLike<{ mode?: string }> | null;
}

/**
 * Reads the playback state of a media element without touching `element.buffered`
 * (which can throw IndexSizeError when TimeRanges mutates during rapid seeks)
 * and guards every field so media event listeners never throw.
 */
export function readMediaPlaybackState(
  element: MediaPlaybackSource,
  fullscreen: boolean,
): MediaPlaybackState {
  let duration = 0;
  let now = 0;
  let volume = 1;
  let muted = false;
  let rate = 1;
  let playing = false;
  let captions = false;
  let hasCaptions = false;

  try {
    duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
  } catch { /* Keep safe default. */ }

  try {
    now = Number.isFinite(element.currentTime) && element.currentTime >= 0 ? element.currentTime : 0;
  } catch { /* Keep safe default. */ }

  try {
    volume = Number.isFinite(element.volume) ? Math.max(0, Math.min(1, element.volume)) : 1;
  } catch { /* Keep safe default. */ }

  try {
    muted = Boolean(element.muted);
  } catch { /* Keep safe default. */ }

  try {
    rate = Number.isFinite(element.playbackRate) && element.playbackRate > 0 ? element.playbackRate : 1;
  } catch { /* Keep safe default. */ }

  try {
    playing = !element.paused && !element.ended;
  } catch { /* Keep safe default. */ }

  try {
    const rawTracks = element.textTracks;
    const count = rawTracks ? rawTracks.length : 0;
    hasCaptions = count > 0;
    for (let i = 0; i < count; i += 1) {
      if (rawTracks?.[i]?.mode === 'showing') {
        captions = true;
        break;
      }
    }
  } catch {
    captions = false;
    hasCaptions = false;
  }

  return {
    playing,
    now,
    duration,
    volume,
    muted,
    rate,
    fullscreen,
    captions,
    hasCaptions,
  };
}

/**
 * LEC-12: When opening a lecture without an explicit seek target, a lecture already heard to its end
 * (position >= 95% of duration, or already completed at 0) starts at the beginning so re-listening is
 * one press. A lecture stopped in the middle still opens right where it was.
 */
export function resolveLectureOpenPosition({
  seek,
  savedPosition,
  duration,
  completed,
}: {
  seek: number | null;
  savedPosition: number | null | undefined;
  duration: number | null | undefined;
  completed: boolean;
}): { start: number; heardToEnd: boolean } {
  if (seek !== null && Number.isFinite(seek) && seek >= 0) {
    return { start: seek, heardToEnd: false };
  }
  const pos = typeof savedPosition === 'number' && Number.isFinite(savedPosition) && savedPosition > 0 ? savedPosition : 0;
  const dur = typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : 0;
  if ((dur > 0 && pos / dur >= 0.95) || (completed && pos === 0)) {
    return { start: 0, heardToEnd: true };
  }
  return { start: pos, heardToEnd: false };
}
