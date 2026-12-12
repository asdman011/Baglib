/**
 * KEY-626..KEY-628, KEY-633: IPC for the physical-library scanner add-on (`bookScanner`).
 *
 * Photos arrive from the renderer already turned upright and reduced; they are kept in the scan inbox and read in the
 * background. Books reach the library only when the reader files them.
 */
import { app, BrowserWindow, ipcMain, nativeImage, type IpcMainInvokeEvent } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { getDatabase } from '../database/connection';
import { SqliteWorkRepository } from '../database/repositories/work.repository';
import { settingsRepository } from '../database/repositories/settings.repository';
import { ocrService } from '../services/ocr/ocr.service';
import { readPreferredEngine } from '../services/ocr/ocr-preference';
import { bibliographicMetadataService } from '../services/metadata/bibliographic-metadata.service';
import { coverFetchService } from '../services/metadata/cover-fetch.service';
import { textIsbnScannerService } from '../services/metadata/text-isbn-scanner.service';
import { BAGLIB_USER_AGENT } from '../services/metadata/http-client';
import { parseEditionFromText } from '../services/import/editionExtractor';
import { DuplicateDetectorService } from '../services/digital/duplicate-detector.service';
import { ShamelaBooksService } from '../services/shamela/shamela-books.service';
import { ScanStore, cleanStamp } from '../services/book-scanner/scan-store';
import { ScanPipeline, type CatalogueMatch, type ScanDeps } from '../services/book-scanner/scan-pipeline';
import { fileScan, switchFiledCover } from '../services/book-scanner/scan-filing';
import { archiveFileUrl, findDigitalCopies } from '../services/book-scanner/scan-digital';
import { isbn10ToIsbn13 } from '../../shared/validators/metadata-validator';
import { AIResearchService } from '../services/ai/ai-research.service';
import { AIProviderService } from '../services/ai/ai-provider.service';
import { AiOperationError, aiOperationErrorCode } from '../../shared/ai-errors';
import {
  dropEmpty, judgeScan, scanId, VISION_PROMPT, VISION_SCHEMA, visionConsented, visionFields, visionKey, visionModel, volumeKey, type CoverChoice, type ScanField, type ScanFields, type ScanItem, type ScanSession,
  type ScanStamp, type ShamelaEntry, type PhoneLinkStart,
} from '../../shared/book-scanner';
import type { BookItemInput } from '../../shared/types/work';
import { PhoneLink, lanAddresses, type PhoneScanOptions } from '../services/book-scanner/phone-link';
import { phonePage } from '../services/book-scanner/phone-page';
import { encodeQr, qrSvgPath } from '../../shared/qr-code';
import { ocrPixels } from '../../shared/scan-photo-pixels';

const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_DIGITAL_BYTES = 300 * 1024 * 1024;
const FIELD_KEYS: readonly ScanField[] = ['title', 'subtitle', 'authors', 'muhaqqiq', 'translators', 'publisher', 'edition', 'editionNumber', 'publicationYear', 'yearLabel', 'language', 'isbn', 'seriesTitle', 'volumeNumber', 'totalVolumes', 'description', 'pagesCount', 'workTypeId', 'categoryId'];

const authorize = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
};

const text = (value: unknown, max = 500) => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim().slice(0, max) || undefined : undefined;
const names = (value: unknown) => Array.isArray(value) ? value.map(entry => text(entry, 200)).filter((entry): entry is string => Boolean(entry)).slice(0, 10) : undefined;
const whole = (value: unknown, min: number, max: number) => {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isInteger(number) && number >= min && number <= max ? number : undefined;
};

