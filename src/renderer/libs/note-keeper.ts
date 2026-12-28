import { titleIsDerived } from '../../shared/note-source';

export type NoteKeeperState = 'saved' | 'unsaved' | 'saving' | 'failed' | 'too-long' | 'conflict';

export interface NoteDraft { title: string; content: string; tags: string[]; aliases: string[]; workId: string; baseRevision?: number; updatedAt: string }
export interface NoteKeeperInput { title: string; content: string; tags: string[]; aliases: string[]; workId: string }

interface Ports {
  save(input: NoteKeeperInput & { id: string; expectedRevision?: number }): Promise<{ id: string; revision?: number } | undefined>;
  writeDraft(key: string, draft: NoteDraft | null): Promise<unknown>;
  onState?(state: NoteKeeperState): void;
  onSaved?(note: { id: string; revision?: number }): void;
}

export const NOTE_DRAFT_PREFIX = 'note.draft.v1:';
export const MAX_NOTE_LENGTH = 400_000;
const DRAFT_MS = 400;
const IDLE_MS = 20_000;

/**
 * Keeps what is being written in an existing note (KEY-505). Every change is kept as a draft at once, so a crash loses
 * at most a moment; the note itself is saved when the writer pauses or leaves, on the revision that was opened, so
 * another window's text is never written over.
 */
export class NoteKeeper {
  private value: NoteKeeperInput | null = null;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<boolean> | null = null;
  private closed = false;
  state: NoteKeeperState = 'saved';

  constructor(readonly id: string, public revision: number | undefined, private ports: Ports, private idle = IDLE_MS, private draft = DRAFT_MS) {}

  get dirty(): boolean { return this.value !== null; }
  private get key(): string { return NOTE_DRAFT_PREFIX + this.id; }
  private set(state: NoteKeeperState) { this.state = state; this.ports.onState?.(state); }

  /** The note was saved elsewhere and nothing is unsaved here. */
  follow(revision: number): void { if (!this.value) this.revision = revision; }

  /** Until a save that is on its way has ended. */
  async settled(): Promise<void> { await this.running; }

  /** What is written here goes on from the note as it was read just now (`joinNote`); when the texts differ, the reader chooses. */
  adopt(value: NoteKeeperInput, revision: number, clash: boolean): void {
    if (this.closed) return;
    this.revision = revision;
    this.state = 'unsaved';
    this.change(value);
    if (!clash) return;
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    this.set('conflict');
  }

  /** The note as it is being written. */
  change(value: NoteKeeperInput): void {
    this.value = value;
    if (this.state !== 'conflict') this.set(value.content.length > MAX_NOTE_LENGTH ? 'too-long' : 'unsaved');
    if (this.draftTimer) clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => void this.keepDraft(), this.draft);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.flush(), this.idle);
  }

  private async keepDraft(): Promise<void> {
    if (this.draftTimer) { clearTimeout(this.draftTimer); this.draftTimer = null; }
    const value = this.value;
    if (value) await this.ports.writeDraft(this.key, { ...value, baseRevision: this.revision, updatedAt: new Date().toISOString() }).catch(() => undefined);
  }

  /** Saves now. True when nothing is left unsaved. */
  async flush(force = false): Promise<boolean> {
    if (this.running) { await this.running; if (!this.value) return true; }
    const value = this.value;
    if (!value) return true;
    // An emptied note is not a note: it stays a draft, and the note as it was stays too.
    if (!value.content.trim() && !value.title.trim()) { await this.keepDraft(); return true; }
    if (value.content.length > MAX_NOTE_LENGTH) { await this.keepDraft(); this.set('too-long'); return false; }
    if (this.state === 'conflict' && !force) { await this.keepDraft(); return false; }
    this.running = this.write(value, force);
    try { return await this.running; } finally { this.running = null; }
  }

  private async write(value: NoteKeeperInput, force: boolean): Promise<boolean> {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    this.set('saving');
    try {
      const saved = await this.ports.save({ ...value, id: this.id, content: value.content.trim() ? value.content : value.title, expectedRevision: force ? undefined : this.revision });
      if (saved?.revision !== undefined) this.revision = saved.revision;
      if (this.value === value) {
        this.value = null;
        if (this.draftTimer) { clearTimeout(this.draftTimer); this.draftTimer = null; }
        await this.ports.writeDraft(this.key, null).catch(() => undefined);
        this.set('saved');
      } else this.set('unsaved');
      this.ports.onSaved?.(saved ?? { id: this.id });
      return this.value === null;
    } catch (error) {
      await this.keepDraft();
      this.set(/history-conflict|revision/u.test(String((error as Error)?.message)) ? 'conflict' : 'failed');
      return false;
    }
  }

  /** The note was opened again with another window's text; what is here is given up. */
  async forget(revision: number | undefined): Promise<void> {
    this.value = null;
    for (const timer of [this.draftTimer, this.idleTimer]) if (timer) clearTimeout(timer);
    this.draftTimer = this.idleTimer = null;
    this.revision = revision;
    await this.ports.writeDraft(this.key, null).catch(() => undefined);
    this.set('saved');
  }

  /** The writer leaves the note. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.flush();
    for (const timer of [this.draftTimer, this.idleTimer]) if (timer) clearTimeout(timer);
  }
}

/**
 * KEY-913: a note was opened and written in before it was read whole (`base` is what stood there). What the writer changed is
 * theirs, the rest is the note's own: its title, its tags, its text. `clash`: both have a new text, and neither may be lost.
 */
export function joinNote(base: NoteKeeperInput, mine: NoteKeeperInput, real: NoteKeeperInput): { value: NoteKeeperInput; clash: boolean } {
  const list = (was: string[], now: string[], own: string[]) => [...new Set([...own.filter(item => !was.includes(item) || now.includes(item)), ...now.filter(item => !was.includes(item))])];
  const retitled = mine.title !== base.title && !titleIsDerived(mine.title, mine.content);
  const written = mine.content !== base.content;
  return {
    value: {
      title: retitled || titleIsDerived(real.title, real.content) ? mine.title || real.title : real.title,
      content: written ? mine.content : real.content,
      tags: list(base.tags, mine.tags, real.tags),
      aliases: list(base.aliases, mine.aliases, real.aliases),
      workId: mine.workId === base.workId ? real.workId : mine.workId,
    },
    clash: written && real.content !== base.content && real.content !== mine.content,
  };
}

/** A draft worth offering: it says something the note does not. */
export function usefulDraft(draft: unknown, note: { title: string; content: string }): NoteDraft | null {
  const value = draft as NoteDraft | null;
  if (!value || typeof value !== 'object' || typeof value.content !== 'string' || typeof value.title !== 'string') return null;
  return value.content.trim() && (value.content !== note.content || value.title !== note.title) ? value : null;
}
