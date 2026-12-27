/**
 * KEY-626..KEY-633, KEY-854: the paper books of the "Add material" window (add-on `bookScanner`).
 *
 * The phone sends the covers one after another. The window cuts each cover out of its photo; here it is read, looked up and
 * joined with a free digital copy in the background. Books reach the library only when the reader adds them.
 */
import { app, BrowserWindow, ipcMain, nativeImage, safeStorage, type IpcMainInvokeEvent } from 'electron';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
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
import { ScanStore } from '../services/book-scanner/scan-store';
import { ScanPipeline, type CatalogueMatch, type ScanDeps } from '../services/book-scanner/scan-pipeline';
import { fileScan } from '../services/book-scanner/scan-filing';
import { archiveFileUrl, findDigitalCopies, surestCopy } from '../services/book-scanner/scan-digital';
import { picturesLike } from '../services/book-scanner/photo-search';
import { SAME_COVER, coversLike, pictureBytes, searchCovers, type Decode, type LikedPicture } from '../services/book-scanner/cover-search';
import { startPhoneCamera, stopPhoneCamera } from '../services/phone-camera/phone-camera';
import { isbn10ToIsbn13 } from '../../shared/validators/metadata-validator';
import { AIResearchService } from '../services/ai/ai-research.service';
import { AIProviderService } from '../services/ai/ai-provider.service';
import { AiOperationError, aiOperationErrorCode } from '../../shared/ai-errors';
import {
  dropEmpty, judgeScan, matchKey, scanId, usableOnlineCover, VISION_PROMPT, VISION_SCHEMA, visionConsented, visionFields, visionKey, visionModel, volumeKey,
  type CoverChoice, type DigitalCandidate, type OtherPerson, type ScanCover, type ScanField, type ScanFields, type ScanItem, type ScanSession, type ShamelaEntry,
} from '../../shared/book-scanner';
import { FIRST_CHOICES, beingRead, canAdd, changeBook, changeRow, freeCopy, inList, unnamed, type BookChange, type BookChoices, type BooksAdded, type PaperBooks, type RowPlace } from '../../shared/paper-books';
import { orderPhotos, photoTaken } from '../../shared/document-scan';
import { shelfNumber } from '../../shared/shelf-place';
import type { BookItemInput } from '../../shared/types/work';
import { ocrPixels } from '../../shared/scan-photo-pixels';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { justAdded, ownFilesFolder } from './add-material';

const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_DIGITAL_BYTES = 300 * 1024 * 1024;
const FIELD_KEYS: readonly ScanField[] = ['title', 'subtitle', 'authors', 'muhaqqiq', 'translators', 'publisher', 'edition', 'editionNumber', 'publicationYear', 'yearLabel', 'language', 'isbn', 'seriesTitle', 'volumeNumber', 'totalVolumes', 'description', 'pagesCount', 'workTypeId', 'categoryId', 'others', 'tags', 'authorBio', 'condition', 'purchaseDate', 'price'];
const ROLES: readonly OtherPerson['role'][] = ['translator', 'editor', 'commentator', 'advisor', 'scribe', 'co_author'];
const CHOICES = 'bookScanner.choices', PHOTO_KEY = 'bookScanner.photoSearchKey';

const authorize = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
};

const text = (value: unknown, max = 500) => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim().slice(0, max) || undefined : undefined;
const names = (value: unknown, most = 10) => Array.isArray(value) ? value.map(entry => text(entry, 200)).filter((entry): entry is string => Boolean(entry)).slice(0, most) : undefined;
const people = (value: unknown) => Array.isArray(value) ? (value as Partial<OtherPerson>[]).flatMap(person => { const name = text(person?.name, 200), role = ROLES.find(entry => entry === person?.role); return name && role ? [{ name, role }] : []; }).slice(0, 12) : undefined;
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
    others: people(raw.others), tags: names(raw.tags, 30), authorBio: text(raw.authorBio, 4000), condition: ['mint', 'good', 'fair', 'poor', 'antique'].find(entry => entry === raw.condition),
    purchaseDate: typeof raw.purchaseDate === 'string' && /^\d{4}-\d\d-\d\d$/u.test(raw.purchaseDate) ? raw.purchaseDate : undefined, price: text(raw.price, 30),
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
  // Free libraries may be slow, but one that sends nothing for a minute has given up; the next book must not wait for it.
  const quiet = new AbortController(), wait = () => setTimeout(() => quiet.abort(new Error('download-stalled')), 60_000);
  let timer = wait();
  try {
    const response = await fetch(url, { headers: { 'User-Agent': BAGLIB_USER_AGENT }, redirect: 'follow', signal: quiet.signal });
    if (!response.ok || !response.body) throw new Error(`download-failed-${response.status}`);
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_DIGITAL_BYTES) throw new Error('too-large');
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      total += chunk.length;
      if (total > MAX_DIGITAL_BYTES) throw new Error('too-large');
      chunks.push(Buffer.from(chunk));
      clearTimeout(timer);
      timer = wait();
    }
    const data = Buffer.concat(chunks);
    const head = data.subarray(0, 4).toString('latin1');
    if (head !== '%PDF' && !head.startsWith('PK')) throw new Error('not-a-book-file');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  } finally { clearTimeout(timer); }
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

