import {
  float32ToPcm16,
  WHISPER_SAMPLE_RATE,
  type TranscriptionProgress,
  type WhisperLanguage,
} from '../../shared/transcription';
import {
  cuesToPlainText,
  type VoiceNoteRecord,
  type VoiceTranscriptCue,
} from '../../shared/voice-notes';
import {
  finalizeTranscriptCues,
  LIVE_CHUNK_DURATION_MS,
  LIVE_CHUNK_OVERLAP_MS,
  mergeLiveCues,
  planNextChunkWindow,
} from '../../shared/voice-live-transcription';
import { decodeAndTranscribeMedia, uint8ToBase64 } from './audio-transcribe-decoder';

const WORKLET_CODE = `
class BaglibPcmCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      this.port.postMessage(new Float32Array(input[0]));
    }
    return true;
  }
}
registerProcessor('baglib-pcm-capture', BaglibPcmCaptureProcessor);
`;

export interface MicDeviceOption {
  deviceId: string;
  label: string;
}

export async function listAudioInputDevices(): Promise<MicDeviceOption[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter(d => d.kind === 'audioinput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Microphone ${idx + 1}`,
    }));
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  return uint8ToBase64(new Uint8Array(buffer));
}

async function resampleTo16kPcm16(
  samples: Float32Array,
  sourceSampleRate: number
): Promise<Uint8Array> {
  if (samples.length === 0) return new Uint8Array(0);
  if (sourceSampleRate === WHISPER_SAMPLE_RATE) {
    return float32ToPcm16(samples);
  }
  const targetFrames = Math.max(1, Math.ceil((samples.length / sourceSampleRate) * WHISPER_SAMPLE_RATE));
  const offline = new OfflineAudioContext(1, targetFrames, WHISPER_SAMPLE_RATE);
  const buffer = offline.createBuffer(1, samples.length, sourceSampleRate);
  buffer.getChannelData(0).set(samples);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return float32ToPcm16(rendered.getChannelData(0));
}

function concatFloat32(chunks: readonly Float32Array[], startSample?: number, endSample?: number): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const from = Math.max(0, startSample ?? 0);
  const to = Math.min(total, endSample ?? total);
  if (to <= from) return new Float32Array(0);

  const out = new Float32Array(to - from);
  let cursor = 0;
  let outOffset = 0;
  for (const chunk of chunks) {
    const chunkEnd = cursor + chunk.length;
    if (chunkEnd > from && cursor < to) {
      const sliceStart = Math.max(0, from - cursor);
      const sliceEnd = Math.min(chunk.length, to - cursor);
      out.set(chunk.subarray(sliceStart, sliceEnd), outOffset);
      outOffset += sliceEnd - sliceStart;
    }
    cursor = chunkEnd;
    if (cursor >= to) break;
  }
  return out;
}

export interface VoiceRecorderCallbacks {
  onLevel?: (level: number) => void;
  onElapsedMs?: (elapsedMs: number) => void;
  onLiveCues?: (cues: VoiceTranscriptCue[]) => void;
  onStatus?: (status: 'recording' | 'paused' | 'finalizing') => void;
  onTranscriptionUnavailable?: () => void;
}

export interface VoiceRecorderStartOptions {
  deviceId?: string;
  language: WhisperLanguage;
  model?: string;
  ownerRef?: string;
  /** KEY-839: write down what is said, while recording and once more at the end. Off unless asked for. */
  transcribe?: boolean;
  callbacks?: VoiceRecorderCallbacks;
}

export class VoiceRecorderSession {
  readonly voiceId = crypto.randomUUID();
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private workletUrl: string | null = null;

  private readonly mediaChunks: Blob[] = [];
  private readonly pcmChunks: Float32Array[] = [];
  private totalSamples = 0;
  private lastSentEndSample = 0;
  private liveCues: VoiceTranscriptCue[] = [];
  private mimeType = 'audio/webm';

  private paused = false;
  private stopped = false;
  private activeSegmentStart = 0;
  private accumulatedMs = 0;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private chunkTimer: ReturnType<typeof setInterval> | null = null;

  private chunkQueue: Promise<void> = Promise.resolve();
  private transcriptionAvailable = true;
  private transcribing = false;
  private language: WhisperLanguage = 'auto';
  private model?: string;
  private ownerRef?: string;
  private callbacks: VoiceRecorderCallbacks = {};