/** Only known fields, trimmed and bounded; anything else the renderer sends is dropped. */
export function cleanFields(input: unknown): ScanFields {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return dropEmpty({
    title: text(raw.title, 300), subtitle: text(raw.subtitle, 300), authors: names(raw.authors), muhaqqiq: text(raw.muhaqqiq, 200),
    translators: names(raw.translators), publisher: text(raw.publisher, 200), edition: text(raw.edition, 120),
    editionNumber: whole(raw.editionNumber, 1, 200), publicationYear: whole(raw.publicationYear, 1000, new Date().getFullYear() + 1),
    yearLabel: text(raw.yearLabel, 60), language: text(raw.language, 60), isbn: text(raw.isbn, 20)?.replace(/[-\s]/gu, ''),
    seriesTitle: text(raw.seriesTitle, 300), volumeNumber: text(raw.volumeNumber, 40), totalVolumes: whole(raw.totalVolumes, 1, 10000),
    description: text(raw.description, 4000), pagesCount: whole(raw.pagesCount, 1, 100000), workTypeId: text(raw.workTypeId, 60), categoryId: text(raw.categoryId, 100),
  });
}

const normalIsbn = (value: string | undefined) => {
  const clean = (value || '').replace(/[-\s]/gu, '').toUpperCase();
  return clean.length === 10 ? isbn10ToIsbn13(clean) || clean : clean;
};

function imageSize(file: string) {
  try {
    const size = nativeImage.createFromPath(file).getSize();
    return size.width > 0 && size.height > 0 ? size : undefined;
  } catch {
    return undefined;
  }
}

async function getJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, { headers: { 'User-Agent': BAGLIB_USER_AGENT, Accept: 'application/json' }, signal: controller.signal });
    return response.ok ? await response.json() as T : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Downloads a digital copy with a size cap and checks that it really is a PDF or EPUB. */
async function downloadDigital(url: string, target: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('unsafe-url');
  const response = await fetch(url, { headers: { 'User-Agent': BAGLIB_USER_AGENT }, redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`download-failed-${response.status}`);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_DIGITAL_BYTES) throw new Error('too-large');
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.length;
    if (total > MAX_DIGITAL_BYTES) throw new Error('too-large');
    chunks.push(Buffer.from(chunk));
  }
  const data = Buffer.concat(chunks);
  const head = data.subarray(0, 4).toString('latin1');
  if (head !== '%PDF' && !head.startsWith('PK')) throw new Error('not-a-book-file');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
}

let store: ScanStore | null = null;
let pipeline: ScanPipeline | null = null;
let shamelaService: ShamelaBooksService | null = null;
let shamelaBooks: ShamelaEntry[] | null = null;

function shamelaFile(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'shamela', 'catalogue.json') : path.join(app.getAppPath(), 'assets', 'shamela', 'catalogue.json');
}

function shamela(): readonly ShamelaEntry[] {
  if (shamelaBooks) return shamelaBooks;
  try {
    shamelaService ??= new ShamelaBooksService(shamelaFile());
    shamelaBooks = shamelaService.catalogue().books.map(book => ({ id: book.id, title: book.title, printed: book.printed, author: book.author, volumes: book.volumes, pages: book.pages }));
  } catch (error) {
    console.warn('[book-scanner] Shamela catalogue unavailable:', error);
    shamelaBooks = [];
  }
  return shamelaBooks;
}

const repo = () => new SqliteWorkRepository(getDatabase());
const coversFolder = () => path.join(app.getPath('userData'), 'covers');

const changeListeners = new Set<(sessionId: string, item: ScanItem | null) => void>();

function broadcast(sessionId: string, item: ScanItem | null): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('book-scanner:changed', { sessionId, item });
  }
  for (const listener of changeListeners) {
    try { listener(sessionId, item); } catch (error) { console.warn('[book-scanner] change listener failed:', error); }
  }
}

function savePhoto(sessionId: string, bytes: unknown, suffix: string, id: string) {
  const { store: inbox } = services();
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 100 || bytes.byteLength > MAX_PHOTO_BYTES) throw new Error('invalid-photo');
  const buffer = Buffer.from(bytes);
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new Error('invalid-photo'); // JPEG only, as the renderer and the phone page make it
  const file = path.join(inbox.photosFolder(sessionId), `${id}-${suffix}.jpg`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  return { path: file, size: imageSize(file) };
}

