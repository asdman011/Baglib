import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { orderPhotos, photoTaken, type DocumentScan, type MadePage, type PageChange, type ScanPage, type ScanSummary } from '../../../shared/document-scan';
import { WHOLE, halves } from '../../../shared/page-finder';

/**
 * KEY-787: the photos and pages of documents being scanned, as files under `<userData>/document-scans/`. Every photo is
 * kept as it came until 30 days after the document was saved or put away, so nothing done here is final.
 */
interface Photo { name: string; modified?: number; exif?: number; batch?: string; index: number }
interface Kept extends DocumentScan {
  photos: Record<string, Photo>;
  state: 'open' | 'saved' | 'gone';
  closedAt?: string;
  saved?: SavedAs;
}
export interface SavedAs { workId: string; file: string; pages: number; attached: boolean; /** Its text was read, or was tried often enough. */ read?: boolean; tries?: number }
export interface PhotoIn { name?: string; modified?: number; batch?: string; index?: number; again?: string }

const ID = /^[a-z0-9-]{8,64}$/iu, KEEP_DAYS = 30, MOST_PAGES = 2000;
const has = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

export class ScanStore {
  private readonly cache = new Map<string, Kept>();
  constructor(private readonly root: string, private readonly now: () => Date = () => new Date()) {}

  private folder(id: string): string { if (!has(id)) throw new Error('invalid-request'); return path.join(this.root, id); }
  private read(id: string): Kept {
    const known = this.cache.get(id);
    if (known) return known;
    const scan = JSON.parse(fs.readFileSync(path.join(this.folder(id), 'scan.json'), 'utf8')) as Kept;
    if (scan?.id !== id || !Array.isArray(scan.pages) || !scan.photos) throw new Error('scan-damaged');
    this.cache.set(id, scan);
    return scan;
  }
  private write(scan: Kept): void {
    const folder = this.folder(scan.id), file = path.join(folder, 'scan.json'), fresh = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(fresh, JSON.stringify(scan), 'utf8');
    fs.renameSync(fresh, file);
    this.cache.set(scan.id, scan);
  }
  private change(id: string, work: (scan: Kept) => void): DocumentScan { const scan = this.read(id); work(scan); this.write(scan); return this.view(scan); }
  private page(scan: Kept, pageId: unknown): ScanPage { const page = scan.pages.find(item => item.id === pageId); if (!page) throw new Error('page-not-found'); return page; }
  private view({ id, name, startedAt, pages, again, forWork }: Kept): DocumentScan { return { id, name, startedAt, pages, again, forWork: forWork ?? null }; }

