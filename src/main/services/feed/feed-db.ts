import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import {
  evaluateFeedRules,
  FEED_RETENTION_CAP,
  FEED_CLEANUP_KEEP_PER_SOURCE,
  isScholarlyInterestTag,
  normalizeFeedCleanupDays,
  type FeedCleanupDays,
  normalizeFeedTextForSearch,
  type FeedCountsSnapshot,
  type FeedDomainPillar,
  type FeedHealthStatus,
  type FeedItem,
  type FeedItemSubject,
  type FeedList,
  type FeedMediaType,
  type FeedOnboardingState,
  type FeedQueryFilter,
  type FeedRule,
  type FeedSource,
  type FeedSourceOrigin,
  type FeedSourceRemovalSummary,
  type FeedSourceSubjectMode,
  type FeedSourceType,
  type FeedSubjectOrigin,
  type ScholarlyInterestTag,
} from '../../../shared/feed';

export const FEED_LISTING_CLEANUP_META = 'cleanup.listingGuard.v1.done';
export const FEED_SUBJECT_BACKFILL_META = 'subjects.backfill.v1.done';
export const FEED_SUBJECT_CORRECTIONS_CAP = 5000;
const FEED_SUBJECT_SENTINEL_NONE = '_none';
const FEED_ITEM_CATEGORIES_MAX = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const FEED_ITEM_CATEGORY_MAX_CHARS = 80;
const FEED_CORRECTION_SUMMARY_MAX_CHARS = 600;

export interface FeedItemSubjectInput {
  subject: ScholarlyInterestTag;
  origin: FeedSubjectOrigin;
  evidence: string;
}

export interface FeedSubjectCorrection {
  id: string;
  itemGuid: string;
  sourceId: string;
  sourceTitle: string;
  url: string;
  title: string;
  summary: string;
  categories: string[];
  autoSubjects: FeedItemSubjectInput[];
  userSubjects: ScholarlyInterestTag[];
  createdAt: string;
}

function serializeCategories(categories?: readonly string[] | null): string | null {
  if (!categories || categories.length === 0) return null;
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of categories) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, FEED_ITEM_CATEGORY_MAX_CHARS);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
    if (cleaned.length >= FEED_ITEM_CATEGORIES_MAX) break;
  }
  return cleaned.length > 0 ? JSON.stringify(cleaned) : null;
}

function parseCategoriesJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'string') continue;
      const trimmed = entry.trim().slice(0, FEED_ITEM_CATEGORY_MAX_CHARS);
      if (trimmed) result.push(trimmed);
      if (result.length >= FEED_ITEM_CATEGORIES_MAX) break;
    }
    return result;
  } catch {
    return [];
  }
}

export interface FeedItemInput {
  guid: string;
  title: string;
  author?: string | null;
  publishedAt?: string | null;
  url: string;
  summary?: string;
  contentHtml?: string | null;
  contentMarkdown?: string | null;
  mediaUrl?: string | null;
  mediaType?: FeedMediaType;
  thumbnailUrl?: string | null;
  categories?: string[];
  subjects?: FeedItemSubjectInput[];
}

export interface UpsertFeedSourceInput {
  id?: string;
  title: string;
  url: string;
  feedUrl: string;
  sourceType: FeedSourceType;
  domainPillar: FeedDomainPillar;
  categorySlug?: string;
  selectorConfigJson?: string | null;
  enabled?: boolean;
  isRaqaiqWird?: boolean;
  bypassExtensions?: boolean;
  subjectMode?: FeedSourceSubjectMode | null;
  catalogId?: string | null;
  origin?: FeedSourceOrigin;
  recipeId?: string | null;
  recipeVersion?: number;
  isDismissed?: boolean;
}

let singletonDb: Database.Database | null = null;
let singletonRepo: FeedRepository | null = null;

export function getFeedDatabasePath(): string {
  let userDataDir = '';
  try {
    if (app && typeof app.getPath === 'function') {
      userDataDir = app.getPath('userData');
    }
  } catch {
    // Running outside Electron main process
  }
  if (!userDataDir) {
    userDataDir = process.env.BAGLIB_DATA_DIR || path.join(process.cwd(), '.baglib-data');
  }
  const partDir = path.join(userDataDir, 'partitions');
  if (!fs.existsSync(partDir)) {
    fs.mkdirSync(partDir, { recursive: true });
  }
  return path.join(partDir, 'baglib_feed.sqlite');
}

