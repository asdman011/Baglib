/**
 * KEY-627: the scan inbox on disk. One folder per session under `<userData>/book-scanner/`, holding `session.json` and
 * the photos. Nothing here touches the library database, so an unfinished batch never leaves half-made books behind.
 */
import fs from 'node:fs';
import path from 'node:path';
import { scanId, type CoverChoice, type ScanItem, type ScanSession, type ScanStamp } from '../../../shared/book-scanner';
import { inList } from '../../../shared/paper-books';

const SESSION_FILE = 'session.json';
/** How long the photos of books that were all added stay, for Undo and for a second look. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const ID = /^[a-z0-9-]{8,64}$/iu;

export class ScanStore {
  private readonly cache = new Map<string, ScanSession>();

  constructor(private readonly root: string) {}

  folder(sessionId: string): string {
    if (!ID.test(sessionId)) throw new Error('invalid-session');
    return path.join(this.root, sessionId);
  }

  photosFolder(sessionId: string): string {
    return path.join(this.folder(sessionId), 'photos');
  }

  /** Newest first. */
  list(): ScanSession[] {
    if (!fs.existsSync(this.root)) return [];
    const sessions: ScanSession[] = [];
    for (const entry of fs.readdirSync(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ID.test(entry.name)) continue;
      const session = this.read(entry.name);
      if (session) sessions.push(session);
    }
    return sessions.sort((first, second) => second.createdAt.localeCompare(first.createdAt));
  }

  /** KEY-854: the list to go on with, if there is one: the newest with a book that waits, else one that nothing came to yet. */
  current(): ScanSession | null {
    const sessions = this.list();
    return sessions.find(session => session.items.some(inList)) ?? sessions.find(session => !session.items.length) ?? null;
  }

  /** Lets go of lists whose books were all added a month ago. Those made by the older scanner are left as they are. */
  tidy(now = Date.now()): void {
    for (const session of this.list()) if (session.row !== undefined && session.items.length && !session.items.some(inList) && now - Date.parse(session.items.at(-1)!.addedAt) > KEEP_MS) this.remove(session.id);
  }

  create(name: string, stamp: ScanStamp = {}, defaultCover: CoverChoice = 'online'): ScanSession {
    const session: ScanSession = { id: scanId(), name: name.trim().slice(0, 120), createdAt: new Date().toISOString(), stamp: cleanStamp(stamp), defaultCover, items: [] };
    fs.mkdirSync(this.photosFolder(session.id), { recursive: true });
    this.write(session);
    return session;
  }

  read(sessionId: string): ScanSession | null {
    const cached = this.cache.get(sessionId);
    if (cached) return cached;
    const file = path.join(this.folder(sessionId), SESSION_FILE);
    if (!fs.existsSync(file)) return null;
    try {
      const session = JSON.parse(fs.readFileSync(file, 'utf8')) as ScanSession;
      if (!session || session.id !== sessionId || !Array.isArray(session.items)) return null;
      // A scan that was being read when BagLib closed goes back to the queue.
      for (const item of session.items) if (item.status === 'reading' || item.status === 'searching') item.status = 'queued';
      this.cache.set(sessionId, session);
      return session;
    } catch {
      return null;
    }
  }

  get(sessionId: string): ScanSession {
    const session = this.read(sessionId);
    if (!session) throw new Error('session-not-found');
    return session;
  }

  /** Writes through a temporary file, so a crash never leaves half a session. */
  write(session: ScanSession): void {
    const folder = this.folder(session.id);
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, SESSION_FILE);
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(session, null, 1), 'utf8');
    fs.renameSync(temporary, file);
    this.cache.set(session.id, session);
  }

  update(sessionId: string, change: (session: ScanSession) => void): ScanSession {
    const session = this.get(sessionId);
    change(session);
    this.write(session);
    return session;
  }

  /** Puts a changed copy in the place of the session. */
  replace(session: ScanSession): ScanSession {
    this.write(session);
    return session;
  }

  updateItem(sessionId: string, itemId: string, change: (item: ScanItem, session: ScanSession) => void): ScanItem {
    let found: ScanItem | undefined;
    this.update(sessionId, session => {
      found = session.items.find(item => item.id === itemId);
      if (!found) throw new Error('scan-not-found');
      change(found, session);
    });
    return found as ScanItem;
  }

  /** Removes a session's folder. Books already filed stay in the library; they never pointed at these photos. */
  remove(sessionId: string): void {
    this.cache.delete(sessionId);
    fs.rmSync(this.folder(sessionId), { recursive: true, force: true });
  }

  /** Whether a path is one of this inbox's own files (covers and photos the renderer may show or file). */
  owns(file: string): boolean {
    const relative = path.relative(this.root, path.resolve(file));
    return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
  }
}

export function cleanStamp(stamp: ScanStamp | undefined): ScanStamp {
  const out: ScanStamp = {};
  for (const key of ['room', 'shelf'] as const) {
    const value = typeof stamp?.[key] === 'string' ? stamp[key]!.trim().slice(0, 100) : '';
    if (value) out[key] = value;
  }
  return out;
}
