import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  buildTranscriptCleanupPrompts,
  chunkCuesForCleanup,
  computeWordDiff,
  parseAndValidateCleanupResponse,
} from '../../src/shared/voice-transcript-cleanup';
import { VoiceTranscriptCleanupService } from '../../src/main/services/ai/voice-transcript-cleanup.service';
import { VoiceNotesService } from '../../src/main/services/transcription/voice-notes';
import type { AISettings } from '../../src/shared/types/ai';
import type { VoiceNoteRecord, VoiceTranscriptCue } from '../../src/shared/voice-notes';

const SAMPLE_CUES: VoiceTranscriptCue[] = [
  { id: 'c0', start: 0.0, end: 2.5, text: 'بسم الله الرحمن الرحيم' },
  { id: 'c1', start: 2.5, end: 5.0, text: 'قال الله تعالى قل هو الله أحد' },
  { id: 'c2', start: 5.0, end: 8.2, text: 'يعني الدرس النهارده عن التوحيد' },
];

function makeSettings(overrides: Partial<AISettings> = {}): AISettings {
  return {
    enabled: true,
    provider: 'ollama',
    ollamaEndpoint: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2',
    antiSpoilerCeiling: true,
    translationProvider: 'llm',
    targetLanguage: 'ar',
    ...overrides,
  };
}

test('KEY-452 prompt building per level & ayah/quote passthrough rules', () => {
  for (const level of ['punctuation', 'sentences', 'essay'] as const) {
    const { systemPrompt, userPrompt } = buildTranscriptCleanupPrompts({
      level,
      language: 'ar',
      cues: SAMPLE_CUES,
    });
    assert.match(systemPrompt, /NEVER add content/i);
    assert.match(systemPrompt, /Quran ayahs, hadith text, and direct quotes EXACTLY as spoken/i);
    assert.match(systemPrompt, /Keep the transcript in Arabic/i);
    assert.match(systemPrompt, /JSON/i);
    assert.ok(userPrompt.includes('"c0"'));
    assert.ok(userPrompt.includes('<TRANSCRIPT_CUES>'));
    if (level === 'punctuation') {
      assert.match(systemPrompt, /PUNCTUATION ONLY/);
    } else if (level === 'sentences') {
      assert.match(systemPrompt, /SENTENCES AND PARAGRAPHS/);
    } else {
      assert.match(systemPrompt, /ESSAY/);
    }
  }
});

test('KEY-452 strict JSON response validation (good, fenced, bad, and malicious)', () => {
  // Good punctuation
  const goodPunct = parseAndValidateCleanupResponse(
    JSON.stringify({
      segments: [
        { cueIds: ['c0'], text: 'بسم الله الرحمن الرحيم.' },
        { cueIds: ['c1', 'c2'], text: 'قال الله تعالى: قل هو الله أحد، يعني الدرس النهارده عن التوحيد.' },
      ],
    }),
    'punctuation',
    SAMPLE_CUES
  );
  assert.equal(goodPunct.ok, true);
  if (goodPunct.ok) {
    assert.equal(goodPunct.data.cues.length, 2);
    assert.equal(goodPunct.data.cues[0].start, 0);
    assert.equal(goodPunct.data.cues[0].end, 2.5);
    assert.equal(goodPunct.data.cues[1].start, 2.5);
    assert.equal(goodPunct.data.cues[1].end, 8.2);
  }

  // Fenced JSON for essay links each paragraph to its first cue
  const goodEssay = parseAndValidateCleanupResponse(
    '```json\n' +
      JSON.stringify({
        paragraphs: [
          { cueIds: ['c1', 'c0'], text: 'قال الله تعالى: قل هو الله أحد.' },
        ],
      }) +
      '\n```',
    'essay',
    SAMPLE_CUES
  );
  assert.equal(goodEssay.ok, true);
  if (goodEssay.ok) {
    assert.equal(goodEssay.data.cues[0].start, 2.5); // first cue in cueIds is c1 (start 2.5)
    assert.equal(goodEssay.data.cues[0].end, 5.0);
  }

  // Bad JSON
  const badSyntax = parseAndValidateCleanupResponse('not json at all', 'punctuation', SAMPLE_CUES);
  assert.equal(badSyntax.ok, false);

  // Unknown cueId rejected
  const unknownCue = parseAndValidateCleanupResponse(
    JSON.stringify({ segments: [{ cueIds: ['c999'], text: 'hello' }] }),
    'sentences',
    SAMPLE_CUES
  );
  assert.equal(unknownCue.ok, false);
  if (!unknownCue.ok) assert.equal(unknownCue.reason, 'unknown-cue-id');

  // Empty text rejected
  const emptyText = parseAndValidateCleanupResponse(
    JSON.stringify({ segments: [{ cueIds: ['c0'], text: '   ' }] }),
    'punctuation',
    SAMPLE_CUES
  );
  assert.equal(emptyText.ok, false);

  // Malicious prototype-pollution keys rejected
  const protoPayload = '{"__proto__": {"polluted": true}, "segments": [{"cueIds": ["c0"], "text": "ok"}]}';
  const protoRes = parseAndValidateCleanupResponse(protoPayload, 'punctuation', SAMPLE_CUES);
  assert.equal(protoRes.ok, false);
  if (!protoRes.ok) assert.equal(protoRes.reason, 'unsafe-keys');
});

