import type { CourseNextItem, CourseProgress } from '../../../shared/courses';
import { parseTimestamp } from './personal-export';

/**
 * KEY-735: Coursera's own "In Progress" cards (coursera.org/my-learning), read from the signed-in site on 2026-12-17.
 *
 * The outline of a course only lets BagLib guess the next item. This is the answer the page itself shows: the next item,
 * the percentage, the estimated completion, the partner and the certificate a course belongs to. The gateway takes a
 * read-only GraphQL query by POST; nothing on Coursera is changed. When it stops answering, the sync goes on without it.
 */
export const MY_LEARNING_PATH = '/graphql-gateway?opname=BagLibMyLearning';
/** Coursera refuses pages larger than this one's own (a limit of 50 is answered with an error). */
const PAGE = 8;
const MAX_PAGES = 6;

const COURSE = 'course { id slug name promoPhotoUrl partners { name squareLogo } } courseProgressPercentage courseProgressState lastActivityTimeUTC estimatedCompletionDate nextCourseItem { nextItem { id name itemType estimatedTimeToComplete resourcePath } }';
const CERTIFICATE = `lastActivityTimeUTC specialization { id name partners { name squareLogo } } coursesInS12n { ${COURSE} }`;
export const MY_LEARNING_QUERY = `query BagLibMyLearning($cursor: String, $limit: Int!) { UnifiedHome { queryEnrolledProductCardsByTab(cursor: $cursor, limit: $limit, tab: IN_PROGRESS, isLearningPathIncluded: true) { pagination { cursor totalElements } elements { __typename ... on UnifiedHome_ConsumerEnrolledCourseCard { ${COURSE} } ... on UnifiedHome_EnterpriseEnrolledCourseCard { ${COURSE} } ... on UnifiedHome_ConsumerEnrolledSpecializationCard { ${CERTIFICATE} } ... on UnifiedHome_EnterpriseEnrolledSpecializationCard { ${CERTIFICATE} } } } } }`;

export const myLearningBody = (cursor: string): string =>
  JSON.stringify([{ operationName: 'BagLibMyLearning', variables: { cursor, limit: PAGE }, query: MY_LEARNING_QUERY }]);

/** The one POST the sync page may send: this query, to this address, and nothing else. */
export function isMyLearningRequest(url: string, body: unknown): boolean {
  try {
    const address = new URL(url);
    if (`${address.pathname}${address.search}` !== MY_LEARNING_PATH || typeof body !== 'string') return false;
    const cursor = (JSON.parse(body) as { variables?: { cursor?: unknown } }[])[0]?.variables?.cursor;
    return typeof cursor === 'string' && body === myLearningBody(cursor);
  } catch { return false; }
}

type Json = Record<string, unknown>;
const object = (value: unknown): Json | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;
const list = (value: unknown): Json[] => Array.isArray(value) ? value.map(object).filter((item): item is Json => item !== null) : [];
const text = (value: unknown, max = 300): string => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim().slice(0, max) : '';

/** Coursera gives its logos with http addresses on servers that also answer https; only https is kept. */
function picture(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 2000) return undefined;
  try {
    const url = new URL(raw.trim().replace(/^http:/u, 'https:'));
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : undefined;
  } catch { return undefined; }
}

/** Whole minutes of an ISO 8601 duration, as Coursera writes them ("PT8M44S" is "8 minutes"). */
export function durationMinutes(raw: unknown): number | null {
  const match = typeof raw === 'string' ? /^PT(?:(\d{1,4})H)?(?:(\d{1,5})M)?(?:([\d.]{1,8})S)?$/u.exec(raw) : null;
  if (!match || !(match[1] || match[2] || match[3])) return null;
  return Math.max(1, Math.floor(Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0) + Number(match[3] ?? 0) / 60));
}

function itemKind(type: string): Pick<CourseNextItem, 'kind' | 'detail'> {
  if (type === 'LECTURE') return { kind: 'lecture', detail: 'video' };
  if (type === 'SUPPLEMENT') return { kind: 'reading' };
  if (/PEER/u.test(type)) return { kind: 'assignment', detail: 'peer' };
  if (/^(?:STAFF_GRADED|GRADED_ASSIGNMENT)/u.test(type)) return { kind: 'assignment', detail: 'graded' };
  if (type === 'UNGRADED_ASSIGNMENT') return { kind: 'assignment', detail: 'practice' };
  if (/LAB|WIDGET|NOTEBOOK|WORKSPACE/u.test(type)) return { kind: 'lab' };
  if (/DISCUSSION/u.test(type)) return { kind: 'discussion' };
  if (/QUIZ|EXAM|QUESTION|ASSESS/u.test(type)) return { kind: 'quiz' };
  if (/ASSIGNMENT|PROGRAMMING|LTI/u.test(type)) return { kind: 'assignment' };
  return { kind: 'other' };
}

function nextItem(raw: unknown, base: string): CourseNextItem | undefined {
  const item = object(object(raw)?.nextItem);
  const id = text(item?.id, 100);
  const name = text(item?.name);
  const path = typeof item?.resourcePath === 'string' ? item.resourcePath : '';
  if (!item || !id || !name || !/^\/learn\/[\w-]+\/[\w\-/%.]+$/u.test(path) || path.includes('..')) return undefined;
  return { id, name, ...itemKind(text(item.itemType, 60).toUpperCase()), minutes: durationMinutes(item.estimatedTimeToComplete), url: `${base}${path}` };
}

