import {
  isScholarlyInterestTag,
  type FeedCatalogManifest,
  type FeedSource,
  type ScholarlyInterestTag,
} from '../../../shared/feed';
import { FEED_SUBJECT_BACKFILL_META, type FeedItemInput, type FeedRepository } from './feed-db';
import { loadBundledManifests } from './registry';
import { classifyFeedItemSubjects } from './subject-classifier';

let cachedCatalog: FeedCatalogManifest | null = null;

function getCatalog(override?: FeedCatalogManifest): FeedCatalogManifest {
  if (override) return override;
  if (!cachedCatalog) {
    cachedCatalog = loadBundledManifests().catalog;
  }
  return cachedCatalog;
}

/**
 * Resolve the ScholarlyInterestTag list for a FeedSource from the bundled catalog
 * (matching catalogId or feedUrl) or falling back to its categorySlug / pillar.
 */
export function getSourceInterestTags(
  source: Pick<FeedSource, 'catalogId' | 'feedUrl' | 'categorySlug' | 'domainPillar' | 'isRaqaiqWird'>,
  catalogOverride?: FeedCatalogManifest,
): ScholarlyInterestTag[] {
  const catalog = getCatalog(catalogOverride);
  const entry = catalog.sources.find(
    (s) => (source.catalogId && s.catalog_id === source.catalogId) || s.feed_url === source.feedUrl,
  );
  if (entry && Array.isArray(entry.interest_tags)) {
    const tags = entry.interest_tags.filter(isScholarlyInterestTag);
    if (tags.length > 0) return tags;
  }

  const fallback: ScholarlyInterestTag[] = [];
  if (isScholarlyInterestTag(source.categorySlug)) {
    fallback.push(source.categorySlug);
  }
  if ((source.isRaqaiqWird || source.domainPillar === 'raqaiq') && !fallback.includes('raqaiq')) {
    fallback.push('raqaiq');
  }
  return fallback;
}

/**
 * Attach classified subjects to incoming FeedItemInputs for a source during sync.
 */
export function classifyItemsForSource(
  source: FeedSource,
  items: readonly FeedItemInput[],
  catalogOverride?: FeedCatalogManifest,
): FeedItemInput[] {
  const sourceTags = getSourceInterestTags(source, catalogOverride);
  return items.map((item) => ({
    ...item,
    subjects: classifyFeedItemSubjects({
      title: item.title,
      summary: item.summary,
      url: item.url,
      feedCategories: item.categories,
      sourceTags,
      sourceMode: source.subjectMode ?? null,
      sourceTitle: source.title,
    }),
  }));
}

/**
 * Reclassify all unlocked items of a single source (called when the user changes source.subjectMode).
 */
export function reclassifySourceItems(
  repo: FeedRepository,
  sourceId: string,
  catalogOverride?: FeedCatalogManifest,
): number {
  const source = repo.getSource(sourceId);
  if (!source) return 0;
  const sourceTags = getSourceInterestTags(source, catalogOverride);
  const unlocked = repo.listUnlockedItemsBySource(sourceId);
  let updated = 0;
  for (const item of unlocked) {
    const subjects = classifyFeedItemSubjects({
      title: item.title,
      summary: item.summary,
      url: item.url,
      feedCategories: item.categories,
      sourceTags,
      sourceMode: source.subjectMode ?? null,
      sourceTitle: source.title,
    });
    if (repo.setAutoItemSubjects(item.id, subjects)) {
      updated++;
    }
  }
  return updated;
}

/**
 * Synchronous one-time backfill of existing items that do not yet have feed_item_subjects rows.
 * Never touches items with locked = 1.
 */
export function backfillFeedSubjectsOnceSync(
  repo: FeedRepository,
  catalogOverride?: FeedCatalogManifest,
): number {
  if (repo.getMeta<boolean>(FEED_SUBJECT_BACKFILL_META, false)) return 0;

  const sourcesById = new Map<string, FeedSource>();
  for (const src of repo.listSources(true)) {
    sourcesById.set(src.id, src);
  }
  const sourceTagsCache = new Map<string, ScholarlyInterestTag[]>();

  let afterId = '';
  let classifiedCount = 0;
  while (true) {
    const batch = repo.listItemsWithoutSubjects(100, afterId);
    if (batch.length === 0) break;
    for (const item of batch) {
      afterId = item.id;
      const src = sourcesById.get(item.sourceId);
      let sourceTags = sourceTagsCache.get(item.sourceId);
      if (!sourceTags) {
        sourceTags = src ? getSourceInterestTags(src, catalogOverride) : [];
        sourceTagsCache.set(item.sourceId, sourceTags);
      }
      const subjects = classifyFeedItemSubjects({
        title: item.title,
        summary: item.summary,
        url: item.url,
        feedCategories: item.categories,
        sourceTags,
        sourceMode: src?.subjectMode ?? null,
        sourceTitle: src?.title,
      });
      if (subjects.length > 0 && repo.setAutoItemSubjects(item.id, subjects)) {
        classifiedCount++;
      }
    }
    if (batch.length < 100) break;
  }

  repo.setMeta(FEED_SUBJECT_BACKFILL_META, true);
  return classifiedCount;
}

let backfillScheduled = false;

/**
 * Schedule the one-time subject backfill in small background chunks so it never blocks Feed startup.
 */
export function scheduleFeedSubjectBackfillOnce(
  repo: FeedRepository,
  onFinished?: (classifiedCount: number) => void,
): void {
  if (backfillScheduled) return;
  if (repo.getMeta<boolean>(FEED_SUBJECT_BACKFILL_META, false)) return;
  backfillScheduled = true;

  const sourcesById = new Map<string, FeedSource>();
  for (const src of repo.listSources(true)) {
    sourcesById.set(src.id, src);
  }
  const sourceTagsCache = new Map<string, ScholarlyInterestTag[]>();
  let afterId = '';
  let classifiedCount = 0;

  const runChunk = () => {
    try {
      const batch = repo.listItemsWithoutSubjects(80, afterId);
      for (const item of batch) {
        afterId = item.id;
        const src = sourcesById.get(item.sourceId);
        let sourceTags = sourceTagsCache.get(item.sourceId);
        if (!sourceTags) {
          sourceTags = src ? getSourceInterestTags(src) : [];
          sourceTagsCache.set(item.sourceId, sourceTags);
        }
        const subjects = classifyFeedItemSubjects({
          title: item.title,
          summary: item.summary,
          url: item.url,
          feedCategories: item.categories,
          sourceTags,
          sourceMode: src?.subjectMode ?? null,
          sourceTitle: src?.title,
        });
        if (subjects.length > 0 && repo.setAutoItemSubjects(item.id, subjects)) {
          classifiedCount++;
        }
      }
      if (batch.length === 80) {
        const t = setTimeout(runChunk, 25);
        t.unref?.();
      } else {
        repo.setMeta(FEED_SUBJECT_BACKFILL_META, true);
        backfillScheduled = false;
        console.info(`[baglib:feed] One-time subject backfill classified ${classifiedCount} item(s).`);
        onFinished?.(classifiedCount);
      }
    } catch (error) {
      backfillScheduled = false;
      console.warn('[baglib:feed] Background subject backfill failed:', error);
    }
  };

  const timer = setTimeout(runChunk, 50);
  timer.unref?.();
}