  async start(options: VoiceRecorderStartOptions): Promise<void> {
    this.language = options.language;
    this.model = options.model;
    this.ownerRef = options.ownerRef;
    this.transcribing = options.transcribe === true;
    this.callbacks = options.callbacks ?? {};

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('media-unavailable');
    }

    const audioConstraint: MediaTrackConstraints | boolean = options.deviceId
      ? { deviceId: { exact: options.deviceId } }
      : true;

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });

    const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    const supportedMime = typeof MediaRecorder !== 'undefined'
      ? preferredTypes.find(t => MediaRecorder.isTypeSupported(t)) ?? ''
      : '';
    this.recorder = supportedMime
      ? new MediaRecorder(this.stream, { mimeType: supportedMime })
      : new MediaRecorder(this.stream);
    this.mimeType = this.recorder.mimeType || supportedMime || 'audio/webm';

    this.recorder.ondataavailable = event => {
      if (event.data && event.data.size > 0) {
        this.mediaChunks.push(event.data);
      }
    };
    this.recorder.start(1000);

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new AudioCtx();
    const source = this.audioCtx.createMediaStreamSource(this.stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    source.connect(this.analyser);

    const pushSamples = (samples: Float32Array) => {
      if (this.paused || this.stopped) return;
      this.pcmChunks.push(samples);
      this.totalSamples += samples.length;
    };

    if (this.audioCtx.audioWorklet && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        this.workletUrl = URL.createObjectURL(new Blob([WORKLET_CODE], { type: 'application/javascript' }));
        await this.audioCtx.audioWorklet.addModule(this.workletUrl);
        this.workletNode = new AudioWorkletNode(this.audioCtx, 'baglib-pcm-capture');
        this.workletNode.port.onmessage = event => {
          if (event.data instanceof Float32Array) {
            pushSamples(event.data);
          }
        };
        source.connect(this.workletNode);
        this.workletNode.connect(this.audioCtx.destination);
      } catch {
        this.setupScriptProcessor(source, pushSamples);
      }
    } else {
      this.setupScriptProcessor(source, pushSamples);
    }

    if (this.transcribing) await this.lookForEngine();

    this.activeSegmentStart = Date.now();
    this.callbacks.onStatus?.('recording');

    const freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.meterTimer = setInterval(() => {
      if (this.stopped) return;
      this.callbacks.onElapsedMs?.(this.getElapsedMs());
      if (this.paused || !this.analyser) {
        this.callbacks.onLevel?.(0);
        return;
      }
      this.analyser.getByteTimeDomainData(freqData);
      let peak = 0;
      for (let i = 0; i < freqData.length; i++) {
        const v = Math.abs((freqData[i] - 128) / 128);
        if (v > peak) peak = v;
      }
      this.callbacks.onLevel?.(Math.min(1, peak * 1.8));
    }, 66);

    this.chunkTimer = setInterval(() => {
      if (this.paused || this.stopped || !this.transcribing || !this.transcriptionAvailable) return;
      this.scheduleRollingChunk();
    }, 1000);
  }

  private async lookForEngine(): Promise<void> {
    try {
      const status = await window.electronAPI?.transcription?.status(this.model);
      this.transcriptionAvailable = Boolean(status?.available);
    } catch {
      this.transcriptionAvailable = false;
    }
    if (!this.transcriptionAvailable) this.callbacks.onTranscriptionUnavailable?.();
  }

  /** Turned on or off while recording. What was said before it was turned on is written down too. */
  setTranscribing(on: boolean): void {
    if (this.stopped || on === this.transcribing) return;
    this.transcribing = on;
    if (on) void this.lookForEngine();
    else { this.liveCues = []; this.lastSentEndSample = 0; this.callbacks.onLiveCues?.([]); }
  }

  setLanguage(language: WhisperLanguage): void {
    this.language = language;
  }

  private setupScriptProcessor(
    source: MediaStreamAudioSourceNode,
    pushSamples: (samples: Float32Array) => void
  ) {
    if (!this.audioCtx) return;
    const node = this.audioCtx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = event => {
      const ch = event.inputBuffer.getChannelData(0);
      pushSamples(new Float32Array(ch));
    };
    source.connect(node);
    node.connect(this.audioCtx.destination);
    this.scriptNode = node;
  }

  private getElapsedMs(): number {
    if (this.paused || this.stopped) return this.accumulatedMs;
    return this.accumulatedMs + (Date.now() - this.activeSegmentStart);
  }

  pause(): void {
    if (this.paused || this.stopped) return;
    this.accumulatedMs += Date.now() - this.activeSegmentStart;
    this.paused = true;
    if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.pause();
    }
    this.callbacks.onLevel?.(0);
    this.callbacks.onStatus?.('paused');
  }

  resume(): void {
    if (!this.paused || this.stopped) return;
    this.paused = false;
    this.activeSegmentStart = Date.now();
    if (this.recorder && this.recorder.state === 'paused') {
      this.recorder.resume();
    }
    this.callbacks.onStatus?.('recording');
  }

  private scheduleRollingChunk(): void {
    if (!this.audioCtx || !this.transcriptionAvailable) return;
    const sampleRate = this.audioCtx.sampleRate;
    const plan = planNextChunkWindow(
      this.totalSamples,
      this.lastSentEndSample,
      sampleRate,
      LIVE_CHUNK_DURATION_MS,
      LIVE_CHUNK_OVERLAP_MS
    );
    if (!plan) return;
    this.lastSentEndSample = plan.endSample;

    const slice = concatFloat32(this.pcmChunks, plan.startSample, plan.endSample);
    this.chunkQueue = this.chunkQueue.then(async () => {
      if (this.stopped || !this.transcribing || !this.transcriptionAvailable) return;
      const api = window.electronAPI?.transcription;
      if (!api) return;
      try {
        const pcm16 = await resampleTo16kPcm16(slice, sampleRate);
        if (this.stopped || pcm16.byteLength === 0) return;
        const result = await api.transcribeChunk({
          pcmBase64: uint8ToBase64(pcm16),
          sampleRate: WHISPER_SAMPLE_RATE,
          language: this.language,
          model: this.model,
          offsetMs: plan.offsetMs,
        });
        if (this.stopped || !this.transcribing) return;
        this.liveCues = mergeLiveCues(this.liveCues, result.cues);
        this.callbacks.onLiveCues?.(this.liveCues);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('whisper-unavailable') || msg.includes('missing-')) {
          this.transcriptionAvailable = false;
          this.callbacks.onTranscriptionUnavailable?.();
        }
        // If engine is busy, keep recording; final pass on stop will transcribe full audio.
      }
    });
  }

  async stop(): Promise<VoiceNoteRecord> {
    if (this.stopped) throw new Error('already-stopped');
    this.stopped = true;
    if (!this.paused) {
      this.accumulatedMs += Date.now() - this.activeSegmentStart;
    }
    if (this.meterTimer) clearInterval(this.meterTimer);
    if (this.chunkTimer) clearInterval(this.chunkTimer);
    this.callbacks.onLevel?.(0);
    this.callbacks.onStatus?.('finalizing');

    const audioBlob = await new Promise<Blob>(resolve => {
      const rec = this.recorder;
      if (!rec || rec.state === 'inactive') {
        resolve(new Blob(this.mediaChunks, { type: this.mimeType }));
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve(new Blob(this.mediaChunks, { type: this.mimeType }));
      };
      const fallback = setTimeout(done, 2000);
      rec.onstop = () => {
        clearTimeout(fallback);
        done();
      };
      try {
        rec.stop();
      } catch {
        clearTimeout(fallback);
        done();
      }
    });

    const sourceSampleRate = this.audioCtx?.sampleRate ?? WHISPER_SAMPLE_RATE;
    this.cleanupAudioGraph();

    const voiceApi = window.electronAPI?.voiceNotes;
    if (!voiceApi) throw new Error('voice-notes-unavailable');

    const durationSeconds = Math.max(
      this.accumulatedMs / 1000,
      this.totalSamples / sourceSampleRate
    );
    const dbg = (step: string) => {
      (window as unknown as { __baglibVoiceStopStep?: string }).__baglibVoiceStopStep = step;
    };
    dbg('saveAudio');
    const audioBase64 = await blobToBase64(audioBlob);
    const savedAudio = await voiceApi.saveAudio({
      voiceId: this.voiceId,
      audioBase64,
      mimeType: this.mimeType,
      durationSeconds,
      ownerRef: this.ownerRef,
    });

    dbg('waitChunkQueue');
    // Wait for any in-flight live chunk job to finish before starting the final full pass.
    await this.chunkQueue.catch(() => {});

    let finalCues: VoiceTranscriptCue[] = this.liveCues.map(c => ({ ...c, provisional: false }));
    let usedModel = this.model || '';
    let usedLanguage: WhisperLanguage = this.language;

    const transcribeApi = window.electronAPI?.transcription;
    if (this.transcribing && transcribeApi && this.totalSamples > 0) {
      dbg('finalPassStatus');
      try {
        const status = await transcribeApi.status(this.model);
        if (status.available) {
          usedModel = status.selectedModel;
          const { uploadId } = await transcribeApi.beginWavUpload({ sampleRate: WHISPER_SAMPLE_RATE });
          let uploaded = false;
          try {
            dbg('finalPassResample');
            const fullSamples = concatFloat32(this.pcmChunks);
            const chunkSize = sourceSampleRate * 60;
            for (let offset = 0; offset < fullSamples.length; offset += chunkSize) {
              const slice = fullSamples.subarray(offset, Math.min(offset + chunkSize, fullSamples.length));
              const pcm16 = await resampleTo16kPcm16(slice, sourceSampleRate);
              await transcribeApi.appendWavChunk(uploadId, uint8ToBase64(pcm16));
            }
            uploaded = true;
            dbg('finalPassTranscribe');
            const res = await transcribeApi.transcribeFile({
              uploadId,
              language: this.language,
              model: status.selectedModel,
              audioDurationSeconds: durationSeconds,
              // Another transcription may still be running (a live piece, a lecture): wait for it.
              waitMs: 180_000,
            });
            finalCues = finalizeTranscriptCues(res.cues);
            usedModel = res.model;
            usedLanguage = res.language;
          } catch (err) {
            if (!uploaded) {
              await transcribeApi.abortWavUpload(uploadId).catch(() => {});
            }
            throw err;
          }
        }
      } catch {
        // Keep provisional cues or empty cues if final pass failed; audio is safely kept.
      }
    }

    dbg('saveRecord');
    const record = await voiceApi.save({
      id: this.voiceId,
      audioFile: savedAudio.audioFile,
      mimeType: this.mimeType,
      durationSeconds,
      language: usedLanguage,
      model: usedModel || 'ggml-small-q8_0.bin',
      cues: finalCues,
      rawCues: finalCues,
      ownerRef: this.ownerRef,
    });

    // KEY-452 hook: notify listeners that a finalized voice transcript is ready for optional AI cleanup.
    window.dispatchEvent(new CustomEvent('baglib:voice-transcript-finalized', {
      detail: { voiceId: record.id, record },
    }));

    return record;
  }

  private cleanupAudioGraph(): void {
    try {
      this.workletNode?.disconnect();
    } catch {}
    try {
      this.scriptNode?.disconnect();
    } catch {}
    try {
      this.analyser?.disconnect();
    } catch {}
    if (this.workletUrl) {
      try {
        URL.revokeObjectURL(this.workletUrl);
      } catch {}
      this.workletUrl = null;
    }
    try {
      void this.audioCtx?.close();
    } catch {}
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      this.stream = null;
    }
  }
}

