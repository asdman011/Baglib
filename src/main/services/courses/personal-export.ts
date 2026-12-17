import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import type { CourseProgress, CourseProviderId, CourseSnapshot } from '../../../shared/courses';

const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const MAX_ZIP_BYTES = 15 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 50;
const MAX_ZIP_UNPACKED_BYTES = 20 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function safeCourseUrl(rawUrl: unknown, slug: unknown, type: string, provider: CourseProviderId = 'coursera'): string | null {
  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {
      return null;
    }
    return null;
  }
  if (typeof slug === 'string' && slug.trim() && provider === 'coursera') {
    const clean = encodeURIComponent(slug.trim());
    if (type.toLowerCase().includes('specialization')) return `https://www.coursera.org/specializations/${clean}`;
    return `https://www.coursera.org/learn/${clean}`;
  }
  return null;
}

export function parseTimestamp(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value.trim());
    if (Number.isFinite(num) && num > 0 && /^\d+(\.\d+)?$/u.test(value.trim())) {
      return parseTimestamp(num);
    }
    const d = new Date(value.trim());
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function clampProgress(raw: unknown, completed: boolean): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
    return Math.round(Math.max(0, Math.min(100, pct)));
  }
  if (typeof raw === 'string' && raw.trim()) {
    const cleaned = raw.trim().replace(/%$/u, '');
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      const pct = num > 0 && num <= 1 && !raw.includes('%') ? num * 100 : num;
      return Math.round(Math.max(0, Math.min(100, pct)));
    }
  }
  return completed ? 100 : 0;
}

function asBool(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  if (typeof raw === 'string') {
    const v = raw.trim().toLowerCase();
    return v === 'true' || v === '1' || v === 'yes' || v === 'completed' || v === 'complete';
  }
  return false;
}

function pick(row: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(row, key) && row[key] !== undefined && row[key] !== null && row[key] !== '') {
      return row[key];
    }
  }
  return undefined;
}

function normalizeRow(raw: unknown, provider: CourseProviderId): CourseProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) throw new Error('invalid-export-file');
    const snake = k.replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase().replace(/[\s-]+/gu, '_');
    row[snake] = v;
  }

  const name = pick(row, ['name', 'course_name', 'content_name', 'title', 'course_title', 'course']);
  const slug = pick(row, ['slug', 'course_slug', 'content_slug']);
  const idRaw = pick(row, ['id', 'course_id', 'content_id', 'slug', 'course_slug', 'name', 'course_name', 'title']);
  if (typeof name !== 'string' || !name.trim()) return null;
  if (idRaw === undefined || (typeof idRaw !== 'string' && typeof idRaw !== 'number')) return null;

  const typeRaw = pick(row, ['type', 'course_type', 'content_type']);
  const type = typeof typeRaw === 'string' && typeRaw.trim() ? typeRaw.trim() : 'Course';
  const programRaw = pick(row, ['program', 'program_name', 'specialization', 'specialization_name']);
  const program = typeof programRaw === 'string' ? programRaw.trim() : '';

  const completedRaw = pick(row, ['completed', 'is_completed', 'status', 'completion_status']);
  const progressRaw = pick(row, [
    'progress', 'overall_progress', 'percent_complete', 'percentage',
    'completion_percentage', 'progress_percentage', 'course_progress',
  ]);
  const hasProgressOrStatus = completedRaw !== undefined || progressRaw !== undefined;
  if (!hasProgressOrStatus) return null;

  let completed = asBool(completedRaw);
  const progress = clampProgress(progressRaw, completed);
  if (progress >= 100) completed = true;

  const lastActivity = parseTimestamp(pick(row, [
    'last_activity', 'last_activity_at', 'last_activity_timestamp',
    'updated_at', 'completed_at', 'enrolled_at',
  ]));
  const url = safeCourseUrl(pick(row, ['url', 'course_url']), slug, type, provider);

  return {
    id: String(idRaw).trim().slice(0, 200),
    name: name.trim().slice(0, 300),
    type: type.slice(0, 80),
    program: program.slice(0, 200),
    progress,
    completed,
    lastActivity,
    url,
  };
}

export function mergeCourseProgress(courses: CourseProgress[]): CourseProgress[] {
  const byId = new Map<string, CourseProgress>();
  for (const item of courses) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }
    const bestProgress = Math.max(existing.progress, item.progress);
    const bestActivity =
      existing.lastActivity && item.lastActivity
        ? existing.lastActivity > item.lastActivity ? existing.lastActivity : item.lastActivity
        : existing.lastActivity ?? item.lastActivity;
    byId.set(item.id, {
      ...existing,
      name: existing.name || item.name,
      program: existing.program || item.program,
      progress: bestProgress,
      completed: existing.completed || item.completed || bestProgress >= 100,
      lastActivity: bestActivity,
      url: existing.url ?? item.url,
      ...(existing.imageUrl ?? item.imageUrl ? { imageUrl: existing.imageUrl ?? item.imageUrl } : {}),
    });
  }
  return [...byId.values()];
}

