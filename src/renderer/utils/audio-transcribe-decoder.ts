import {
  float32ToPcm16,
  WHISPER_SAMPLE_RATE,
  type TranscriptionProgress,
  type TranscriptionResult,
  type WhisperLanguage,
} from '../../shared/transcription';
import { localAssetUrl } from './file-path-helper';

const CHUNK_DURATION_SECONDS = 60;

export function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export interface DecodeAndTranscribeOptions {
  jobId?: string;
  lectureId?: string;
  filePath: string;
  language: WhisperLanguage;
  model?: string;
  /** Optional cap on audio duration in seconds (for partial/clip transcription). */
  maxDurationSeconds?: number;
  signal?: AbortSignal;
  onProgress?: (progress: TranscriptionProgress) => void;
}

/**
 * Decodes a local audio/video file in Chromium using Web Audio API, resamples it in
 * bounded 60-second chunks to 16 kHz mono 16-bit PCM, streams chunks to main, and runs whisper.cpp.
 */
export async function decodeAndTranscribeMedia(
  options: DecodeAndTranscribeOptions
): Promise<TranscriptionResult> {
  const api = window.electronAPI?.transcription;
  if (!api) {
    throw new Error('whisper-unavailable');
  }

  const jobId = options.jobId || crypto.randomUUID();
  const startedAt = Date.now();
  const emit = (stage: TranscriptionProgress['stage'], percentage: number, error?: string) => {
    options.onProgress?.({
      jobId,
      ...(options.lectureId ? { targetId: options.lectureId } : {}),
      stage,
      percentage,
      elapsedMs: Date.now() - startedAt,
      ...(error ? { error } : {}),
    });
  };

  if (options.signal?.aborted) {
    emit('cancelled', 0);
    throw new Error('transcription-cancelled');
  }

  emit('decoding', 0);

  let rawBuffer: ArrayBuffer;
  try {
    const url = localAssetUrl(options.filePath);
    const response = await fetch(url, { signal: options.signal });
    if (!response.ok) {
      throw new Error(`fetch-failed-${response.status}`);
    }
    rawBuffer = await response.arrayBuffer();
  } catch (err) {
    if (options.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      emit('cancelled', 0);
      throw new Error('transcription-cancelled');
    }
    emit('failed', 0, 'decode-failed');
    throw new Error('decode-failed');
  }

  if (options.signal?.aborted) {
    emit('cancelled', 0);
    throw new Error('transcription-cancelled');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    emit('failed', 0, 'decode-failed');
    throw new Error('decode-failed');
  }

  let decoded: AudioBuffer;
  const ctx = new AudioCtx();
  try {
    decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
  } catch {
    emit('failed', 0, 'decode-failed');
    throw new Error('decode-failed');
  } finally {
    void ctx.close().catch(() => {});
  }

  if (options.signal?.aborted) {
    emit('cancelled', 0);
    throw new Error('transcription-cancelled');
  }

  const globalCap = (window as unknown as { __baglibTranscribeMaxSeconds?: number }).__baglibTranscribeMaxSeconds;
  const maxSeconds =
    typeof options.maxDurationSeconds === 'number' && options.maxDurationSeconds > 0
      ? options.maxDurationSeconds
      : typeof globalCap === 'number' && globalCap > 0
        ? globalCap
        : decoded.duration;

  const targetDuration = Math.min(decoded.duration, maxSeconds);
  const totalSourceFrames = Math.max(1, Math.min(decoded.length, Math.ceil(targetDuration * decoded.sampleRate)));
  const chunkSourceFrames = Math.max(1, Math.floor(CHUNK_DURATION_SECONDS * decoded.sampleRate));
  const channels = Math.max(1, decoded.numberOfChannels);

  const { uploadId } = await api.beginWavUpload({ sampleRate: WHISPER_SAMPLE_RATE });
  let uploadTransferred = false;

  try {
    for (let offsetFrame = 0; offsetFrame < totalSourceFrames; offsetFrame += chunkSourceFrames) {
      if (options.signal?.aborted) {
        throw new Error('transcription-cancelled');
      }
      const framesInChunk = Math.min(chunkSourceFrames, totalSourceFrames - offsetFrame);
      const chunkDuration = framesInChunk / decoded.sampleRate;
      const targetOutputFrames = Math.max(1, Math.ceil(chunkDuration * WHISPER_SAMPLE_RATE));

      const offline = new OfflineAudioContext(1, targetOutputFrames, WHISPER_SAMPLE_RATE);
      const monoSlice = offline.createBuffer(1, framesInChunk, decoded.sampleRate);
      const monoData = monoSlice.getChannelData(0);

      for (let ch = 0; ch < channels; ch++) {
        const chData = decoded.getChannelData(ch);
        for (let i = 0; i < framesInChunk; i++) {
          monoData[i] += chData[offsetFrame + i] / channels;
        }
      }

      const source = offline.createBufferSource();
      source.buffer = monoSlice;
      source.connect(offline.destination);
      source.start(0);

      const rendered = await offline.startRendering();
      const pcm16 = float32ToPcm16(rendered.getChannelData(0));
      const base64 = uint8ToBase64(pcm16);
      await api.appendWavChunk(uploadId, base64);

      const decodePct = Math.min(99, Math.round(((offsetFrame + framesInChunk) / totalSourceFrames) * 100));
      emit('decoding', decodePct);
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }

    if (options.signal?.aborted) {
      throw new Error('transcription-cancelled');
    }

    const unsub = api.onProgress(progress => {
      if (progress.jobId === jobId) {
        options.onProgress?.(progress);
      }
    });
    const onAbort = () => {
      void api.cancel(jobId).catch(() => {});
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      uploadTransferred = true;
      return await api.transcribeFile({
        jobId,
        lectureId: options.lectureId,
        uploadId,
        language: options.language,
        model: options.model,
        audioDurationSeconds: targetDuration,
        // Another one may be running: a lecture of the queue, a recording. This one waits for its turn.
        waitMs: 600_000,
      });
    } finally {
      options.signal?.removeEventListener('abort', onAbort);
      unsub();
    }
  } catch (err) {
    if (!uploadTransferred) {
      await api.abortWavUpload(uploadId).catch(() => {});
    }
    if (
      options.signal?.aborted ||
      (err instanceof Error && err.message.includes('transcription-cancelled'))
    ) {
      emit('cancelled', 0);
      throw new Error('transcription-cancelled');
    }
    throw err;
  }
}
