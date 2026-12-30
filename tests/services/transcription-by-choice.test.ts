import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_WHISPER_MODEL, encodePcm16Wav, whisperSettings, type WhisperSettings } from '../../src/shared/transcription';
import { TranscriptionService } from '../../src/main/services/transcription/transcription.service';
import { answerTranscription, askTranscription, transcribingTime, dismissTranscribing, LECTURE_TRANSCRIBED_EVENT, lectureTranscribing, offerTranscription, stopTranscribing } from '../../src/renderer/libs/lecture-transcribing';

// KEY-839: nothing is written down unless the reader asks for it.

test('recordings are not transcribed and lectures are asked about, until the reader says otherwise', () => {
  assert.deepEqual(whisperSettings(null), { model: DEFAULT_WHISPER_MODEL, language: 'auto', recordings: false, lectures: 'ask' });
  // Kept by an earlier BagLib: its language and model stay, and nothing starts by itself.
  assert.deepEqual(whisperSettings({ model: 'ggml-base.bin', language: 'ar' }), { model: 'ggml-base.bin', language: 'ar', recordings: false, lectures: 'ask' });
  const chosen = whisperSettings({ recordings: true, lectures: 'never' });
  assert.deepEqual(whisperSettings({ language: 'en' }, chosen), { ...chosen, language: 'en' }, 'a change of the language keeps the other choices');
  assert.deepEqual(whisperSettings({ recordings: 'yes', lectures: 'maybe', language: 'xx', model: '../x' }, chosen), chosen, 'what is not a choice changes nothing');
});

test('a transcription that waits for the engine can be cancelled and never starts', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'baglib-choice-'));
  try {
    await fsp.mkdir(path.join(root, 'models'), { recursive: true });
    for (const file of ['whisper-cli.exe', 'whisper-cli', path.join('models', DEFAULT_WHISPER_MODEL)]) await fsp.writeFile(path.join(root, file), 'x');
    const wavPath = path.join(root, 'a.wav'); await fsp.writeFile(wavPath, encodePcm16Wav(new Uint8Array(3200)));
    const started: EventEmitter[] = [];
    const service = new TranscriptionService({ root, spawnFn: (() => { const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), pid: undefined, kill: () => true }); started.push(child); return child; }) as never });
    if (!service.getStatus().available) return; // Another layout of the engine's folder on this system.
    const first = service.transcribeFile({ jobId: 'first', wavPath }).catch(() => null);
    while (!started.length) await new Promise(resolve => setTimeout(resolve, 5));
    const second = service.transcribeFile({ jobId: 'second', wavPath, waitMs: 20_000 });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await service.cancel('second'), { cancelled: true });
    await assert.rejects(second, /transcription-cancelled/);
    started[0].emit('close', 0); await first;
    assert.equal(started.length, 1, 'the one that was cancelled never reached the engine');
  } finally { await fsp.rm(root, { recursive: true, force: true }); }
});

let settings: WhisperSettings, available: boolean, texts: Set<string>, told: string[], before: unknown;
const lecture = (id: string, more = {}) => ({ id, title: `Lecture ${id}`, path: `D:/talks/${id}.mp3`, ...more });
const ended = async () => { for (let i = 0; i < 400 && lectureTranscribing.state().queue.some(item => item.state === 'waiting' || item.state === 'working'); i++) await new Promise(resolve => setTimeout(resolve, 5)); };

beforeEach(() => {
  before = (globalThis as { window?: unknown }).window;
  settings = whisperSettings(null); available = true; texts = new Set(); told = [];
  const page = Object.assign(new EventTarget(), { electronAPI: {
    lectures: { subtitles: async (id: string) => texts.has(id) ? { path: '', cues: [{ start: 0, end: 1, text: 'x' }] } : null },
    transcription: { status: async () => ({ available }), getSettings: async () => settings, saveSettings: async (input: Partial<WhisperSettings>) => (settings = whisperSettings(input, settings)) },
  } });
  (globalThis as { window?: unknown }).window = page;
  page.addEventListener(LECTURE_TRANSCRIBED_EVENT, event => told.push((event as CustomEvent<string>).detail));
});
afterEach(() => { stopTranscribing(); dismissTranscribing(); (globalThis as { window?: unknown }).window = before; });

