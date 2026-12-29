import { trackHeavyMethods } from '../heavy-work';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import { parseSubtitles, type SubtitleCue } from '../../../shared/subtitles';
import {
  createWavHeader,
  encodePcm16Wav,
  formatSrtFromCues,
  formatVttFromCues,
  isValidWhisperLanguage,
  parseWhisperProgress,
  reasonableThreadCount,
  sanitizeWhisperModelName,
  WHISPER_SAMPLE_RATE,
  WHISPER_SETTINGS_KEY,
  whisperSettings,
  type TranscribeChunkRequest,
  type TranscribeFileRequest,
  type TranscriptionProgress,
  type TranscriptionResult,
  type WhisperAvailability,
  type WhisperLanguage,
  type WhisperSettings,
} from '../../../shared/transcription';
import { SqliteSettingsRepository } from '../../database/repositories/settings.repository';
import { LectureSubtitles, WRITTEN_FOLDER } from '../lectures/subtitles';
import { checkWhisperAvailability } from './whisper-root';

export interface BuildWhisperArgsOptions {
  modelPath: string;
  audioPath: string;
  outputPrefix: string;
  language: WhisperLanguage;
  threads?: number;
  offsetMs?: number;
  durationMs?: number;
}

export function buildWhisperArgs(options: BuildWhisperArgsOptions): string[] {
  const threads = options.threads ?? reasonableThreadCount(os.cpus()?.length ?? 4);
  const language: WhisperLanguage = isValidWhisperLanguage(options.language) ? options.language : 'auto';
  const args: string[] = [
    '-m', options.modelPath,
    '-f', options.audioPath,
    '-l', language,
    '-t', String(Math.max(1, Math.floor(threads))),
    '-pp',
    '-ovtt',
    '-osrt',
    '-oj',
    '-of', options.outputPrefix,
  ];
  if (typeof options.offsetMs === 'number' && Number.isFinite(options.offsetMs) && options.offsetMs > 0) {
    args.push('-ot', String(Math.floor(options.offsetMs)));
  }
  if (typeof options.durationMs === 'number' && Number.isFinite(options.durationMs) && options.durationMs > 0) {
    args.push('-d', String(Math.floor(options.durationMs)));
  }
  return args;
}

/** Parses `[00:00:00.000 --> 00:00:04.120]   text` lines from whisper-cli stdout as a fallback. */
export function parseWhisperStdoutCues(stdout: string): SubtitleCue[] {
  const blocks: string[] = [];
  for (const rawLine of stdout.split(/\r?\n/u)) {
    const match = /^\s*\[(\d{2}:\d{2}:\d{2}[.,]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[.,]\d{3})\]\s*(.+?)\s*$/u.exec(rawLine);
    if (match) {
      blocks.push(`${match[1]} --> ${match[2]}\n${match[3]}`);
    }
  }
  if (blocks.length === 0) return [];
  return parseSubtitles(`WEBVTT\n\n${blocks.join('\n\n')}\n`);
}

export async function killProcessTree(
  child: Pick<ChildProcess, 'pid' | 'killed' | 'kill'>,
  platform: NodeJS.Platform = process.platform
): Promise<void> {
  const pid = child.pid;
  if (platform === 'win32' && typeof pid === 'number' && pid > 0) {
    await new Promise<void>(resolve => {
      try {
        const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        killer.once('error', () => resolve());
        killer.once('close', () => resolve());
      } catch {
        resolve();
      }
    });
  }
  try {
    if (!child.killed) {
      child.kill('SIGKILL');
    }
  } catch {
    // Process already exited.
  }
}

interface ActiveJob {
  jobId: string;
  targetId?: string;
  child: ChildProcess | null;
  cancelled: boolean;
  startedAt: number;
}

interface WavUploadSession {
  uploadId: string;
  tempDir: string;
  wavPath: string;
  sampleRate: number;
  pcmBytesWritten: number;
  createdAt: number;
}

