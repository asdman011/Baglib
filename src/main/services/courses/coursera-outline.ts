import type { CourseItemKind, CourseLeft, CourseLeftItem } from '../../../shared/courses';

/**
 * KEY-257: what is left in a course the learner is enrolled in.
 *
 * The outline (`onDemandCourseMaterials.v2`) was read from the real site on 2026-11-29. The learner's own progress
 * (`onDemandCoursesProgress.v1/{userId}~{courseId}`) needs a signed-in account, so its exact shape is not verified; the
 * reader below accepts a map or a list of items, with either a state name or a completed flag, and says "unknown" when
 * there is no answer per item instead of guessing.
 */
const MAX_ITEMS = 1000;
const MAX_LEFT = 300;

const KINDS: Record<string, CourseItemKind> = {
  lecture: 'lecture',
  supplement: 'reading',
  quiz: 'quiz', exam: 'quiz', assessOpenSinglePage: 'quiz', singleQuestionSubmission: 'quiz',
  staffGraded: 'assignment', ungradedAssignment: 'assignment', phasedPeer: 'assignment', peer: 'assignment', splitPeerReviewItem: 'assignment', gradedPeer: 'assignment', closedPeer: 'assignment',
  programming: 'assignment', gradedProgramming: 'assignment', ungradedProgramming: 'assignment', gradedLti: 'assignment', teammateReview: 'assignment', wiseMvp: 'assignment',
  notebook: 'lab', ungradedLab: 'lab', ungradedWidget: 'lab', ungradedLti: 'lab', workspaceLauncher: 'lab', widget: 'lab', placeholder: 'other',
  discussionPrompt: 'discussion', coachItem: 'other',
};

type Json = Record<string, unknown>;
const object = (value: unknown): Json | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;
const list = (value: unknown): Json[] => Array.isArray(value) ? value.map(object).filter((item): item is Json => item !== null) : [];
const text = (value: unknown, max = 300): string => typeof value === 'string' ? value.trim().slice(0, max) : '';

/** Finished and started items by id, or null when the answer says nothing about single items. */
export function itemStates(progress: unknown): { done: Set<string>; started: Set<string> } | null {
  const root = object(progress);
  const record = list(root?.elements)[0] ?? root;
  if (!record) return null;
  const entries: [string, Json][] = [];
  for (const key of ['items', 'itemProgress', 'itemProgresses', 'itemStates']) {
    const value = record[key];
    if (Array.isArray(value)) for (const item of list(value)) entries.push([text(item.itemId ?? item.id), item]);
    else for (const [id, item] of Object.entries(object(value) ?? {})) { const row = object(item) ?? { progressState: item }; entries.push([id, row]); }
  }
  // The same resource may come as one element per item.
  if (!entries.length) for (const item of list(root?.elements)) if (item.itemId !== undefined && (item.progressState !== undefined || item.completed !== undefined)) entries.push([text(item.itemId), item]);
  if (!entries.length) return null;
  const done = new Set<string>();
  const started = new Set<string>();
  for (const [rawId, item] of entries) {
    const id = rawId.includes('~') ? rawId.split('~').pop()! : rawId;
    if (!id) continue;
    const state = String(item.progressState ?? item.state ?? item.status ?? '').toLowerCase();
    if (state === 'completed' || state === 'complete' || state === 'passed' || item.completed === true || item.isCompleted === true || item.isPassed === true) done.add(id);
    else if (state === 'started' || state === 'inprogress' || state === 'in_progress' || state === 'in-progress') started.add(id);
  }
  return { done, started };
}

/** Finished items by id, or null when the answer says nothing about single items. */
export function finishedItems(progress: unknown): Set<string> | null {
  return itemStates(progress)?.done ?? null;
}

/** Course percentage from the progress answer, when it gives one. */
export function overallProgress(progress: unknown): number | null {
  const root = object(progress);
  const record = list(root?.elements)[0] ?? root;
  const value = record?.overall ?? record?.overallProgress ?? record?.percentComplete ?? record?.progressPercentage;
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value > 0 && value <= 1 ? value * 100 : value))) : null;
}

export function courseLeft(materials: unknown, progress: unknown, slug: string, base: string): CourseLeft | null {
  const linked = object(object(materials)?.linked);
  const items = list(linked?.['onDemandCourseMaterialItems.v2']).slice(0, MAX_ITEMS);
  if (!items.length || !/^[\w-]{1,200}$/u.test(slug)) return null;
  const modules = list(linked?.['onDemandCourseMaterialModules.v1']);
  const lessons = list(linked?.['onDemandCourseMaterialLessons.v1']);
  const moduleOrder = (list(object(materials)?.elements)[0]?.moduleIds as unknown[] | undefined)?.map(String) ?? modules.map(item => String(item.id));
  const lessonOrder = new Map<string, number>();
  const itemOrder = new Map<string, number>();
  let position = 0;
  for (const moduleId of moduleOrder) {
    const found = modules.find(item => String(item.id) === moduleId);
    for (const lessonId of Array.isArray(found?.lessonIds) ? found.lessonIds.map(String) : []) {
      lessonOrder.set(lessonId, lessonOrder.size);
      const lesson = lessons.find(item => String(item.id) === lessonId);
      const ids = Array.isArray(lesson?.itemIds) ? lesson.itemIds.map(String) : Array.isArray(lesson?.elementIds) ? lesson.elementIds.map(id => String(id).replace(/^item~/u, '')) : [];
      for (const id of ids) itemOrder.set(id, position++);
    }
  }
  const ordered = [...items].sort((first, second) => (itemOrder.get(String(first.id)) ?? Infinity) - (itemOrder.get(String(second.id)) ?? Infinity) || 0);
  const states = itemStates(progress);
  const done = states?.done ?? null;
  // KEY-718: the learner is after the furthest item finished, not at an item skipped early on (a survey in module 1).
  let furthest = -1;
  for (const id of done ?? []) furthest = Math.max(furthest, itemOrder.get(id) ?? -1);
  let resumeId: string | undefined;
  const left: CourseLeftItem[] = [];
  let finished = 0;
  let minutesLeft = 0;
  const counts: CourseLeft['counts'] = {};
  for (const item of ordered) {
    const id = text(item.id, 100);
    if (!id) continue;
    if (done?.has(id)) { finished++; continue; }
    const started = states?.started.has(id) ?? false;
    // The first open item after the furthest finished one.
    if (!resumeId && (itemOrder.get(id) ?? Infinity) > furthest && item.isLocked !== true) resumeId = id;
    const kind = KINDS[text(object(item.contentSummary)?.typeName, 60)] ?? 'other';
    const minutes = typeof item.timeCommitment === 'number' && item.timeCommitment > 0 ? Math.max(1, Math.round(item.timeCommitment / 60000)) : null;
    counts[kind] = (counts[kind] ?? 0) + 1;
    minutesLeft += minutes ?? 0;
    if (left.length < MAX_LEFT) left.push({
      id, kind, minutes,
      name: text(item.name) || id,
      module: text(modules.find(entry => entry.id === item.moduleId)?.name, 200),
      locked: item.isLocked === true,
      optional: text(item.trackId, 40) === 'honors',
      url: `${base}/learn/${encodeURIComponent(slug)}/item/${encodeURIComponent(id)}`,
      ...(started ? { started: true } : {}),
    });
  }
  if (resumeId && !left.some(item => item.id === resumeId)) resumeId = undefined;
  return { known: done !== null, total: finished + Object.values(counts).reduce((sum, count) => sum + count, 0), finished, minutesLeft, counts, items: left, ...(resumeId ? { resumeId } : {}) };
}
