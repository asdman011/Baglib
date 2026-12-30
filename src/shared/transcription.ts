import type { SubtitleCue } from './subtitles';

export const WHISPER_LANGUAGES = ['auto', 'ar', 'en'] as const;
export type WhisperLanguage = (typeof WHISPER_LANGUAGES)[number];

export const DEFAULT_WHISPER_MODEL = 'ggml-small-q8_0.bin';
export const WHISPER_SETTINGS_KEY = 'transcription.settings.v1';
export const WHISPER_SAMPLE_RATE = 16000;

/** What happens with the sound of lectures that are added: ask each time, always write it down, or never. */
export const LECTURE_TRANSCRIBING = ['ask', 'always', 'never'] as const;
export type LectureTranscribing = (typeof LECTURE_TRANSCRIBING)[number];

export interface WhisperSettings {
  model: string;
  language: WhisperLanguage;
  /** KEY-839: a recording of the reader is written down by itself. Off unless the reader turns it on. */
  recordings: boolean;
  /** KEY-839: lectures that are added. Nothing is written down without a yes, now or once for all. */
  lectures: LectureTranscribing;
}

/** The settings as kept, with what is missing or wrong in them replaced by the defaults. */
export function whisperSettings(saved: unknown, current?: WhisperSettings): WhisperSettings {
  const input = saved && typeof saved === 'object' ? saved as Partial<WhisperSettings> : {};
  return {
    model: sanitizeWhisperModelName(input.model) ?? current?.model ?? DEFAULT_WHISPER_MODEL,
    language: isValidWhisperLanguage(input.language) ? input.language : current?.language ?? 'auto',
    recordings: typeof input.recordings === 'boolean' ? input.recordings : current?.recordings ?? false,
    lectures: (LECTURE_TRANSCRIBING as readonly unknown[]).includes(input.lectures) ? input.lectures as LectureTranscribing : current?.lectures ?? 'ask',
  };
}

export interface WhisperModelInfo {
  id: string;
  name: string;
  path: string;
  sizeBytes: number;
}

export interface WhisperAvailability {
  available: boolean;
  /** Not in this version yet (KEY-981). */
  soon?: boolean;
  binaryFound: boolean;
  modelFound: boolean;
  root: string;
  binaryPath: string;
  selectedModel: string;
  modelPath: string | null;
  models: WhisperModelInfo[];
  reason?: 'missing-binary' | 'missing-model' | 'missing-both';
}

export interface TranscriptionProgress {
  jobId: string;
  targetId?: string;
  stage: 'decoding' | 'transcribing' | 'completed' | 'cancelled' | 'failed';
  percentage: number;
  elapsedMs: number;
  error?: string;
}

export interface TranscribeFileRequest {
  jobId?: string;
  /** Optional lecture/work ID to attach the generated VTT transcript and index into FTS. */
  lectureId?: string;
  /** Path to a 16 kHz mono WAV file (or uploadId from a chunked WAV upload). */
  wavPath?: string;
  uploadId?: string;
  language?: WhisperLanguage;
  model?: string;
  /** Optional time offset in milliseconds (`--offset-t`). */
  offsetMs?: number;
  /** Optional audio duration limit in milliseconds (`--duration`). */
  durationMs?: number;
  /** Total decoded audio duration in seconds (for speed measurement). */
  audioDurationSeconds?: number;
  /** Optional directory where persistent .vtt / .srt files should be saved. */
  outputDir?: string;
  /**
   * How long to wait for another transcription to finish before giving up with `transcription-busy`
   * (milliseconds, at most 10 minutes). Without it a second job is refused at once.
   */
  waitMs?: number;
}

export interface TranscribeChunkRequest {
  jobId?: string;
  /** Base64-encoded 16 kHz mono 16-bit signed little-endian PCM bytes (or complete WAV bytes if isWav=true). */
  pcmBase64: string;
  isWav?: boolean;
  sampleRate?: number;
  language?: WhisperLanguage;
  model?: string;
  /** Offset in milliseconds added to returned cue timestamps (useful for sliding/chunked live voice notes in KEY-451). */
  offsetMs?: number;
}

export interface TranscriptionResult {
  jobId: string;
  lectureId?: string;
  language: WhisperLanguage;
  model: string;
  cues: SubtitleCue[];
  text: string;
  vtt: string;
  srt: string;
  vttPath?: string;
  srtPath?: string;
  elapsedMs: number;
  audioDurationSeconds: number;
  /** Ratio of audio minutes transcribed per wall-clock minute. */
  speedRatio: number;
}