/** What one card says about one course. */
export type MyLearningCourse = Pick<CourseProgress, 'id' | 'name' | 'progress' | 'completed' | 'lastActivity' | 'url' | 'imageUrl' | 'program' | 'partner' | 'partnerLogo' | 'position' | 'next' | 'estimatedCompletion'>;

function courseOf(raw: Json, base: string, certificate?: { name: string; logo?: string; partner: string; activity: string | null; index: number; total: number }): MyLearningCourse | null {
  const course = object(raw.course);
  const id = text(course?.id, 100);
  const name = text(course?.name);
  const slug = text(course?.slug, 200);
  if (!course || !id || !name) return null;
  const partner = list(course.partners)[0];
  const value = typeof raw.courseProgressPercentage === 'number' && Number.isFinite(raw.courseProgressPercentage) ? raw.courseProgressPercentage : 0;
  const progress = Math.round(Math.max(0, Math.min(100, value)));
  const next = nextItem(raw.nextCourseItem, base);
  const logo = picture(partner?.squareLogo) ?? certificate?.logo;
  const photo = picture(course.promoPhotoUrl);
  const estimated = parseTimestamp(raw.estimatedCompletionDate);
  return {
    id, name, progress,
    completed: text(raw.courseProgressState, 40) === 'COMPLETED' || (progress >= 100 && !next),
    // A certificate's card carries the visit; its courses say null. The visit belongs to the course being taken.
    lastActivity: parseTimestamp(raw.lastActivityTimeUTC) ?? (next ? certificate?.activity ?? null : null),
    url: /^[\w-]+$/u.test(slug) ? `${base}/learn/${slug}` : null,
    program: certificate?.name ?? '',
    partner: text(partner?.name, 200) || certificate?.partner || '',
    ...(logo ? { partnerLogo: logo } : {}),
    ...(photo ? { imageUrl: photo } : {}),
    ...(certificate ? { position: { index: certificate.index, total: certificate.total } } : {}),
    ...(next ? { next } : {}),
    ...(estimated ? { estimatedCompletion: estimated } : {}),
  };
}

/** The courses on one answer's cards, or null when it is not an answer to this query. */
export function parseMyLearning(payload: unknown, base: string): { courses: MyLearningCourse[]; cursor: string | null } | null {
  const answer = object(Array.isArray(payload) ? payload[0] : payload);
  const result = object(object(object(answer?.data)?.UnifiedHome)?.queryEnrolledProductCardsByTab);
  if (!result || !Array.isArray(result.elements)) return null;
  const courses: MyLearningCourse[] = [];
  for (const card of list(result.elements)) {
    const inside = list(card.coursesInS12n);
    if (!inside.length) { const course = courseOf(card, base); if (course) courses.push(course); continue; }
    const specialization = object(card.specialization);
    const partner = list(specialization?.partners)[0];
    inside.forEach((raw, index) => {
      const course = courseOf(raw, base, { name: text(specialization?.name, 200), logo: picture(partner?.squareLogo), partner: text(partner?.name, 200), activity: parseTimestamp(card.lastActivityTimeUTC), index: index + 1, total: inside.length });
      if (course) courses.push(course);
    });
  }
  const cursor = object(result.pagination)?.cursor;
  return { courses, cursor: typeof cursor === 'string' && /^[\w=+/-]{1,200}$/u.test(cursor) ? cursor : null };
}

/** All of the learner's In Progress cards, or null when Coursera did not answer. */
export async function readMyLearning(post: (path: string, body: string) => Promise<unknown>, base: string, pause: () => Promise<void>): Promise<MyLearningCourse[] | null> {
  const all: MyLearningCourse[] = [];
  let cursor: string | null = '0';
  for (let page = 0; page < MAX_PAGES && cursor !== null; page++) {
    const answer = parseMyLearning(await post(MY_LEARNING_PATH, myLearningBody(cursor)), base);
    if (!answer) return page ? all : null;
    all.push(...answer.courses);
    if (answer.cursor === cursor) break;
    cursor = answer.cursor;
    if (cursor !== null) await pause();
  }
  return all;
}

/**
 * Puts Coursera's own answer over what was worked out from the outline. A course being taken that the membership list
 * did not name (the first one of a certificate just joined) is added; the ones not started yet are not.
 */
export function applyMyLearning(courses: CourseProgress[], cards: readonly MyLearningCourse[]): CourseProgress[] {
  const merged = courses.map(course => {
    const card = cards.find(item => item.id === course.id);
    if (!card) return course;
    const { lastActivity, url, imageUrl, completed, ...exact } = card;
    return { ...course, ...exact, completed: course.completed || completed, lastActivity: lastActivity ?? course.lastActivity, url: course.url ?? url, ...(course.imageUrl ?? imageUrl ? { imageUrl: course.imageUrl ?? imageUrl } : {}) };
  });
  for (const card of cards) if (card.next && !merged.some(course => course.id === card.id)) merged.push({ type: 'v2.ondemand', ...card });
  // Keep Coursera's own order (last worked on first); courses it did not list follow in their old order.
  const place = (course: CourseProgress) => { const at = cards.findIndex(card => card.id === course.id); return at < 0 ? cards.length : at; };
  return merged.map((course, at) => ({ course, at })).sort((a, b) => place(a.course) - place(b.course) || a.at - b.at).map(item => item.course);
}