/** Adds one cover photo to a batch and queues it for reading. `preset` holds fields the reader chose before the shot. */
function addScanPhoto(sessionId: string, photo: unknown, name: unknown, ocrCopy: unknown, preset: ScanFields = {}): ScanItem {
  const { store: inbox, pipeline: queue } = services();
  inbox.get(sessionId);
  const id = scanId();
  const fields = dropEmpty(preset);
  const edited = FIELD_KEYS.filter(key => fields[key] !== undefined);
  const item: ScanItem = {
    id, name: text(name, 200) || id, addedAt: new Date().toISOString(), status: 'queued', reasons: [], fields, confidence: 0,
    photo: savePhoto(sessionId, photo, 'cover', id), ocrPath: ocrCopy ? savePhoto(sessionId, ocrCopy, 'ocr', id).path : undefined,
    ...(edited.length ? { edited } : {}),
  };
  inbox.update(sessionId, session => { session.items.push(item); });
  queue.enqueue(sessionId, id);
  broadcast(sessionId, item);
  return item;
}

/** The title or rights page of a scan already in the batch; the scan is read again with it. */
function addScanImprint(sessionId: string, itemId: string, photo: unknown): ScanItem {
  const { store: inbox, pipeline: queue } = services();
  const imprint = savePhoto(sessionId, photo, `imprint-${Date.now().toString(36)}`, itemId);
  const item = inbox.updateItem(sessionId, itemId, current => {
    if (current.status === 'filed') throw new Error('already-filed');
    if (current.imprint && current.imprint.path !== imprint.path && inbox.owns(current.imprint.path)) fs.rmSync(current.imprint.path, { force: true });
    current.imprint = imprint;
    current.status = 'queued';
  });
  queue.enqueue(sessionId, itemId, true);
  broadcast(sessionId, item);
  return item;
}

/** KEY-640: the high-contrast OCR copy of a phone photo, made here because the phone page sends only the photo. */
function ocrCopyOf(bytes: Buffer): Buffer | undefined {
  try {
    const image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return undefined;
    const { width, height } = image.getSize();
    const bitmap = Buffer.from(image.toBitmap());
    for (let at = 0; at + 3 < bitmap.length; at += 4) { const blue = bitmap[at]; bitmap[at] = bitmap[at + 2]; bitmap[at + 2] = blue; } // BGRA to RGBA
    ocrPixels(new Uint8ClampedArray(bitmap.buffer, bitmap.byteOffset, bitmap.length));
    return nativeImage.createFromBitmap(bitmap, { width, height }).toJPEG(90);
  } catch (error) {
    console.warn('[book-scanner] OCR copy of a phone photo failed:', error);
    return undefined;
  }
}

/** KEY-640: the phone link of the open batch (one at a time). */
let phoneLink: PhoneLink | null = null;
let phoneSessionId: string | null = null;

/** Only the live harness may keep the phone link on this computer (no firewall prompt, no network exposure). */
const phoneHostOverride = () => process.env.BAGLIB_PHONE_LINK_HOST === '127.0.0.1' ? '127.0.0.1' : undefined;

