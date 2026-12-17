import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import {
  applyCleanedTranscriptHook,
  cuesToPlainText,
  extractVoiceIdsFromMarkdown,
  isValidVoiceId,
  restoreOriginalTranscript,
  VOICE_NOTE_MAX_AUDIO_BYTES,
  type SaveVoiceAudioRequest,
  type SaveVoiceNoteRequest,
  type VoiceNoteRecord,
  type VoiceTranscriptCue,
} from '../../../shared/voice-notes';
import type { TranscriptCleanupLevel } from '../../../shared/voice-transcript-cleanup';
import { isValidWhisperLanguage, sanitizeWhisperModelName, DEFAULT_WHISPER_MODEL } from '../../../shared/transcription';
import { ContentFtsRepository } from '../../database/repositories/content-fts.repository';

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('wav')) return '.wav';
  if (lower.includes('ogg') || lower.includes('opus')) return '.ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return '.m4a';
  return '.webm';
}

function sanitizeCues(cues: readonly VoiceTranscriptCue[]): VoiceTranscriptCue[] {
  if (!Array.isArray(cues)) return [];
  return cues
    .filter(c => c && typeof c.text === 'string')
    .map((c, idx) => {
      const start = Math.max(0, Number.isFinite(Number(c.start)) ? Number(c.start) : 0);
      const end = Math.max(start, Number.isFinite(Number(c.end)) ? Number(c.end) : start);
      return {
        id: typeof c.id === 'string' && c.id.trim() ? c.id.trim().slice(0, 120) : `cue-${idx}`,
        start: Math.round(start * 1000) / 1000,
        end: Math.round(end * 1000) / 1000,
        text: c.text.trim(),
        ...(c.provisional ? { provisional: true } : {}),
      };
    });
}

export class VoiceNotesService {
  private readonly dir: string;

  constructor(
    userDataPath: string,
    private readonly getDb?: () => Database | null
  ) {
    this.dir = path.join(userDataPath, 'note-voice');
  }

  getDirectory(): string {
    return this.dir;
  }

  private metaPath(voiceId: string): string {
    if (!isValidVoiceId(voiceId)) throw new Error('invalid-voice-id');
    return path.join(this.dir, `${voiceId}.json`);
  }

  /** `wasIndexed`: the note had words before, so its old rows must be found and replaced. */
  private indexTranscript(voiceId: string, cues: readonly VoiceTranscriptCue[], wasIndexed = true): void {
    const db = this.getDb?.();
    if (!db) return;
    try {
      const repo = new ContentFtsRepository(db);
      const nonEmpty = cues.filter(c => c.text.trim().length > 0);
      if (nonEmpty.length > 0) {
        repo.indexLectureTranscript(`voice:${voiceId}`, nonEmpty, { fresh: !wasIndexed });
      } else if (wasIndexed) {
        repo.deleteBookIndex(`voice:${voiceId}`);
      }
    } catch {
      // FTS table may not exist in minimal unit-test DBs.
    }
  }

  private deleteIndex(voiceId: string): void {
    const db = this.getDb?.();
    if (!db) return;
    try {
      new ContentFtsRepository(db).deleteBookIndex(`voice:${voiceId}`);
    } catch {
      // Ignore missing FTS table.
    }
  }

  async saveAudio(request: SaveVoiceAudioRequest): Promise<{ voiceId: string; audioPath: string; audioFile: string }> {
    if (!isValidVoiceId(request?.voiceId)) throw new Error('invalid-voice-id');
    if (typeof request.audioBase64 !== 'string' || !request.audioBase64.trim()) {
      throw new Error('invalid-audio');
    }
    const bytes = Buffer.from(request.audioBase64, 'base64');
    if (bytes.byteLength === 0 || bytes.byteLength > VOICE_NOTE_MAX_AUDIO_BYTES) {
      throw new Error('invalid-audio-size');
    }
    const mimeType = typeof request.mimeType === 'string' && request.mimeType.trim()
      ? request.mimeType.trim().slice(0, 100)
      : 'audio/webm';
    const ext = extensionForMime(mimeType);
    const audioFile = `${request.voiceId}${ext}`;
    await fsp.mkdir(this.dir, { recursive: true });
    const audioPath = path.join(this.dir, audioFile);
    const tempPath = path.join(this.dir, `.${request.voiceId}.tmp`);
    await fsp.writeFile(tempPath, bytes);
    await fsp.rename(tempPath, audioPath);
    return { voiceId: request.voiceId, audioPath, audioFile };
  }