export function initFeedSchema(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS feed_sources (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      feed_url TEXT NOT NULL,
      source_type TEXT NOT NULL,
      domain_pillar TEXT NOT NULL DEFAULT 'akhirah',
      category_slug TEXT NOT NULL DEFAULT 'general',
      selector_config_json TEXT,
      etag TEXT,
      last_modified TEXT,
      last_fetched_at TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      is_raqaiq_wird INTEGER NOT NULL DEFAULT 0,
      bypass_extensions INTEGER NOT NULL DEFAULT 0,
      catalog_id TEXT,
      origin TEXT NOT NULL DEFAULT 'user_custom',
      recipe_id TEXT,
      recipe_version INTEGER NOT NULL DEFAULT 0,
      is_dismissed INTEGER NOT NULL DEFAULT 0,
      health_status TEXT NOT NULL DEFAULT 'ok',
      last_error TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_feed_sources_feed_url ON feed_sources(feed_url);
    CREATE INDEX IF NOT EXISTS idx_feed_sources_catalog_id ON feed_sources(catalog_id);

    CREATE TABLE IF NOT EXISTS feed_items (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES feed_sources(id) ON DELETE CASCADE,
      guid TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT,
      published_at TEXT,
      url TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      content_html TEXT,
      content_markdown TEXT,
      media_url TEXT,
      media_type TEXT NOT NULL DEFAULT 'article',
      thumbnail_url TEXT,
      categories_json TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_saved_later INTEGER NOT NULL DEFAULT 0,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      fetched_at TEXT NOT NULL,
      UNIQUE(source_id, guid)
    );

    CREATE INDEX IF NOT EXISTS idx_feed_items_source_pub ON feed_items(source_id, published_at DESC, fetched_at DESC);
    CREATE INDEX IF NOT EXISTS idx_feed_items_unread ON feed_items(is_read, is_hidden, published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_feed_items_saved ON feed_items(is_saved_later, is_favorite);

    CREATE TABLE IF NOT EXISTS feed_lists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feed_item_lists (
      item_id TEXT NOT NULL REFERENCES feed_items(id) ON DELETE CASCADE,
      list_id TEXT NOT NULL REFERENCES feed_lists(id) ON DELETE CASCADE,
      PRIMARY KEY(item_id, list_id)
    );

    CREATE TABLE IF NOT EXISTS feed_item_subjects (
      item_id TEXT NOT NULL REFERENCES feed_items(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      origin TEXT NOT NULL,
      evidence TEXT NOT NULL DEFAULT '',
      locked INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(item_id, subject)
    );

    CREATE INDEX IF NOT EXISTS idx_feed_item_subjects_subject ON feed_item_subjects(subject);

    CREATE TABLE IF NOT EXISTS feed_subject_corrections (
      id TEXT PRIMARY KEY,
      item_guid TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_title TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      categories_json TEXT,
      auto_subjects_json TEXT NOT NULL DEFAULT '[]',
      user_subjects_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_feed_subject_corrections_source_guid
      ON feed_subject_corrections(source_id, item_guid);
    CREATE INDEX IF NOT EXISTS idx_feed_subject_corrections_created_at
      ON feed_subject_corrections(created_at DESC);

    CREATE TABLE IF NOT EXISTS feed_rules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source_id TEXT REFERENCES feed_sources(id) ON DELETE CASCADE,
      match_field TEXT NOT NULL DEFAULT 'any',
      pattern TEXT NOT NULL,
      is_regex INTEGER NOT NULL DEFAULT 0,
      action TEXT NOT NULL,
      target_list_id TEXT REFERENCES feed_lists(id) ON DELETE SET NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feed_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS feed_items_fts USING fts5(
      item_id UNINDEXED,
      title_norm,
      summary_norm,
      content_norm
    );
  `);

  // Idempotent migration for existing feed_sources tables
  const cols = db.prepare('PRAGMA table_info(feed_sources)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'bypass_extensions')) {
    db.exec('ALTER TABLE feed_sources ADD COLUMN bypass_extensions INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.some((c) => c.name === 'subject_mode')) {
    db.exec('ALTER TABLE feed_sources ADD COLUMN subject_mode TEXT');
  }

  // Idempotent migration for existing feed_items tables (KEY-676)
  const itemCols = db.prepare('PRAGMA table_info(feed_items)').all() as Array<{ name: string }>;
  if (!itemCols.some((c) => c.name === 'categories_json')) {
    db.exec('ALTER TABLE feed_items ADD COLUMN categories_json TEXT');
  }
}

interface RawFeedSourceRow {
  id: string;
  title: string;
  url: string;
  feed_url: string;
  source_type: FeedSourceType;
  domain_pillar: FeedDomainPillar;
  category_slug: string;
  selector_config_json: string | null;
  etag: string | null;
  last_modified: string | null;
  last_fetched_at: string | null;
  enabled: number;
  is_raqaiq_wird: number;
  bypass_extensions?: number;
  subject_mode?: string | null;
  catalog_id: string | null;
  origin: FeedSourceOrigin;
  recipe_id: string | null;
  recipe_version: number;
  is_dismissed: number;
  health_status: FeedHealthStatus;
  last_error: string | null;
  consecutive_failures: number;
  created_at: string;
  updated_at: string;
  unread_count?: number;
}

interface RawFeedItemRow {
  id: string;
  source_id: string;
  guid: string;
  title: string;
  author: string | null;
  published_at: string | null;
  url: string;
  summary: string;
  content_html: string | null;
  content_markdown: string | null;
  media_url: string | null;
  media_type: FeedMediaType;
  thumbnail_url: string | null;
  categories_json?: string | null;
  is_read: number;
  is_favorite: number;
  is_saved_later: number;
  is_hidden: number;
  fetched_at: string;
  source_title?: string;
  source_type?: FeedSourceType;
  domain_pillar?: FeedDomainPillar;
  is_raqaiq_wird?: number;
}

function mapSource(row: RawFeedSourceRow): FeedSource {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    feedUrl: row.feed_url,
    sourceType: row.source_type,
    domainPillar: row.domain_pillar,
    categorySlug: row.category_slug,
    selectorConfigJson: row.selector_config_json,
    etag: row.etag,
    lastModified: row.last_modified,
    lastFetchedAt: row.last_fetched_at,
    enabled: row.enabled === 1,
    isRaqaiqWird: row.is_raqaiq_wird === 1,
    bypassExtensions: row.bypass_extensions === 1,
    subjectMode: row.subject_mode === 'single' || row.subject_mode === 'mixed' ? row.subject_mode : null,
    catalogId: row.catalog_id,
    origin: row.origin,
    recipeId: row.recipe_id,
    recipeVersion: row.recipe_version ?? 0,
    isDismissed: row.is_dismissed === 1,
    healthStatus: row.health_status,
    lastError: row.last_error,
    consecutiveFailures: row.consecutive_failures ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    unreadCount: row.unread_count ?? 0,
  };
}

function mapItem(row: RawFeedItemRow, listIds?: string[], subjects?: FeedItemSubject[]): FeedItem {
  return {
    id: row.id,
    sourceId: row.source_id,
    guid: row.guid,
    title: row.title,
    author: row.author,
    publishedAt: row.published_at,
    url: row.url,
    summary: row.summary,
    contentHtml: row.content_html,
    contentMarkdown: row.content_markdown,
    mediaUrl: row.media_url,
    mediaType: row.media_type,
    thumbnailUrl: row.thumbnail_url,
    isRead: row.is_read === 1,
    isFavorite: row.is_favorite === 1,
    isSavedLater: row.is_saved_later === 1,
    isHidden: row.is_hidden === 1,
    fetchedAt: row.fetched_at,
    sourceTitle: row.source_title,
    sourceType: row.source_type,
    domainPillar: row.domain_pillar,
    isRaqaiqWird: row.is_raqaiq_wird === 1,
    listIds,
    subjects,
  };
}

function buildFtsMatchQuery(rawQuery: string): string {
  const norm = normalizeFeedTextForSearch(rawQuery);
  const tokens = norm.match(/[\p{L}\p{N}_]+/gu) ?? [];
  if (!tokens.length) return '';
  return tokens.map(t => `"${t.replace(/"/g, '')}"*`).join(' AND ');
}

export class FeedRepository {
  constructor(public readonly db: Database.Database) {
    initFeedSchema(this.db);
  }

  getMeta<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM feed_meta WHERE key = ?').get(key) as { value: string } | undefined;
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  setMeta(key: string, value: unknown): void {
    this.db.prepare('INSERT INTO feed_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
      key,
      JSON.stringify(value),
    );
  }

  getOnboardingState(): FeedOnboardingState {
    return this.getMeta<FeedOnboardingState>('onboarding', {
      completed: false,
      selectedInterests: [],
      raqaiqWirdEnabled: false,
      raqaiqPromptShown: false,
      raqaiqPromptDismissed: false,
      sessionCount: 0,
      remoteRegistryUrl: null,
      lastRegistrySyncAt: null,
    });
  }

  saveOnboardingState(patch: Partial<FeedOnboardingState>): FeedOnboardingState {
    const next: FeedOnboardingState = { ...this.getOnboardingState(), ...patch };
    this.setMeta('onboarding', next);
    return next;
  }

  bumpSessionCount(): FeedOnboardingState {
    const current = this.getOnboardingState();
    return this.saveOnboardingState({ sessionCount: (current.sessionCount || 0) + 1 });
  }

  listSources(includeDismissed = false): FeedSource[] {
    const rows = this.db.prepare(`
      SELECT s.*, (
        SELECT COUNT(*) FROM feed_items i
        WHERE i.source_id = s.id AND i.is_read = 0 AND i.is_hidden = 0
      ) AS unread_count
      FROM feed_sources s
      ${includeDismissed ? '' : "WHERE s.is_dismissed = 0 AND s.feed_url NOT LIKE 'baglib://saved-browser/%'"}
      ORDER BY s.domain_pillar ASC, s.title ASC
    `).all() as RawFeedSourceRow[];
    return rows.map(mapSource);
  }

  getSource(id: string): FeedSource | null {
    const row = this.db.prepare('SELECT * FROM feed_sources WHERE id = ?').get(id) as RawFeedSourceRow | undefined;
    return row ? mapSource(row) : null;
  }

  getSourceByFeedUrl(feedUrl: string): FeedSource | null {
    const row = this.db.prepare('SELECT * FROM feed_sources WHERE feed_url = ?').get(feedUrl) as RawFeedSourceRow | undefined;
    return row ? mapSource(row) : null;
  }

  getSourceByCatalogId(catalogId: string): FeedSource | null {
    const row = this.db.prepare('SELECT * FROM feed_sources WHERE catalog_id = ?').get(catalogId) as RawFeedSourceRow | undefined;
    return row ? mapSource(row) : null;
  }

  upsertSource(input: UpsertFeedSourceInput): FeedSource {
    const now = new Date().toISOString();
    const existing = input.id
      ? this.getSource(input.id)
      : (input.catalogId ? this.getSourceByCatalogId(input.catalogId) : null) ?? this.getSourceByFeedUrl(input.feedUrl);

    if (existing) {
      const reactivating = existing.isDismissed && input.isDismissed === false;
      this.db.prepare(`
        UPDATE feed_sources SET
          title = ?,
          url = ?,
          feed_url = ?,
          source_type = ?,
          domain_pillar = ?,
          category_slug = ?,
          selector_config_json = ?,
          enabled = ?,
          is_raqaiq_wird = ?,
          bypass_extensions = ?,
          subject_mode = ?,
          catalog_id = COALESCE(?, catalog_id),
          recipe_id = COALESCE(?, recipe_id),
          recipe_version = COALESCE(?, recipe_version),
          is_dismissed = ?,
          etag = CASE WHEN ? = 1 THEN NULL ELSE etag END,
          last_modified = CASE WHEN ? = 1 THEN NULL ELSE last_modified END,
          health_status = CASE WHEN ? = 1 THEN 'ok' ELSE health_status END,
          last_error = CASE WHEN ? = 1 THEN NULL ELSE last_error END,
          consecutive_failures = CASE WHEN ? = 1 THEN 0 ELSE consecutive_failures END,
          updated_at = ?
        WHERE id = ?
      `).run(
        input.title,
        input.url,
        input.feedUrl,
        input.sourceType,
        input.domainPillar,
        input.categorySlug ?? existing.categorySlug,
        input.selectorConfigJson !== undefined ? input.selectorConfigJson : existing.selectorConfigJson,
        input.enabled !== undefined ? (input.enabled ? 1 : 0) : (existing.enabled ? 1 : 0),
        input.isRaqaiqWird !== undefined ? (input.isRaqaiqWird ? 1 : 0) : (existing.isRaqaiqWird ? 1 : 0),
        input.bypassExtensions !== undefined ? (input.bypassExtensions ? 1 : 0) : (existing.bypassExtensions ? 1 : 0),
        input.subjectMode !== undefined ? input.subjectMode : (existing.subjectMode ?? null),
        input.catalogId ?? null,
        input.recipeId ?? null,
        input.recipeVersion ?? existing.recipeVersion,
        input.isDismissed !== undefined ? (input.isDismissed ? 1 : 0) : (existing.isDismissed ? 1 : 0),
        reactivating ? 1 : 0,
        reactivating ? 1 : 0,
        reactivating ? 1 : 0,
        reactivating ? 1 : 0,
        reactivating ? 1 : 0,
        now,
        existing.id,
      );
      return this.getSource(existing.id)!;
    }

    const id = input.id || randomUUID();
    this.db.prepare(`
      INSERT INTO feed_sources (
        id, title, url, feed_url, source_type, domain_pillar, category_slug,
        selector_config_json, enabled, is_raqaiq_wird, bypass_extensions, subject_mode, catalog_id, origin,
        recipe_id, recipe_version, is_dismissed, health_status, consecutive_failures,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', 0, ?, ?)
    `).run(
      id,
      input.title,
      input.url,
      input.feedUrl,
      input.sourceType,
      input.domainPillar,
      input.categorySlug ?? input.domainPillar,
      input.selectorConfigJson ?? null,
      input.enabled === false ? 0 : 1,
      input.isRaqaiqWird ? 1 : 0,
      input.bypassExtensions ? 1 : 0,
      input.subjectMode ?? null,
      input.catalogId ?? null,
      input.origin ?? 'user_custom',
      input.recipeId ?? null,
      input.recipeVersion ?? 0,
      input.isDismissed ? 1 : 0,
      now,
      now,
    );
    return this.getSource(id)!;
  }

  updateSourceMeta(
    id: string,
    patch: Partial<{
      title: string;
      url: string;
      feedUrl: string;
      sourceType: FeedSourceType;
      domainPillar: FeedDomainPillar;
      categorySlug: string;
      selectorConfigJson: string | null;
      enabled: boolean;
      isRaqaiqWird: boolean;
      bypassExtensions: boolean;
      subjectMode: FeedSourceSubjectMode | null;
      isDismissed: boolean;
      recipeId: string | null;
      recipeVersion: number;
    }>,
  ): FeedSource | null {
    const existing = this.getSource(id);
    if (!existing) return null;
    const nextUrl = patch.url ?? existing.url;
    const nextFeedUrl = patch.feedUrl ?? existing.feedUrl;
    const nextSourceType = patch.sourceType ?? existing.sourceType;
    const nextSelectorConfig =
      patch.selectorConfigJson !== undefined ? patch.selectorConfigJson : existing.selectorConfigJson;
    const fetchConfigChanged =
      nextFeedUrl !== existing.feedUrl ||
      nextSourceType !== existing.sourceType ||
      nextSelectorConfig !== existing.selectorConfigJson;
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE feed_sources SET
        title = ?,
        url = ?,
        feed_url = ?,
        source_type = ?,
        domain_pillar = ?,
        category_slug = ?,
        selector_config_json = ?,
        enabled = ?,
        is_raqaiq_wird = ?,
        bypass_extensions = ?,
        subject_mode = ?,
        is_dismissed = ?,
        recipe_id = ?,
        recipe_version = ?,
        etag = CASE WHEN ? = 1 THEN NULL ELSE etag END,
        last_modified = CASE WHEN ? = 1 THEN NULL ELSE last_modified END,
        health_status = CASE WHEN ? = 1 THEN 'ok' ELSE health_status END,
        last_error = CASE WHEN ? = 1 THEN NULL ELSE last_error END,
        consecutive_failures = CASE WHEN ? = 1 THEN 0 ELSE consecutive_failures END,
        updated_at = ?
      WHERE id = ?
    `).run(
      patch.title ?? existing.title,
      nextUrl,
      nextFeedUrl,
      nextSourceType,
      patch.domainPillar ?? existing.domainPillar,
      patch.categorySlug ?? existing.categorySlug,
      nextSelectorConfig,
      patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : (existing.enabled ? 1 : 0),
      patch.isRaqaiqWird !== undefined ? (patch.isRaqaiqWird ? 1 : 0) : (existing.isRaqaiqWird ? 1 : 0),
      patch.bypassExtensions !== undefined ? (patch.bypassExtensions ? 1 : 0) : (existing.bypassExtensions ? 1 : 0),
      patch.subjectMode !== undefined ? patch.subjectMode : (existing.subjectMode ?? null),
      patch.isDismissed !== undefined ? (patch.isDismissed ? 1 : 0) : (existing.isDismissed ? 1 : 0),
      patch.recipeId !== undefined ? patch.recipeId : existing.recipeId,
      patch.recipeVersion ?? existing.recipeVersion,
      fetchConfigChanged ? 1 : 0,
      fetchConfigChanged ? 1 : 0,
      fetchConfigChanged ? 1 : 0,
      fetchConfigChanged ? 1 : 0,
      fetchConfigChanged ? 1 : 0,
      now,
      id,
    );
    return this.getSource(id);
  }

  recordFetchSuccess(sourceId: string, meta: { etag?: string | null; lastModified?: string | null; redirectFeedUrl?: string | null }): void {
    const now = new Date().toISOString();
    if (meta.redirectFeedUrl) {
      const collision = this.getSourceByFeedUrl(meta.redirectFeedUrl);
      if (!collision || collision.id === sourceId) {
        this.db.prepare('UPDATE feed_sources SET feed_url = ? WHERE id = ?').run(meta.redirectFeedUrl, sourceId);
      }
    }
    this.db.prepare(`
      UPDATE feed_sources SET
        etag = COALESCE(?, etag),
        last_modified = COALESCE(?, last_modified),
        last_fetched_at = ?,
        health_status = 'ok',
        last_error = NULL,
        consecutive_failures = 0,
        updated_at = ?
      WHERE id = ?
    `).run(meta.etag ?? null, meta.lastModified ?? null, now, now, sourceId);
  }

  recordFetchError(sourceId: string, errorMsg: string): void {
    const current = this.getSource(sourceId);
    if (!current) return;
    const failures = current.consecutiveFailures + 1;
    const health: FeedHealthStatus = failures >= 3 ? 'error' : 'warning';
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE feed_sources SET
        last_fetched_at = ?,
        health_status = ?,
        last_error = ?,
        consecutive_failures = ?,
        updated_at = ?
      WHERE id = ?
    `).run(now, health, errorMsg.slice(0, 500), failures, now, sourceId);
  }

  /**
   * KEY-931: count kept (starred, Read later, or in a reading list) and unkept articles for a source
   * before showing the removal confirmation dialog.
   */
  getSourceRemovalSummary(sourceId: string): FeedSourceRemovalSummary {
    const row = this.db.prepare(`
      SELECT
        SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END) AS starred_count,
        SUM(CASE WHEN is_saved_later = 1 THEN 1 ELSE 0 END) AS saved_later_count,
        SUM(CASE WHEN EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = feed_items.id) THEN 1 ELSE 0 END) AS listed_count,
        SUM(CASE WHEN is_favorite = 1 OR is_saved_later = 1 OR EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = feed_items.id) THEN 1 ELSE 0 END) AS total_kept_count,
        SUM(CASE WHEN is_favorite = 0 AND is_saved_later = 0 AND NOT EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = feed_items.id) THEN 1 ELSE 0 END) AS unkept_count
      FROM feed_items
      WHERE source_id = ? AND is_hidden = 0
    `).get(sourceId) as {
      starred_count: number | null;
      saved_later_count: number | null;
      listed_count: number | null;
      total_kept_count: number | null;
      unkept_count: number | null;
    } | undefined;
    return {
      starredCount: row?.starred_count ?? 0,
      savedLaterCount: row?.saved_later_count ?? 0,
      listedCount: row?.listed_count ?? 0,
      totalKeptCount: row?.total_kept_count ?? 0,
      unkeptCount: row?.unkept_count ?? 0,
    };
  }

  /**
   * Remove a source (KEY-931).
   * Always deletes only articles the user did not keep (unstarred, not Read later, not in any reading list, and not in
   * `protectedIds`: those with notes, quotes or highlights, which open from the note).
   * If any kept articles remain (or the source is from BagLib's directory/catalog), the source row stays
   * hidden (`is_dismissed = 1, enabled = 0`) so kept articles keep their source name and stay readable under
   * Favorites, Read later, and Reading Lists, while sync stops fetching it. Adding the same feed URL again
   * reactivates the source cleanly.
   */
  removeSource(id: string, protectedIds: ReadonlySet<string> = new Set()): boolean {
    const src = this.getSource(id);
    if (!src) return false;
    const isCatalogSource = Boolean(
      src.catalogId || src.origin === 'developer_default' || src.origin === 'developer_directory',
    );
    return this.db.transaction(() => {
      const unkept = (this.db.prepare(`
        SELECT id FROM feed_items
        WHERE source_id = ?
          AND is_favorite = 0
          AND is_saved_later = 0
          AND NOT EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = feed_items.id)
      `).all(id) as { id: string }[]).filter(row => !protectedIds.has(row.id));
      if (unkept.length > 0) {
        const delFts = this.db.prepare('DELETE FROM feed_items_fts WHERE item_id = ?');
        const delItem = this.db.prepare('DELETE FROM feed_items WHERE id = ?');
        for (const row of unkept) {
          delFts.run(row.id);
          delItem.run(row.id);
        }
      }

      const remainingKept = (
        this.db.prepare('SELECT COUNT(*) AS n FROM feed_items WHERE source_id = ?').get(id) as { n: number }
      ).n;

      if (isCatalogSource || remainingKept > 0) {
        const res = this.db
          .prepare('UPDATE feed_sources SET is_dismissed = 1, enabled = 0, updated_at = ? WHERE id = ?')
          .run(new Date().toISOString(), id);
        return res.changes > 0;
      }

      const res = this.db.prepare('DELETE FROM feed_sources WHERE id = ?').run(id);
      return res.changes > 0;
    })();
  }

  upsertItems(sourceId: string, incoming: readonly FeedItemInput[]): { inserted: number; updated: number; pruned: number } {
    if (!incoming.length) return { inserted: 0, updated: 0, pruned: 0 };
    const rules = this.listRules();
    const now = new Date().toISOString();
    // With old-news cleanup on, an item older than the cutoff that is not stored yet is one the cleanup already
    // removed (or would remove at once): do not bring it back. A source with few items still gets them.
    const cleanupCutoff = this.cleanupCutoffMs();
    const sourceItemCount = cleanupCutoff === null ? 0 : (this.db.prepare('SELECT COUNT(*) AS n FROM feed_items WHERE source_id = ?').get(sourceId) as { n: number }).n;
    const skipOld = cleanupCutoff !== null && sourceItemCount >= FEED_CLEANUP_KEEP_PER_SOURCE;

    const findExisting = this.db.prepare('SELECT id, content_html, content_markdown FROM feed_items WHERE source_id = ? AND guid = ?');
    const insertItem = this.db.prepare(`
      INSERT INTO feed_items (
        id, source_id, guid, title, author, published_at, url, summary,
        content_html, content_markdown, media_url, media_type, thumbnail_url,
        categories_json, is_read, is_favorite, is_saved_later, is_hidden, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateItem = this.db.prepare(`
      UPDATE feed_items SET
        title = ?,
        author = COALESCE(?, author),
        published_at = COALESCE(?, published_at),
        url = ?,
        summary = CASE WHEN length(?) > length(summary) THEN ? ELSE summary END,
        media_url = COALESCE(?, media_url),
        media_type = ?,
        thumbnail_url = COALESCE(?, thumbnail_url),
        content_html = COALESCE(?, content_html),
        content_markdown = COALESCE(?, content_markdown),
        categories_json = COALESCE(?, categories_json),
        fetched_at = ?
      WHERE id = ?
    `);
    const deleteFts = this.db.prepare('DELETE FROM feed_items_fts WHERE item_id = ?');
    const insertFts = this.db.prepare('INSERT INTO feed_items_fts (item_id, title_norm, summary_norm, content_norm) VALUES (?, ?, ?, ?)');
    const attachList = this.db.prepare('INSERT OR IGNORE INTO feed_item_lists (item_id, list_id) VALUES (?, ?)');

    let inserted = 0;
    let updated = 0;

    const tx = this.db.transaction(() => {
      for (const item of incoming) {
        const guid = (item.guid || item.url || item.title).slice(0, 500);
        if (!guid) continue;
        const summary = item.summary ?? '';
        const mediaType: FeedMediaType = item.mediaType ?? 'article';
        const categoriesJson = serializeCategories(item.categories);

        const existing = findExisting.get(sourceId, guid) as
          | { id: string; content_html: string | null; content_markdown: string | null }
          | undefined;

        if (existing) {
          updateItem.run(
            item.title,
            item.author ?? null,
            item.publishedAt ?? null,
            item.url,
            summary,
            summary,
            item.mediaUrl ?? null,
            mediaType,
            item.thumbnailUrl ?? null,
            item.contentHtml ?? null,
            item.contentMarkdown ?? null,
            categoriesJson,
            now,
            existing.id,
          );
          const contentPlain = item.contentMarkdown ?? existing.content_markdown ?? '';
          deleteFts.run(existing.id);
          insertFts.run(
            existing.id,
            normalizeFeedTextForSearch(item.title),
            normalizeFeedTextForSearch(summary),
            normalizeFeedTextForSearch(contentPlain),
          );
          if (item.subjects !== undefined) {
            this.writeAutoSubjectsInTx(existing.id, item.subjects);
          }
          updated++;
        } else {
          if (skipOld && item.publishedAt) {
            const published = Date.parse(item.publishedAt);
            if (Number.isFinite(published) && published < (cleanupCutoff as number)) continue;
          }
          const id = randomUUID();
          const effects = evaluateFeedRules(
            {
              sourceId,
              title: item.title,
              summary,
              author: item.author ?? null,
              url: item.url,
            },
            rules,
          );
          insertItem.run(
            id,
            sourceId,
            guid,
            item.title,
            item.author ?? null,
            item.publishedAt ?? null,
            item.url,
            summary,
            item.contentHtml ?? null,
            item.contentMarkdown ?? null,
            item.mediaUrl ?? null,
            mediaType,
            item.thumbnailUrl ?? null,
            categoriesJson,
            effects.isRead ? 1 : 0,
            effects.isFavorite ? 1 : 0,
            effects.isSavedLater ? 1 : 0,
            effects.isHidden ? 1 : 0,
            now,
          );
          insertFts.run(
            id,
            normalizeFeedTextForSearch(item.title),
            normalizeFeedTextForSearch(summary),
            normalizeFeedTextForSearch(item.contentMarkdown ?? ''),
          );
          for (const listId of effects.listIds) {
            attachList.run(id, listId);
          }
          if (item.subjects !== undefined) {
            this.writeAutoSubjectsInTx(id, item.subjects);
          }
          inserted++;
        }
      }
    });
    tx();

    const pruned = this.pruneSourceItems(sourceId, FEED_RETENTION_CAP);
    return { inserted, updated, pruned };
  }

  getCleanupDays(): FeedCleanupDays {
    return normalizeFeedCleanupDays(this.getMeta<unknown>('cleanup.days', undefined));
  }

  setCleanupDays(days: unknown): FeedCleanupDays {
    const next = normalizeFeedCleanupDays(days);
    this.setMeta('cleanup.days', next);
    return next;
  }

  /**
   * News from before this time stays although it is old: the reader chose to keep it when applying a new age (KEY-860).
   * News that passes the age later is still removed.
   */
  private cleanupKeepBeforeMs(): number | null {
    const value = this.getMeta<unknown>('cleanup.keepBefore', null);
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  /** Saves a new age. With `removeOld` false, the news that is already older than it is kept. */
  applyCleanup(days: unknown, removeOld: boolean, protectedIds: ReadonlySet<string>, now = Date.now()): FeedCleanupDays {
    const next = normalizeFeedCleanupDays(days);
    this.db.transaction(() => {
      if (removeOld) this.setMeta('cleanup.keepBefore', null);
      else if (next > 0 && this.oldUnreadIds(next, protectedIds, now).length > 0) {
        this.setMeta('cleanup.keepBefore', Math.max(this.cleanupKeepBeforeMs() ?? 0, now - next * DAY_MS));
      }
      this.setCleanupDays(next);
    })();
    return next;
  }

  /** The time before which unread news counts as old, or null when cleanup is off. */
  private cleanupCutoffMs(now = Date.now()): number | null {
    const days = this.getCleanupDays();
    return days > 0 ? now - days * DAY_MS : null;
  }

  /**
   * Unread items older than `days`, or only those from `keepBefore` on. Never read, favourite, saved-for-later or
   * listed items, items in `protectedIds` (those with notes, quotes or highlights), or each source's newest few items.
   */
  oldUnreadIds(days: FeedCleanupDays, protectedIds: ReadonlySet<string>, now = Date.now(), keepBefore: number | null = null): string[] {
    if (days === 0) return [];
    const cutoff = now - days * DAY_MS;
    const rows = this.db.prepare(`
      SELECT id, source_id, published_at, fetched_at FROM feed_items
      WHERE is_read = 0
        AND is_favorite = 0
        AND is_saved_later = 0
        AND NOT EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = feed_items.id)
    `).all() as { id: string; source_id: string; published_at: string | null; fetched_at: string }[];
    const newest = this.db.prepare(`
      SELECT id FROM feed_items WHERE source_id = ?
      ORDER BY COALESCE(published_at, fetched_at) DESC, fetched_at DESC LIMIT ?
    `);
    const keptBySource = new Map<string, Set<string>>();
    const stale: string[] = [];
    for (const row of rows) {
      if (protectedIds.has(row.id)) continue;
      const published = row.published_at ? Date.parse(row.published_at) : NaN;
      const age = Number.isFinite(published) ? published : Date.parse(row.fetched_at);
      if (!Number.isFinite(age) || age >= cutoff || (keepBefore !== null && age < keepBefore)) continue;
      let kept = keptBySource.get(row.source_id);
      if (!kept) {
        kept = new Set((newest.all(row.source_id, FEED_CLEANUP_KEEP_PER_SOURCE) as { id: string }[]).map(r => r.id));
        keptBySource.set(row.source_id, kept);
      }
      if (!kept.has(row.id)) stale.push(row.id);
    }
    return stale;
  }

  /** Old-news cleanup: removes the unread items older than the saved age, except those the reader chose to keep. */
  pruneOldUnread(protectedIds: ReadonlySet<string>, now = Date.now()): number {
    const stale = this.oldUnreadIds(this.getCleanupDays(), protectedIds, now, this.cleanupKeepBeforeMs());
    if (!stale.length) return 0;
    const delItem = this.db.prepare('DELETE FROM feed_items WHERE id = ?');
    const delFts = this.db.prepare('DELETE FROM feed_items_fts WHERE item_id = ?');
    this.db.transaction(() => {
      for (const id of stale) {
        delFts.run(id);
        delItem.run(id);
      }
    })();
    return stale.length;
  }

  /**
   * KEY-660: hides items already synced whose link is the site's homepage, feed URL, or a pure section path on the
   * source's own host. Never touches saved-for-later, favourite or listed items, or items in `protectedIds`
   * (notes, quotes, highlights). Hidden, not deleted, so nothing is lost if the check was wrong.
   */
  hideListingItems(
    isListing: (item: {
      url: string;
      mediaType: string;
      sourceUrl: string;
      sourceFeedUrl: string;
      sourceType: string;
      categorySlug: string;
    }) => boolean,
    protectedIds: ReadonlySet<string>,
  ): number {
    const rows = this.db.prepare(`
      SELECT
        i.id,
        i.url,
        i.media_type AS media_type,
        s.url AS source_url,
        s.feed_url AS source_feed_url,
        s.source_type AS source_type,
        s.category_slug AS category_slug
      FROM feed_items i
      JOIN feed_sources s ON s.id = i.source_id
      WHERE i.is_hidden = 0
        AND i.is_favorite = 0
        AND i.is_saved_later = 0
        AND NOT EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = i.id)
    `).all() as {
      id: string;
      url: string;
      media_type: string;
      source_url: string;
      source_feed_url: string;
      source_type: string;
      category_slug: string;
    }[];
    const targets = rows.filter(
      (r) =>
        !protectedIds.has(r.id) &&
        isListing({
          url: r.url,
          mediaType: r.media_type,
          sourceUrl: r.source_url,
          sourceFeedUrl: r.source_feed_url,
          sourceType: r.source_type,
          categorySlug: r.category_slug,
        }),
    );
    if (!targets.length) return 0;
    const hide = this.db.prepare('UPDATE feed_items SET is_hidden = 1 WHERE id = ?');
    this.db.transaction(() => {
      for (const row of targets) hide.run(row.id);
    })();
    return targets.length;
  }

  /**
   * KEY-660: runs the listing cleanup at most once per profile (tracked in `feed_meta`) and logs the hidden count.
   */
  hideListingItemsOnce(
    isListing: (item: {
      url: string;
      mediaType: string;
      sourceUrl: string;
      sourceFeedUrl: string;
      sourceType: string;
      categorySlug: string;
    }) => boolean,
    protectedIds: ReadonlySet<string>,
    log: (message: string) => void = (msg) => console.info(msg),
  ): number {
    if (this.getMeta<boolean>(FEED_LISTING_CLEANUP_META, false)) {
      return 0;
    }
    const hidden = this.hideListingItems(isListing, protectedIds);
    this.setMeta(FEED_LISTING_CLEANUP_META, true);
    log(`[baglib:feed] One-time listing cleanup hid ${hidden} item(s).`);
    return hidden;
  }

  /** Keep at most `cap` non-starred, non-saved-later, non-listed items per source (lowkey-rss retention cap). */
  pruneSourceItems(sourceId: string, cap = FEED_RETENTION_CAP): number {
    const staleRows = this.db.prepare(`
      SELECT id FROM feed_items
      WHERE source_id = ?
        AND is_favorite = 0
        AND is_saved_later = 0
        AND NOT EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = feed_items.id)
      ORDER BY COALESCE(published_at, fetched_at) DESC, fetched_at DESC
      LIMIT -1 OFFSET ?
    `).all(sourceId, cap) as { id: string }[];

    if (!staleRows.length) return 0;
    const delItem = this.db.prepare('DELETE FROM feed_items WHERE id = ?');
    const delFts = this.db.prepare('DELETE FROM feed_items_fts WHERE item_id = ?');
    const tx = this.db.transaction(() => {
      for (const row of staleRows) {
        delFts.run(row.id);
        delItem.run(row.id);
      }
    });
    tx();
    return staleRows.length;
  }

  getItem(id: string): FeedItem | null {
    const row = this.db.prepare(`
      SELECT i.*, s.title AS source_title, s.source_type, s.domain_pillar, s.is_raqaiq_wird
      FROM feed_items i
      JOIN feed_sources s ON s.id = i.source_id
      WHERE i.id = ?
    `).get(id) as RawFeedItemRow | undefined;
    if (!row) return null;
    const listRows = this.db.prepare('SELECT list_id FROM feed_item_lists WHERE item_id = ?').all(id) as { list_id: string }[];
    return mapItem(row, listRows.map(r => r.list_id), this.getItemSubjects(id));
  }

  /** KEY-662: write classifier subjects inside an active transaction, never touching locked rows. */
  private writeAutoSubjectsInTx(itemId: string, subjects: readonly FeedItemSubjectInput[]): boolean {
    const hasLocked = this.db
      .prepare('SELECT 1 FROM feed_item_subjects WHERE item_id = ? AND locked = 1 LIMIT 1')
      .get(itemId);
    if (hasLocked) return false;

    this.db.prepare('DELETE FROM feed_item_subjects WHERE item_id = ? AND locked = 0').run(itemId);
    const seen = new Set<string>();
    const insert = this.db.prepare(`
      INSERT OR REPLACE INTO feed_item_subjects (item_id, subject, origin, evidence, locked)
      VALUES (?, ?, ?, ?, 0)
    `);
    let count = 0;
    for (const entry of subjects) {
      if (count >= 2) break;
      if (!isScholarlyInterestTag(entry.subject) || seen.has(entry.subject)) continue;
      seen.add(entry.subject);
      insert.run(itemId, entry.subject, entry.origin, (entry.evidence || '').slice(0, 120));
      count++;
    }
    return true;
  }

  /** KEY-662: returns the item's visible subjects (hiding internal user-cleared sentinel). */
  getItemSubjects(itemId: string): FeedItemSubject[] {
    const rows = this.db
      .prepare('SELECT subject, origin, evidence, locked FROM feed_item_subjects WHERE item_id = ? ORDER BY locked DESC, rowid ASC')
      .all(itemId) as { subject: string; origin: FeedSubjectOrigin; evidence: string; locked: number }[];
    return rows
      .filter((r) => r.subject !== FEED_SUBJECT_SENTINEL_NONE && isScholarlyInterestTag(r.subject))
      .map((r) => ({
        subject: r.subject as ScholarlyInterestTag,
        origin: r.origin,
        evidence: r.evidence,
        locked: r.locked === 1,
      }));
  }

  /** KEY-662: whether the user has locked this item's subjects (including explicitly clearing them). */
  isItemSubjectsLocked(itemId: string): boolean {
    return Boolean(
      this.db
        .prepare('SELECT 1 FROM feed_item_subjects WHERE item_id = ? AND locked = 1 LIMIT 1')
        .get(itemId),
    );
  }

  /** KEY-662: write automatic subjects unless the item is locked by the user. */
  setAutoItemSubjects(itemId: string, subjects: readonly FeedItemSubjectInput[]): boolean {
    return this.db.transaction(() => this.writeAutoSubjectsInTx(itemId, subjects))();
  }

  /** KEY-676: trim durable subject corrections to at most `cap` newest rows. */
  private trimSubjectCorrectionsInTx(cap = FEED_SUBJECT_CORRECTIONS_CAP): number {
    const res = this.db.prepare(`
      DELETE FROM feed_subject_corrections
      WHERE id IN (
        SELECT id FROM feed_subject_corrections
        ORDER BY created_at DESC, rowid DESC
        LIMIT -1 OFFSET ?
      )
    `).run(cap);
    return res.changes;
  }

  /** KEY-676: list durable user subject corrections (newest first) for future learning. */
  listSubjectCorrections(limit = FEED_SUBJECT_CORRECTIONS_CAP): FeedSubjectCorrection[] {
    const rows = this.db.prepare(`
      SELECT
        id, item_guid, source_id, source_title, url, title, summary,
        categories_json, auto_subjects_json, user_subjects_json, created_at
      FROM feed_subject_corrections
      ORDER BY created_at DESC, rowid DESC
      LIMIT ?
    `).all(Math.max(0, limit)) as Array<{
      id: string;
      item_guid: string;
      source_id: string;
      source_title: string;
      url: string;
      title: string;
      summary: string;
      categories_json: string | null;
      auto_subjects_json: string;
      user_subjects_json: string;
      created_at: string;
    }>;

    return rows.map((row) => {
      let autoSubjects: FeedItemSubjectInput[] = [];
      try {
        const parsed = JSON.parse(row.auto_subjects_json);
        if (Array.isArray(parsed)) {
          autoSubjects = parsed.filter(
            (e): e is FeedItemSubjectInput =>
              Boolean(e && typeof e === 'object' && isScholarlyInterestTag((e as { subject?: unknown }).subject)),
          );
        }
      } catch {
        autoSubjects = [];
      }
      let userSubjects: ScholarlyInterestTag[] = [];
      try {
        const parsed = JSON.parse(row.user_subjects_json);
        if (Array.isArray(parsed)) {
          userSubjects = parsed.filter(isScholarlyInterestTag);
        }
      } catch {
        userSubjects = [];
      }
      return {
        id: row.id,
        itemGuid: row.item_guid,
        sourceId: row.source_id,
        sourceTitle: row.source_title,
        url: row.url,
        title: row.title,
        summary: row.summary,
        categories: parseCategoriesJson(row.categories_json),
        autoSubjects,
        userSubjects,
        createdAt: row.created_at,
      };
    });
  }

  /** KEY-662 / KEY-676: save user-chosen subjects (0–2) with origin='user' and locked=1 and record a durable correction. */
  setUserItemSubjects(itemId: string, subjects: readonly ScholarlyInterestTag[]): FeedItemSubject[] {
    const clean = Array.from(new Set(subjects.filter(isScholarlyInterestTag))).slice(0, 2);
    this.db.transaction(() => {
      const itemRow = this.db.prepare(`
        SELECT
          i.guid,
          i.source_id,
          s.title AS source_title,
          i.url,
          i.title,
          i.summary,
          i.categories_json
        FROM feed_items i
        LEFT JOIN feed_sources s ON s.id = i.source_id
        WHERE i.id = ?
      `).get(itemId) as
        | {
            guid: string;
            source_id: string;
            source_title: string | null;
            url: string;
            title: string;
            summary: string;
            categories_json: string | null;
          }
        | undefined;

      const autoRows = this.db.prepare(`
        SELECT subject, origin, evidence
        FROM feed_item_subjects
        WHERE item_id = ? AND locked = 0
        ORDER BY rowid ASC
      `).all(itemId) as Array<{ subject: string; origin: FeedSubjectOrigin; evidence: string }>;

      const autoSubjects: FeedItemSubjectInput[] = autoRows
        .filter((r) => r.subject !== FEED_SUBJECT_SENTINEL_NONE && isScholarlyInterestTag(r.subject))
        .map((r) => ({
          subject: r.subject as ScholarlyInterestTag,
          origin: r.origin,
          evidence: r.evidence,
        }));

      this.db.prepare('DELETE FROM feed_item_subjects WHERE item_id = ?').run(itemId);
      const insert = this.db.prepare(`
        INSERT INTO feed_item_subjects (item_id, subject, origin, evidence, locked)
        VALUES (?, ?, 'user', '', 1)
      `);
      if (clean.length === 0) {
        insert.run(itemId, FEED_SUBJECT_SENTINEL_NONE);
      } else {
        for (const subject of clean) {
          insert.run(itemId, subject);
        }
      }

      if (itemRow) {
        const now = new Date().toISOString();
        const summaryTrimmed = (itemRow.summary ?? '').slice(0, FEED_CORRECTION_SUMMARY_MAX_CHARS);
        this.db.prepare(`
          INSERT INTO feed_subject_corrections (
            id, item_guid, source_id, source_title, url, title, summary,
            categories_json, auto_subjects_json, user_subjects_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(source_id, item_guid) DO UPDATE SET
            source_title = excluded.source_title,
            url = excluded.url,
            title = excluded.title,
            summary = excluded.summary,
            categories_json = COALESCE(excluded.categories_json, feed_subject_corrections.categories_json),
            user_subjects_json = excluded.user_subjects_json,
            created_at = excluded.created_at
        `).run(
          randomUUID(),
          itemRow.guid,
          itemRow.source_id,
          itemRow.source_title ?? '',
          itemRow.url,
          itemRow.title,
          summaryTrimmed,
          itemRow.categories_json ?? null,
          JSON.stringify(autoSubjects),
          JSON.stringify(clean),
          now,
        );

        this.trimSubjectCorrectionsInTx(FEED_SUBJECT_CORRECTIONS_CAP);
      }
    })();
    return this.getItemSubjects(itemId);
  }

  /** KEY-662 / KEY-676: batch-fetch items without any subject rows yet for one-time background backfill. */
  listItemsWithoutSubjects(
    limit = 100,
    afterId = '',
  ): Array<{ id: string; sourceId: string; title: string; summary: string; url: string; categories: string[] }> {
    const rows = this.db.prepare(`
      SELECT i.id, i.source_id AS sourceId, i.title, i.summary, i.url, i.categories_json
      FROM feed_items i
      WHERE i.id > ?
        AND NOT EXISTS (SELECT 1 FROM feed_item_subjects fis WHERE fis.item_id = i.id)
      ORDER BY i.id ASC
      LIMIT ?
    `).all(afterId, limit) as Array<{
      id: string;
      sourceId: string;
      title: string;
      summary: string;
      url: string;
      categories_json: string | null;
    }>;
    return rows.map((row) => ({
      id: row.id,
      sourceId: row.sourceId,
      title: row.title,
      summary: row.summary,
      url: row.url,
      categories: parseCategoriesJson(row.categories_json),
    }));
  }

  /** KEY-662 / KEY-676: list unlocked items for a single source when its subject mode changes. */
  listUnlockedItemsBySource(
    sourceId: string,
  ): Array<{ id: string; title: string; summary: string; url: string; categories: string[] }> {
    const rows = this.db.prepare(`
      SELECT i.id, i.title, i.summary, i.url, i.categories_json
      FROM feed_items i
      WHERE i.source_id = ?
        AND NOT EXISTS (SELECT 1 FROM feed_item_subjects fis WHERE fis.item_id = i.id AND fis.locked = 1)
    `).all(sourceId) as Array<{
      id: string;
      title: string;
      summary: string;
      url: string;
      categories_json: string | null;
    }>;
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      url: row.url,
      categories: parseCategoriesJson(row.categories_json),
    }));
  }

  /** KEY-661: finds an active source matching a site's normalized hostname (ignoring synthetic saved-browser sources). */
  findSourceByHost(hostKeyFn: (url: string) => string, targetHost: string): FeedSource | null {
    const sources = this.listSources(false);
    return sources.find((s) => hostKeyFn(s.url) === targetHost) ?? null;
  }

  /** KEY-661: finds an existing feed item by exact URL or normalized URL (deduplication when saving from the browser). */
  findItemByNormalizedUrl(url: string, normalize: (raw: string) => string): FeedItem | null {
    const exact = this.db.prepare(`
      SELECT i.id FROM feed_items i
      JOIN feed_sources s ON s.id = i.source_id
      WHERE s.is_dismissed = 0 AND i.url = ?
      ORDER BY i.is_saved_later DESC, i.fetched_at DESC
      LIMIT 1
    `).get(url) as { id: string } | undefined;
    if (exact) return this.getItem(exact.id);

    const targetKey = normalize(url);
    if (!targetKey) return null;
    const rows = this.db.prepare(`
      SELECT i.id, i.url FROM feed_items i
      JOIN feed_sources s ON s.id = i.source_id
      WHERE s.is_dismissed = 0
      ORDER BY i.is_saved_later DESC, i.fetched_at DESC
    `).all() as { id: string; url: string }[];
    const hit = rows.find((r) => normalize(r.url) === targetKey);
    return hit ? this.getItem(hit.id) : null;
  }

  /** KEY-661: inserts or updates a browser-clipped article straight into Read later and indexes it in FTS5. */
  saveClippedArticle(sourceId: string, input: FeedItemInput): FeedItem {
    const now = new Date().toISOString();
    const guid = (input.guid || input.url || input.title).slice(0, 500);
    const existing = this.db
      .prepare('SELECT id FROM feed_items WHERE source_id = ? AND guid = ?')
      .get(sourceId, guid) as { id: string } | undefined;

    const id = existing?.id || randomUUID();
    const summary = input.summary ?? '';
    const mediaType: FeedMediaType = input.mediaType ?? 'article';
    const categoriesJson = serializeCategories(input.categories);

    const tx = this.db.transaction(() => {
      if (existing) {
        this.db.prepare(`
          UPDATE feed_items SET
            title = ?,
            author = COALESCE(?, author),
            published_at = COALESCE(?, published_at),
            url = ?,
            summary = CASE WHEN length(?) > length(summary) THEN ? ELSE summary END,
            content_html = COALESCE(?, content_html),
            content_markdown = COALESCE(?, content_markdown),
            media_url = COALESCE(?, media_url),
            media_type = ?,
            thumbnail_url = COALESCE(NULLIF(?, ''), thumbnail_url),
            categories_json = COALESCE(?, categories_json),
            is_saved_later = 1,
            is_hidden = 0,
            fetched_at = ?
          WHERE id = ?
        `).run(
          input.title,
          input.author ?? null,
          input.publishedAt ?? now,
          input.url,
          summary,
          summary,
          input.contentHtml ?? null,
          input.contentMarkdown ?? null,
          input.mediaUrl ?? null,
          mediaType,
          input.thumbnailUrl ?? null,
          categoriesJson,
          now,
          id,
        );
      } else {
        this.db.prepare(`
          INSERT INTO feed_items (
            id, source_id, guid, title, author, published_at, url, summary,
            content_html, content_markdown, media_url, media_type, thumbnail_url,
            categories_json, is_read, is_favorite, is_saved_later, is_hidden, fetched_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, 0, ?)
        `).run(
          id,
          sourceId,
          guid,
          input.title,
          input.author ?? null,
          input.publishedAt ?? now,
          input.url,
          summary,
          input.contentHtml ?? null,
          input.contentMarkdown ?? null,
          input.mediaUrl ?? null,
          mediaType,
          input.thumbnailUrl ?? null,
          categoriesJson,
          now,
        );
      }
      this.db.prepare('DELETE FROM feed_items_fts WHERE item_id = ?').run(id);
      this.db
        .prepare('INSERT INTO feed_items_fts (item_id, title_norm, summary_norm, content_norm) VALUES (?, ?, ?, ?)')
        .run(
          id,
          normalizeFeedTextForSearch(input.title),
          normalizeFeedTextForSearch(summary),
          normalizeFeedTextForSearch(input.contentMarkdown ?? ''),
        );
      if (input.subjects !== undefined) {
        this.writeAutoSubjectsInTx(id, input.subjects);
      }
    });
    tx();
    return this.getItem(id)!;
  }

  listItems(filter: FeedQueryFilter = {}): FeedItem[] {
    // KEY-931: articles the user kept (starred, Read later, or in a reading list) remain visible
    // under those views with their source name even after the source was removed (dismissed).
    const allowDismissedSource =
      filter.smartView === 'favorites' ||
      filter.smartView === 'saved_later' ||
      Boolean(filter.listId);
    const where: string[] = allowDismissedSource
      ? ['i.is_hidden = 0']
      : ['s.is_dismissed = 0', 'i.is_hidden = 0'];
    const params: unknown[] = [];

    if (filter.smartView === 'all_unread' || filter.unreadOnly) {
      where.push('i.is_read = 0');
    }
    if (filter.smartView === 'raqaiq') {
      where.push('(s.is_raqaiq_wird = 1 OR s.domain_pillar = ?)');
      params.push('raqaiq');
    } else if (filter.smartView === 'saved_later') {
      where.push('i.is_saved_later = 1');
    } else if (filter.smartView === 'favorites') {
      where.push('i.is_favorite = 1');
    }

    if (filter.pillar) {
      where.push('s.domain_pillar = ?');
      params.push(filter.pillar);
    }
    if (filter.categorySlug) {
      where.push('s.category_slug = ?');
      params.push(filter.categorySlug);
    }
    if (filter.sourceId) {
      where.push('i.source_id = ?');
      params.push(filter.sourceId);
    }
    if (filter.listId) {
      where.push('EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = i.id AND fil.list_id = ?)');
      params.push(filter.listId);
    }
    if (filter.mediaType) {
      where.push('i.media_type = ?');
      params.push(filter.mediaType);
    }
    if (filter.subject === 'unsorted') {
      where.push(`NOT EXISTS (SELECT 1 FROM feed_item_subjects fis WHERE fis.item_id = i.id AND fis.subject != '${FEED_SUBJECT_SENTINEL_NONE}')`);
    } else if (filter.subject && filter.subject !== 'all' && isScholarlyInterestTag(filter.subject)) {
      where.push('EXISTS (SELECT 1 FROM feed_item_subjects fis WHERE fis.item_id = i.id AND fis.subject = ?)');
      params.push(filter.subject);
    }

    const ftsQuery = filter.search ? buildFtsMatchQuery(filter.search) : '';
    if (ftsQuery) {
      where.push('i.id IN (SELECT item_id FROM feed_items_fts WHERE feed_items_fts MATCH ?)');
      params.push(ftsQuery);
    }

    const limit = Math.min(200, Math.max(1, filter.limit ?? 100));
    const offset = Math.max(0, filter.offset ?? 0);
    params.push(limit, offset);

    const rows = this.db.prepare(`
      SELECT i.*, s.title AS source_title, s.source_type, s.domain_pillar, s.is_raqaiq_wird
      FROM feed_items i
      JOIN feed_sources s ON s.id = i.source_id
      WHERE ${where.join(' AND ')}
      ORDER BY COALESCE(i.published_at, i.fetched_at) DESC, i.fetched_at DESC
      LIMIT ? OFFSET ?
    `).all(...params) as RawFeedItemRow[];

    const listMap = new Map<string, string[]>();
    const subjectMap = new Map<string, FeedItemSubject[]>();
    if (rows.length > 0) {
      const ids = rows.map(r => r.id);
      const placeholders = ids.map(() => '?').join(',');
      const links = this.db
        .prepare(`SELECT item_id, list_id FROM feed_item_lists WHERE item_id IN (${placeholders})`)
        .all(...ids) as { item_id: string; list_id: string }[];
      for (const link of links) {
        const arr = listMap.get(link.item_id) ?? [];
        arr.push(link.list_id);
        listMap.set(link.item_id, arr);
      }

      const subjectRows = this.db
        .prepare(`SELECT item_id, subject, origin, evidence, locked FROM feed_item_subjects WHERE item_id IN (${placeholders}) ORDER BY locked DESC, rowid ASC`)
        .all(...ids) as { item_id: string; subject: string; origin: FeedSubjectOrigin; evidence: string; locked: number }[];
      for (const sr of subjectRows) {
        if (sr.subject === FEED_SUBJECT_SENTINEL_NONE || !isScholarlyInterestTag(sr.subject)) continue;
        const arr = subjectMap.get(sr.item_id) ?? [];
        arr.push({
          subject: sr.subject,
          origin: sr.origin,
          evidence: sr.evidence,
          locked: sr.locked === 1,
        });
        subjectMap.set(sr.item_id, arr);
      }
    }

    return rows.map(row => mapItem(row, listMap.get(row.id) ?? [], subjectMap.get(row.id) ?? []));
  }

  saveExtractedContent(
    itemId: string,
    contentHtml: string,
    contentMarkdown: string,
    thumbnailUrl?: string | null,
  ): FeedItem | null {
    const existing = this.getItem(itemId);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE feed_items SET
           content_html = ?,
           content_markdown = ?,
           thumbnail_url = COALESCE(NULLIF(thumbnail_url, ''), ?)
         WHERE id = ?`,
      )
      .run(contentHtml, contentMarkdown, thumbnailUrl ?? null, itemId);
    this.db.prepare('DELETE FROM feed_items_fts WHERE item_id = ?').run(itemId);
    this.db.prepare('INSERT INTO feed_items_fts (item_id, title_norm, summary_norm, content_norm) VALUES (?, ?, ?, ?)').run(
      itemId,
      normalizeFeedTextForSearch(existing.title),
      normalizeFeedTextForSearch(existing.summary),
      normalizeFeedTextForSearch(contentMarkdown),
    );
    return this.getItem(itemId);
  }

  updateItemFlags(
    itemId: string,
    patch: Partial<{ isRead: boolean; isFavorite: boolean; isSavedLater: boolean; isHidden: boolean }>,
  ): FeedItem | null {
    const existing = this.getItem(itemId);
    if (!existing) return null;
    this.db.prepare(`
      UPDATE feed_items SET
        is_read = ?,
        is_favorite = ?,
        is_saved_later = ?,
        is_hidden = ?
      WHERE id = ?
    `).run(
      patch.isRead !== undefined ? (patch.isRead ? 1 : 0) : (existing.isRead ? 1 : 0),
      patch.isFavorite !== undefined ? (patch.isFavorite ? 1 : 0) : (existing.isFavorite ? 1 : 0),
      patch.isSavedLater !== undefined ? (patch.isSavedLater ? 1 : 0) : (existing.isSavedLater ? 1 : 0),
      patch.isHidden !== undefined ? (patch.isHidden ? 1 : 0) : (existing.isHidden ? 1 : 0),
      itemId,
    );
    return this.getItem(itemId);
  }

  markAllReadWithIds(scope?: {
    sourceId?: string;
    pillar?: FeedDomainPillar;
    listId?: string;
    smartView?: FeedQueryFilter['smartView'];
  }): string[] {
    const allowDismissed =
      scope?.smartView === 'favorites' ||
      scope?.smartView === 'saved_later' ||
      Boolean(scope?.listId);
    const where: string[] = ['i.is_read = 0', 'i.is_hidden = 0'];
    const params: unknown[] = [];
    if (!allowDismissed) {
      where.push('s.is_dismissed = 0');
    }
    if (scope?.sourceId) {
      where.push('i.source_id = ?');
      params.push(scope.sourceId);
    } else if (scope?.pillar) {
      where.push('s.domain_pillar = ?');
      params.push(scope.pillar);
    } else if (scope?.listId) {
      where.push('EXISTS (SELECT 1 FROM feed_item_lists fil WHERE fil.item_id = i.id AND fil.list_id = ?)');
      params.push(scope.listId);
    } else if (scope?.smartView === 'raqaiq') {
      where.push('(s.is_raqaiq_wird = 1 OR s.domain_pillar = ?)');
      params.push('raqaiq');
    } else if (scope?.smartView === 'saved_later') {
      where.push('i.is_saved_later = 1');
    } else if (scope?.smartView === 'favorites') {
      where.push('i.is_favorite = 1');
    }

    return this.db.transaction(() => {
      const rows = this.db
        .prepare(
          `SELECT i.id
           FROM feed_items i
           JOIN feed_sources s ON s.id = i.source_id
           WHERE ${where.join(' AND ')}`,
        )
        .all(...params) as { id: string }[];
      if (!rows.length) return [];
      const markStmt = this.db.prepare('UPDATE feed_items SET is_read = 1 WHERE id = ?');
      for (const row of rows) {
        markStmt.run(row.id);
      }
      return rows.map((r) => r.id);
    })();
  }

  markAllRead(scope?: {
    sourceId?: string;
    pillar?: FeedDomainPillar;
    listId?: string;
    smartView?: FeedQueryFilter['smartView'];
  }): number {
    return this.markAllReadWithIds(scope).length;
  }

  markItemsUnread(itemIds: readonly string[]): number {
    const uniqueIds = Array.from(new Set(itemIds.filter((id) => typeof id === 'string' && id.length > 0)));
    if (!uniqueIds.length) return 0;
    return this.db.transaction(() => {
      const stmt = this.db.prepare('UPDATE feed_items SET is_read = 0 WHERE id = ? AND is_read = 1');
      let changes = 0;
      for (const id of uniqueIds) {
        changes += stmt.run(id).changes;
      }
      return changes;
    })();
  }

  getCounts(): FeedCountsSnapshot {
    const rows = this.db.prepare(`
      SELECT
        s.id AS source_id,
        s.domain_pillar,
        s.is_raqaiq_wird,
        SUM(CASE WHEN i.is_hidden = 0 THEN 1 ELSE 0 END) AS total_count,
        SUM(CASE WHEN i.is_read = 0 AND i.is_hidden = 0 THEN 1 ELSE 0 END) AS unread_count
      FROM feed_sources s
      LEFT JOIN feed_items i ON i.source_id = s.id
      WHERE s.is_dismissed = 0
      GROUP BY s.id
    `).all() as {
      source_id: string;
      domain_pillar: FeedDomainPillar;
      is_raqaiq_wird: number;
      total_count: number | null;
      unread_count: number | null;
    }[];

    // KEY-931: saved-for-later and starred counts include kept articles from removed (dismissed) sources.
    const keptTotals = this.db.prepare(`
      SELECT
        SUM(CASE WHEN is_saved_later = 1 AND is_hidden = 0 THEN 1 ELSE 0 END) AS saved_count,
        SUM(CASE WHEN is_favorite = 1 AND is_hidden = 0 THEN 1 ELSE 0 END) AS fav_count
      FROM feed_items
    `).get() as { saved_count: number | null; fav_count: number | null } | undefined;

    const snapshot: FeedCountsSnapshot = {
      totalUnread: 0,
      totalItems: 0,
      raqaiqUnread: 0,
      savedCount: keptTotals?.saved_count ?? 0,
      favoritesCount: keptTotals?.fav_count ?? 0,
      bySource: {},
      byPillar: { akhirah: 0, dunya: 0, raqaiq: 0 },
      bySubject: {},
      unsortedUnread: 0,
    };

    for (const r of rows) {
      const unread = r.unread_count ?? 0;
      snapshot.totalUnread += unread;
      snapshot.totalItems = (snapshot.totalItems ?? 0) + (r.total_count ?? 0);
      snapshot.bySource[r.source_id] = unread;
      snapshot.byPillar[r.domain_pillar] = (snapshot.byPillar[r.domain_pillar] ?? 0) + unread;
      if (r.is_raqaiq_wird === 1 || r.domain_pillar === 'raqaiq') {
        snapshot.raqaiqUnread += unread;
      }
    }

    const subjectCounts = this.db.prepare(`
      SELECT fis.subject, COUNT(DISTINCT i.id) AS unread_count
      FROM feed_item_subjects fis
      JOIN feed_items i ON i.id = fis.item_id
      JOIN feed_sources s ON s.id = i.source_id
      WHERE s.is_dismissed = 0
        AND i.is_hidden = 0
        AND i.is_read = 0
        AND fis.subject != '${FEED_SUBJECT_SENTINEL_NONE}'
      GROUP BY fis.subject
    `).all() as { subject: string; unread_count: number }[];
    for (const sc of subjectCounts) {
      if (isScholarlyInterestTag(sc.subject)) {
        snapshot.bySubject![sc.subject] = sc.unread_count;
      }
    }

    const unsortedRow = this.db.prepare(`
      SELECT COUNT(*) AS n
      FROM feed_items i
      JOIN feed_sources s ON s.id = i.source_id
      WHERE s.is_dismissed = 0
        AND i.is_hidden = 0
        AND i.is_read = 0
        AND NOT EXISTS (
          SELECT 1 FROM feed_item_subjects fis
          WHERE fis.item_id = i.id AND fis.subject != '${FEED_SUBJECT_SENTINEL_NONE}'
        )
    `).get() as { n: number };
    snapshot.unsortedUnread = unsortedRow?.n ?? 0;

    return snapshot;
  }

  listLists(): FeedList[] {
    const rows = this.db.prepare(`
      SELECT l.id, l.name, l.created_at, COUNT(fil.item_id) AS item_count
      FROM feed_lists l
      LEFT JOIN feed_item_lists fil ON fil.list_id = l.id
      GROUP BY l.id
      ORDER BY l.name ASC
    `).all() as { id: string; name: string; created_at: string; item_count: number }[];
    return rows.map(r => ({ id: r.id, name: r.name, createdAt: r.created_at, itemCount: r.item_count }));
  }

  createList(name: string): FeedList {
    const clean = name.trim().slice(0, 120);
    if (!clean) throw new Error('invalid-request');
    const existing = this.db.prepare('SELECT id, name, created_at FROM feed_lists WHERE name = ?').get(clean) as
      | { id: string; name: string; created_at: string }
      | undefined;
    if (existing) return { id: existing.id, name: existing.name, createdAt: existing.created_at };
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.prepare('INSERT INTO feed_lists (id, name, created_at) VALUES (?, ?, ?)').run(id, clean, now);
    return { id, name: clean, createdAt: now, itemCount: 0 };
  }

  deleteList(id: string): boolean {
    return this.db.prepare('DELETE FROM feed_lists WHERE id = ?').run(id).changes > 0;
  }

  setItemInList(itemId: string, listId: string, include: boolean): void {
    if (include) {
      this.db.prepare('INSERT OR IGNORE INTO feed_item_lists (item_id, list_id) VALUES (?, ?)').run(itemId, listId);
    } else {
      this.db.prepare('DELETE FROM feed_item_lists WHERE item_id = ? AND list_id = ?').run(itemId, listId);
    }
  }

  listRules(): FeedRule[] {
    const rows = this.db.prepare('SELECT * FROM feed_rules ORDER BY created_at DESC').all() as {
      id: string;
      name: string;
      source_id: string | null;
      match_field: FeedRule['matchField'];
      pattern: string;
      is_regex: number;
      action: FeedRule['action'];
      target_list_id: string | null;
      enabled: number;
      created_at: string;
    }[];
    return rows.map(r => ({
      id: r.id,
      name: r.name,
      sourceId: r.source_id,
      matchField: r.match_field,
      pattern: r.pattern,
      isRegex: r.is_regex === 1,
      action: r.action,
      targetListId: r.target_list_id,
      enabled: r.enabled === 1,
      createdAt: r.created_at,
    }));
  }

  saveRule(input: Omit<FeedRule, 'id' | 'createdAt'> & { id?: string }): FeedRule {
    const id = input.id || randomUUID();
    const now = new Date().toISOString();
    const existing = this.db.prepare('SELECT id FROM feed_rules WHERE id = ?').get(id);
    if (existing) {
      this.db.prepare(`
        UPDATE feed_rules SET
          name = ?, source_id = ?, match_field = ?, pattern = ?,
          is_regex = ?, action = ?, target_list_id = ?, enabled = ?
        WHERE id = ?
      `).run(
        input.name,
        input.sourceId ?? null,
        input.matchField,
        input.pattern,
        input.isRegex ? 1 : 0,
        input.action,
        input.targetListId ?? null,
        input.enabled ? 1 : 0,
        id,
      );
    } else {
      this.db.prepare(`
        INSERT INTO feed_rules (
          id, name, source_id, match_field, pattern, is_regex, action, target_list_id, enabled, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.name,
        input.sourceId ?? null,
        input.matchField,
        input.pattern,
        input.isRegex ? 1 : 0,
        input.action,
        input.targetListId ?? null,
        input.enabled !== false ? 1 : 0,
        now,
      );
    }
    const saved = this.listRules().find(r => r.id === id)!;
    if (saved.enabled && saved.action === 'hide') {
      const candidates = this.db.prepare(`
        SELECT id, source_id, title, summary, author, url
        FROM feed_items
        WHERE is_hidden = 0
      `).all() as Array<{
        id: string;
        source_id: string;
        title: string;
        summary: string;
        author: string | null;
        url: string;
      }>;
      const hideStmt = this.db.prepare('UPDATE feed_items SET is_hidden = 1 WHERE id = ?');
      const tx = this.db.transaction(() => {
        for (const row of candidates) {
          const effects = evaluateFeedRules(
            {
              sourceId: row.source_id,
              title: row.title,
              summary: row.summary,
              author: row.author,
              url: row.url,
            },
            [saved],
          );
          if (effects.isHidden) {
            hideStmt.run(row.id);
          }
        }
      });
      tx();
    }
    return saved;
  }

  deleteRule(id: string): boolean {
    return this.db.prepare('DELETE FROM feed_rules WHERE id = ?').run(id).changes > 0;
  }
}

export function getFeedDatabase(): Database.Database {
  if (singletonDb) return singletonDb;
  singletonDb = new Database(getFeedDatabasePath());
  initFeedSchema(singletonDb);
  return singletonDb;
}

export function getFeedRepository(): FeedRepository {
  if (singletonRepo) return singletonRepo;
  singletonRepo = new FeedRepository(getFeedDatabase());
  return singletonRepo;
}

export function closeFeedDatabase(): void {
  singletonRepo = null;
  if (singletonDb) {
    singletonDb.close();
    singletonDb = null;
  }
}