export function parseCsvRows(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/u, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map(h => h.trim());
  for (const h of headers) {
    if (FORBIDDEN_KEYS.has(h)) throw new Error('invalid-export-file');
  }
  const records: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const values = rows[r];
    if (values.every(v => !v.trim())) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = (values[c] ?? '').trim();
    }
    records.push(obj);
  }
  return records;
}

function assertSafeJsonObject(value: unknown, depth = 0): void {
  if (depth > 8 || !value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) assertSafeJsonObject(item, depth + 1);
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error('invalid-export-file');
    assertSafeJsonObject((value as Record<string, unknown>)[key], depth + 1);
  }
}

export function parsePersonalExportJson(text: string, provider: CourseProviderId = 'coursera'): CourseProgress[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('invalid-export-file');
  }
  assertSafeJsonObject(parsed);
  let candidates: unknown[] = [];
  if (Array.isArray(parsed)) {
    candidates = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const list = obj.courses ?? obj.elements ?? obj.enrollments ?? obj.data ?? obj.learnerData;
    if (Array.isArray(list)) candidates = list;
  }
  const courses = candidates
    .map(item => normalizeRow(item, provider))
    .filter((item): item is CourseProgress => item !== null);
  return mergeCourseProgress(courses);
}

export function parsePersonalExportCsv(text: string, provider: CourseProviderId = 'coursera'): CourseProgress[] {
  const rows = parseCsvRows(text);
  const courses = rows
    .map(row => normalizeRow(row, provider))
    .filter((item): item is CourseProgress => item !== null);
  return mergeCourseProgress(courses);
}

export function parsePersonalExportZip(buffer: Buffer, provider: CourseProviderId = 'coursera'): CourseProgress[] {
  let entryCount = 0;
  let totalBytes = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer), {
      filter(file) {
        entryCount++;
        if (entryCount > MAX_ZIP_ENTRIES) return false;
        const lower = file.name.toLowerCase();
        if (lower.startsWith('__macosx/') || path.basename(lower).startsWith('.')) return false;
        if (!lower.endsWith('.csv') && !lower.endsWith('.json')) return false;
        if (file.originalSize > MAX_TEXT_BYTES) return false;
        totalBytes += file.originalSize;
        return totalBytes <= MAX_ZIP_UNPACKED_BYTES;
      },
    });
  } catch {
    throw new Error('invalid-export-file');
  }

  const orderedNames = Object.keys(files).sort((a, b) => {
    const score = (name: string) => (/progress|enrollment|course|grade/iu.test(name) ? 0 : 1);
    return score(a) - score(b) || a.localeCompare(b);
  });

  const collected: CourseProgress[] = [];
  for (const name of orderedNames) {
    const content = Buffer.from(files[name]).toString('utf8');
    if (name.toLowerCase().endsWith('.json')) {
      try {
        collected.push(...parsePersonalExportJson(content, provider));
      } catch {
        // Ignore unrelated JSON files in a multi-file archive
      }
    } else if (name.toLowerCase().endsWith('.csv')) {
      collected.push(...parsePersonalExportCsv(content, provider));
    }
  }
  return mergeCourseProgress(collected);
}

export function importPersonalExportFile(filePath: string, provider: CourseProviderId = 'coursera'): CourseSnapshot {
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== '.json' && ext !== '.csv' && ext !== '.zip') {
    throw new Error('invalid-export-file');
  }
  const stats = statSync(filePath);
  const maxBytes = ext === '.zip' ? MAX_ZIP_BYTES : MAX_TEXT_BYTES;
  if (!stats.isFile() || stats.size === 0 || stats.size > maxBytes) {
    throw new Error('invalid-export-file');
  }

  let courses: CourseProgress[];
  if (ext === '.zip') {
    courses = parsePersonalExportZip(readFileSync(filePath), provider);
  } else if (ext === '.json') {
    courses = parsePersonalExportJson(readFileSync(filePath, 'utf8'), provider);
  } else {
    courses = parsePersonalExportCsv(readFileSync(filePath, 'utf8'), provider);
  }

  if (courses.length === 0) {
    throw new Error('invalid-export-file');
  }

  return {
    importedAt: new Date().toISOString(),
    learner: 'personal',
    organizationId: '',
    provider,
    importMode: 'personal-export',
    courses,
  };
}
