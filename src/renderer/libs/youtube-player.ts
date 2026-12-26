import { YOUTUBE_PLAYER_ORIGIN } from '../../shared/online-lectures';
import type { LecturePlayer } from '../components/lectures/lecture-player';

/** The player's own numbers for what it is doing. */
const ENDED = 0, PLAYING = 1, PAUSED = 2, BUFFERING = 3;
/** The fastest it goes. */
const FASTEST = 2;
/** How long a time that was asked for stands before the player's own word is taken instead. */
const SETTLE_MS = 4000;
const CALL_EVERY_MS = 300;
/** When the player has not said a word by then, YouTube cannot be reached. A slow connection needs a good part of it. */
export const SILENT_AFTER_MS = 30_000;

/** `gone`: there is no such video. `blocked`: its owner lets it play only on YouTube. `silent`: no answer. `failed`: anything else. */
export type YouTubeFault = 'gone' | 'blocked' | 'silent' | 'failed';
/** The player says 101 and 150 for the same thing, and also for a video that never was. */
export const youTubeFault = (code: number): YouTubeFault => code === 100 || code === 2 ? 'gone' : code === 101 || code === 150 ? 'blocked' : 'failed';

interface Told { currentTime?: number; duration?: number; playerState?: number; playbackRate?: number; playlist?: string[] | null }

/**
 * KEY-835: YouTube's embedded player, spoken to as a media element. It is told what to do and says how it stands by messages, as YouTube's own
 * script does; that script is not loaded, because it would run inside BagLib. Until the player answers, what is asked of it is kept for it.
 */
export class YouTubePlayer extends EventTarget implements LecturePlayer {
  private frame: HTMLIFrameElement | null = null;
  private state = -1;
  private time = 0;
  private length = Number.NaN;
  private rate = 1;
  private ready = false;
  /** Its time was set before it could take it, or it has not said yet that it is there. */
  private sought: { to: number; until: number } | null = null;
  private wantedRate: { to: number; until: number } | null = null;
  private wantsPlay = false;
  fault: YouTubeFault | null = null;
  playlist: string[] = [];

  constructor(private videoId: string | null, private silentAfter = SILENT_AFTER_MS) { super(); }

