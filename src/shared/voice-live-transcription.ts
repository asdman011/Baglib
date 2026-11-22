import type { SubtitleCue } from './subtitles';
import type { VoiceTranscriptCue } from './voice-notes';

export const LIVE_CHUNK_DURATION_MS = 6000;
export const LIVE_CHUNK_OVERLAP_MS = 1000;

export interface ChunkWindowPlan {
  startSample: number;
  endSample: number;
  offsetMs: number;
}

/**
 * Plans the next rolling audio chunk window with overlap.
 * Returns null if not enough new audio has been recorded since `lastSentEndSample`.
 */
export function planNextChunkWindow(
  totalRecordedSamples: number,
  lastSentEndSample: number,
  sampleRate: number,
  chunkDurationMs = LIVE_CHUNK_DURATION_MS,
  overlapMs = LIVE_CHUNK_OVERLAP_MS
): ChunkWindowPlan | null {
  if (sampleRate <= 0 || totalRecordedSamples <= 0) return null;
  const chunkSamples = Math.max(1, Math.round((chunkDurationMs / 1000) * sampleRate));
  const overlapSamples = Math.max(0, Math.min(chunkSamples - 1, Math.round((overlapMs / 1000) * sampleRate)));
  const stepSamples = Math.max(1, chunkSamples - overlapSamples);

  if (lastSentEndSample === 0) {
    if (totalRecordedSamples < chunkSamples) return null;
    return {
      startSample: 0,
      endSample: totalRecordedSamples,
      offsetMs: 0,
    };
  }

  const newSamples = totalRecordedSamples - lastSentEndSample;
  if (newSamples < stepSamples) return null;

  const startSample = Math.max(0, lastSentEndSample - overlapSamples);
  return {
    startSample,
    endSample: totalRecordedSamples,
    offsetMs: Math.round((startSample / sampleRate) * 1000),
  };
}

function normalizeWordForOverlap(word: string): string {
  return word
    .replace(/[\u064B-\u065F\u0670]/gu, '')
    .replace(/[.,،؛:!?؟"'()[\]{}]/gu, '')
    .toLowerCase();
}

/**
 * Removes leading words from `incomingText` that duplicate trailing words of `previousText`
 * across an overlap window.
 */
export function deduplicateOverlapText(previousText: string, incomingText: string): string {
  const prevRaw = previousText.trim().split(/\s+/u).filter(Boolean);
  const nextRaw = incomingText.trim().split(/\s+/u).filter(Boolean);
  if (prevRaw.length === 0 || nextRaw.length === 0) return incomingText.trim();

  const maxOverlap = Math.min(8, prevRaw.length, nextRaw.length);
  for (let len = maxOverlap; len >= 1; len--) {
    let matched = true;
    for (let i = 0; i < len; i++) {
      const a = normalizeWordForOverlap(prevRaw[prevRaw.length - len + i]);
      const b = normalizeWordForOverlap(nextRaw[i]);
      if (!a || !b || a !== b) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return nextRaw.slice(len).join(' ').trim();
    }
  }
  return incomingText.trim();
}

/**
 * Appends incoming provisional cues from a rolling chunk to existing provisional cues,
 * de-duplicating overlapping timestamps and repeated boundary words.
 */
export function mergeLiveCues(
  existingCues: readonly VoiceTranscriptCue[],
  incomingCues: readonly SubtitleCue[],
  overlapBoundaryToleranceSec = 0.35
): VoiceTranscriptCue[] {
  const result = existingCues.map(c => ({ ...c }));
  let lastEnd = result.length > 0 ? result[result.length - 1].end : 0;

  for (const rawCue of incomingCues) {
    const trimmed = rawCue.text.trim();
    if (!trimmed) continue;

    // Skip cues that fall completely inside already-transcribed audio.
    if (result.length > 0 && rawCue.end <= lastEnd - overlapBoundaryToleranceSec) {
      continue;
    }

    let text = trimmed;
    if (result.length > 0 && rawCue.start < lastEnd + overlapBoundaryToleranceSec) {
      const prev = result[result.length - 1];
      text = deduplicateOverlapText(prev.text, text);
      if (!text) {
        if (rawCue.end > prev.end) {
          prev.end = rawCue.end;
          lastEnd = prev.end;
        }
        continue;
      }
    }

    const start = Math.max(0, Math.round(rawCue.start * 1000) / 1000);
    const end = Math.max(start, Math.round(rawCue.end * 1000) / 1000);
    result.push({
      id: `live-${result.length}-${Math.round(start * 1000)}`,
      start,
      end,
      text,
      provisional: true,
    });
    lastEnd = Math.max(lastEnd, end);
  }

  return result;
}

/**
 * Replaces provisional live cues with the final full-pass cues on recording stop.
 */
export function finalizeTranscriptCues(finalCues: readonly SubtitleCue[]): VoiceTranscriptCue[] {
  return finalCues
    .filter(c => c.text.trim().length > 0)
    .map((cue, idx) => ({
      id: `cue-${idx}-${Math.round(Math.max(0, cue.start) * 1000)}`,
      start: Math.max(0, Math.round(cue.start * 1000) / 1000),
      end: Math.max(Math.max(0, cue.start), Math.round(cue.end * 1000) / 1000),
      text: cue.text.trim(),
      provisional: false,
    }));
}
