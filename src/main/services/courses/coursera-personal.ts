import type { CourseProgress, CourseSnapshot } from '../../../shared/courses';
import { allowedExternalUrl } from '../../ipc/external-url';
import { courseLeft, overallProgress } from './coursera-outline';
import { applyMyLearning, readMyLearning } from './coursera-my-learning';
import { mergeCourseProgress, parseTimestamp, safeCourseUrl } from './personal-export';

export const COURSERA_WEB = 'https://www.coursera.org';
export const COURSERA_PARTITION = 'persist:coursera';
const DEFAULT_MIN_SYNC_MS = 5000;
const MAX_OUTLINES = 20;
const PAUSE_MS = 300;
const MEMBERSHIPS = '/api/memberships.v1?q=me&limit=100&includes=courseId,courses.v1&fields=courseId,role,enrolledTimestamp,lastAccessedTimestamp,courses.v1(name,slug,courseType,photoUrl)';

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

/**
 * Where a page that asks for a new window goes (KEY-507). Coursera opens lectures in new windows; in BagLib they open in
 * the same tab, with Back. Only a sign-in provider gets a window of its own, because it answers the page that opened it.
 */
export function courseraNewWindow(rawUrl: string, devWebBase?: string): 'same-page' | 'window' | 'external' | 'deny' {
  const decision = classifyCourseraWindowUrl(rawUrl, devWebBase);
  if (decision !== 'allow') return decision;
  const url = new URL(rawUrl.trim());
  if (ALLOWED_AUTH_PROVIDER_HOSTS.has(url.hostname.toLowerCase()) || /^(?:accounts|auth)\.coursera\.org$/iu.test(url.hostname)) return 'window';
  return 'same-page';
}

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
  /** KEY-720: the course's own picture (an https address on Coursera's image servers). */
  photoUrl?: string;
}

/** Only an https picture address is kept; anything else is dropped. */
function safePhotoUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' && raw.length <= 2000 ? url.toString() : undefined;
  } catch { return undefined; }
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
  const photoUrl = safePhotoUrl(obj.photoUrl ?? obj.imageUrl ?? obj.promoPhoto);

  const existing = metaMap.get(id);
  metaMap.set(id, {
    id,
    name: existing?.name || name,
    slug: existing?.slug || slug,
    type: existing?.type || type,
    program: existing?.program || program,
    ...(existing?.photoUrl || photoUrl ? { photoUrl: existing?.photoUrl || photoUrl } : {}),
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
    obj.lastAccessedTimestamp ?? obj.lastActivityTimestamp ?? obj.lastActivityAt ?? obj.lastActivity ?? obj.updatedAt ?? obj.enrolledTimestamp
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
 * (`memberships.v1`, `courses.v1`, or `graphql` responses).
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
      ...(meta?.photoUrl ? { imageUrl: meta.photoUrl } : {}),
    });
  }

  return mergeCourseProgress(results);
}

export interface Enrolment { userId: string; courseId: string; slug: string; last: number }

