import type { CourseProgress, CourseSnapshot } from '../../../shared/courses';
import { allowedExternalUrl } from '../../ipc/external-url';
import { mergeCourseProgress, parseTimestamp, safeCourseUrl } from './personal-export';

export const COURSERA_WEB = 'https://www.coursera.org';
export const COURSERA_PARTITION = 'persist:coursera';
const DEFAULT_MIN_SYNC_MS = 5000;

const ALLOWED_COURSERA_HOSTS = new Set([
  'www.coursera.org',
  'accounts.coursera.org',
  'auth.coursera.org',
]);

const ALLOWED_AUTH_PROVIDER_HOSTS = new Set([
  'accounts.google.com',
  'appleid.apple.com',
  'www.facebook.com',
  'login.microsoftonline.com',
]);

export type CourseraWindowUrlDecision = 'allow' | 'external' | 'deny';

/**
 * Classifies navigations and pop-ups inside the isolated `persist:coursera` sign-in window.
 * Allows Coursera auth/web origins, Coursera's OAuth sign-in providers, and the dev stand-in origin;
 * routes other http(s) URLs to the system browser; denies all other schemes.
 */
export function classifyCourseraWindowUrl(rawUrl: string, devWebBase?: string): CourseraWindowUrlDecision {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return 'deny';
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return 'deny';
  }
  if (parsed.username || parsed.password) return 'deny';

  if (devWebBase && devWebBase !== COURSERA_WEB) {
    try {
      const devOrigin = new URL(devWebBase).origin;
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === devOrigin) {
        return 'allow';
      }
    } catch {
      // Ignore invalid devWebBase
    }
  }

  if (parsed.protocol === 'https:') {
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_COURSERA_HOSTS.has(host) || ALLOWED_AUTH_PROVIDER_HOSTS.has(host)) {
      return 'allow';
    }
    return allowedExternalUrl(rawUrl) ? 'external' : 'deny';
  }

  if (parsed.protocol === 'http:') {
    return allowedExternalUrl(rawUrl) ? 'external' : 'deny';
  }

  return 'deny';
}

interface CourseMeta {
  id: string;
  name: string;
  slug?: string;
  type: string;
  program: string;
}

interface ProgressRecord {
  courseId: string;
  progress: number;
  completed: boolean;
  lastActivity: string | null;
}

function normalizeCourseId(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const s = String(raw).trim();
  if (!s) return null;
  return s.includes('~') ? s.split('~').pop()!.trim() || s : s;
}

function clampPct(raw: unknown, completed: boolean): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
    return Math.round(Math.max(0, Math.min(100, pct)));
  }
  return completed ? 100 : 0;
}

function collectMeta(obj: Record<string, unknown>, metaMap: Map<string, CourseMeta>): void {
  const id = normalizeCourseId(obj.courseId ?? obj.id);
  const name = typeof obj.name === 'string' ? obj.name.trim()
    : typeof obj.courseName === 'string' ? obj.courseName.trim()
    : typeof obj.title === 'string' ? obj.title.trim()
    : '';
  if (!id || !name) return;

  const slug = typeof obj.slug === 'string' && obj.slug.trim() ? obj.slug.trim()
    : typeof obj.courseSlug === 'string' && obj.courseSlug.trim() ? obj.courseSlug.trim()
    : undefined;
  const type = typeof obj.courseType === 'string' && obj.courseType.trim() ? obj.courseType.trim()
    : typeof obj.type === 'string' && obj.type.trim() ? obj.type.trim()
    : 'Course';
  const program = typeof obj.programName === 'string' ? obj.programName.trim() : '';

  const existing = metaMap.get(id);
  metaMap.set(id, {
    id,
    name: existing?.name || name,
    slug: existing?.slug || slug,
    type: existing?.type || type,
    program: existing?.program || program,
  });
}

function collectProgress(obj: Record<string, unknown>, progressMap: Map<string, ProgressRecord>): void {
  const courseId = normalizeCourseId(obj.courseId ?? obj.id);
  if (!courseId) return;

  const hasPct =
    obj.progressPercentage !== undefined ||
    obj.overallProgress !== undefined ||
    obj.percentComplete !== undefined ||
    obj.progress !== undefined;
  const hasCompleted = obj.completed !== undefined || obj.isCompleted !== undefined;
  if (!hasPct && !hasCompleted) return;

  const completed = obj.completed === true || obj.isCompleted === true;
  const rawPct = obj.progressPercentage ?? obj.overallProgress ?? obj.percentComplete ?? obj.progress;
  const progress = clampPct(rawPct, completed);
  const lastActivity = parseTimestamp(
    obj.lastActivityTimestamp ?? obj.lastActivityAt ?? obj.lastActivity ?? obj.updatedAt ?? obj.enrolledTimestamp
  );

  const existing = progressMap.get(courseId);
  if (!existing) {
    progressMap.set(courseId, { courseId, progress, completed: completed || progress >= 100, lastActivity });
    return;
  }
  const bestProgress = Math.max(existing.progress, progress);
  progressMap.set(courseId, {
    courseId,
    progress: bestProgress,
    completed: existing.completed || completed || bestProgress >= 100,
    lastActivity: existing.lastActivity && lastActivity
      ? (existing.lastActivity > lastActivity ? existing.lastActivity : lastActivity)
      : existing.lastActivity ?? lastActivity,
  });
}

