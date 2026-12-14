import { app } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ModestyResult } from '../../../shared/modesty';
import type { PagePicture } from '../../../shared/reader-picture';

/**
 * KEY-638: what the modesty filter found on each page of a PDF is remembered, so a book opened again is covered at
 * once instead of being checked again. Kept in one file in BagLib's data folder (no database change); a document is
 * known by its address, size and change time, so an edited file is checked again.
 */
export type PageRecord = { pictures: PagePicture[]; results: ModestyResult[] };
type Memory = { v: 1; docs: Record<string, { used: number; pages: Record<string, PageRecord> }> };

const MAX_DOCS = 400;
const MAX_PICTURES = 400;
let memory: Memory | null = null;
let saveTimer: NodeJS.Timeout | null = null;
let saveChain: Promise<void> = Promise.resolve();
const file = () => path.join(app.getPath('userData'), 'modesty-pdf-memory.json');

function load(): Memory {
  if (memory) return memory;
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8')) as Memory;
    memory = parsed?.v === 1 && parsed.docs && typeof parsed.docs === 'object' ? parsed : { v: 1, docs: {} };
  } catch { memory = { v: 1, docs: {} }; }
  return memory;
}

function save(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const docs = Object.entries(load().docs).sort((a, b) => b[1].used - a[1].used).slice(0, MAX_DOCS);
    memory = { v: 1, docs: Object.fromEntries(docs) };
    const payload = JSON.stringify(memory);
    const target = file();
    saveChain = saveChain.then(async () => {
      try {
        await fs.promises.writeFile(`${target}.tmp`, payload);
        await fs.promises.rename(`${target}.tmp`, target);
      } catch (error) {
        console.warn('[baglib:modesty] PDF memory not saved:', error);
      }
    });
  }, 2000);
  saveTimer.unref?.();
}

/** The local file behind a reader address (local-pdf:// or baglib-asset://), if there is one. */
export function localFileOf(address: string): string | null {
  const raw = address.replace(/^(baglib-asset|local-pdf):\/\//i, '').split(/[?#]/)[0];
  if (raw === address) return null;
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { /* as is */ }
  decoded = decoded.replace(/^\/+/, '');
  const candidate = /^[a-zA-Z]:[\\/]/.test(decoded) ? path.normalize(decoded) : /^[a-zA-Z][\\/]/.test(decoded) ? path.normalize(`${decoded[0]}:${decoded.slice(1)}`) : path.normalize(`/${decoded}`);
  return fs.existsSync(candidate) ? candidate : null;
}

export function documentKey(address: string, settingsKey: string): string | null {
  if (typeof address !== 'string' || !address || address.length > 8192 || typeof settingsKey !== 'string' || settingsKey.length > 512) return null;
  let stamp = '';
  const local = localFileOf(address);
  if (local) { try { const s = fs.statSync(local); stamp = `${s.size}:${Math.round(s.mtimeMs)}`; } catch { /* unknown */ } }
  return createHash('sha1').update(`${address}\n${stamp}\n${settingsKey}`).digest('hex');
}

const isBox = (b: unknown) => !!b && typeof b === 'object' && ['x', 'y', 'w', 'h'].every(k => Number.isFinite((b as Record<string, unknown>)[k]));
const isPicture = (p: unknown) => !!p && typeof p === 'object' && ['index', 'x', 'y', 'width', 'height'].every(k => Number.isFinite((p as Record<string, unknown>)[k]));
const isResult = (r: unknown) => !!r && typeof r === 'object' && ['clear', 'face', 'nsfw'].includes((r as ModestyResult).verdict) && Array.isArray((r as ModestyResult).boxes) && (r as ModestyResult).boxes.every(isBox);

export function recallDocument(address: string, settingsKey: string): Record<string, PageRecord> {
  const key = documentKey(address, settingsKey);
  const doc = key ? load().docs[key] : undefined;
  if (!doc) return {};
  doc.used = Date.now();
  save();
  return doc.pages;
}

export function rememberPage(address: string, settingsKey: string, page: number, record: unknown): boolean {
  const key = documentKey(address, settingsKey);
  const value = record as PageRecord;
  if (!key || !Number.isInteger(page) || page < 1 || page > 100_000 || !value || !Array.isArray(value.pictures) || !Array.isArray(value.results)) return false;
  if (value.pictures.length > MAX_PICTURES || value.pictures.length !== value.results.length || !value.pictures.every(isPicture) || !value.results.every(isResult)) return false;
  const docs = load().docs;
  const doc = docs[key] ??= { used: Date.now(), pages: {} };
  doc.used = Date.now();
  doc.pages[String(page)] = {
    pictures: value.pictures.map(p => ({ index: p.index, x: p.x, y: p.y, width: p.width, height: p.height, pixelWidth: p.pixelWidth, pixelHeight: p.pixelHeight })),
    results: value.results.map(r => ({ verdict: r.verdict, width: r.width, height: r.height, boxes: r.boxes.map(b => ({ x: b.x, y: b.y, w: b.w, h: b.h, score: Number(b.score) || 0, cls: Number(b.cls) || 0 })) })),
  };
  save();
  return true;
}
