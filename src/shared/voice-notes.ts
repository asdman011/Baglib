import type { WhisperLanguage } from './transcription';
import type {
  TranscriptCleanupLevel,
  VoiceCleanupProgress,
  VoiceCleanupProviderInfo,
  VoiceCleanupResult,
  VoiceCleanupRunRequest,
} from './voice-transcript-cleanup';

export const VOICE_NOTE_FLAVOUR = 'baglib:voice-note';
export const VOICE_NOTE_MAX_AUDIO_BYTES = 256 * 1024 * 1024; // 256 MB

export interface VoiceTranscriptCue {
  id: string;
  start: number;
  end: number;
  text: string;
  provisional?: boolean;
}

export interface VoiceCleanedState {
  isCleaned: boolean;
  level?: TranscriptCleanupLevel;
  provider?: string;
  model?: string;
  cues?: VoiceTranscriptCue[];
  text?: string;
  cleanedAt?: string;
}

export interface VoiceNoteRecord {
  id: string;
  audioFile: string;
  mimeType: string;
  durationSeconds: number;
  language: WhisperLanguage;
  model: string;
  cues: VoiceTranscriptCue[];
  text: string;
  /** Raw final transcript + timestamps preserved for KEY-452 AI cleanup & restore. */
  rawCues: VoiceTranscriptCue[];
  rawText: string;
  /** Reserved for KEY-452 review-only AI transcript cleanup. */
  cleanedState?: VoiceCleanedState;
  ownerRef?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceNoteBlockProps {
  voiceId: string;
  title: string;
  transcriptText?: string;
}

export interface SaveVoiceAudioRequest {
  voiceId: string;
  audioBase64: string;
  mimeType: string;
  durationSeconds: number;
  ownerRef?: string;
}

export interface SaveVoiceNoteRequest {
  id: string;
  audioFile: string;
  mimeType: string;
  durationSeconds: number;
  language: WhisperLanguage;
  model: string;
  cues: VoiceTranscriptCue[];
  rawCues?: VoiceTranscriptCue[];
  ownerRef?: string;
}

export interface VoiceNotesAPI {
  saveAudio(request: SaveVoiceAudioRequest): Promise<{ voiceId: string; audioPath: string; audioFile: string }>;
  save(request: SaveVoiceNoteRequest): Promise<VoiceNoteRecord>;
  get(voiceId: string): Promise<VoiceNoteRecord | null>;
  getAudioPath(voiceId: string): Promise<string | null>;
  updateTranscript(voiceId: string, cues: VoiceTranscriptCue[]): Promise<VoiceNoteRecord | null>;
  applyCleaned(
    voiceId: string,
    cleaned: {
      cues: VoiceTranscriptCue[];
      text?: string;
      level?: TranscriptCleanupLevel;
      provider?: string;
      model?: string;
    }
  ): Promise<VoiceNoteRecord | null>;
  restoreOriginal(voiceId: string): Promise<VoiceNoteRecord | null>;
  getCleanupProviderInfo(): Promise<VoiceCleanupProviderInfo>;
  runCleanup(request: VoiceCleanupRunRequest): Promise<VoiceCleanupResult>;
  cancelCleanup(jobId?: string): Promise<boolean>;
  onCleanupProgress(callback: (progress: VoiceCleanupProgress) => void): () => void;
  remove(voiceId: string): Promise<boolean>;
  listAll(): Promise<VoiceNoteRecord[]>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export function isValidVoiceId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function cuesToPlainText(cues: readonly Pick<VoiceTranscriptCue, 'text'>[]): string {
  return cues
    .map(c => c.text.trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

/**
 * KEY-452 hook: applies a cleaned transcript suggestion while preserving rawCues & rawText.
 * No AI call is made in KEY-451.
 */
export function applyCleanedTranscriptHook(
  record: VoiceNoteRecord,
  cleaned: {
    cues: VoiceTranscriptCue[];
    text?: string;
    level?: TranscriptCleanupLevel;
    provider?: string;
    model?: string;
  }
): VoiceNoteRecord {
  const normalizedCues = cleaned.cues.map((cue, idx) => ({
    id: cue.id || `cue-${idx}`,
    start: Math.max(0, Number(cue.start) || 0),
    end: Math.max(0, Number(cue.end) || 0),
    text: String(cue.text ?? '').trim(),
    provisional: false,
  }));
  const text = (cleaned.text ?? cuesToPlainText(normalizedCues)).trim();
  return {
    ...record,
    cues: normalizedCues,
    text,
    cleanedState: {
      isCleaned: true,
      ...(cleaned.level ? { level: cleaned.level } : {}),
      ...(cleaned.provider ? { provider: cleaned.provider } : {}),
      ...(cleaned.model ? { model: cleaned.model } : {}),
      cues: normalizedCues,
      text,
      cleanedAt: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * KEY-452 hook: restores the original raw final transcript and timestamps.
 */
export function restoreOriginalTranscript(record: VoiceNoteRecord): VoiceNoteRecord {
  const restoredCues = record.rawCues.map(cue => ({ ...cue, provisional: false }));
  const restoredText = record.rawText || cuesToPlainText(restoredCues);
  return {
    ...record,
    cues: restoredCues,
    text: restoredText,
    cleanedState: {
      isCleaned: false,
    },
    updatedAt: new Date().toISOString(),
  };
}

/** Extracts all referenced voice note IDs from study note markdown (`![[voice:<uuid>|...]]`). */
export function extractVoiceIdsFromMarkdown(content: string): string[] {
  const ids = new Set<string>();
  const re = /!?\[\[(?:[^:\s|\[\]]{1,24}::)?voice:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\|[^\]\n]*)?\]\]/giu;
  for (const match of content.matchAll(re)) {
    ids.add(match[1].toLowerCase());
  }
  return [...ids];
}

export interface BaglibPageUrlOptions {
  allowDevOrigins?: boolean;
}

/** Checks whether a page URL belongs to BagLib's own renderer or (when enabled) dev origin. */
export function isBaglibPageUrl(
  rawUrl: string | undefined | null,
  options: BaglibPageUrlOptions = {}
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const url = new URL(rawUrl);
    if (url.username || url.password) return false;
    if (
      (url.protocol === 'app:' && url.hostname === '-') ||
      (url.protocol === 'file:' && !url.hostname)
    ) {
      return true;
    }
    if (options.allowDevOrigins) {
      return (
        url.origin === 'http://localhost:3000' ||
        url.origin === 'http://127.0.0.1:3000'
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Main-process media permission policy: allows audio capture ('media'/'microphone') only for
 * BagLib's own pages, and denies video/camera or external origins.
 */
export function isAllowedMediaPermission(
  rawUrl: string | undefined | null,
  permission: string,
  mediaTypes?: readonly string[] | string,
  options: BaglibPageUrlOptions = {}
): boolean {
  if (!isBaglibPageUrl(rawUrl, options)) return false;
  if (permission !== 'media' && permission !== 'microphone') return false;
  if (typeof mediaTypes === 'string') {
    return mediaTypes === 'audio';
  }
  if (Array.isArray(mediaTypes) && mediaTypes.length > 0) {
    return mediaTypes.includes('audio') && !mediaTypes.includes('video');
  }
  return true;
}

/**
 * Session-wide permission policy: decides only 'media' and 'microphone' requests/checks,
 * preserving Electron's default allow behavior for all other permissions (clipboard,
 * fullscreen, notifications, external embeds, etc.).
 */
export function isAllowedSessionPermission(
  rawUrl: string | undefined | null,
  permission: string,
  mediaTypes?: readonly string[] | string,
  options: BaglibPageUrlOptions = {}
): boolean {
  if (permission === 'media' || permission === 'microphone') {
    return isAllowedMediaPermission(rawUrl, permission, mediaTypes, options);
  }
  return true;
}