/** The learner's own courses, the latest first. Visits without enrolling are left out. */
export function enrolledCourses(memberships: unknown): Enrolment[] {
  const root = memberships as { elements?: unknown; linked?: Record<string, unknown> } | null;
  if (!root || !Array.isArray(root.elements)) return [];
  const slugs = new Map<string, string>();
  for (const course of Array.isArray(root.linked?.['courses.v1']) ? root.linked['courses.v1'] as Record<string, unknown>[] : []) if (typeof course?.id === 'string' && typeof course.slug === 'string') slugs.set(course.id, course.slug);
  const found: Enrolment[] = [];
  for (const raw of root.elements as Record<string, unknown>[]) {
    const id = typeof raw?.id === 'string' ? raw.id : '';
    const [userId, idCourse] = id.split('~');
    const courseId = typeof raw?.courseId === 'string' ? raw.courseId : idCourse;
    const role = typeof raw?.role === 'string' ? raw.role : 'LEARNER';
    if (!userId || !courseId || !/^[\w-]+$/u.test(userId) || !/LEARNER$/u.test(role)) continue;
    found.push({ userId, courseId, slug: slugs.get(courseId) ?? '', last: Number(raw.lastAccessedTimestamp ?? raw.enrolledTimestamp) || 0 });
  }
  return found.sort((first, second) => second.last - first.last);
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class CourseraPersonalClient {
  private lastSyncAt = 0;

  constructor(
    private base = COURSERA_WEB,
    private minIntervalMs = DEFAULT_MIN_SYNC_MS,
  ) {}

  private pause(): Promise<void> { return new Promise(resolve => setTimeout(resolve, this.minIntervalMs > 0 ? PAUSE_MS : 0)); }

  /** The learner's enrolled courses, for what is synced beside progress. */
  async courses(fetcher: FetchLike): Promise<(Enrolment & { name: string })[]> {
    const response = await fetcher(`${this.base}${MEMBERSHIPS}`, { method: 'GET', headers: { Accept: 'application/json' } }).catch(() => null);
    if (response && (response.status === 401 || response.status === 403)) throw new Error('coursera-sign-in-required');
    if (!response?.ok || !/json/iu.test(response.headers.get('content-type') ?? '')) throw new Error('coursera-unavailable');
    const body = await response.json() as { linked?: Record<string, unknown> };
    const names = new Map((Array.isArray(body.linked?.['courses.v1']) ? body.linked['courses.v1'] as Record<string, unknown>[] : []).map(course => [course.id, typeof course.name === 'string' ? course.name.trim() : '']));
    return enrolledCourses(body).map(item => ({ ...item, name: names.get(item.courseId) || item.slug || item.courseId }));
  }

  async sync(fetcher: FetchLike, passivePayloads: unknown[] = [], again = false): Promise<CourseSnapshot> {
    const now = Date.now();
    if (!again && this.minIntervalMs > 0 && now - this.lastSyncAt < this.minIntervalMs) {
      throw new Error('coursera-rate-limited');
    }
    this.lastSyncAt = now;

    const state = { denied: false, reachable: false };
    const read = async (path: string): Promise<unknown> => {
      try {
        const res = await fetcher(`${this.base}${path}`, { method: 'GET', headers: { Accept: 'application/json' } });
        if (res.status === 401 || res.status === 403) { state.denied = true; return null; }
        // Coursera answers an unknown address with an HTML page and status 200.
        if (!res.ok || !/json/iu.test(res.headers.get('content-type') ?? '')) return null;
        state.reachable = true;
        return await res.json() as unknown;
      } catch { return null; }
    };

    const memberships = await read(MEMBERSHIPS);
    const enrolments = enrolledCourses(memberships);
    let courses = parseCourseraWebResponses([...passivePayloads, ...(memberships ? [memberships] : [])], this.base);
    // Pages the learner browsed hold other courses too; only the enrolled ones count once the list is known.
    if (enrolments.length) courses = courses.filter(course => enrolments.some(item => item.courseId === course.id));
    if (!courses.length) {
      if (state.denied) throw new Error('coursera-sign-in-required');
      if (!state.reachable && passivePayloads.length === 0) throw new Error('coursera-unavailable');
    }

    // KEY-735: the list names the last visit of each course; without it every course looked equally recent.
    for (const enrolment of enrolments) {
      const course = courses.find(item => item.id === enrolment.courseId);
      if (course && enrolment.last) course.lastActivity = parseTimestamp(enrolment.last) ?? course.lastActivity;
    }
    const post = async (path: string, body: string): Promise<unknown> => {
      try {
        const res = await fetcher(`${this.base}${path}`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body });
        return res.ok && /json/iu.test(res.headers.get('content-type') ?? '') ? await res.json() as unknown : null;
      } catch { return null; }
    };
    const cards = await readMyLearning(post, this.base, () => this.pause());

    // Read-only, one request at a time, and only for the learner's own courses.
    for (const enrolment of enrolments.slice(0, MAX_OUTLINES)) {
      const course = courses.find(item => item.id === enrolment.courseId);
      if (!course || !enrolment.slug || course.completed) continue;
      const progress = await read(`/api/onDemandCoursesProgress.v1/${encodeURIComponent(`${enrolment.userId}~${enrolment.courseId}`)}`);
      await this.pause();
      const materials = await read(`/api/onDemandCourseMaterials.v2/?q=slug&slug=${encodeURIComponent(enrolment.slug)}&includes=modules,lessons,items&fields=moduleIds,onDemandCourseMaterialModules.v1(name,slug,lessonIds),onDemandCourseMaterialLessons.v1(name,itemIds,elementIds,moduleId),onDemandCourseMaterialItems.v2(name,slug,timeCommitment,contentSummary,isLocked,moduleId,lessonId,trackId)&showLockedItems=true`);
      await this.pause();
      const left = courseLeft(materials, progress, enrolment.slug, this.base);
      if (left) course.left = left;
      const overall = overallProgress(progress) ?? (left?.known && left.total ? Math.round(left.finished / left.total * 100) : null);
      if (overall !== null) { course.progress = Math.max(course.progress, overall); course.completed = course.completed || overall >= 100; }
    }

    return {
      importedAt: new Date().toISOString(),
      learner: 'personal',
      organizationId: '',
      provider: 'coursera',
      importMode: 'personal-session',
      courses: cards ? applyMyLearning(courses, cards) : courses,
    };
  }
}