function walkGraphql(node: unknown, metaMap: Map<string, CourseMeta>, progressMap: Map<string, ProgressRecord>, depth = 0): void {
  if (depth > 8 || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkGraphql(item, metaMap, progressMap, depth + 1);
    return;
  }
  const obj = node as Record<string, unknown>;
  collectMeta(obj, metaMap);
  collectProgress(obj, progressMap);
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') walkGraphql(val, metaMap, progressMap, depth + 1);
  }
}

/**
 * Parses JSON payloads observed from or fetched against Coursera's web app endpoints
 * (`memberships.v1`, `onDemandCourseProgresses.v1`, `courses.v1`, or `graphql` responses).
 */
export function parseCourseraWebResponses(payloads: unknown[], baseUrl = COURSERA_WEB): CourseProgress[] {
  const metaMap = new Map<string, CourseMeta>();
  const progressMap = new Map<string, ProgressRecord>();
  const enrolledIds = new Set<string>();

  for (const payload of payloads) {
    if (!payload || typeof payload !== 'object') continue;
    const root = payload as Record<string, unknown>;

    if (Array.isArray(root.elements)) {
      for (const el of root.elements) {
        if (!el || typeof el !== 'object') continue;
        const item = el as Record<string, unknown>;
        const cid = normalizeCourseId(item.courseId ?? item.id);
        if (cid) enrolledIds.add(cid);
        collectMeta(item, metaMap);
        collectProgress(item, progressMap);
      }
    }

    if (root.linked && typeof root.linked === 'object') {
      const linked = root.linked as Record<string, unknown>;
      for (const group of Object.values(linked)) {
        if (!Array.isArray(group)) continue;
        for (const item of group) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          collectMeta(obj, metaMap);
          collectProgress(obj, progressMap);
        }
      }
    }

    if (root.data && typeof root.data === 'object') {
      walkGraphql(root.data, metaMap, progressMap);
    }
  }

  const origin = (() => {
    try { return new URL(baseUrl).origin; } catch { return COURSERA_WEB; }
  })();
  const results: CourseProgress[] = [];
  const allIds = new Set<string>([...enrolledIds, ...metaMap.keys(), ...progressMap.keys()]);

  for (const id of allIds) {
    const meta = metaMap.get(id);
    const prog = progressMap.get(id);
    if (!meta && !prog) continue;
    // Skip bare membership IDs that have neither course name nor progress info.
    if (!meta?.name && !prog) continue;
    const type = meta?.type ?? 'Course';
    const progress = prog?.progress ?? 0;
    const completed = prog?.completed ?? progress >= 100;
    const url = meta?.slug
      ? `${origin === 'https://www.coursera.org' ? COURSERA_WEB : COURSERA_WEB}/${type.toLowerCase().includes('specialization') ? 'specializations' : 'learn'}/${encodeURIComponent(meta.slug)}`
      : safeCourseUrl(undefined, undefined, type, 'coursera');

    results.push({
      id,
      name: meta?.name || id,
      type,
      program: meta?.program ?? '',
      progress,
      completed,
      lastActivity: prog?.lastActivity ?? null,
      url,
    });
  }

  return mergeCourseProgress(results);
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class CourseraPersonalClient {
  private lastSyncAt = 0;

  constructor(
    private base = COURSERA_WEB,
    private minIntervalMs = DEFAULT_MIN_SYNC_MS,
  ) {}

  async sync(fetcher: FetchLike, passivePayloads: unknown[] = []): Promise<CourseSnapshot> {
    const now = Date.now();
    if (this.minIntervalMs > 0 && now - this.lastSyncAt < this.minIntervalMs) {
      throw new Error('coursera-rate-limited');
    }
    this.lastSyncAt = now;

    const payloads: unknown[] = [...passivePayloads];
    let denied = false;
    let reachable = false;

    const endpoints = [
      `${this.base}/api/memberships.v1?q=me&includes=courseId,courses.v1&fields=courses.v1(name,slug,courseType),role,enrolledTimestamp`,
      `${this.base}/api/onDemandCourseProgresses.v1?q=me`,
    ];

    for (const url of endpoints) {
      try {
        const res = await fetcher(url, { method: 'GET', headers: { Accept: 'application/json' } });
        if (res.status === 401 || res.status === 403) {
          denied = true;
          continue;
        }
        if (res.ok) {
          reachable = true;
          const json = await res.json();
          payloads.push(json);
        }
      } catch {
        // Network error handled below if no payloads succeeded
      }
    }

    const courses = parseCourseraWebResponses(payloads, this.base);
    if (courses.length === 0) {
      if (denied) throw new Error('coursera-sign-in-required');
      if (!reachable && passivePayloads.length === 0) throw new Error('coursera-unavailable');
    }

    return {
      importedAt: new Date().toISOString(),
      learner: 'personal',
      organizationId: '',
      provider: 'coursera',
      importMode: 'personal-session',
      courses,
    };
  }
}