export async function retranscribeVoiceNote(
  voiceId: string,
  language: WhisperLanguage,
  model?: string,
  how: { signal?: AbortSignal; onProgress?: (progress: TranscriptionProgress) => void } = {}
): Promise<VoiceNoteRecord> {
  const voiceApi = window.electronAPI?.voiceNotes;
  if (!voiceApi) throw new Error('voice-notes-unavailable');
  const [existing, audioPath] = await Promise.all([
    voiceApi.get(voiceId),
    voiceApi.getAudioPath(voiceId),
  ]);
  if (!existing || !audioPath) throw new Error('voice-note-not-found');

  const result = await decodeAndTranscribeMedia({
    filePath: audioPath,
    language,
    model,
    signal: how.signal,
    onProgress: how.onProgress,
  });

  const finalCues = finalizeTranscriptCues(result.cues);
  const updated = await voiceApi.save({
    id: existing.id,
    audioFile: existing.audioFile,
    mimeType: existing.mimeType,
    durationSeconds: existing.durationSeconds || result.audioDurationSeconds,
    language: result.language,
    model: result.model,
    cues: finalCues,
    rawCues: finalCues,
    ownerRef: existing.ownerRef,
  });

  window.dispatchEvent(new CustomEvent('baglib:voice-transcript-finalized', {
    detail: { voiceId: updated.id, record: updated, text: cuesToPlainText(finalCues) },
  }));

  return updated;
}