const listeners = new Set<() => void>();
const tellAll = (channel: string, value: unknown) => { for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(channel, value); };
/** The window shows the list as it is now, and the phone its number. */
function tell(sessionId: string): ScanSession {
  const session = services().store.get(sessionId);
  tellAll('book-scanner:changed', session);
  for (const listener of listeners) listener();
  return session;
}

function savePicture(sessionId: string, bytes: unknown, name: string) {
  const { store: inbox } = services();
  const buffer = bytes instanceof ArrayBuffer || bytes instanceof Uint8Array ? Buffer.from(bytes as ArrayBuffer) : null;
  if (!buffer || buffer.length < 100 || buffer.length > MAX_PHOTO_BYTES || buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new Error('invalid-photo'); // JPEG only, as the window and the phone make it
  const file = path.join(inbox.photosFolder(sessionId), `${name}.jpg`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  return { path: file, size: imageSize(file) };
}
const letGo = (file: string | undefined) => { if (file && services().store.owns(file)) fs.rmSync(file, { force: true }); };

// ---- Covers on the web (KEY-865)

const decode: Decode = (bytes, width, height) => {
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return null;
  return width && height ? { data: image.resize({ width, height, quality: 'best' }).toBitmap(), width, height } : { data: new Uint8Array(0), ...image.getSize() };
};
const findCovers = async (photo: string, fields: ScanFields) => coversLike(await readFile(photo), await searchCovers(fields.title, fields.authors?.[0]), decode);
/** The large copy of a picture that was found small, when there is one with the same shape; kept with the photos of the list. */
async function keepCover(sessionId: string, itemId: string, picture: LikedPicture): Promise<ScanCover> {
  const large = picture.full === picture.small ? null : await pictureBytes(picture.full), size = large && decode(large), shape = picture.width / picture.height;
  const best = large && size && size.width > picture.width && Math.abs(size.width / size.height - shape) < 0.05 ? large : picture.bytes;
  let image = nativeImage.createFromBuffer(best);
  const { width, height } = image.getSize(), scale = Math.min(1, 1600 / Math.max(width, height));
  if (scale < 1) image = image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' });
  return { ...savePicture(sessionId, image.toJPEG(90), `${itemId}-online-${Date.now().toString(36)}`), source: picture.source };
}
/** What was found for a book whose details are open, until the reader picks one. */
let offered: { item: string; pictures: LikedPicture[] } = { item: '', pictures: [] };

/** A cover has come. It is read as soon as the window has cut it out of its photo. */
function addCover(sessionId: string, photo: Uint8Array | ArrayBuffer, name: string): ScanItem {
  const id = scanId();
  const item: ScanItem = { id, name: name || id, addedAt: new Date().toISOString(), status: 'queued', fresh: true, reasons: [], fields: {}, confidence: 0, photo: savePicture(sessionId, photo, `${id}-photo`) };
  services().store.update(sessionId, session => { session.items.push(item); });
  return item;
}

/** The cover of a book in the list, photographed again: what the reader typed stays, everything read from the first photo goes. */
function retakeCover(sessionId: string, itemId: string, photo: Uint8Array): ScanItem {
  const { store: inbox } = services(), fresh = savePicture(sessionId, photo, `${itemId}-photo-${Date.now().toString(36)}`);
  return inbox.updateItem(sessionId, itemId, item => {
    if (!inList(item)) throw new Error('already-filed');
    for (const old of [item.photo, item.raw, item.onlineCover]) letGo(old?.path);
    letGo(item.ocrPath);
    const fields = Object.fromEntries(Object.entries(item.fields).filter(([name]) => item.edited?.includes(name as ScanField))) as ScanFields;
    Object.assign(item, { photo: fresh, fresh: true, cut: (item.cut ?? 0) + 1, status: 'queued', reasons: [], confidence: 0, fields } satisfies Partial<ScanItem>);
    for (const old of ['raw', 'crop', 'ocrPath', 'onlineCover', 'readLines', 'readBy', 'matchedBy', 'matchProvider', 'duplicate', 'digital'] as const) delete item[old];
    if (item.coverChoice === 'online') delete item.coverChoice;
  });
}
/** Its cover is cut out of the photo again, as the reader wants it. */
function cutAgain(item: ScanItem, crop: NonNullable<ScanItem['crop']>): void { item.crop = crop; item.fresh = true; item.cut = (item.cut ?? 0) + 1; }

/** The title page of a book in the list; the book is read again with it. */
function addTitlePage(sessionId: string, itemId: string, photo: Uint8Array): ScanItem {
  const { store: inbox, pipeline: queue } = services();
  const page = savePicture(sessionId, photo, `${itemId}-title-${Date.now().toString(36)}`);
  const item = inbox.updateItem(sessionId, itemId, current => {
    if (!inList(current)) throw new Error('already-filed');
    letGo(current.imprint?.path);
    current.imprint = page;
    current.status = 'queued';
  });
  if (!item.fresh) queue.enqueue(sessionId, itemId, true);
  return item;
}

/** KEY-640: a copy with high contrast for reading, because light print on a dark cover reads badly otherwise. */
function ocrCopyOf(file: string): Buffer | undefined {
  try {
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) return undefined;
    const { width, height } = image.getSize();
    const bitmap = Buffer.from(image.toBitmap());
    for (let at = 0; at + 3 < bitmap.length; at += 4) { const blue = bitmap[at]; bitmap[at] = bitmap[at + 2]; bitmap[at + 2] = blue; } // BGRA to RGBA
    ocrPixels(new Uint8ClampedArray(bitmap.buffer, bitmap.byteOffset, bitmap.length));
    return nativeImage.createFromBitmap(bitmap, { width, height }).toJPEG(90);
  } catch (error) {
    console.warn('[book-scanner] OCR copy failed:', error);
    return undefined;
  }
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
    async coverLike(item, fields) {
      const best = (await findCovers(item.photo.path, fields)).find(picture => picture.like >= SAME_COVER);
      const session = best && services().store.list().find(entry => entry.items.some(other => other.id === item.id));
      if (!best || !session) return undefined;
      const cover = await keepCover(session.id, item.id, best);
      // Too small to be better than the photo.
      if (cover.size && cover.size.width >= 300) return cover;
      letGo(cover.path);
      return undefined;
    },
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
  pipeline ??= new ScanPipeline(store, scannerDeps(), (sessionId, item) => { tell(sessionId); void lookForCopy(sessionId, item.id); });
  return { store, pipeline };
}

/** Re-judges a scan after the reader changed it, without searching again. */
function rejudge(item: ScanItem): void {
  if (!inList(item) || beingRead(item)) return;
  const judgement = judgeScan({
    readTitle: item.fields.title, readAuthor: item.fields.authors?.[0], lineCount: item.readLines?.length ?? 0,
    // The reader's own corrections count as the second piece of evidence.
    matchedBy: item.edited?.includes('title') ? 'isbn' : item.matchedBy, matchTitle: item.fields.title, matchAuthor: item.fields.authors?.[0],
    duplicate: item.duplicate, keepDuplicate: item.keepDuplicate, fields: item.fields,
  });
  item.status = judgement.status;
  item.reasons = judgement.reasons;
}

// ---- Free digital copies ----------------------------------------------------

let searching: Promise<unknown> = Promise.resolve(), bringing: Promise<unknown> = Promise.resolve(), closing = false;
const copyKey = (fields: ScanFields) => [fields.title, fields.authors?.[0], fields.volumeNumber].map(part => matchKey(part)).join('|');

/** Looks for a free digital copy of a book in the list, one book after another. */
function lookForCopy(sessionId: string, itemId: string): Promise<unknown> {
  const { store: inbox } = services();
  const wanted = () => {
    const session = inbox.read(sessionId), item = session?.items.find(entry => entry.id === itemId);
    // Added before its copy was looked for: the copy follows it.
    const added = item?.status === 'filed' && item.filedWorkId && !item.joined && !item.skipDigital && !item.digital;
    if (!session?.digital || !item || !inList(item) && !added || beingRead(item) || unnamed(item) || item.digital?.for === copyKey(item.fields)) return null;
    // The volumes of one set share one text: the first of them brings it.
    const set = item.fields.volumeNumber && matchKey(item.fields.seriesTitle ?? item.fields.title);
    return set && session.items.some(other => other !== item && other.fields.volumeNumber && matchKey(other.fields.seriesTitle ?? other.fields.title) === set && other.digital?.candidates.length) ? null : item.fields;
  };
  if (!wanted()) return searching;
  return searching = searching.then(async () => {
    const fields = wanted();
    if (closing || !fields) return;
    const found = surestCopy(await findDigitalCopies(fields, { shamela, getJson }), fields);
    if (!inbox.read(sessionId)?.items.some(entry => entry.id === itemId)) return;
    inbox.updateItem(sessionId, itemId, entry => { entry.digital = { candidates: found ? [found] : [], searchedAt: new Date().toISOString(), for: copyKey(fields), wanted: !!found && entry.status === 'filed' && !entry.joined && !entry.skipDigital }; });
    tell(sessionId);
    if (inbox.read(sessionId)?.items.some(entry => entry.id === itemId && entry.digital?.wanted)) void bringCopies(sessionId);
  }).catch(error => console.warn('[book-scanner] digital copy not looked for:', error));
}

async function downloadCopy(copy: DigitalCandidate, title: string, id: string): Promise<{ filePath: string; format: 'PDF' | 'EPUB' }> {
  const folder = ownFilesFolder();
  if (copy.provider === 'shamela' && copy.shamelaId) {
    shamelaService ??= new ShamelaBooksService(shamelaFile());
    const result = await shamelaService.download(copy.shamelaId, folder);
    if (!result.success || !result.filePath) throw new Error(`shamela-${result.error ?? 'failed'}`);
    return { filePath: result.filePath, format: 'EPUB' };
  }
  const source = copy.provider === 'internetarchive' ? await archiveFileUrl(copy.id.replace(/^internetarchive:/u, ''), getJson)
    : copy.downloadUrl ? { url: copy.downloadUrl, format: (copy.format === 'PDF' ? 'PDF' : 'EPUB') as 'PDF' | 'EPUB' } : null;
  if (!source) throw new Error('no-file');
  const filePath = path.join(folder, `${title.replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().slice(0, 50) || 'book'}_${id.slice(0, 8)}.${source.format.toLowerCase()}`);
  await downloadDigital(source.url, filePath);
  return { filePath, format: source.format };
}

/** The free copies of books that were just added arrive after them; the paper book and its text are one book. */
function bringCopies(sessionId: string): Promise<unknown> {
  return bringing = bringing.then(async () => {
    const { store: inbox } = services(), brought: { workId: string; title: string }[] = [];
    for (const { id } of inbox.read(sessionId)?.items.filter(item => item.digital?.wanted) ?? []) {
      const now = () => inbox.read(sessionId)?.items.find(item => item.id === id && item.digital?.wanted && item.filedWorkId);
      const item = now(), copy = item?.digital?.candidates[0];
      if (closing) return;
      if (!item || !copy) continue;
      try {
        const library = repo(), { filePath, format } = await downloadCopy(copy, item.fields.title ?? 'book', item.filedWorkId!);
        const book = now() ? await library.getById(item.filedWorkId!) : null;
        // Taken back, or given a file of its own, while the copy was on its way.
        if (!book || book.filePath) { if (!getDatabase().prepare('SELECT 1 FROM file_source_detail WHERE file_path=?').get(filePath)) fs.rmSync(filePath, { force: true }); }
        else { await library.updateBook({ ...book, filePath, digitalFormat: format, bookType: 'hybrid' } as BookItemInput); brought.push({ workId: book.id, title: book.title }); }
        if (now()) inbox.updateItem(sessionId, id, entry => { entry.digital = { ...entry.digital!, wanted: false, attached: copy.id }; });
      } catch (error) {
        console.warn('[book-scanner] digital copy not brought:', error);
        if (now()) inbox.updateItem(sessionId, id, entry => { entry.digital = { ...entry.digital!, wanted: false, error: error instanceof Error ? error.message : String(error) }; });
      }
    }
    if (brought.length) tellAll('book-scanner:digital', brought);
  }).catch(error => console.warn('[book-scanner]', error));
}

// ---- The window ---------------------------------------------------------------

const choices = (): BookChoices => ({ ...FIRST_CHOICES, ...settingsRepository.get<Partial<BookChoices>>(CHOICES) });
const secure = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
function photoKey(): string | null {
  const kept = settingsRepository.get<string>(PHOTO_KEY);
  try { return kept && secure() ? safeStorage.decryptString(Buffer.from(kept, 'base64')) || null : null; } catch { return null; }
}
function geminiState(): PaperBooks['gemini'] {
  if (!aiAddonEnabled()) return 'none';
  const saved = AIResearchService.getInstance().getSettings();
  return saved.enabled !== true || !visionKey(saved) ? 'none' : visionConsented(saved) ? 'ready' : 'ask';
}

export function registerBookScannerIpc(isAiEnabled: () => boolean = () => false): void {
  aiAddonEnabled = isAiEnabled;
  const inbox = () => services().store;
  const key = (value: unknown): string => { if (typeof value !== 'string' || !/^[a-z0-9-]{8,64}$/iu.test(value)) throw new Error('invalid-request'); return value; };
  const handle = (name: string, work: (...input: unknown[]) => unknown) => ipcMain.handle(`book-scanner:${name}`, (event, ...input: unknown[]) => { authorize(event); return work(...input); });
  const alter = (sessionId: string, itemId: string, change: (item: ScanItem) => void) => { inbox().updateItem(sessionId, itemId, change); return tell(sessionId); };

  handle('open', (): PaperBooks => {
    inbox().tidy();
    let session = inbox().current();
    const kept = choices(), gemini = geminiState();
    if (!session) session = inbox().create(new Date().toISOString().slice(0, 10), {}, kept.defaultCover);
    if (session.row === undefined || !session.items.length) session = inbox().replace({ ...session, row: session.row ?? 0, defaultCover: kept.defaultCover, digital: kept.digital, vision: kept.vision && gemini === 'ready' });
    services().pipeline.resume(session.id);
    for (const item of session.items) void lookForCopy(session.id, item.id);
    return { session, gemini, photoSearch: !!photoKey() };
  });
  handle('set-choices', (rawId, raw) => {
    const id = key(rawId), wish = (raw ?? {}) as Partial<BookChoices>;
    const next: BookChoices = { defaultCover: wish.defaultCover === 'photo' ? 'photo' : 'online', digital: wish.digital !== false, vision: wish.vision === true };
    settingsRepository.set(CHOICES, next);
    inbox().update(id, session => { session.defaultCover = next.defaultCover; session.digital = next.digital; session.vision = next.vision && geminiState() === 'ready'; });
    const session = tell(id);
    if (next.digital) for (const item of session.items) void lookForCopy(id, item.id);
    return session;
  });
  handle('set-row', (rawId, raw) => {
    const row = (raw ?? {}) as RowPlace;
    const id = key(rawId);
    inbox().replace(changeRow(inbox().get(id), { room: text(row.room, 100), shelf: text(row.shelf, 100), first: shelfNumber(row.first) }));
    return tell(id);
  });
  handle('add-photos', (rawId, photos) => {
    const id = key(rawId);
    if (!Array.isArray(photos) || !photos.length || photos.length > 500) throw new Error('invalid-request');
    const given = (photos as { name?: unknown; modified?: unknown; bytes?: unknown }[]).map(photo => { if (!(photo?.bytes instanceof ArrayBuffer)) throw new Error('invalid-request'); return { bytes: photo.bytes, name: text(photo.name, 200) ?? '', modified: typeof photo.modified === 'number' ? photo.modified : 0, exif: photoTaken(new Uint8Array(photo.bytes)) }; });
    // The books stand on the shelf in the order they were photographed.
    for (const { index } of orderPhotos(given)) addCover(id, given[index].bytes, given[index].name);
    return tell(id);
  });
  handle('picture', async (rawId, itemId, which) => {
    const item = inbox().get(key(rawId)).items.find(entry => entry.id === itemId);
    const cover = which === 'online' ? item?.onlineCover : which === 'own' ? item?.own : which === 'raw' ? item?.raw ?? item?.photo : item?.photo;
    if (!cover) throw new Error('scan-not-found');
    const bytes = await readFile(cover.path);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  });
  handle('trimmed', (rawId, rawItem, cover, version) => {
    const id = key(rawId), itemId = key(rawItem), asked = inbox().get(id).items.find(entry => entry.id === itemId);
    // It was taken or trimmed again meanwhile: that one is on its way.
    if (!asked?.fresh || (asked.cut ?? 0) !== (version ?? 0)) return inbox().get(id);
    const cut = cover ? savePicture(id, cover, `${itemId}-cover-${Date.now().toString(36)}`) : null;
    inbox().updateItem(id, itemId, item => {
      if (cut) { if (item.raw) letGo(item.photo.path); else item.raw = item.photo; item.photo = cut; }
      const copy = ocrCopyOf(item.photo.path);
      if (copy) item.ocrPath = savePicture(id, copy, `${itemId}-ocr`).path;
      item.fresh = undefined;
    });
    services().pipeline.enqueue(id, itemId, true);
    return tell(id);
  });
  handle('change', (rawId, rawItem, raw) => {
    const id = key(rawId), itemId = key(rawItem), wish = (raw && typeof raw === 'object' ? raw : {}) as BookChange & Record<string, unknown>;
    const change: BookChange = {};
    if (wish.fields && typeof wish.fields === 'object') {
      const given = wish.fields as Record<string, unknown>, clean = cleanFields(given) as Record<string, unknown>;
      // A field that was emptied stays in the change without a value.
      change.fields = Object.fromEntries(FIELD_KEYS.filter(name => name in given).map(name => [name, clean[name]])) as ScanFields;
    }
    if (wish.place && typeof wish.place === 'object') {
      const place = wish.place;
      change.place = { ...('room' in place ? { room: text(place.room, 100) ?? '' } : {}), ...('shelf' in place ? { shelf: text(place.shelf, 100) ?? '' } : {}), ...('shelfNumber' in place ? { shelfNumber: shelfNumber(place.shelfNumber) ?? null } : {}) };
    }
    if (wish.coverChoice === 'online' || wish.coverChoice === 'photo' || wish.coverChoice === 'own') change.coverChoice = wish.coverChoice;
    if (typeof wish.keepDuplicate === 'boolean') change.keepDuplicate = wish.keepDuplicate;
    if (typeof wish.skipDigital === 'boolean') change.skipDigital = wish.skipDigital;
    let again = false;
    const session = alter(id, itemId, item => {
      if (!inList(item)) return;
      Object.assign(item, changeBook(item, change));
      again = wish.lookUp === true && !item.fresh && (!beingRead(item));
      if (again) item.status = 'queued'; else rejudge(item);
    });
    if (again) services().pipeline.enqueue(id, itemId, false);
    return session;
  });
  handle('choose-cover', (rawId, rawItem, picture) => {
    const id = key(rawId), itemId = key(rawItem), own = savePicture(id, picture, `${itemId}-own-${Date.now().toString(36)}`);
    return alter(id, itemId, item => { letGo(item.own?.path); item.own = own; item.coverChoice = 'own'; });
  });
  handle('search-by-photo', async (rawId, rawItem) => {
    const id = key(rawId), itemId = key(rawItem), apiKey = photoKey();
    const item = inbox().get(id).items.find(entry => entry.id === itemId);
    if (!apiKey || !item) throw new Error('invalid-request');
    const photo = visionImage(item.photo.path);
    let best: { path: string; size: { width: number; height: number } } | null = null;
    for (const coverUrl of (await picturesLike(photo.data, apiKey)).slice(0, 6)) {
      const found = await coverFetchService.fetchAndCacheCover({ coverUrl }), size = found.localPath ? imageSize(found.localPath) : undefined;
      if (found.success && found.localPath && size && usableOnlineCover(size) && (!best || size.width * size.height > best.size.width * best.size.height)) best = { path: found.localPath, size };
    }
    const cover = best;
    return { session: cover ? alter(id, itemId, entry => { entry.onlineCover = { ...cover, source: 'Google' }; entry.coverChoice = 'online'; }) : inbox().get(id), found: !!cover };
  });
  handle('remove', (rawId, rawItem) => alter(key(rawId), key(rawItem), item => { if (inList(item)) item.status = 'skipped'; }));
  handle('put-back', (rawId, rawItem) => {
    const id = key(rawId), itemId = key(rawItem);
    const session = alter(id, itemId, item => { if (item.status === 'skipped') { item.status = item.fresh || !item.readLines ? 'queued' : 'review'; rejudge(item); } });
    services().pipeline.resume(id);
    return session;
  });

  handle('add', async (rawId): Promise<BooksAdded> => {
    const id = key(rawId), library = repo(), answer: BooksAdded = { workIds: [], joined: [], failed: [], digital: 0 };
    // The places are taken from the list as it is before the first book leaves it.
    const session = structuredClone(inbox().get(id));
    for (const item of session.items.filter(canAdd)) {
      try {
        const done = await fileScan(library, item, session, coversFolder());
        if (!done.workId) throw new Error(done.error ?? 'failed');
        if (done.added) { justAdded.note({ workIds: [done.workId] }); answer.workIds.push(done.workId); } else answer.joined.push(done.workId);
        const copy = done.added && session.digital && !item.skipDigital && !!freeCopy(item);
        if (copy) answer.digital++;
        inbox().updateItem(id, item.id, entry => {
          entry.status = 'filed'; entry.filedWorkId = done.workId; entry.filedIn = session.row ?? 0; entry.error = undefined;
          entry.joined = done.added ? undefined : { cover: done.hadCover };
          if (entry.digital) entry.digital.wanted = copy;
        });
        if (done.added) void lookForCopy(id, item.id);
      } catch (error) {
        console.warn('[book-scanner] not added:', error);
        answer.failed.push(item.fields.title ?? item.name);
      }
    }
    tell(id);
    if (answer.digital) void bringCopies(id);
    return answer;
  });
  /** The books leave the library again and wait in the list. */
  handle('undo', (rawId, works) => {
    const id = key(rawId), db = getDatabase();
    if (!Array.isArray(works)) throw new Error('invalid-request');
    const items = inbox().get(id).items.filter(item => item.status === 'filed' && item.filedWorkId && works.includes(item.filedWorkId));
    db.transaction(() => {
      for (const { joined, filedWorkId } of items) {
        if (!joined) continue;
        const source = db.prepare('SELECT s.id FROM source s JOIN edition e ON e.id=s.edition_id JOIN physical_source_detail p ON p.source_id=s.id WHERE e.work_id=?').get(filedWorkId) as { id: string } | undefined;
        if (source) { db.prepare('DELETE FROM physical_source_detail WHERE source_id=?').run(source.id); db.prepare("UPDATE source SET source_type='digital' WHERE id=?").run(source.id); }
      }
    })();
    justAdded.undo(db, { workIds: items.filter(item => !item.joined).map(item => item.filedWorkId!) });
    inbox().update(id, session => { for (const item of session.items) if (items.includes(item)) { item.status = 'review'; item.filedWorkId = item.filedIn = item.joined = undefined; if (item.digital) item.digital.wanted = false; rejudge(item); } });
    tell(id);
  });

  handle('has-photo-key', () => !!photoKey());
  handle('set-photo-key', value => {
    if (value === null) { settingsRepository.set(PHOTO_KEY, null); return true; }
    const given = typeof value === 'string' ? value.trim() : '';
    if (!/^[\w-]{20,200}$/u.test(given) || !secure()) return false;
    settingsRepository.set(PHOTO_KEY, safeStorage.encryptString(given).toString('base64'));
    return true;
  });

  /** The pictures of an online cover, those most like the photo first. */
  handle('find-covers', async (rawId, rawItem) => {
    const id = key(rawId), itemId = key(rawItem), item = inbox().get(id).items.find(entry => entry.id === itemId);
    if (!item?.fields.title) return [];
    const pictures = (await findCovers(item.photo.path, item.fields)).slice(0, 8);
    offered = { item: itemId, pictures };
    return pictures.map(picture => ({ source: picture.source, picture: new Uint8Array(picture.bytes).buffer }));
  });
  handle('take-cover', async (rawId, rawItem, index) => {
    const id = key(rawId), itemId = key(rawItem), picture = offered.item === itemId && typeof index === 'number' ? offered.pictures[index] : undefined;
    if (!picture) throw new Error('invalid-request');
    const cover = await keepCover(id, itemId, picture);
    return alter(id, itemId, item => { letGo(item.onlineCover?.path); item.onlineCover = cover; item.coverChoice = 'online'; });
  });

  handle('phone-start', (rawId, address, lang) => {
    const id = key(rawId);
    inbox().get(id);
    const mine = () => { const session = inbox().get(id); return session.items.filter(item => inList(item) || item.status === 'filed' && item.filedIn === (session.row ?? 0)); };
    const small = (file: string) => { const image = nativeImage.createFromPath(file); return image.isEmpty() ? readFile(file) : Promise.resolve(image.resize({ height: 480, quality: 'good' }).toJPEG(82)); };
    return startPhoneCamera(id, 'covers', path.join(app.getPath('userData'), 'phone-camera'), {
      state: () => {
        const all = mine();
        return { count: all.length, again: null, shots: all.flatMap((item, i) => !inList(item) ? [] : [
          { id: item.id, n: i + 1, v: path.basename(item.photo.path) + (item.cut ?? 0), ready: !item.fresh, quad: item.crop?.quad ?? null },
          ...(item.imprint ? [{ id: item.id, n: i + 1, v: path.basename(item.imprint.path), ready: true, title: true }] : []),
        ]) };
      },
      addPhoto: (bytes, about) => {
        const known = about.again ? mine().find(item => item.id === about.again && inList(item)) : undefined;
        const item = !known ? addCover(id, bytes, about.name ?? '') : about.title ? addTitlePage(id, known.id, bytes) : retakeCover(id, known.id, bytes);
        tell(id);
        return item;
      },
      picture: (itemId, which) => {
        const item = mine().find(entry => entry.id === itemId), file = which === 'title' ? item?.imprint?.path : which === 'photo' ? (item?.raw ?? item?.photo)?.path : item?.photo.path;
        if (!file) throw new Error('scan-not-found');
        return which === 'thumb' ? small(file) : readFile(file);
      },
      alter: change => {
        const all = mine(), at = all.findIndex(item => item.id === change.id), item = all[at];
        if (change.do === 'restore') { alter(id, change.id, back => { if (back.status === 'skipped') { back.status = back.fresh || !back.readLines ? 'queued' : 'review'; rejudge(back); } }); services().pipeline.resume(id); return; }
        if (!item || !inList(item)) return;
        if (change.do === 'remove') alter(id, item.id, gone => { if (change.title) { letGo(gone.imprint?.path); delete gone.imprint; } else gone.status = 'skipped'; });
        else if (change.do === 'turn') alter(id, item.id, turned => cutAgain(turned, { quad: turned.crop?.quad ?? null, turn: ((turned.crop?.turn ?? 0) + 1) % 4 }));
        else if (change.do === 'trim') alter(id, item.id, cut => cutAgain(cut, { quad: change.quad, turn: cut.crop?.turn ?? 0 }));
        else if (change.do === 'is-title' && at > 0 && inList(all[at - 1])) {
          addTitlePage(id, all[at - 1].id, fs.readFileSync((item.raw ?? item.photo).path));
          alter(id, item.id, gone => { gone.status = 'skipped'; });
        }
      },
      onChange: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      onConnected: connected => tellAll('book-scanner:phone', { id, connected }),
      onStopped: () => tellAll('book-scanner:phone', { id, connected: false, stopped: true }),
    }, typeof address === 'string' ? address : undefined, lang === 'ar' ? 'ar' : 'en');
  });
  handle('phone-stop', () => stopPhoneCamera());

  confirmedQuitCleanup.registerDrain(async () => { closing = true; await stopPhoneCamera(); });
  // Copies that were still on their way when BagLib was closed.
  void app.whenReady().then(() => setTimeout(() => { try { for (const session of inbox().list()) if (session.items.some(item => item.digital?.wanted)) void bringCopies(session.id); } catch (error) { console.warn('[book-scanner]', error); } }, 30_000).unref());
}

/** For the live harness and tests: resolves once every queued scan is read. */
export function bookScannerIdle(): Promise<void> {
  return pipeline?.idle() ?? Promise.resolve();
}
