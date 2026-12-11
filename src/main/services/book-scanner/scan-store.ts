/**
 * KEY-627: the scan inbox on disk. One folder per session under `<userData>/book-scanner/`, holding `session.json` and
 * the photos. Nothing here touches the library database, so an unfinished batch never leaves half-made books behind.
 */
import fs from 'node:fs';
import path from 'node:path';
import { countScans, scanId, type CoverChoice, type ScanItem, type ScanSession, type ScanSessionSummary, type ScanStamp } from '../../../shared/book-scanner';

const SESSION_FILE = 'session.json';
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

  list(): ScanSessionSummary[] {
    if (!fs.existsSync(this.root)) return [];
    const sessions: ScanSessionSummary[] = [];
    for (const entry of fs.readdirSync(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ID.test(entry.name)) continue;
      const session = this.read(entry.name);
      if (!session) continue;
      const counts = countScans(session.items);
      sessions.push({ id: session.id, name: session.name, createdAt: session.createdAt, total: counts.total, filed: counts.filed, review: counts.review, ready: counts.ready, working: counts.working });
    }
    return sessions.sort((first, second) => second.createdAt.localeCompare(first.createdAt));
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
  for (const key of ['room', 'bookcase', 'shelf', 'shelfSection'] as const) {
    const value = typeof stamp?.[key] === 'string' ? stamp[key]!.trim().slice(0, 100) : '';
    if (value) out[key] = value;
  }
  return out;
}
