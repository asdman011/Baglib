import { getWorkTypeInfo, type WorkTypeKey } from './types/metadata';

/** KEY-808: the library holds more than books. The first four kinds are always named, the others only when there are some. */
export type MaterialKind = WorkTypeKey;
const ALWAYS: readonly MaterialKind[] = ['book', 'periodical', 'article', 'lecture'];
const WHEN_THERE: readonly MaterialKind[] = ['research_paper', 'thesis', 'manuscript', 'podcast', 'video'];

export function materialKinds(items: readonly { workType?: string; workTypeId?: string }[]): { kind: MaterialKind; count: number }[] {
  const counts = new Map<MaterialKind, number>();
  for (const item of items) {
    const { key } = getWorkTypeInfo(item.workTypeId || item.workType);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...ALWAYS, ...WHEN_THERE.filter(kind => counts.has(kind))].map(kind => ({ kind, count: counts.get(kind) ?? 0 }));
}