  /** Listens to the player in this frame, until it is told to stop. */
  attach(frame: HTMLIFrameElement): () => void {
    this.frame = frame;
    this.ready = false; this.fault = null; this.state = -1;
    // What was asked before, or where one was when the frame went, is asked of the new one.
    if (this.time > 0) this.sought = { to: this.time, until: Number.POSITIVE_INFINITY };
    if (this.rate !== 1) this.wantedRate = { to: this.rate, until: Number.POSITIVE_INFINITY };
    const hear = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_PLAYER_ORIGIN || event.source !== frame.contentWindow || typeof event.data !== 'string') return;
      let said: { event?: string; info?: unknown };
      try { said = JSON.parse(event.data); } catch { return; }
      if (!said || typeof said.event !== 'string') return;
      if (calling) { clearInterval(calling); calling = undefined; for (const name of ['onReady', 'onError']) this.tell('addEventListener', name); }
      clearTimeout(silence);
      if (said.event === 'onError') this.fail(youTubeFault(Number(said.info)));
      else if (said.event === 'onReady') this.start();
      else if (said.event === 'onStateChange') this.stand(Number(said.info));
      else if (said.info && typeof said.info === 'object') this.take(said.info as Told);
    };
    // Until YouTube's page is there the frame holds an empty one of BagLib's own, which can be looked into; that page may take long to load whole.
    const call = () => { if (!frame.contentDocument) frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YOUTUBE_PLAYER_ORIGIN); };
    // It is said again until it is heard.
    let calling: ReturnType<typeof setInterval> | undefined = setInterval(call, CALL_EVERY_MS);
    const silence = setTimeout(() => this.fail('silent'), this.silentAfter);
    window.addEventListener('message', hear);
    frame.addEventListener('load', call);
    return () => {
      window.removeEventListener('message', hear);
      frame.removeEventListener('load', call);
      clearInterval(calling); clearTimeout(silence);
      if (this.frame === frame) { this.frame = null; this.ready = false; this.stand(PAUSED); }
    };
  }

  private tell(func: string, ...args: unknown[]): void {
    this.frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), YOUTUBE_PLAYER_ORIGIN);
  }
  private say(name: string): void { this.dispatchEvent(new Event(name)); }
  private fail(fault: YouTubeFault): void { this.fault = fault; this.wantsPlay = false; this.say('error'); }

  private start(): void {
    if (this.ready) return;
    this.ready = true;
    // When it is to play at once, it is told where with it.
    if (this.sought && !this.wantsPlay) this.currentTime = this.sought.to;
    if (this.wantedRate) this.playbackRate = this.wantedRate.to;
    this.say('loadedmetadata');
    if (this.wantsPlay) void this.play();
  }

  private take(told: Told): void {
    const now = performance.now();
    if (Array.isArray(told.playlist) && told.playlist.length !== this.playlist.length) { this.playlist = told.playlist.filter(id => typeof id === 'string'); this.say('playlist'); }
    if (typeof told.duration === 'number' && told.duration > 0 && told.duration !== this.length) { this.length = told.duration; this.say('durationchange'); }
    if (typeof told.playbackRate === 'number' && told.playbackRate > 0) {
      const wanted = this.wantedRate;
      if (wanted && wanted.to !== told.playbackRate && now < wanted.until) { if (this.state === PLAYING) this.tell('setPlaybackRate', wanted.to); }
      else { this.wantedRate = null; if (told.playbackRate !== this.rate) { this.rate = told.playbackRate; this.say('ratechange'); } }
    }
    if (typeof told.currentTime === 'number' && told.currentTime >= 0) {
      const sought = this.sought, near = Math.abs(told.currentTime - this.time) < 3;
      // While an advertisement stands before the video, or it is only waiting, its time says nothing.
      const stands = [PLAYING, PAUSED, ENDED].includes(told.playerState ?? this.state) || this.time === 0;
      if (sought ? near || now >= sought.until : near || stands) {
        this.time = told.currentTime; this.sought = null;
        this.say(sought ? 'seeked' : 'timeupdate');
      }
    }
    if (typeof told.playerState === 'number') this.stand(told.playerState);
  }

  private stand(state: number): void {
    if (!Number.isFinite(state) || state === this.state) return;
    const was = !this.paused;
    this.state = state;
    // While it waits for the picture it is still playing, or still not.
    if (state === BUFFERING) this.held = was;
    if (state === PLAYING) for (const wish of [this.sought, this.wantedRate]) if (wish?.until === Number.POSITIVE_INFINITY) wish.until = performance.now() + SETTLE_MS;
    if (!this.paused && !was) this.say('play');
    if (this.paused && was) this.say('pause');
    if (state === ENDED) this.say('ended');
  }
  private held = false;

  get paused(): boolean { return this.state === BUFFERING ? !this.held : this.state !== PLAYING; }
  get ended(): boolean { return this.state === ENDED; }
  get duration(): number { return this.length; }
  get readyState(): number { return this.ready ? 1 : 0; }

  get currentTime(): number { return this.time; }
  set currentTime(seconds: number) {
    this.time = Math.max(0, seconds);
    this.sought = { to: this.time, until: this.ready ? performance.now() + SETTLE_MS : Number.POSITIVE_INFINITY };
    if (!this.ready) return;
    // Moving a video that was not begun would begin it, so it is made ready at the new place instead.
    if (this.begun) this.tell('seekTo', this.time, true);
    else this.tell('cueVideoById', { videoId: this.videoId, startSeconds: this.time });
  }
  private get begun(): boolean { return this.state === ENDED || this.state === PLAYING || this.state === PAUSED || this.state === BUFFERING; }

  get playbackRate(): number { return this.rate; }
  set playbackRate(rate: number) {
    this.rate = Math.min(FASTEST, rate);
    this.wantedRate = { to: this.rate, until: this.ready && this.begun ? performance.now() + SETTLE_MS : Number.POSITIVE_INFINITY };
    if (this.ready) this.tell('setPlaybackRate', this.rate);
  }

  play(): Promise<void> {
    if (!this.ready) this.wantsPlay = true;
    // Its place is said again with it: a place that was only asked for is not always kept when it begins.
    else if (!this.begun && this.videoId && this.time > 0) this.tell('loadVideoById', { videoId: this.videoId, startSeconds: this.time });
    else this.tell('playVideo');
    return Promise.resolve();
  }
  pause(): void {
    this.wantsPlay = false;
    if (this.ready) this.tell('pauseVideo');
  }
}