  get(id: string): DocumentScan { return this.view(this.read(id)); }
  private all(): Kept[] {
    if (!fs.existsSync(this.root)) return [];
    return fs.readdirSync(this.root, { withFileTypes: true }).flatMap(entry => { if (!entry.isDirectory() || !has(entry.name)) return []; try { return [this.read(entry.name)]; } catch { return []; } });
  }
  /** Unfinished documents with pages in them, newest first. What was closed long ago is cleared away here. */
  list(): ScanSummary[] {
    const old = this.now().getTime() - KEEP_DAYS * 86_400_000, open: ScanSummary[] = [];
    for (const scan of this.all()) {
      if (scan.state === 'open' && scan.pages.length) open.push({ id: scan.id, name: scan.name, pages: scan.pages.length, startedAt: scan.startedAt });
      else if (scan.state === 'open' ? new Date(scan.startedAt).getTime() < this.now().getTime() - 86_400_000 : new Date(scan.closedAt ?? scan.startedAt).getTime() < old) this.clear(scan.id);
    }
    return open.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
  private clear(id: string): void { this.cache.delete(id); try { fs.rmSync(this.folder(id), { recursive: true, force: true }); } catch { /* still open somewhere; another time */ } }

  begin(name: string, forWork: { id: string; title: string } | null = null): DocumentScan {
    const scan: Kept = { id: randomUUID(), name: name.slice(0, 300), startedAt: this.now().toISOString(), pages: [], again: null, forWork, photos: {}, state: 'open' };
    for (const part of ['photos', 'pages']) fs.mkdirSync(path.join(this.folder(scan.id), part), { recursive: true });
    this.write(scan);
    return this.view(scan);
  }
  rename(id: string, name: string): DocumentScan { return this.change(id, scan => { scan.name = name.slice(0, 300); }); }
  close(id: string, state: 'saved' | 'gone', saved?: SavedAs): void { this.change(id, scan => { scan.state = state; scan.closedAt = this.now().toISOString(); scan.again = null; if (saved) scan.saved = saved; }); }
  /** Back among the unfinished ones; tells what it had been saved as. */
  reopen(id: string): SavedAs | undefined { const { saved } = this.read(id); this.change(id, scan => { scan.state = 'open'; delete scan.saved; delete scan.closedAt; }); return saved; }
  savedAs(id: string): SavedAs | undefined { return this.read(id).saved; }
  /** Saved documents whose text has not been read to the end. */
  unread(): { id: string; saved: SavedAs }[] { return this.all().flatMap(scan => scan.state === 'saved' && scan.saved && !scan.saved.read && (scan.saved.tries ?? 0) < 3 ? [{ id: scan.id, saved: scan.saved }] : []); }
  noteRead(id: string, read: boolean): void { this.change(id, scan => { if (scan.saved) { scan.saved.read = read; scan.saved.tries = (scan.saved.tries ?? 0) + 1; } }); }

  /** A photo becomes a page: at the end, in its place among those chosen with it, or in place of the one to take again. */
  addPhoto(id: string, bytes: Buffer, about: PhotoIn = {}): ScanPage {
    if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('invalid-photo');
    const scan = this.read(id), photo = randomUUID();
    if (scan.state !== 'open' || scan.pages.length >= MOST_PAGES) throw new Error('scan-closed');
    fs.writeFileSync(path.join(this.folder(id), 'photos', `${photo}.jpg`), bytes);
    let page: ScanPage | undefined;
    this.change(id, kept => {
      kept.photos[photo] = { name: about.name ?? '', modified: about.modified, exif: photoTaken(bytes), batch: about.batch, index: about.index ?? 0 };
      const again = kept.pages.find(item => item.id === (about.again ?? (about.batch ? null : kept.again)));
      if (again) {
        const { id: same, version } = again;
        for (const key of Object.keys(again)) delete (again as unknown as Record<string, unknown>)[key];
        page = Object.assign(again, { id: same, photo, version: version + 1, ready: false, trim: 'auto', quad: null, tilt: 0, turn: 0 } satisfies ScanPage);
        kept.again = null;
        return;
      }
      page = { id: randomUUID(), photo, version: 1, ready: false, trim: 'auto', quad: null, tilt: 0, turn: 0 };
      kept.pages.push(page);
      if (about.batch) this.sort(kept, about.batch);
    });
    return page!;
  }
  /** Photos chosen together take the places they already have, in the order they were taken. */
  private sort(scan: Kept, batch: string): void {
    const places = scan.pages.flatMap((page, at) => scan.photos[page.photo]?.batch === batch ? [at] : []);
    const pages = places.map(at => scan.pages[at]).sort((a, b) => scan.photos[a.photo].index - scan.photos[b.photo].index);
    orderPhotos(pages.map(page => scan.photos[page.photo])).forEach(({ index, unsure }, i) => { const page = pages[index]; if (unsure) page.unsure = true; else delete page.unsure; scan.pages[places[i]] = page; });
  }

  file(id: string, pageId: unknown, which: 'photo' | 'page' | 'thumb'): string {
    const page = this.page(this.read(id), pageId);
    return which === 'photo' ? path.join(this.folder(id), 'photos', `${page.photo}.jpg`) : path.join(this.folder(id), 'pages', `${page.id}${which === 'thumb' ? '-small' : ''}.jpg`);
  }
  /** What the page maker made; an answer about an older state of the page is dropped. */
  made(id: string, pageId: string, version: number, made: MadePage | null): DocumentScan {
    const page = this.page(this.read(id), pageId);
    if (page.version !== version) return this.get(id);
    if (made) {
      fs.writeFileSync(this.file(id, pageId, 'page'), Buffer.from(made.page));
      fs.writeFileSync(this.file(id, pageId, 'thumb'), Buffer.from(made.thumb));
    }
    return this.change(id, scan => {
      const now = this.page(scan, pageId);
      now.ready = true;
      if (!made) { now.failed = true; return; }
      delete now.failed;
      if (now.trim === 'auto') now.quad = made.quad;
      now.width = made.width; now.height = made.height;
      if (made.blurred) now.blurred = true; else delete now.blurred;
    });
  }
  alter(id: string, pageId: string, change: PageChange): DocumentScan {
    return this.change(id, scan => { const page = this.page(scan, pageId); Object.assign(page, { trim: change.trim, quad: change.trim === 'hand' ? change.quad : null, tilt: change.tilt, turn: ((change.turn % 4) + 4) % 4, version: page.version + 1, ready: false }); if (change.trim !== 'hand') delete page.half; });
  }
  order(id: string, ids: string[]): DocumentScan {
    return this.change(id, scan => {
      if (ids.length !== scan.pages.length || new Set(ids).size !== ids.length) throw new Error('invalid-request');
      scan.pages = ids.map(pageId => this.page(scan, pageId));
      // Someone has looked at the order now.
      for (const page of scan.pages) delete page.unsure;
    });
  }
  split(id: string, pageId: string, rightFirst: boolean): DocumentScan {
    return this.change(id, scan => {
      const page = this.page(scan, pageId), turn = page.turn, whole = page.quad ?? [...WHOLE];
      // Left and right are as the page is seen, after it was turned.
      const seen = Array.from({ length: 4 }, (_, i) => { const from = (i - turn + 4) % 4; return [whole[from * 2], whole[from * 2 + 1]]; }).flat();
      const back = (quad: number[]) => Array.from({ length: 4 }, (_, i) => { const from = (i + turn) % 4; return [quad[from * 2], quad[from * 2 + 1]]; }).flat();
      const [left, right] = halves(seen).map((quad, i): ScanPage => ({ id: randomUUID(), photo: page.photo, version: 1, ready: false, trim: 'hand', quad: back(quad), tilt: page.tilt, turn, half: i ? 'right' : 'left' }));
      scan.pages.splice(scan.pages.indexOf(page), 1, ...(rightFirst ? [right, left] : [left, right]));
    });
  }
  remove(id: string, pageId: string): DocumentScan { return this.change(id, scan => { this.page(scan, pageId); scan.pages = scan.pages.filter(page => page.id !== pageId); if (scan.again === pageId) scan.again = null; }); }
  putBack(id: string, page: ScanPage, at: number): DocumentScan {
    return this.change(id, scan => {
      if (!has(page?.id) || !scan.photos[page.photo] || scan.pages.some(item => item.id === page.id)) throw new Error('invalid-request');
      scan.pages.splice(Math.max(0, Math.min(scan.pages.length, at)), 0, { ...page, version: page.version + 1, ready: false });
    });
  }
  again(id: string, pageId: string | null): DocumentScan { return this.change(id, scan => { if (pageId) this.page(scan, pageId); scan.again = pageId; }); }
}