test('KEY-452 chunking, progress, cancel, and no partial apply on failure', async () => {
  const manyCues: VoiceTranscriptCue[] = Array.from({ length: 50 }, (_, idx) => ({
    id: `q-${idx}`,
    start: idx * 2,
    end: idx * 2 + 1.8,
    text: 'This is a sample English sentence number ' + idx + ' with enough characters to test chunking.',
  }));
  const chunks = chunkCuesForCleanup(manyCues);
  assert.ok(chunks.length >= 2);

  const voiceId = '11111111-1111-4111-8111-111111111111';
  const record: VoiceNoteRecord = {
    id: voiceId,
    audioFile: `${voiceId}.webm`,
    mimeType: 'audio/webm',
    durationSeconds: 20,
    language: 'en',
    model: 'ggml-small-q8_0.bin',
    cues: manyCues,
    text: manyCues.map(c => c.text).join(' '),
    rawCues: manyCues,
    rawText: manyCues.map(c => c.text).join(' '),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Multi-chunk failure on chunk 2 -> returns bad-ai-output with no partial apply
  let callCount = 0;
  const failingService = new VoiceTranscriptCleanupService({
    getSettings: () => makeSettings(),
    saveSettings: p => makeSettings(p),
    getVoiceNote: async () => record,
    complete: async req => {
      callCount++;
      if (callCount === 2) return 'corrupted output';
      const ids = Array.from(req.userPrompt.matchAll(/"id":"(q-\d+)"/g)).map(m => m[1]);
      return JSON.stringify({
        segments: ids.map(id => ({ cueIds: [id], text: `Cleaned ${id}.` })),
      });
    },
  });

  const progressEvents: number[] = [];
  const failRes = await failingService.runCleanup(
    { voiceId, level: 'punctuation', cues: manyCues },
    p => progressEvents.push(p.percent)
  );
  assert.equal(failRes.ok, false);
  if (!failRes.ok) assert.equal(failRes.error, 'bad-ai-output');
  assert.ok(progressEvents.length === 1); // only chunk 1 completed before chunk 2 failed

  // Cancellation mid-flight -> returns cancelled
  const cancelService = new VoiceTranscriptCleanupService({
    getSettings: () => makeSettings(),
    saveSettings: p => makeSettings(p),
    getVoiceNote: async () => record,
    complete: async req => {
      cancelService.cancel('job-cancel-1');
      const ids = Array.from(req.userPrompt.matchAll(/"id":"(q-\d+)"/g)).map(m => m[1]);
      return JSON.stringify({
        segments: ids.map(id => ({ cueIds: [id], text: `Cleaned ${id}.` })),
      });
    },
  });
  const cancelRes = await cancelService.runCleanup({
    voiceId,
    level: 'punctuation',
    cues: manyCues,
    jobId: 'job-cancel-1',
  });
  assert.equal(cancelRes.ok, false);
  if (!cancelRes.ok) assert.equal(cancelRes.error, 'cancelled');
});

test('KEY-452 VoiceNotesService applyCleaned & restoreOriginal preserve rawCues and update FTS5', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baglib-k452-'));
  const db = new Database(':memory:');
  db.exec(`
    CREATE VIRTUAL TABLE book_content_fts USING fts5(
      book_id UNINDEXED,
      page_number UNINDEXED,
      location_cfi_or_page UNINDEXED,
      chapter_title,
      content,
      normalized_content
    );
  `);
  const service = new VoiceNotesService(tmpDir, () => db);
  const voiceId = '22222222-2222-4222-8222-222222222222';

  try {
    await service.saveAudio({
      voiceId,
      audioBase64: Buffer.from('RIFFtest').toString('base64'),
      mimeType: 'audio/wav',
      durationSeconds: 8,
    });
    const saved = await service.save({
      id: voiceId,
      audioFile: `${voiceId}.wav`,
      mimeType: 'audio/wav',
      durationSeconds: 8,
      language: 'ar',
      model: 'ggml-small-q8_0.bin',
      cues: SAMPLE_CUES,
    });
    assert.equal(saved.cleanedState, undefined);

    const cleaned = await service.applyCleaned(voiceId, {
      cues: [
        { id: 'clean-0-c0', start: 0, end: 2.5, text: 'بسم الله الرحمن الرحيم.' },
        { id: 'clean-1-c1', start: 2.5, end: 8.2, text: 'قال الله تعالى: قل هو الله أحد.' },
      ],
      level: 'sentences',
      provider: 'gemini',
      model: 'gemini-flash-lite-latest',
    });
    assert.ok(cleaned);
    assert.equal(cleaned.cleanedState?.isCleaned, true);
    assert.equal(cleaned.cleanedState?.level, 'sentences');
    assert.equal(cleaned.rawCues.length, 3);
    assert.equal(cleaned.cues.length, 2);

    const ftsAfterClean = db.prepare('SELECT content FROM book_content_fts WHERE book_id = ?').all(`voice:${voiceId}`) as { content: string }[];
    assert.ok(ftsAfterClean.some(r => r.content.includes('الرحيم.')));

    const restored = await service.restoreOriginal(voiceId);
    assert.ok(restored);
    assert.equal(restored.cleanedState?.isCleaned, false);
    assert.equal(restored.cues.length, 3);
    assert.equal(restored.cues[0].text, 'بسم الله الرحمن الرحيم');
  } finally {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('KEY-452 computeWordDiff highlights additions and removals', () => {
  const diff = computeWordDiff('hello world today', 'hello, brave world today!');
  assert.ok(diff.some(d => d.type === 'remove' && d.text === 'hello'));
  assert.ok(diff.some(d => d.type === 'add' && d.text === 'hello,'));
  assert.ok(diff.some(d => d.type === 'add' && d.text === 'brave'));
  assert.ok(diff.some(d => d.type === 'same' && d.text === 'world'));
});