test('lectures that were added are asked about, and "no" leaves them as they are', async () => {
  texts.add('b');
  await offerTranscription([lecture('a'), lecture('b'), lecture('c', { online: {} }), lecture('d', { missing: true }), lecture('e')] as never);
  assert.deepEqual(lectureTranscribing.state().asked.map(item => item.id), ['a', 'e'], 'one that brings its text, one from YouTube and one that is gone are not asked about');
  assert.deepEqual(lectureTranscribing.state().queue, [], 'nothing starts before the answer');
  answerTranscription([], 'auto', false);
  assert.deepEqual(lectureTranscribing.state(), { asked: [], wanted: false, queue: [] });
  assert.equal(settings.lectures, 'ask', 'the next ones are asked about again');
});

test('only the chosen ones are transcribed, and one that fails does not hold up the next', async () => {
  await offerTranscription([lecture('a'), lecture('b'), lecture('c')] as never);
  texts.add('c'); // Its text came meanwhile: it is not written a second time.
  answerTranscription(['a', 'c'], 'ar', false);
  assert.deepEqual(lectureTranscribing.state().queue.map(item => item.id), ['a', 'c']);
  await ended();
  assert.deepEqual(lectureTranscribing.state().queue.map(item => item.state), ['failed', 'done'], 'there is no sound to read in a test');
  assert.deepEqual(told, ['c']);
  assert.equal(settings.language, 'ar'); assert.equal(settings.lectures, 'ask');
});

test('the answer can hold from now on, in both directions', async () => {
  await offerTranscription([lecture('a')] as never); answerTranscription([], 'auto', true);
  assert.equal(settings.lectures, 'never');
  await offerTranscription([lecture('b')] as never);
  assert.deepEqual(lectureTranscribing.state(), { asked: [], wanted: false, queue: [] }, 'not asked any more');
  settings = whisperSettings({ lectures: 'ask' });
  await offerTranscription([lecture('c')] as never); answerTranscription(['c'], 'en', true);
  assert.equal(settings.lectures, 'always');
  await ended(); dismissTranscribing();
  await offerTranscription([lecture('d')] as never);
  assert.deepEqual([lectureTranscribing.state().asked.length, lectureTranscribing.state().queue.map(item => item.id)], [0, ['d']]);
  await ended();
});

test('nothing is asked when transcription is not installed', async () => {
  available = false;
  await offerTranscription([lecture('a')] as never);
  assert.deepEqual(lectureTranscribing.state().asked, []);
});

test('LEC-02: one lecture is asked about from its own page, also when it has a text already', async () => {
  settings = whisperSettings({ lectures: 'never' }); texts.add('a');
  askTranscription(lecture('a', { duration: 600 }) as never);
  assert.equal(lectureTranscribing.state().wanted, true);
  assert.deepEqual(lectureTranscribing.state().asked.map(item => [item.id, item.again]), [['a', true]]);
  answerTranscription(['a'], 'ar', false);
  assert.equal(lectureTranscribing.state().wanted, false);
  await ended();
  assert.equal(lectureTranscribing.state().queue[0].state, 'failed', 'it was really written again: there is no sound to read in a test');
  assert.equal(settings.lectures, 'never', 'what holds for new lectures stays as it was');
});

test('LEC-02: the time is only told once this computer has done one', () => {
  assert.equal(transcribingTime(600), null);
  const kept = new Map([['baglib.transcribe-speed.v1', '4']]);
  Object.assign((globalThis as { window?: object }).window!, { localStorage: { getItem: (key: string) => kept.get(key) ?? null } });
  assert.equal(transcribingTime(600), 150);
  assert.equal(transcribingTime(undefined), null);
});
