/**
 * KEY-902: «My comments and reflections» on a hadith was kept only in the window's own store of this computer. It is now a
 * note of the library like every other: `commentary:sunnah:<collection>:<chapter>:<hadith>:reflection`. What is still in the
 * old store is brought over once: written, read back, and only then taken out of it.
 */
import type { CommentaryEntry } from '../../shared/personal-commentary';
import { parseSunnahTarget } from '../../shared/study-notes';

const OLD = 'baglib:sunnah:reflection:';
/** Shorter than the longest note, whatever its letters. */
const PART = /[\s\S]{1,50000}/gu;

/** The hadith an old key is about; its number names its collection and chapter too: `Bukhari:1:3`. */
function placeOf(hadithId: string): string | null {
  const parts = /^([^:]+):(\d+):[^:]+$/u.exec(hadithId);
  const target = parts && `sunnah:${parts[1]}:${parts[2]}:${hadithId}`;
  return target && parseSunnahTarget(target) ? target : null;
}

const reflectionsAt = async (target: string) => (await window.electronAPI.commentary.list(target) as CommentaryEntry[]).filter(entry => entry.reference === target && entry.kind === 'reflection');

/** The words of a hadith that are still in the old store. */
export function oldReflection(hadithId: string): string {
  try { return localStorage.getItem(OLD + hadithId) ?? ''; } catch { return ''; }
}

async function bringOver(target: string, words: string): Promise<void> {
  for (const part of words.match(PART) ?? []) {
    if (!part.trim()) continue;
    // Moved before, but the old one could not be taken away.
    if ((await reflectionsAt(target)).some(entry => entry.text === part)) continue;
    const saved = await window.electronAPI.commentary.save({ reference: target, kind: 'reflection', text: part });
    if ((await reflectionsAt(target)).some(entry => entry.id === saved.id && entry.text === part)) continue;
    await window.electronAPI.commentary.remove(saved.id).catch(() => false);
    throw new Error('not-kept');
  }
}

async function moveAll(): Promise<number> {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => !!key?.startsWith(OLD));
  let moved = 0;
  for (const key of keys) {
    const words = localStorage.getItem(key), target = placeOf(key.slice(OLD.length));
    if (words === null || !target) continue;
    try {
      await bringOver(target, words);
      // Another window may still have written in it.
      if (localStorage.getItem(key) === words) localStorage.removeItem(key);
      if (words.trim()) moved++;
    } catch { /* It stays where it is, and is tried again. */ }
  }
  return moved;
}

/** Brings over what is still in the old store; one window at a time. With nothing there it asks nothing. */
export async function moveHadithReflections(): Promise<void> {
  try {
    if (!Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).some(key => key?.startsWith(OLD))) return;
    const moved = navigator.locks ? await navigator.locks.request('baglib-hadith-reflections', moveAll) : await moveAll();
    if (moved) window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
  } catch { /* Without the old store there is nothing to bring over. */ }
}

/** One hadith's reflection, as its box reads and keeps it. */
export class HadithReflectionNote {
  private entry: Pick<CommentaryEntry, 'id' | 'revision'> | null = null;
  /** The words as the library has them. */
  text = '';
  constructor(private target: string) {}
  get id(): string | null { return this.entry?.id ?? null; }

  /** `waiting`: what the old store still has, when the library has nothing. */
  async read(waiting: () => string = () => ''): Promise<string> {
    const [entry] = await reflectionsAt(this.target);
    this.entry = entry ?? null;
    this.text = entry?.text ?? waiting();
    return this.text;
  }

  async save(text: string): Promise<void> {
    const write = () => window.electronAPI.commentary.save({ reference: this.target, kind: 'reflection', text, ...(this.entry ? { id: this.entry.id, expectedRevision: this.entry.revision } : {}) });
    let saved: CommentaryEntry;
    try { saved = await write(); } catch (error) {
      if (!this.entry) throw error;
      // Changed or deleted in Notes meanwhile. These words come after the changed ones, which stay in its history; a deleted one stays in the trash.
      const { id } = this.entry;
      this.entry = (await reflectionsAt(this.target)).find(entry => entry.id === id) ?? null;
      saved = await write();
    }
    this.entry = { id: saved.id, revision: saved.revision };
    this.text = text;
  }

  async remove(): Promise<boolean> {
    if (!this.entry) return false;
    const removed = await window.electronAPI.commentary.remove(this.entry.id);
    if (removed) { this.entry = null; this.text = ''; }
    return removed;
  }
}