export interface TranscriptionAPI {
  status(preferredModel?: string): Promise<WhisperAvailability>;
  getSettings(): Promise<WhisperSettings>;
  saveSettings(input: Partial<WhisperSettings>): Promise<WhisperSettings>;
  beginWavUpload(options?: { sampleRate?: number }): Promise<{ uploadId: string }>;
  appendWavChunk(uploadId: string, pcm16Base64: string): Promise<{ bytesWritten: number }>;
  abortWavUpload(uploadId: string): Promise<void>;
  transcribeFile(request: TranscribeFileRequest): Promise<TranscriptionResult>;
  transcribeChunk(request: TranscribeChunkRequest): Promise<TranscriptionResult>;
  cancel(jobId?: string): Promise<{ cancelled: boolean }>;
  onProgress(callback: (progress: TranscriptionProgress) => void): () => void;
}

export function isValidWhisperLanguage(value: unknown): value is WhisperLanguage {
  return typeof value === 'string' && (WHISPER_LANGUAGES as readonly string[]).includes(value);
}

/** Ensures a model filename is a safe basename ending in .bin, never a traversal path. */
export function sanitizeWhisperModelName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160) return null;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..') || trimmed.includes('\0')) return null;
  if (!/^[A-Za-z0-9._-]+\.bin$/u.test(trimmed)) return null;
  return trimmed;
}

/** Chooses a reasonable CPU thread share for whisper-cli without starving the UI. */
export function reasonableThreadCount(cpuCount: number): number {
  const safe = Number.isFinite(cpuCount) && cpuCount > 0 ? Math.floor(cpuCount) : 4;
  if (safe <= 2) return 1;
  if (safe <= 4) return Math.max(2, safe - 1);
  return Math.min(8, Math.max(2, Math.floor(safe * 0.75)));
}

/** Parses `whisper_print_progress_callback: progress =  45%` lines from whisper-cli stderr/stdout. */
export function parseWhisperProgress(chunk: string): number | null {
  const matches = [...chunk.matchAll(/progress\s*=\s*(\d{1,3})\s*%/giu)];
  if (matches.length === 0) return null;
  const last = Number(matches[matches.length - 1][1]);
  if (!Number.isFinite(last)) return null;
  return Math.max(0, Math.min(100, last));
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, '0');
}

export function formatCueTimestamp(seconds: number, separator: '.' | ',' = '.'): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)}${separator}${pad3(ms)}`;
}

export function formatVttFromCues(cues: readonly SubtitleCue[]): string {
  const blocks = cues
    .filter(cue => cue.text.trim().length > 0 && cue.end > cue.start)
    .map(cue => `${formatCueTimestamp(cue.start, '.')} --> ${formatCueTimestamp(cue.end, '.')}\n${cue.text.trim()}`);
  return `WEBVTT\n\n${blocks.join('\n\n')}${blocks.length ? '\n' : ''}`;
}

export function formatSrtFromCues(cues: readonly SubtitleCue[]): string {
  const blocks = cues
    .filter(cue => cue.text.trim().length > 0 && cue.end > cue.start)
    .map((cue, idx) => `${idx + 1}\n${formatCueTimestamp(cue.start, ',')} --> ${formatCueTimestamp(cue.end, ',')}\n${cue.text.trim()}`);
  return blocks.length ? `${blocks.join('\n\n')}\n` : '';
}

/** Converts normalized Float32 [-1, 1] mono audio samples to 16-bit signed little-endian PCM bytes. */
export function float32ToPcm16(samples: Float32Array): Uint8Array {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, Number.isFinite(samples[i]) ? samples[i] : 0));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, int16)), true);
  }
  return new Uint8Array(buffer);
}

/** Creates a 44-byte RIFF/WAVE header for 16-bit mono PCM at the given sample rate and data byte length. */
export function createWavHeader(pcmByteLength: number, sampleRate = WHISPER_SAMPLE_RATE): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const bytes = new Uint8Array(header);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  view.setUint32(4, 36 + pcmByteLength, true);
  bytes.set([0x57, 0x41, 0x56, 0x45], 8); // "WAVE"
  bytes.set([0x66, 0x6d, 0x74, 0x20], 12); // "fmt "
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (mono)
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, sampleRate * 2, true); // ByteRate = SampleRate * 1 * 2
  view.setUint16(32, 2, true); // BlockAlign = 2
  view.setUint16(34, 16, true); // BitsPerSample = 16
  bytes.set([0x64, 0x61, 0x74, 0x61], 36); // "data"
  view.setUint32(40, pcmByteLength, true);
  return bytes;
}

/** Wraps raw 16-bit mono PCM bytes with a 44-byte RIFF WAVE header. */
export function encodePcm16Wav(pcmBytes: Uint8Array, sampleRate = WHISPER_SAMPLE_RATE): Uint8Array {
  const header = createWavHeader(pcmBytes.byteLength, sampleRate);
  const wav = new Uint8Array(header.byteLength + pcmBytes.byteLength);
  wav.set(header, 0);
  wav.set(pcmBytes, header.byteLength);
  return wav;
}