const MAX_UPLOAD_PCM_BYTES = 512 * 1024 * 1024; // 512 MB (~4.6 hours at 16 kHz mono 16-bit PCM)

export type SpawnFn = typeof spawn;

export interface TranscriptionServiceOptions {
  getDb?: () => Database | null;
  getUserDataPath?: () => string;
  root?: string;
  spawnFn?: SpawnFn;
}

export class TranscriptionService {
  private activeJob: ActiveJob | null = null;
  /** Jobs that wait for the engine; true once one was cancelled. */
  private readonly waiting = new Map<string, boolean>();
  private readonly uploads = new Map<string, WavUploadSession>();
  private readonly listeners = new Set<(progress: TranscriptionProgress) => void>();

  constructor(private readonly options: TranscriptionServiceOptions = {}) {}

  onProgress(listener: (progress: TranscriptionProgress) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitProgress(progress: TranscriptionProgress): void {
    for (const listener of this.listeners) {
      try {
        listener(progress);
      } catch {
        // Ignore listener errors.
      }
    }
  }

  private getDb(): Database | null {
    try {
      return this.options.getDb ? this.options.getDb() : null;
    } catch {
      return null;
    }
  }

  getSettings(): WhisperSettings {
    const db = this.getDb();
    if (db) {
      try {
        const repo = new SqliteSettingsRepository(db);
        return whisperSettings(repo.get<Partial<WhisperSettings>>(WHISPER_SETTINGS_KEY));
      } catch {
        // Fallback to defaults.
      }
    }
    return whisperSettings(null);
  }

  saveSettings(input: Partial<WhisperSettings>): WhisperSettings {
    const next = whisperSettings(input, this.getSettings());
    const db = this.getDb();
    if (db) {
      const repo = new SqliteSettingsRepository(db);
      repo.set(WHISPER_SETTINGS_KEY, next);
    }
    return next;
  }

  getStatus(preferredModel?: string): WhisperAvailability {
    const settings = this.getSettings();
    return checkWhisperAvailability({
      root: this.options.root,
      preferredModel: preferredModel ?? settings.model,
    });
  }

  isBusy(): boolean {
    return this.activeJob !== null;
  }

  async beginWavUpload(options?: { sampleRate?: number }): Promise<{ uploadId: string }> {
    const sampleRate =
      typeof options?.sampleRate === 'number' && options.sampleRate >= 8000 && options.sampleRate <= 48000
        ? Math.floor(options.sampleRate)
        : WHISPER_SAMPLE_RATE;
    const uploadId = crypto.randomUUID();
    const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'baglib-wav-upload-'));
    const wavPath = path.join(tempDir, 'input.wav');
    // Write placeholder 44-byte WAV header; updated with actual byte length on finalize.
    await fsp.writeFile(wavPath, createWavHeader(0, sampleRate));
    this.uploads.set(uploadId, {
      uploadId,
      tempDir,
      wavPath,
      sampleRate,
      pcmBytesWritten: 0,
      createdAt: Date.now(),
    });
    return { uploadId };
  }

  async appendWavChunk(uploadId: string, pcm16Base64: string): Promise<{ bytesWritten: number }> {
    const session = this.uploads.get(uploadId);
    if (!session) throw new Error('invalid-upload');
    if (typeof pcm16Base64 !== 'string' || pcm16Base64.length === 0) {
      return { bytesWritten: session.pcmBytesWritten };
    }
    const chunk = Buffer.from(pcm16Base64, 'base64');
    if (chunk.byteLength % 2 !== 0) throw new Error('invalid-pcm-chunk');
    if (session.pcmBytesWritten + chunk.byteLength > MAX_UPLOAD_PCM_BYTES) {
      await this.abortWavUpload(uploadId);
      throw new Error('audio-too-large');
    }
    await fsp.appendFile(session.wavPath, chunk);
    session.pcmBytesWritten += chunk.byteLength;
    return { bytesWritten: session.pcmBytesWritten };
  }

  private async finalizeWavUpload(uploadId: string): Promise<WavUploadSession> {
    const session = this.uploads.get(uploadId);
    if (!session) throw new Error('invalid-upload');
    this.uploads.delete(uploadId);
    const handle = await fsp.open(session.wavPath, 'r+');
    try {
      const header = createWavHeader(session.pcmBytesWritten, session.sampleRate);
      await handle.write(header, 0, header.byteLength, 0);
    } finally {
      await handle.close();
    }
    return session;
  }

  async abortWavUpload(uploadId: string): Promise<void> {
    const session = this.uploads.get(uploadId);
    if (!session) return;
    this.uploads.delete(uploadId);
    await fsp.rm(session.tempDir, { recursive: true, force: true }).catch(() => {});
  }

  async cancel(jobId?: string): Promise<{ cancelled: boolean }> {
    // One that still waits for the engine never starts.
    if (jobId && this.waiting.has(jobId)) { this.waiting.set(jobId, true); return { cancelled: true }; }
    const job = this.activeJob;
    if (!job) return { cancelled: false };
    if (jobId && job.jobId !== jobId) return { cancelled: false };
    job.cancelled = true;
    if (job.child) {
      await killProcessTree(job.child);
    }
    return { cancelled: true };
  }

  async transcribeChunk(request: TranscribeChunkRequest): Promise<TranscriptionResult> {
    if (typeof request?.pcmBase64 !== 'string' || !request.pcmBase64.trim()) {
      throw new Error('invalid-audio');
    }
    const raw = Buffer.from(request.pcmBase64, 'base64');
    if (raw.byteLength === 0) throw new Error('invalid-audio');
    const sampleRate =
      typeof request.sampleRate === 'number' && request.sampleRate >= 8000 && request.sampleRate <= 48000
        ? Math.floor(request.sampleRate)
        : WHISPER_SAMPLE_RATE;
    const wavBytes = request.isWav ? new Uint8Array(raw) : encodePcm16Wav(new Uint8Array(raw), sampleRate);
    const pcmBytes = request.isWav ? Math.max(0, raw.byteLength - 44) : raw.byteLength;
    const audioDurationSeconds = pcmBytes / (sampleRate * 2);

    const tempUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'baglib-whisper-chunk-'));
    const wavPath = path.join(tempUploadDir, 'chunk.wav');
    try {
      await fsp.writeFile(wavPath, wavBytes);
      const result = await this.transcribeFile({
        jobId: request.jobId,
        wavPath,
        language: request.language,
        model: request.model,
        audioDurationSeconds,
      });
      const offsetSec = typeof request.offsetMs === 'number' && Number.isFinite(request.offsetMs) ? request.offsetMs / 1000 : 0;
      if (offsetSec !== 0) {
        const shiftedCues = result.cues.map(cue => ({
          start: Math.max(0, Math.round((cue.start + offsetSec) * 1000) / 1000),
          end: Math.max(0, Math.round((cue.end + offsetSec) * 1000) / 1000),
          text: cue.text,
        }));
        return {
          ...result,
          cues: shiftedCues,
          vtt: formatVttFromCues(shiftedCues),
          srt: formatSrtFromCues(shiftedCues),
        };
      }
      return result;
    } finally {
      await fsp.rm(tempUploadDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async transcribeFile(
    request: TranscribeFileRequest,
    onProgress?: (progress: TranscriptionProgress) => void
  ): Promise<TranscriptionResult> {
    if (this.activeJob) {
      // A job that may wait (the last pass of a voice note) waits for the engine instead of losing its
      // transcript (2026-12-17); others are still refused at once.
      const waitMs = typeof request.waitMs === 'number' && Number.isFinite(request.waitMs) ? Math.min(Math.max(0, request.waitMs), 600_000) : 0;
      const until = Date.now() + waitMs;
      const waiting = request.jobId;
      if (waiting) this.waiting.set(waiting, false);
      while (this.activeJob && Date.now() < until && !(waiting && this.waiting.get(waiting))) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      const left = waiting && this.waiting.get(waiting);
      if (waiting) this.waiting.delete(waiting);
      if (left) {
        if (request.uploadId) await this.abortWavUpload(request.uploadId).catch(() => {});
        throw new Error('transcription-cancelled');
      }
      if (this.activeJob) throw new Error('transcription-busy');
    }

    // The engine is taken before anything is awaited, so two jobs that waited never both start.
    const jobId = request.jobId || crypto.randomUUID();
    const startedAt = Date.now();
    const job: ActiveJob = {
      jobId,
      targetId: request.lectureId,
      child: null,
      cancelled: false,
      startedAt,
    };
    this.activeJob = job;

    let uploadSession: WavUploadSession | null = null;
    let tempWorkDir: string;
    try {
      if (request.uploadId) {
        uploadSession = await this.finalizeWavUpload(request.uploadId);
      }
      tempWorkDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'baglib-whisper-job-'));
    } catch (error) {
      if (this.activeJob === job) this.activeJob = null;
      throw error;
    }

    const notify = (stage: TranscriptionProgress['stage'], percentage: number, error?: string) => {
      const payload: TranscriptionProgress = {
        jobId,
        ...(request.lectureId ? { targetId: request.lectureId } : {}),
        stage,
        percentage,
        elapsedMs: Date.now() - startedAt,
        ...(error ? { error } : {}),
      };
      onProgress?.(payload);
      this.emitProgress(payload);
    };

    try {
      const settings = this.getSettings();
      const requestedModel = sanitizeWhisperModelName(request.model) ?? settings.model;
      const status = this.getStatus(requestedModel);
      if (!status.available || !status.modelPath) {
        throw new Error(status.reason ?? 'whisper-unavailable');
      }

      const audioPath = uploadSession ? uploadSession.wavPath : request.wavPath;
      if (!audioPath || typeof audioPath !== 'string' || !path.isAbsolute(audioPath) || !fs.existsSync(audioPath)) {
        throw new Error('invalid-audio-path');
      }

      const language: WhisperLanguage = isValidWhisperLanguage(request.language)
        ? request.language
        : settings.language;

      const outputPrefix = path.join(tempWorkDir, 'transcript');
      const args = buildWhisperArgs({
        modelPath: status.modelPath,
        audioPath,
        outputPrefix,
        language,
        offsetMs: request.offsetMs,
        durationMs: request.durationMs,
      });

      notify('transcribing', 0);

      const spawnFn = this.options.spawnFn ?? spawn;
      const { stdout, stderr, exitCode } = await new Promise<{
        stdout: string;
        stderr: string;
        exitCode: number | null;
      }>((resolve, reject) => {
        if (job.cancelled) {
          reject(new Error('transcription-cancelled'));
          return;
        }
        const child = spawnFn(status.binaryPath, args, {
          cwd: path.dirname(status.binaryPath),
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        job.child = child;
        let out = '';
        let err = '';
        let lastPct = 0;

        const handleChunk = (text: string, isStderr: boolean) => {
          if (isStderr) {
            err = (err + text).slice(-16000);
          } else {
            out = (out + text).slice(-64000);
          }
          const pct = parseWhisperProgress(text);
          if (pct !== null && pct >= lastPct && !job.cancelled) {
            lastPct = pct;
            notify('transcribing', pct);
          }
        };

        child.stdout?.on('data', data => handleChunk(String(data), false));
        child.stderr?.on('data', data => handleChunk(String(data), true));
        child.once('error', spawnErr => reject(spawnErr));
        child.once('close', code => resolve({ stdout: out, stderr: err, exitCode: code }));
      });

      if (job.cancelled) {
        notify('cancelled', 0);
        throw new Error('transcription-cancelled');
      }

      if (exitCode !== 0) {
        const msg = stderr.trim().split(/\r?\n/u).slice(-3).join(' ') || `whisper-cli exited with code ${String(exitCode)}`;
        throw new Error(`transcription-failed: ${msg}`);
      }

      const tempVttPath = `${outputPrefix}.vtt`;
      const tempSrtPath = `${outputPrefix}.srt`;
      const rawVtt = fs.existsSync(tempVttPath) ? await fsp.readFile(tempVttPath, 'utf8') : '';
      const rawSrt = fs.existsSync(tempSrtPath) ? await fsp.readFile(tempSrtPath, 'utf8') : '';

      let cues: SubtitleCue[] = [];
      if (rawVtt.trim()) {
        cues = parseSubtitles(rawVtt);
      }
      if (cues.length === 0 && rawSrt.trim()) {
        cues = parseSubtitles(rawSrt);
      }
      if (cues.length === 0 && stdout.trim()) {
        cues = parseWhisperStdoutCues(stdout);
      }

      const vtt = rawVtt.trim() && cues.length > 0 ? rawVtt : formatVttFromCues(cues);
      const srt = rawSrt.trim() && cues.length > 0 ? rawSrt : formatSrtFromCues(cues);
      const text = cues.map(c => c.text).join(' ').trim();

      let savedVttPath: string | undefined;
      let savedSrtPath: string | undefined;

      if (request.lectureId) {
        const baseDir =
          request.outputDir ??
          path.join(
            this.options.getUserDataPath ? this.options.getUserDataPath() : os.tmpdir(),
            WRITTEN_FOLDER
          );
        await fsp.mkdir(baseDir, { recursive: true });
        const safeId = request.lectureId.replace(/[^A-Za-z0-9_-]/gu, '_');
        savedVttPath = path.join(baseDir, `${safeId}.vtt`);
        savedSrtPath = path.join(baseDir, `${safeId}.srt`);
        await fsp.writeFile(savedVttPath, vtt, 'utf8');
        await fsp.writeFile(savedSrtPath, srt, 'utf8');

        const db = this.getDb();
        if (db) {
          // Sentences the person corrected stay corrected when the text is made anew.
          const kept = await new LectureSubtitles(db).load(request.lectureId, savedVttPath, savedVttPath);
          if (kept) cues = kept.cues;
        }
      }

      const elapsedMs = Math.max(1, Date.now() - startedAt);
      let audioDurationSeconds =
        typeof request.audioDurationSeconds === 'number' && request.audioDurationSeconds > 0
          ? request.audioDurationSeconds
          : uploadSession
            ? uploadSession.pcmBytesWritten / (uploadSession.sampleRate * 2)
            : 0;
      if (!audioDurationSeconds && cues.length > 0) {
        audioDurationSeconds = cues[cues.length - 1].end;
      }
      const speedRatio =
        audioDurationSeconds > 0
          ? Math.round((audioDurationSeconds / (elapsedMs / 1000)) * 100) / 100
          : 0;

      notify('completed', 100);

      return {
        jobId,
        ...(request.lectureId ? { lectureId: request.lectureId } : {}),
        language,
        model: status.selectedModel,
        cues,
        text,
        vtt,
        srt,
        ...(savedVttPath ? { vttPath: savedVttPath } : {}),
        ...(savedSrtPath ? { srtPath: savedSrtPath } : {}),
        elapsedMs,
        audioDurationSeconds,
        speedRatio,
      };
    } catch (error) {
      if (job.cancelled || (error instanceof Error && error.message === 'transcription-cancelled')) {
        notify('cancelled', 0);
        throw new Error('transcription-cancelled');
      }
      const message = error instanceof Error ? error.message : String(error);
      notify('failed', 0, message);
      throw error;
    } finally {
      if (this.activeJob === job) {
        this.activeJob = null;
      }
      await fsp.rm(tempWorkDir, { recursive: true, force: true }).catch(() => {});
      if (uploadSession) {
        await fsp.rm(uploadSession.tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }
}

// KEY-619: transcription counts as heavy work, so background chores (the Feed refresh) wait for it to finish.
trackHeavyMethods(TranscriptionService.prototype, 'transcription', ['transcribeChunk', 'transcribeFile']);
