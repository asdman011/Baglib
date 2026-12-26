/**
 * KEY-835: lectures that play from YouTube. Their names, pictures and order are kept here as for every lecture; the video itself is never
 * downloaded and plays only in YouTube's own player.
 */
import { extractYouTubePlaylistId, extractYouTubeVideoId } from './feed';

export const YOUTUBE_PLAYER_ORIGIN = 'https://www.youtube-nocookie.com';
/** How BagLib names itself to YouTube, which asks a desktop app for an address made of its own id (developers.google.com/youtube/terms/required-minimum-functionality). */
export const APP_REFERER = 'https://com.baglib.app/';
export const YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms';
export const GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy';
/** `metadata.onlineSource` of a lecture that plays from YouTube. */
export const ONLINE_LECTURE_SOURCE = 'YouTube';
/** YouTube's player lists no more than this many videos of a playlist. */
export const PLAYLIST_LIMIT = 200;
/** What YouTube says about a video is asked again after this long, as its rules want. */
export const ONLINE_CHECK_DAYS = 30;

/** `gone`: removed or private. `blocked`: its owner lets it play only on YouTube itself. */
export type OnlineLectureState = 'available' | 'gone' | 'blocked';
export interface OnlineLecture { videoId: string; channel: string; state: OnlineLectureState }
export interface OnlinePlaylist { playlistId: string; checkedAt: string }

export interface OnlineAddress { videoId: string | null; playlistId: string | null }
/** A playlist or a video as it is before it is added. */
export interface OnlineFound {
  kind: 'playlist' | 'video'; id: string; title: string; channel: string;
  /** Where it is already: the series of the playlist, or the lecture. */ known: string | null;
}
export interface OnlineAdded { seriesId: string | null; lectureIds: string[]; /** Videos that could not be added: private, removed, or for YouTube only. */ left: number }
export interface OnlineProgress { done: number; total: number }

export interface OnlineLecturesAPI {
  find(address: OnlineAddress): Promise<OnlineFound>;
  add(request: { playlistId: string; videoIds: string[] } | { videoId: string }): Promise<OnlineAdded>;
  /** The videos the playlist has now; those that were never here are added at its end. */
  refresh(seriesId: string, videoIds: string[]): Promise<OnlineAdded>;
  /** Asks YouTube whether the video is still there. */
  check(lectureId: string): Promise<OnlineLectureState>;
  onProgress(listener: (progress: OnlineProgress) => void): () => void;
}

const VIDEO_ID = /^[\w-]{11}$/u, PLAYLIST_ID = /^[\w-]{12,64}$/u;
export const isVideoId = (value: unknown): value is string => typeof value === 'string' && VIDEO_ID.test(value);
export const isPlaylistId = (value: unknown): value is string => typeof value === 'string' && PLAYLIST_ID.test(value) && !isPersonalList(value);
/** Lists YouTube makes for one viewer only: mixes, "watch later", liked videos. */
const isPersonalList = (id: string) => /^(?:RD|WL|LL|LM|HL)/u.test(id);

/** The playlist and the video an address names. An address that was copied without its beginning is read too. */
export function readOnlineAddress(text: string): OnlineAddress | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  const address = /^https?:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  const playlist = extractYouTubePlaylistId(address), video = extractYouTubeVideoId(address);
  const found = { videoId: isVideoId(video) ? video : null, playlistId: isPlaylistId(playlist) ? playlist : null };
  return found.videoId || found.playlistId ? found : null;
}

export const videoAddress = (videoId: string, seconds = 0) => `https://www.youtube.com/watch?v=${videoId}${seconds >= 1 ? `&t=${Math.floor(seconds)}s` : ''}`;
export const playlistAddress = (playlistId: string) => `https://www.youtube.com/playlist?list=${playlistId}`;

/** A book of the library that is such a lecture. */
export const isOnlineLecture = (book: { workType?: string; onlineSource?: string; filePath?: string }) => book.workType === 'lecture' && book.onlineSource === ONLINE_LECTURE_SOURCE && !book.filePath;
