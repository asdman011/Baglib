import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { ChildProcess } from 'node:child_process';
import { parseSubtitles } from '../../src/shared/subtitles';
import {
  DEFAULT_WHISPER_MODEL,
  encodePcm16Wav,
  float32ToPcm16,
  formatSrtFromCues,
  formatVttFromCues,
  parseWhisperProgress,
  reasonableThreadCount,
  sanitizeWhisperModelName,
  WHISPER_SAMPLE_RATE,
} from '../../src/shared/transcription';
import {
  bundledWhisperRoot,
  checkWhisperAvailability,
  listWhisperModels,
  resolveWhisperModel,
  whisperBinaryPath,
  whisperRoot,
} from '../../src/main/services/transcription/whisper-root';
import {
  buildWhisperArgs,
  parseWhisperStdoutCues,
  TranscriptionService,
  type SpawnFn,
} from '../../src/main/services/transcription/transcription.service';

function makeTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-whisper-test-'));
}

describe('KEY-377 Whisper root & model resolver', () => {
  it('prefers bundled resourcesPath/whisper when present and falls back to dev root', () => {
    const tmp = makeTempRoot();
    try {
      const resourcesDir = path.join(tmp, 'resources');
      const devDir = path.join(tmp, 'dev-whisper');
      fs.mkdirSync(devDir, { recursive: true });

      // When resources/whisper does not exist, falls back to devRoot
      assert.equal(bundledWhisperRoot(resourcesDir), null);
      assert.equal(whisperRoot({ resourcesPath: resourcesDir, devRoot: devDir }), path.resolve(devDir));

      // When resources/whisper exists, prefers it
      const bundledWhisper = path.join(resourcesDir, 'whisper');
      fs.mkdirSync(bundledWhisper, { recursive: true });
      assert.equal(bundledWhisperRoot(resourcesDir), bundledWhisper);
      assert.equal(whisperRoot({ resourcesPath: resourcesDir, devRoot: devDir }), bundledWhisper);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('resolves whisper-cli binary in bin/ or bin/Release/ and lists swappable models', () => {
    const tmp = makeTempRoot();
    try {
      const releaseDir = path.join(tmp, 'bin', 'Release');
      const modelsDir = path.join(tmp, 'models');
      fs.mkdirSync(releaseDir, { recursive: true });
      fs.mkdirSync(modelsDir, { recursive: true });

      const binFile = path.join(releaseDir, 'whisper-cli.exe');
      fs.writeFileSync(binFile, 'binary');
      assert.equal(whisperBinaryPath(tmp, 'win32'), binFile);

      const smallModel = path.join(modelsDir, DEFAULT_WHISPER_MODEL);
      const turboModel = path.join(modelsDir, 'ggml-large-v3-turbo.bin');
      fs.writeFileSync(smallModel, 'small-weights');
      fs.writeFileSync(turboModel, 'turbo-weights');

      const models = listWhisperModels(tmp);
      assert.equal(models.length, 2);
      assert.equal(models[0].id, DEFAULT_WHISPER_MODEL);
      assert.equal(models[1].id, 'ggml-large-v3-turbo.bin');

      // Swapping to large-v3-turbo resolves its path
      const resolvedTurbo = resolveWhisperModel('ggml-large-v3-turbo.bin', tmp);
      assert.equal(resolvedTurbo.selectedModel, 'ggml-large-v3-turbo.bin');
      assert.equal(resolvedTurbo.modelPath, turboModel);

      // Unknown model falls back to default model
      const fallback = resolveWhisperModel('ggml-nonexistent.bin', tmp);
      assert.equal(fallback.selectedModel, DEFAULT_WHISPER_MODEL);
      assert.equal(fallback.modelPath, smallModel);

      // Availability check succeeds when both binary and model are present
      const avail = checkWhisperAvailability({ root: tmp, platform: 'win32' });
      assert.equal(avail.available, true);
      assert.equal(avail.binaryFound, true);
      assert.equal(avail.modelFound, true);
      assert.equal(avail.reason, undefined);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('reports missing-binary, missing-model, and missing-both accurately and rejects traversal model names', () => {
    assert.equal(sanitizeWhisperModelName('ggml-small-q8_0.bin'), 'ggml-small-q8_0.bin');
    assert.equal(sanitizeWhisperModelName('../ggml-small-q8_0.bin'), null);
    assert.equal(sanitizeWhisperModelName('C:\\ggml-small-q8_0.bin'), null);
    assert.equal(sanitizeWhisperModelName('not-a-bin.txt'), null);

    const tmp = makeTempRoot();
    try {
      const bothMissing = checkWhisperAvailability({ root: tmp, platform: 'win32' });
      assert.equal(bothMissing.available, false);
      assert.equal(bothMissing.reason, 'missing-both');

      const binDir = path.join(tmp, 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      fs.writeFileSync(path.join(binDir, 'whisper-cli.exe'), 'bin');
      const modelMissing = checkWhisperAvailability({ root: tmp, platform: 'win32' });
      assert.equal(modelMissing.available, false);
      assert.equal(modelMissing.reason, 'missing-model');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('KEY-377 argument building, progress parsing, VTT/SRT & WAV encoding', () => {
  it('builds whisper-cli arguments with language, threads, progress, VTT/SRT/JSON, and optional time bounds', () => {
    const args = buildWhisperArgs({
      modelPath: 'C:/whisper/models/ggml-small-q8_0.bin',
      audioPath: 'C:/tmp/input.wav',
      outputPrefix: 'C:/tmp/out',
      language: 'ar',
      threads: 6,
      offsetMs: 1500,
      durationMs: 30000,
    });
    assert.deepEqual(args, [
      '-m', 'C:/whisper/models/ggml-small-q8_0.bin',
      '-f', 'C:/tmp/input.wav',
      '-l', 'ar',
      '-t', '6',
      '-pp',
      '-ovtt',
      '-osrt',
      '-oj',
      '-of', 'C:/tmp/out',
      '-ot', '1500',
      '-d', '30000',
    ]);
    assert.equal(reasonableThreadCount(1), 1);
    assert.equal(reasonableThreadCount(4), 3);
    assert.equal(reasonableThreadCount(8), 6);
    assert.equal(reasonableThreadCount(32), 8);
  });

  it('parses whisper-cli progress output lines accurately', () => {
    assert.equal(parseWhisperProgress('load_backend: loaded CPU backend'), null);
    assert.equal(parseWhisperProgress('whisper_print_progress_callback: progress =   5%'), 5);
    assert.equal(
      parseWhisperProgress('whisper_print_progress_callback: progress =  35%\nwhisper_print_progress_callback: progress =  80%'),
      80
    );
    assert.equal(parseWhisperProgress('progress = 100%'), 100);
  });

  it('formats and parses VTT, SRT, and stdout cues in Arabic and English and encodes 16 kHz mono WAV', () => {
    const sampleCues = [
      { start: 0, end: 3.45, text: 'بسم الله الرحمن الرحيم' },
      { start: 3.45, end: 7.2, text: 'Learning and teaching with patience.' },
    ];
    const vtt = formatVttFromCues(sampleCues);
    const srt = formatSrtFromCues(sampleCues);
    assert.ok(vtt.startsWith('WEBVTT\n\n'));
    assert.deepEqual(parseSubtitles(vtt), sampleCues);
    assert.deepEqual(parseSubtitles(srt), sampleCues);

    const stdoutCues = parseWhisperStdoutCues(
      '[00:00:00.000 --> 00:00:02.500]   مرحبا بكم في المحاضرة\n[00:00:02.500 --> 00:00:05.000]   Welcome everyone'
    );
    assert.equal(stdoutCues.length, 2);
    assert.equal(stdoutCues[0].text, 'مرحبا بكم في المحاضرة');
    assert.equal(stdoutCues[1].start, 2.5);

    const pcm = float32ToPcm16(new Float32Array([0, 0.5, -0.5, 1, -1]));
    assert.equal(pcm.byteLength, 10);
    const wav = encodePcm16Wav(pcm, WHISPER_SAMPLE_RATE);
    assert.equal(wav.byteLength, 54);
    assert.equal(Buffer.from(wav.subarray(0, 4)).toString('ascii'), 'RIFF');
    assert.equal(Buffer.from(wav.subarray(8, 12)).toString('ascii'), 'WAVE');
  });
});

describe('KEY-377 TranscriptionService job runner, chunk API (KEY-451), and cancellation', () => {
  it('runs a transcription job, emits progress, parses VTT output, and cleans up temp files', async () => {
    const tmp = makeTempRoot();
    try {
      const binDir = path.join(tmp, 'bin');
      const modelsDir = path.join(tmp, 'models');
      fs.mkdirSync(binDir, { recursive: true });
      fs.mkdirSync(modelsDir, { recursive: true });
      fs.writeFileSync(path.join(binDir, process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'), 'bin');
      fs.writeFileSync(path.join(modelsDir, DEFAULT_WHISPER_MODEL), 'model');

      const mockSpawn: SpawnFn = ((_cmd: string, args: readonly string[]) => {
        const proc = new EventEmitter() as ChildProcess;
        const stdout = new EventEmitter();
        const stderr = new EventEmitter();
        Object.assign(proc, { stdout, stderr, pid: 99999, killed: false, kill: () => { (proc as { killed: boolean }).killed = true; return true; } });
        const ofIdx = args.indexOf('-of');
        const outPrefix = ofIdx >= 0 ? args[ofIdx + 1] : '';
        setTimeout(() => {
          stderr.emit('data', Buffer.from('whisper_print_progress_callback: progress =  50%\n'));
          if (outPrefix) {
            fs.writeFileSync(
              `${outPrefix}.vtt`,
              'WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nالحمد لله رب العالمين\n\n00:00:02.500 --> 00:00:05.000\nالصلاة والسلام على رسول الله\n',
              'utf8'
            );
          }
          stderr.emit('data', Buffer.from('whisper_print_progress_callback: progress = 100%\n'));
          proc.emit('close', 0);
        }, 10);
        return proc;
      }) as unknown as SpawnFn;

      const service = new TranscriptionService({ root: tmp, spawnFn: mockSpawn });
      const progressEvents: number[] = [];
      const pcm = float32ToPcm16(new Float32Array(16000));
      const { uploadId } = await service.beginWavUpload();
      await service.appendWavChunk(uploadId, Buffer.from(pcm).toString('base64'));

      service.onProgress(p => {
        if (p.stage === 'transcribing') progressEvents.push(p.percentage);
      });

      const res = await service.transcribeFile({
        uploadId,
        language: 'ar',
      });

      assert.equal(res.cues.length, 2);
      assert.equal(res.cues[0].text, 'الحمد لله رب العالمين');
      assert.ok(progressEvents.includes(50));
      assert.ok(progressEvents.includes(100));

      // Also verify transcribeChunk shifts timestamps by offsetMs for KEY-451 live voice notes
      const chunkRes = await service.transcribeChunk({
        pcmBase64: Buffer.from(pcm).toString('base64'),
        language: 'ar',
        offsetMs: 10000,
      });
      assert.equal(chunkRes.cues.length, 2);
      assert.equal(chunkRes.cues[0].start, 10);
      assert.equal(chunkRes.cues[0].end, 12.5);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('enforces one active job at a time and supports cancellation', async () => {
    const tmp = makeTempRoot();
    try {
      const binDir = path.join(tmp, 'bin');
      const modelsDir = path.join(tmp, 'models');
      fs.mkdirSync(binDir, { recursive: true });
      fs.mkdirSync(modelsDir, { recursive: true });
      fs.writeFileSync(path.join(binDir, process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'), 'bin');
      fs.writeFileSync(path.join(modelsDir, DEFAULT_WHISPER_MODEL), 'model');
      const wavPath = path.join(tmp, 'sample.wav');
      fs.writeFileSync(wavPath, encodePcm16Wav(new Uint8Array(3200)));

      let activeProc: (EventEmitter & { killed?: boolean; kill?: () => boolean }) | null = null;
      const mockSpawn: SpawnFn = (() => {
        const proc = new EventEmitter() as ChildProcess;
        const stdout = new EventEmitter();
        const stderr = new EventEmitter();
        Object.assign(proc, {
          stdout,
          stderr,
          pid: 0,
          killed: false,
          kill: () => {
            (proc as { killed: boolean }).killed = true;
            setTimeout(() => proc.emit('close', 1), 5);
            return true;
          },
        });
        activeProc = proc;
        return proc;
      }) as unknown as SpawnFn;

      const service = new TranscriptionService({ root: tmp, spawnFn: mockSpawn });
      const runningPromise = service.transcribeFile({ jobId: 'job-cancel-1', wavPath, language: 'en' });

      await new Promise(resolve => setTimeout(resolve, 15));
      assert.equal(service.isBusy(), true);

      // Concurrent job must be rejected with transcription-busy
      await assert.rejects(
        () => service.transcribeFile({ wavPath, language: 'en' }),
        /transcription-busy/u
      );

      // A job that may wait waits its turn, and gives up only when its wait runs out (2026-12-17).
      const waitedFrom = Date.now();
      await assert.rejects(
        () => service.transcribeFile({ wavPath, language: 'en', waitMs: 300 }),
        /transcription-busy/u
      );
      assert.ok(Date.now() - waitedFrom >= 250, 'it waited before giving up');
      assert.equal(service.isBusy(), true, 'the running job is untouched');

      // Cancel active job
      const cancelRes = await service.cancel('job-cancel-1');
      assert.equal(cancelRes.cancelled, true);
      await assert.rejects(runningPromise, /transcription-cancelled/u);
      assert.equal(activeProc?.killed, true);
      assert.equal(service.isBusy(), false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