async function startPhoneLink(sessionId: string, requested?: string): Promise<PhoneLinkStart> {
  const { store: inbox } = services();
  inbox.get(sessionId);
  const addresses = lanAddresses();
  const override = phoneHostOverride();
  const host = override ?? (requested && addresses.some(entry => entry.address === requested) ? requested : addresses[0]?.address);
  if (!host) return { ok: false, reason: 'no-network', addresses };
  await stopPhoneLink();
  const link = new PhoneLink({
    page: (nonce, acceptLanguage) => phonePage({ nonce, acceptLanguage, sessionName: inbox.get(sessionId).name }),
    sessionName: () => inbox.get(sessionId).name,
    addPhoto: (bytes, options: PhoneScanOptions) => {
      const preset: ScanFields = cleanFields({ seriesTitle: options.seriesTitle, volumeNumber: options.volumeNumber, totalVolumes: options.totalVolumes });
      return addScanPhoto(sessionId, bytes, `phone-${new Date().toISOString().slice(11, 19).replace(/:/gu, '')}.jpg`, ocrCopyOf(bytes), preset);
    },
    addImprint: (itemId, bytes) => addScanImprint(sessionId, itemId, bytes),
    getItem: itemId => inbox.get(sessionId).items.find(entry => entry.id === itemId),
    onChange: listener => {
      const relay = (changed: string, item: ScanItem | null) => { if (changed === sessionId && item) listener(item); };
      changeListeners.add(relay);
      return () => { changeListeners.delete(relay); };
    },
    onStopped: () => {
      if (phoneLink !== link) return;
      phoneLink = null;
      phoneSessionId = null;
      for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send('book-scanner:phone-stopped', { sessionId, idle: true });
    },
  });
  try {
    const url = await link.start(host);
    phoneLink = link;
    phoneSessionId = sessionId;
    const code = encodeQr(url);
    return { ok: true, url, address: host, addresses, qr: { path: qrSvgPath(code), size: code.size + 8 } };
  } catch (error) {
    console.warn('[book-scanner] phone link failed to start:', error);
    return { ok: false, reason: 'start-failed', addresses };
  }
}

async function stopPhoneLink(): Promise<void> {
  const link = phoneLink;
  phoneLink = null;
  phoneSessionId = null;
  await link?.stop();
}

/** Whether the AI add-on is on; set when the IPC is registered. */
let aiAddonEnabled: () => boolean = () => false;
/** Gemini sees the photo at most this large: enough for cover print, fewer tokens on the free tier. */
const VISION_LONG_EDGE = 1280;

function visionImage(file: string): { mimeType: string; data: string } {
  let image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new AiOperationError('invalid-request');
  const { width, height } = image.getSize();
  const scale = Math.min(1, VISION_LONG_EDGE / Math.max(width, height));
  if (scale < 1) image = image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' });
  return { mimeType: 'image/jpeg', data: image.toJPEG(85).toString('base64') };
}

/** KEY-629: Gemini reads the cover with the reader's own key, only when AI is on, Gemini is chosen and sending is allowed. */
async function readCoverWithGemini(photo: string, imprint?: string): Promise<ScanFields> {
  if (!aiAddonEnabled()) throw new AiOperationError('ai-disabled');
  const saved = AIResearchService.getInstance().getSettings();
  if (saved.enabled !== true) throw new AiOperationError('ai-disabled');
  const key = visionKey(saved);
  if (!key) throw new AiOperationError('not-configured');
  if (!visionConsented(saved)) throw new AiOperationError('permission-denied');
  // Gemini for this call only; the reader's main provider (Groq, Ollama…) is untouched.
  const settings = { ...saved, provider: 'gemini' as const, geminiApiKey: key, geminiModel: visionModel(saved.geminiModel), remoteConsent: 'gemini' };
  const images = [visionImage(photo), ...(imprint ? [visionImage(imprint)] : [])];
  const answer = await AIProviderService.getInstance().generateChatCompletion({
    systemPrompt: VISION_PROMPT,
    userPrompt: imprint ? 'The first photo is the cover, the second the title or rights page of the same book.' : 'The photo is the cover of one book.',
    temperature: 0, schema: VISION_SCHEMA, images,
  }, settings);
  return visionFields(JSON.parse(answer.replace(/^```(?:json)?\s*|\s*```$/gu, '')));
}

