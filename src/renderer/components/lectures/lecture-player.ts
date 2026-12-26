/**
 * What the lecture page, its note line and its lists ask of whatever plays a lecture (KEY-835). A media element does all of this by itself;
 * `YouTubePlayer` does it for a lecture that plays from YouTube. Its events are those of a media element too.
 */
export interface LecturePlayer extends EventTarget {
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  playbackRate: number;
  readonly readyState: number;
  play(): Promise<void>;
  pause(): void;
}