  async save(request: SaveVoiceNoteRequest): Promise<VoiceNoteRecord> {
    if (!isValidVoiceId(request?.id)) throw new Error('invalid-voice-id');
    if (typeof request.audioFile !== 'string' || !request.audioFile.startsWith(request.id)) {
      throw new Error('invalid-audio-file');
    }
    await fsp.mkdir(this.dir, { recursive: true });
    const existing = await this.get(request.id);
    const now = new Date().toISOString();
    const cues = sanitizeCues(request.cues).map(c => ({ ...c, provisional: false }));
    const rawCues = request.rawCues ? sanitizeCues(request.rawCues).map(c => ({ ...c, provisional: false })) : cues;
    const text = cuesToPlainText(cues);
    const rawText = cuesToPlainText(rawCues);

    const record: VoiceNoteRecord = {
      id: request.id,
      audioFile: path.basename(request.audioFile),
      mimeType: typeof request.mimeType === 'string' && request.mimeType.trim() ? request.mimeType.trim() : 'audio/webm',
      durationSeconds: Math.max(0, Number(request.durationSeconds) || 0),
      language: isValidWhisperLanguage(request.language) ? request.language : 'auto',
      model: sanitizeWhisperModelName(request.model) ?? DEFAULT_WHISPER_MODEL,
      cues,
      text,
      rawCues,
      rawText,
      ...(existing?.cleanedState ? { cleanedState: existing.cleanedState } : {}),
      ...(typeof request.ownerRef === 'string' && request.ownerRef.trim() ? { ownerRef: request.ownerRef.trim() } : existing?.ownerRef ? { ownerRef: existing.ownerRef } : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const meta = this.metaPath(request.id);
    const tempMeta = `${meta}.tmp`;
    await fsp.writeFile(tempMeta, JSON.stringify(record, null, 2), 'utf8');
    await fsp.rename(tempMeta, meta);
    // A new note, or one that had no words, has nothing in the index to replace.
    this.indexTranscript(record.id, record.cues, Boolean(existing?.cues?.some(cue => cue.text.trim())));
    return record;
  }

  async get(voiceId: string): Promise<VoiceNoteRecord | null> {
    if (!isValidVoiceId(voiceId)) return null;
    const file = this.metaPath(voiceId);
    try {
      const raw = await fsp.readFile(file, 'utf8');
      return JSON.parse(raw) as VoiceNoteRecord;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async getAudioPath(voiceId: string): Promise<string | null> {
    if (!isValidVoiceId(voiceId)) return null;
    const record = await this.get(voiceId);
    if (record?.audioFile) {
      const candidate = path.join(this.dir, path.basename(record.audioFile));
      if (fs.existsSync(candidate)) return candidate;
    }
    for (const ext of ['.webm', '.ogg', '.wav', '.m4a']) {
      const candidate = path.join(this.dir, `${voiceId}${ext}`);
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  }

  async updateTranscript(voiceId: string, cues: VoiceTranscriptCue[]): Promise<VoiceNoteRecord | null> {
    const existing = await this.get(voiceId);
    if (!existing) return null;
    const normalized = sanitizeCues(cues).map(c => ({ ...c, provisional: false }));
    const updated: VoiceNoteRecord = {
      ...existing,
      cues: normalized,
      text: cuesToPlainText(normalized),
      updatedAt: new Date().toISOString(),
    };
    const meta = this.metaPath(voiceId);
    const tempMeta = `${meta}.tmp`;
    await fsp.writeFile(tempMeta, JSON.stringify(updated, null, 2), 'utf8');
    await fsp.rename(tempMeta, meta);
    this.indexTranscript(voiceId, updated.cues, Boolean(existing.cues?.some(cue => cue.text.trim())));
    return updated;
  }

  async applyCleaned(
    voiceId: string,
    cleaned: {
      cues: VoiceTranscriptCue[];
      text?: string;
      level?: TranscriptCleanupLevel;
      provider?: string;
      model?: string;
    }
  ): Promise<VoiceNoteRecord | null> {
    const existing = await this.get(voiceId);
    if (!existing) return null;
    const normalized = sanitizeCues(cleaned.cues).map(c => ({ ...c, provisional: false }));
    const updated = applyCleanedTranscriptHook(existing, {
      ...cleaned,
      cues: normalized,
    });
    const meta = this.metaPath(voiceId);
    const tempMeta = `${meta}.tmp`;
    await fsp.writeFile(tempMeta, JSON.stringify(updated, null, 2), 'utf8');
    await fsp.rename(tempMeta, meta);
    this.indexTranscript(voiceId, updated.cues, Boolean(existing.cues?.some(cue => cue.text.trim())));
    return updated;
  }

  async restoreOriginal(voiceId: string): Promise<VoiceNoteRecord | null> {
    const existing = await this.get(voiceId);
    if (!existing) return null;
    const updated = restoreOriginalTranscript(existing);
    const meta = this.metaPath(voiceId);
    const tempMeta = `${meta}.tmp`;
    await fsp.writeFile(tempMeta, JSON.stringify(updated, null, 2), 'utf8');
    await fsp.rename(tempMeta, meta);
    this.indexTranscript(voiceId, updated.cues);
    return updated;
  }

  async remove(voiceId: string): Promise<boolean> {
    if (!isValidVoiceId(voiceId)) return false;
    let removedAny = false;
    const meta = this.metaPath(voiceId);
    if (fs.existsSync(meta)) {
      await fsp.rm(meta, { force: true });
      removedAny = true;
    }
    for (const ext of ['.webm', '.ogg', '.wav', '.m4a']) {
      const audio = path.join(this.dir, `${voiceId}${ext}`);
      if (fs.existsSync(audio)) {
        await fsp.rm(audio, { force: true });
        removedAny = true;
      }
    }
    this.deleteIndex(voiceId);
    return removedAny;
  }

  async listAll(): Promise<VoiceNoteRecord[]> {
    if (!fs.existsSync(this.dir)) return [];
    const entries = await fsp.readdir(this.dir, { withFileTypes: true });
    const records: VoiceNoteRecord[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const id = entry.name.slice(0, -5);
      if (!isValidVoiceId(id)) continue;
      const rec = await this.get(id).catch(() => null);
      if (rec) records.push(rec);
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /**
   * Whether a recording is named by any note or manuscript, or could come back with one: the trash and the history of
   * changes count too, because both can be restored (KEY-505). Without an answer it is kept.
   */
  private isReferenced(voiceId: string): boolean {
    const db = this.getDb?.();
    if (!db) return false;
    const id = voiceId.toLowerCase();
    const named = (sql: string): boolean => {
      try { return Boolean(db.prepare(sql).get(id)); }
      catch (error) { return !/no such table/u.test((error as Error).message); }
    };
    return named("SELECT 1 FROM study_note_detail WHERE instr(lower(content), ?) > 0 LIMIT 1")
      || named("SELECT 1 FROM manuscript_document WHERE instr(lower(snapshot), ?) > 0 LIMIT 1")
      || named("SELECT 1 FROM history_blob WHERE instr(lower(content), ?) > 0 LIMIT 1")
      || named("SELECT 1 FROM app_settings WHERE key LIKE 'note.draft.v1:%' AND instr(lower(value), ?) > 0 LIMIT 1");
  }

  /**
   * Associates any unowned (draft) voice recordings referenced by `ownerRef` with that owner
   * so later note/manuscript deletion can clean them up without leaving orphans.
   */
  async attachOwner(voiceIds: readonly string[], ownerRef: string): Promise<void> {
    for (const voiceId of voiceIds) {
      if (!isValidVoiceId(voiceId)) continue;
      const rec = await this.get(voiceId).catch(() => null);
      if (!rec || rec.ownerRef === ownerRef) continue;
      if (!rec.ownerRef) {
        const updated: VoiceNoteRecord = { ...rec, ownerRef };
        const meta = this.metaPath(voiceId);
        const tempMeta = `${meta}.tmp`;
        await fsp.writeFile(tempMeta, JSON.stringify(updated, null, 2), 'utf8');
        await fsp.rename(tempMeta, meta);
      }
    }
  }

  /**
   * Removes any voice recordings owned by `ownerRef` that are no longer in `keptVoiceIds`
   * and that nothing names any more, the trash and the history included.
   */
  async cleanupRemovedForOwner(ownerRef: string, keptVoiceIds: readonly string[]): Promise<string[]> {
    const kept = new Set(keptVoiceIds.map(id => id.toLowerCase()));
    const all = await this.listAll();
    const removed: string[] = [];
    for (const rec of all) {
      if (rec.ownerRef !== ownerRef) continue;
      if (kept.has(rec.id.toLowerCase())) continue;
      if (this.isReferenced(rec.id)) continue;
      if (await this.remove(rec.id)) {
        removed.push(rec.id);
      }
    }
    return removed;
  }
}