export function scannerDeps(): ScanDeps {
  return {
    vision: readCoverWithGemini,
    visionErrorCode: error => error instanceof SyntaxError ? 'provider-error' : aiOperationErrorCode(error),
    async ocr(file) {
      const page = await ocrService.recognizeImage(file, 1, 'auto', readPreferredEngine(settingsRepository));
      return { lines: (page.lines ?? []).map(line => ({ text: line.text, height: line.bbox.height, y: line.bbox.y })), engine: page.engine };
    },
    isbnFromText: value => textIsbnScannerService.scanText(value).isbn,
    editionFromText(value) {
      const found = parseEditionFromText(value);
      if (!found.editionLabel && !found.extractedPublisher) return undefined;
      return { label: found.editionLabel ?? undefined, number: found.editionNumber ?? undefined, publisher: found.extractedPublisher ?? undefined };
    },
    async lookup(query): Promise<CatalogueMatch | null> {
      const result = await bibliographicMetadataService.discoverBook({ title: query.title, author: query.author, isbn: query.isbn });
      const work = result.matchedWork;
      if (!work) return null;
      const wanted = normalIsbn(query.isbn);
      const edition = wanted ? work.editions.find(entry => [entry.isbn, entry.isbn10, entry.isbn13].some(value => value && normalIsbn(value) === wanted)) : undefined;
      const byIsbn = Boolean(edition);
      const year = edition?.publishDate ? Number(/\d{4}/u.exec(edition.publishDate)?.[0]) || undefined : undefined;
      // Edition details (publisher, year, pages, description) are used only when the catalogue matched this very edition
      // by ISBN; title matches often return another edition or an uploader's note.
      return {
        title: work.title, authors: work.authors?.length ? work.authors : undefined, translators: result.translators?.length ? result.translators : undefined,
        publisher: byIsbn ? edition?.publisher : undefined, publicationYear: byIsbn ? year : undefined,
        language: result.language, isbn: byIsbn ? query.isbn : undefined, description: byIsbn ? work.description : undefined,
        pagesCount: byIsbn ? edition?.pagesCount ?? edition?.pages : undefined,
        coverUrl: edition?.coverUrl ?? result.coverUrl, provider: result.provenance.providerUsed, byIsbn,
      };
    },
    async fetchCover(query) {
      const result = await coverFetchService.fetchAndCacheCover({ coverUrl: query.coverUrl, isbn: query.isbn, title: query.title, author: query.author });
      return result.success ? result.localPath : undefined;
    },
    imageSize,
    shamela,
    async findDuplicate(fields) {
      if (!fields.title && !fields.isbn) return undefined;
      const result = await DuplicateDetectorService.getInstance().checkDuplicate({ filePath: '', title: fields.title, author: fields.authors?.[0], isbn: fields.isbn });
      const work = result.existingWork;
      if (!work || result.matchType === 'none') return undefined;
      // A different volume of the same set is not a duplicate.
      if (volumeKey(work.volumeNumber) !== volumeKey(fields.volumeNumber)) return undefined;
      return { workId: work.id, title: work.title, physical: work.bookType === 'physical' || work.bookType === 'hybrid', volumeNumber: work.volumeNumber ? String(work.volumeNumber) : undefined, how: result.matchType === 'same_edition' ? 'isbn' : 'title' };
    },
  };
}

function services(): { store: ScanStore; pipeline: ScanPipeline } {
  store ??= new ScanStore(path.join(app.getPath('userData'), 'book-scanner'));
  pipeline ??= new ScanPipeline(store, scannerDeps(), broadcast);
  return { store, pipeline };
}

/** Re-judges a scan after the reader changed it, without searching again. */
function rejudge(item: ScanItem): void {
  if (item.status === 'filed' || item.status === 'skipped' || item.status === 'queued' || item.status === 'reading' || item.status === 'searching') return;
  const judgement = judgeScan({
    readTitle: item.fields.title, readAuthor: item.fields.authors?.[0], lineCount: item.readLines?.length ?? 0,
    // The reader's own corrections count as the second piece of evidence.
    matchedBy: item.edited?.includes('title') ? 'isbn' : item.matchedBy, matchTitle: item.fields.title, matchAuthor: item.fields.authors?.[0],
    duplicate: item.duplicate, keepDuplicate: item.keepDuplicate, fields: item.fields,
  });
  item.status = judgement.status;
  item.reasons = judgement.reasons;
}

