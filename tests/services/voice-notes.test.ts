import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  applyCleanedTranscriptHook,
  extractVoiceIdsFromMarkdown,
  isAllowedMediaPermission,
  isAllowedSessionPermission,
  isBaglibPageUrl,
  restoreOriginalTranscript,
} from '../../src/shared/voice-notes';
import {
  deduplicateOverlapText,
  finalizeTranscriptCues,
  mergeLiveCues,
  planNextChunkWindow,
} from '../../src/shared/voice-live-transcription';
import { VoiceNotesService } from '../../src/main/services/transcription/voice-notes';
import { ContentFtsRepository } from '../../src/main/database/repositories/content-fts.repository';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'baglib-voice-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeFtsDb(): Database.Database {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE work (id TEXT PRIMARY KEY, title TEXT, work_type_id TEXT);
    CREATE TABLE author (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE work_author (work_id TEXT, author_id TEXT);
    CREATE TABLE knowledge (id TEXT PRIMARY KEY, deleted_at TEXT);
    CREATE TABLE study_note_detail (knowledge_id TEXT PRIMARY KEY, content TEXT);
    CREATE TABLE manuscript (id TEXT PRIMARY KEY, deleted_at TEXT);
    CREATE TABLE manuscript_document (id TEXT PRIMARY KEY, manuscript_id TEXT, deleted_at TEXT, snapshot TEXT);
    CREATE VIRTUAL TABLE book_content_fts USING fts5(
      book_id UNINDEXED,
      page_number UNINDEXED,
      location_cfi_or_page UNINDEXED,
      chapter_title,
      content,
      normalized_content
    );
  `);
  return db;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('KEY-451 live chunk scheduling & overlap de-duplication', () => {
  it('plans rolling chunk windows with 1s overlap', () => {
    const sr = 16000;
    assert.equal(planNextChunkWindow(0, 0, sr, 6000, 1000), null);
    assert.equal(planNextChunkWindow(5 * sr, 0, sr, 6000, 1000), null);

    const first = planNextChunkWindow(6 * sr, 0, sr, 6000, 1000);
    assert.deepEqual(first, { startSample: 0, endSample: 6 * sr, offsetMs: 0 });

    // Not enough new audio yet (only 4s since 6s)
    assert.equal(planNextChunkWindow(10 * sr, 6 * sr, sr, 6000, 1000), null);

    // 5s of new audio -> window starts at 5s (1s overlap) with offsetMs=5000
    const second = planNextChunkWindow(11 * sr, 6 * sr, sr, 6000, 1000);
    assert.deepEqual(second, { startSample: 5 * sr, endSample: 11 * sr, offsetMs: 5000 });
  });

  it('de-duplicates overlapping Arabic and English boundary words', () => {
    assert.equal(
      deduplicateOverlapText('بسم الله الرحمن الرحيم', 'الرحيم الحمد لله رب العالمين'),
      'الحمد لله رب العالمين'
    );
    assert.equal(
      deduplicateOverlapText('بِسْمِ اللَّهِ الرَّحْمَنِ', 'الرحمن الرحيم'),
      'الرحيم'
    );
    assert.equal(
      deduplicateOverlapText('Welcome to the study', 'the study of jurisprudence'),
      'of jurisprudence'
    );
    assert.equal(
      deduplicateOverlapText('Completely different', 'Next sentence here'),
      'Next sentence here'
    );
  });

  it('merges live provisional cues and replaces them on final pass', () => {
    const step1 = mergeLiveCues([], [
      { start: 0.2, end: 5.8, text: 'حديث شريف في طلب العلم' },
    ]);
    assert.equal(step1.length, 1);
    assert.equal(step1[0].provisional, true);

    const step2 = mergeLiveCues(step1, [
      { start: 0.5, end: 4.5, text: 'redundant earlier cue' },
      { start: 5.0, end: 10.2, text: 'طلب العلم فريضة على كل مسلم' },
    ]);
    assert.equal(step2.length, 2);
    assert.equal(step2[1].text, 'فريضة على كل مسلم');
    assert.equal(step2[1].start, 5);
    assert.equal(step2[1].provisional, true);

    const finalized = finalizeTranscriptCues([
      { start: 0.1, end: 5.5, text: 'طلب العلم فريضة' },
      { start: 5.5, end: 9.8, text: 'على كل مسلم' },
    ]);
    assert.equal(finalized.length, 2);
    assert.equal(finalized[0].provisional, false);
    assert.equal(finalized[1].provisional, false);
    assert.equal(finalized[0].text, 'طلب العلم فريضة');
  });
});

describe('KEY-451 media permission policy & KEY-452 hooks', () => {
  it('allows media audio only for BagLib pages (dev origins only in dev) and preserves other permissions', () => {
    assert.equal(isBaglibPageUrl('app://-/'), true);
    assert.equal(isBaglibPageUrl('file:///D:/BagLib/index.html'), true);
    assert.equal(isBaglibPageUrl('http://localhost:3000/notes'), false);
    assert.equal(isBaglibPageUrl('http://localhost:3000/notes', { allowDevOrigins: true }), true);
    assert.equal(isBaglibPageUrl('http://127.0.0.1:3000/notes', { allowDevOrigins: false }), false);
    assert.equal(isBaglibPageUrl('http://127.0.0.1:3000/notes', { allowDevOrigins: true }), true);
    assert.equal(isBaglibPageUrl('https://evil.example.com/', { allowDevOrigins: true }), false);

    // Media / microphone rules
    assert.equal(isAllowedMediaPermission('app://-/', 'media', ['audio']), true);
    assert.equal(isAllowedMediaPermission('app://-/', 'microphone'), true);
    assert.equal(isAllowedMediaPermission('http://localhost:3000/', 'media', ['audio'], { allowDevOrigins: false }), false);
    assert.equal(isAllowedMediaPermission('http://localhost:3000/', 'media', ['audio'], { allowDevOrigins: true }), true);
    assert.equal(isAllowedMediaPermission('app://-/', 'media', ['audio', 'video']), false);
    assert.equal(isAllowedMediaPermission('app://-/', 'media', 'video'), false);
    assert.equal(isAllowedMediaPermission('https://youtube.com/embed/abc', 'media', ['audio']), false);
    assert.equal(isAllowedMediaPermission('https://youtube.com/embed/abc', 'microphone'), false);
    assert.equal(isAllowedMediaPermission('app://-/', 'geolocation'), false);

    // Session permission policy: decides only media/microphone; preserves Electron default for others
    assert.equal(isAllowedSessionPermission('app://-/', 'media', ['audio']), true);
    assert.equal(isAllowedSessionPermission('app://-/', 'media', ['video']), false);
    assert.equal(isAllowedSessionPermission('https://youtube.com/embed/abc', 'media', ['audio']), false);
    assert.equal(isAllowedSessionPermission('http://localhost:3000/', 'media', ['audio'], { allowDevOrigins: false }), false);
    assert.equal(isAllowedSessionPermission('http://localhost:3000/', 'media', ['audio'], { allowDevOrigins: true }), true);

    assert.equal(isAllowedSessionPermission('app://-/', 'clipboard-sanitized-write'), true);
    assert.equal(isAllowedSessionPermission('app://-/', 'clipboard-read'), true);
    assert.equal(isAllowedSessionPermission('app://-/', 'fullscreen'), true);
    assert.equal(isAllowedSessionPermission('app://-/', 'notifications'), true);
    assert.equal(isAllowedSessionPermission('https://www.youtube.com/embed/abc', 'fullscreen'), true);
    assert.equal(isAllowedSessionPermission('https://player.vimeo.com/video/123', 'fullscreen'), true);
  });

  it('preserves rawCues/rawText across KEY-452 cleanup hook and restore', () => {
    const original = {
      id: '11111111-1111-4111-8111-111111111111',
      audioFile: '11111111-1111-4111-8111-111111111111.webm',
      mimeType: 'audio/webm',
      durationSeconds: 12,
      language: 'ar' as const,
      model: 'ggml-small-q8_0.bin',
      cues: [{ id: 'c0', start: 0, end: 4, text: 'نص خام بدون ترقيم' }],
      text: 'نص خام بدون ترقيم',
      rawCues: [{ id: 'c0', start: 0, end: 4, text: 'نص خام بدون ترقيم' }],
      rawText: 'نص خام بدون ترقيم',
      createdAt: '2026-11-22T10:00:00Z',
      updatedAt: '2026-11-22T10:00:00Z',
    };

    const cleaned = applyCleanedTranscriptHook(original, {
      cues: [{ id: 'c0', start: 0, end: 4, text: 'نص مُحسَّن بعلامات الترقيم.' }],
    });
    assert.equal(cleaned.cleanedState?.isCleaned, true);
    assert.equal(cleaned.text, 'نص مُحسَّن بعلامات الترقيم.');
    assert.equal(cleaned.rawText, 'نص خام بدون ترقيم');

    const restored = restoreOriginalTranscript(cleaned);
    assert.equal(restored.cleanedState?.isCleaned, false);
    assert.equal(restored.text, 'نص خام بدون ترقيم');
    assert.equal(restored.cues[0].text, 'نص خام بدون ترقيم');
  });
});

describe('KEY-451 VoiceNotesService storage, FTS5 indexing & orphan cleanup', () => {
  it('saves audio & transcript, indexes FTS5, preserves rawCues on edit, and cleans up on delete', async () => {
    const dir = await makeTempDir();
    const db = makeFtsDb();
    const service = new VoiceNotesService(dir, () => db);
    const voiceId = '22222222-2222-4222-8222-222222222222';
    const noteId = 'note-abc';

    const audioRes = await service.saveAudio({
      voiceId,
      audioBase64: Buffer.from('WEBM-DUMMY-AUDIO').toString('base64'),
      mimeType: 'audio/webm;codecs=opus',
      durationSeconds: 8.5,
      ownerRef: `note:${noteId}`,
    });
    assert.ok(fs.existsSync(audioRes.audioPath));

    const saved = await service.save({
      id: voiceId,
      audioFile: audioRes.audioFile,
      mimeType: 'audio/webm;codecs=opus',
      durationSeconds: 8.5,
      language: 'ar',
      model: 'ggml-small-q8_0.bin',
      cues: [{ id: 'c0', start: 0.5, end: 4.2, text: 'أصول الفقه ومقاصد الشريعة' }],
      ownerRef: `note:${noteId}`,
    });
    assert.equal(saved.rawText, 'أصول الفقه ومقاصد الشريعة');

    // FTS5 search finds the indexed voice transcript
    const fts = new ContentFtsRepository(db);
    const hits = fts.searchLibrary('الفقه');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].bookId, `voice:${voiceId}`);

    // User edits transcript: cues/text change, rawText stays intact
    const edited = await service.updateTranscript(voiceId, [
      { id: 'c0', start: 0.5, end: 4.2, text: 'أصول الفقه ومقاصد الشريعة الإسلامية' },
    ]);
    assert.ok(edited);
    assert.equal(edited.text, 'أصول الفقه ومقاصد الشريعة الإسلامية');
    assert.equal(edited.rawText, 'أصول الفقه ومقاصد الشريعة');
    assert.equal(fts.searchLibrary('الإسلامية').length, 1);

    // Markdown reference extraction
    assert.deepEqual(
      extractVoiceIdsFromMarkdown(`ملاحظة\n![[voice:${voiceId}|تسجيل صوتي]]`),
      [voiceId]
    );

    // KEY-505: a note in the trash, or an older version of one, can come back, and its recording with it.
    db.exec("CREATE TABLE IF NOT EXISTS history_blob(hash TEXT PRIMARY KEY, content TEXT NOT NULL, byte_length INTEGER, created_at TEXT)");
    db.prepare("INSERT INTO history_blob(hash,content,byte_length,created_at) VALUES('h',?,1,'x')").run(`{"content":"![[voice:${voiceId}|x]]"}`);
    assert.deepEqual(await service.cleanupRemovedForOwner(`note:${noteId}`, []), []);
    assert.ok(fs.existsSync(audioRes.audioPath));
    db.prepare("DELETE FROM history_blob WHERE hash='h'").run();

    // Orphan cleanup removes audio + metadata + FTS when note no longer references it
    const removedIds = await service.cleanupRemovedForOwner(`note:${noteId}`, []);
    assert.deepEqual(removedIds, [voiceId]);
    assert.equal(fs.existsSync(audioRes.audioPath), false);
    assert.equal(await service.get(voiceId), null);
    assert.equal(fts.searchLibrary('الإسلامية').length, 0);

    db.close();
  });
});