export function registerBookScannerIpc(isAiEnabled: () => boolean = () => false): void {
  aiAddonEnabled = isAiEnabled;
  app.on('before-quit', () => { void stopPhoneLink(); });
  ipcMain.handle('book-scanner:list-sessions', event => { authorize(event); return services().store.list(); });

  ipcMain.handle('book-scanner:create-session', (event, name: unknown, stamp: unknown, defaultCover: unknown, vision: unknown) => {
    authorize(event);
    const label = text(name, 120) || new Date().toLocaleDateString();
    const { store: inbox } = services();
    const created = inbox.create(label, cleanStamp(stamp as ScanStamp), defaultCover === 'photo' ? 'photo' : 'online');
    return vision === true ? inbox.update(created.id, session => { session.vision = true; }) : created;
  });

  ipcMain.handle('book-scanner:get-session', (event, sessionId: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string') throw new Error('invalid-session');
    const { store: inbox, pipeline: queue } = services();
    const session = inbox.get(sessionId);
    queue.resume(sessionId);
    return session;
  });

  ipcMain.handle('book-scanner:update-session', (event, sessionId: unknown, change: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string') throw new Error('invalid-session');
    const raw = (change && typeof change === 'object' ? change : {}) as { name?: unknown; stamp?: unknown; defaultCover?: unknown; vision?: unknown };
    return services().store.update(sessionId, session => {
      if (raw.name !== undefined) session.name = text(raw.name, 120) || session.name;
      if (raw.stamp !== undefined) session.stamp = cleanStamp(raw.stamp as ScanStamp);
      if (raw.defaultCover === 'online' || raw.defaultCover === 'photo') session.defaultCover = raw.defaultCover as CoverChoice;
      if (typeof raw.vision === 'boolean') session.vision = raw.vision;
    });
  });

  ipcMain.handle('book-scanner:remove-session', (event, sessionId: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string') throw new Error('invalid-session');
    if (phoneSessionId === sessionId) void stopPhoneLink();
    services().store.remove(sessionId);
    return true;
  });

  /** One photo (bytes of a JPEG the renderer prepared) and its high-contrast copy for OCR. */
  ipcMain.handle('book-scanner:add-photo', (event, sessionId: unknown, photo: unknown, name: unknown, ocrCopy: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string') throw new Error('invalid-session');
    return addScanPhoto(sessionId, photo, name, ocrCopy);
  });

  /** The title or rights page of a scan already in the inbox; the scan is read again with it. */
  ipcMain.handle('book-scanner:add-imprint', (event, sessionId: unknown, itemId: unknown, photo: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || typeof itemId !== 'string') throw new Error('invalid-request');
    return addScanImprint(sessionId, itemId, photo);
  });

  /** KEY-640: starts (or moves to another network) the phone link of a batch; returns its address and QR code. */
  ipcMain.handle('book-scanner:phone-start', async (event, sessionId: unknown, address: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string') throw new Error('invalid-session');
    return startPhoneLink(sessionId, typeof address === 'string' ? address : undefined);
  });

  ipcMain.handle('book-scanner:phone-stop', async event => {
    authorize(event);
    await stopPhoneLink();
    return true;
  });

  ipcMain.handle('book-scanner:update-item', (event, sessionId: unknown, itemId: unknown, change: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || typeof itemId !== 'string') throw new Error('invalid-request');
    const raw = (change && typeof change === 'object' ? change : {}) as { fields?: unknown; coverChoice?: unknown; keepDuplicate?: unknown; skipped?: unknown };
    const item = services().store.updateItem(sessionId, itemId, current => {
      if (raw.fields !== undefined) {
        const next = cleanFields(raw.fields);
        const touched = FIELD_KEYS.filter(key => JSON.stringify(next[key]) !== JSON.stringify(current.fields[key]));
        current.fields = next;
        current.edited = [...new Set([...(current.edited ?? []), ...touched])];
      }
      if (raw.coverChoice === 'online' || raw.coverChoice === 'photo') current.coverChoice = raw.coverChoice;
      if (typeof raw.keepDuplicate === 'boolean') current.keepDuplicate = raw.keepDuplicate;
      if (raw.skipped === true && current.status !== 'filed') current.status = 'skipped';
      else if (raw.skipped === false && current.status === 'skipped') current.status = 'review';
      rejudge(current);
    });
    broadcast(sessionId, item);
    return item;
  });

  /** Applies set details (series title, total volumes, author) to several scans at once. */
  ipcMain.handle('book-scanner:apply-set', (event, sessionId: unknown, itemIds: unknown, set: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || !Array.isArray(itemIds)) throw new Error('invalid-request');
    const values = cleanFields(set);
    const keys = (['seriesTitle', 'totalVolumes', 'authors', 'muhaqqiq', 'publisher', 'edition', 'yearLabel', 'publicationYear'] as const).filter(key => values[key] !== undefined);
    const session = services().store.update(sessionId, current => {
      for (const item of current.items) {
        if (!itemIds.includes(item.id) || item.status === 'filed') continue;
        for (const key of keys) (item.fields as Record<string, unknown>)[key] = values[key];
        item.edited = [...new Set([...(item.edited ?? []), ...keys])];
        rejudge(item);
      }
    });
    broadcast(sessionId, null);
    return session;
  });

  ipcMain.handle('book-scanner:search-again', (event, sessionId: unknown, itemId: unknown, readAgain: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || typeof itemId !== 'string') throw new Error('invalid-request');
    const { store: inbox, pipeline: queue } = services();
    const item = inbox.updateItem(sessionId, itemId, current => { if (current.status !== 'filed') current.status = 'queued'; });
    if (item.status === 'queued') queue.enqueue(sessionId, itemId, readAgain === true);
    broadcast(sessionId, item);
    return item;
  });

  ipcMain.handle('book-scanner:remove-item', (event, sessionId: unknown, itemId: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || typeof itemId !== 'string') throw new Error('invalid-request');
    const { store: inbox } = services();
    inbox.update(sessionId, session => {
      const item = session.items.find(entry => entry.id === itemId);
      if (!item || item.status === 'filed') return;
      session.items = session.items.filter(entry => entry !== item);
      for (const file of [item.photo.path, item.imprint?.path, item.ocrPath]) if (file && inbox.owns(file)) fs.rmSync(file, { force: true });
    });
    broadcast(sessionId, null);
    return true;
  });

  /** Files the given scans (or every ready one) into the library. */
  ipcMain.handle('book-scanner:file', async (event, sessionId: unknown, itemIds: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string') throw new Error('invalid-session');
    const { store: inbox } = services();
    const session = inbox.get(sessionId);
    const wanted = Array.isArray(itemIds) ? new Set(itemIds.filter((id): id is string => typeof id === 'string')) : null;
    const library = repo();
    const outcomes = [];
    for (const item of session.items) {
      const chosen = wanted ? wanted.has(item.id) : item.status === 'ready';
      if (!chosen || item.status === 'filed' || item.status === 'skipped' || item.status === 'queued' || item.status === 'reading' || item.status === 'searching') continue;
      try {
        const outcome = await fileScan(library, item, session, coversFolder());
        outcomes.push(outcome);
        if (outcome.workId) inbox.updateItem(sessionId, item.id, current => { current.status = 'filed'; current.filedWorkId = outcome.workId; });
      } catch (error) {
        outcomes.push({ itemId: item.id, added: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
    broadcast(sessionId, null);
    return outcomes;
  });

  ipcMain.handle('book-scanner:switch-cover', async (event, sessionId: unknown, itemId: unknown, choice: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || typeof itemId !== 'string' || (choice !== 'online' && choice !== 'photo')) throw new Error('invalid-request');
    const { store: inbox } = services();
    const item = inbox.updateItem(sessionId, itemId, current => { current.coverChoice = choice; });
    if (item.status === 'filed') await switchFiledCover(repo(), item, inbox.get(sessionId), coversFolder());
    broadcast(sessionId, item);
    return item;
  });

  ipcMain.handle('book-scanner:find-digital', async (event, sessionId: unknown, itemId: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || typeof itemId !== 'string') throw new Error('invalid-request');
    const { store: inbox } = services();
    const current = inbox.get(sessionId).items.find(item => item.id === itemId);
    if (!current) throw new Error('scan-not-found');
    let candidates: Awaited<ReturnType<typeof findDigitalCopies>> = [];
    let error: string | undefined;
    try { candidates = await findDigitalCopies(current.fields, { shamela, getJson }); } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    const item = inbox.updateItem(sessionId, itemId, entry => { entry.digital = { candidates, searchedAt: new Date().toISOString(), attached: entry.digital?.attached, error }; });
    broadcast(sessionId, item);
    return item;
  });

  /** Downloads the chosen digital copy and attaches it to the filed book (physical → physical and digital). */
  ipcMain.handle('book-scanner:attach-digital', async (event, sessionId: unknown, itemId: unknown, candidateId: unknown) => {
    authorize(event);
    if (typeof sessionId !== 'string' || typeof itemId !== 'string' || typeof candidateId !== 'string') throw new Error('invalid-request');
    const { store: inbox } = services();
    const item = inbox.get(sessionId).items.find(entry => entry.id === itemId);
    const candidate = item?.digital?.candidates.find(entry => entry.id === candidateId);
    if (!item?.filedWorkId || !candidate) throw new Error('not-filed');
    const library = repo();
    const existing = await library.getById(item.filedWorkId);
    if (!existing) throw new Error('book-not-found');
    const folder = path.join(app.getPath('userData'), 'managed_books');
    const base = `${(existing.title || 'book').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().slice(0, 50) || 'book'}_${existing.id.slice(0, 8)}`;
    let filePath: string;
    let format: 'PDF' | 'EPUB';
    if (candidate.provider === 'shamela' && candidate.shamelaId) {
      shamelaService ??= new ShamelaBooksService(shamelaFile());
      const result = await shamelaService.download(candidate.shamelaId, folder);
      if (!result.success || !result.filePath) throw new Error(`shamela-${result.error ?? 'failed'}`);
      filePath = result.filePath;
      format = 'EPUB';
    } else {
      const source = candidate.provider === 'internetarchive'
        ? await archiveFileUrl(candidate.id.replace(/^internetarchive:/u, ''), getJson)
        : candidate.downloadUrl ? { url: candidate.downloadUrl, format: (candidate.format === 'PDF' ? 'PDF' : 'EPUB') as 'PDF' | 'EPUB' } : null;
      if (!source) throw new Error('no-file');
      format = source.format;
      filePath = path.join(folder, `${base}.${format.toLowerCase()}`);
      await downloadDigital(source.url, filePath);
    }
    await library.updateBook({ ...existing, filePath, digitalFormat: format, bookType: 'hybrid' } as BookItemInput);
    const updated = inbox.updateItem(sessionId, itemId, entry => { if (entry.digital) entry.digital.attached = candidateId; });
    broadcast(sessionId, updated);
    return updated;
  });

}

/** For the live harness and tests: resolves once every queued scan is read. */
export function bookScannerIdle(): Promise<void> {
  return pipeline?.idle() ?? Promise.resolve();
}

export type { ScanSession };
