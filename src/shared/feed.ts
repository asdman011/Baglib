import { normalizeArabicText } from './utils/text-normalizer';

export type FeedSourceType = 'rss' | 'youtube_playlist' | 'ojs_journal' | 'web_selector';
export type FeedDomainPillar = 'akhirah' | 'dunya' | 'raqaiq';
export type FeedSourceOrigin = 'developer_default' | 'developer_directory' | 'user_custom' | 'community_pack';
export type FeedHealthStatus = 'ok' | 'warning' | 'error';
export type FeedMediaType = 'article' | 'video' | 'audio' | 'pdf_paper';
export type FeedRuleMatchField = 'title' | 'summary' | 'author' | 'url' | 'any';
export type FeedRuleAction = 'star' | 'save_later' | 'add_to_list' | 'mark_read' | 'hide';

export type ScholarlyInterestTag =
  | 'quran'
  | 'hadith'
  | 'fiqh'
  | 'aqeedah'
  | 'arabic'
  | 'raqaiq'
  | 'math'
  | 'physics'
  | 'biology'
  | 'economics'
  | 'history'
  | 'cs_ai'
  | 'world_affairs';

export interface ScholarlyDisciplineDef {
  tag: ScholarlyInterestTag;
  pillar: 'akhirah' | 'dunya';
  titleKey: string;
}

export const SCHOLARLY_DISCIPLINES: readonly ScholarlyDisciplineDef[] = [
  // Pillar 1 — Sciences of the Afterlife & Heritage
  { tag: 'quran', pillar: 'akhirah', titleKey: 'feedInterestQuran' },
  { tag: 'hadith', pillar: 'akhirah', titleKey: 'feedInterestHadith' },
  { tag: 'fiqh', pillar: 'akhirah', titleKey: 'feedInterestFiqh' },
  { tag: 'aqeedah', pillar: 'akhirah', titleKey: 'feedInterestAqeedah' },
  { tag: 'arabic', pillar: 'akhirah', titleKey: 'feedInterestArabic' },
  { tag: 'raqaiq', pillar: 'akhirah', titleKey: 'feedInterestRaqaiq' },
  // Pillar 2 — Sciences of Civilization & the World
  { tag: 'math', pillar: 'dunya', titleKey: 'feedInterestMath' },
  { tag: 'physics', pillar: 'dunya', titleKey: 'feedInterestPhysics' },
  { tag: 'biology', pillar: 'dunya', titleKey: 'feedInterestBiology' },
  { tag: 'economics', pillar: 'dunya', titleKey: 'feedInterestEconomics' },
  { tag: 'history', pillar: 'dunya', titleKey: 'feedInterestHistory' },
  { tag: 'cs_ai', pillar: 'dunya', titleKey: 'feedInterestCsAi' },
  { tag: 'world_affairs', pillar: 'dunya', titleKey: 'feedInterestWorldAffairs' },
] as const;

export type FeedSubjectOrigin = 'source' | 'feed_tag' | 'keyword' | 'url' | 'model' | 'user';
export type FeedSourceSubjectMode = 'single' | 'mixed';
export type FeedSubjectFilter = 'all' | 'unsorted' | ScholarlyInterestTag;

export interface FeedItemSubject {
  subject: ScholarlyInterestTag;
  origin: FeedSubjectOrigin;
  evidence: string;
  locked: boolean;
}

export const SCHOLARLY_INTEREST_TAGS: readonly ScholarlyInterestTag[] = SCHOLARLY_DISCIPLINES.map((d) => d.tag);

export function isScholarlyInterestTag(value: unknown): value is ScholarlyInterestTag {
  return typeof value === 'string' && (SCHOLARLY_INTEREST_TAGS as readonly string[]).includes(value);
}

/**
 * Resolve whether a source inherits a single subject or classifies each article.
 * Defaults to 'mixed' for world_affairs sources, sources with 2+ tags, or sources with no specific tag.
 */
export function resolveSourceSubjectMode(
  explicitMode: FeedSourceSubjectMode | null | undefined,
  sourceTags: readonly ScholarlyInterestTag[],
): FeedSourceSubjectMode {
  if (explicitMode === 'single' || explicitMode === 'mixed') return explicitMode;
  if (sourceTags.length === 0) return 'mixed';
  if (sourceTags.length >= 2) return 'mixed';
  if (sourceTags.includes('world_affairs')) return 'mixed';
  return 'single';
}

export interface SelectorConfig {
  itemSelector: string;
  titleSelector: string;
  linkSelector: string;
  dateSelector?: string;
  authorSelector?: string;
  summarySelector?: string;
  pdfLinkSelector?: string;
  thumbnailSelector?: string;
  contentSelector?: string;
}

export interface FeedSource {
  id: string;
  title: string;
  url: string;
  feedUrl: string;
  sourceType: FeedSourceType;
  domainPillar: FeedDomainPillar;
  categorySlug: string;
  selectorConfigJson: string | null;
  etag: string | null;
  lastModified: string | null;
  lastFetchedAt: string | null;
  enabled: boolean;
  isRaqaiqWird: boolean;
  bypassExtensions: boolean;
  subjectMode?: FeedSourceSubjectMode | null;
  catalogId: string | null;
  origin: FeedSourceOrigin;
  recipeId: string | null;
  recipeVersion: number;
  isDismissed: boolean;
  healthStatus: FeedHealthStatus;
  lastError: string | null;
  consecutiveFailures: number;
  createdAt: string;
  updatedAt: string;
  unreadCount?: number;
}

export interface FeedItem {
  id: string;
  sourceId: string;
  guid: string;
  title: string;
  author: string | null;
  publishedAt: string | null;
  url: string;
  summary: string;
  contentHtml: string | null;
  contentMarkdown: string | null;
  mediaUrl: string | null;
  mediaType: FeedMediaType;
  thumbnailUrl: string | null;
  isRead: boolean;
  isFavorite: boolean;
  isSavedLater: boolean;
  isHidden: boolean;
  fetchedAt: string;
  sourceTitle?: string;
  sourceType?: FeedSourceType;
  domainPillar?: FeedDomainPillar;
  isRaqaiqWird?: boolean;
  listIds?: string[];
  subjects?: FeedItemSubject[];
}

export interface FeedList {
  id: string;
  name: string;
  createdAt: string;
  itemCount?: number;
}

export interface FeedRule {
  id: string;
  name: string;
  sourceId: string | null;
  matchField: FeedRuleMatchField;
  pattern: string;
  isRegex: boolean;
  action: FeedRuleAction;
  targetListId: string | null;
  enabled: boolean;
  createdAt: string;
}

export interface FeedCatalogEntry {
  catalog_id: string;
  title_ar: string;
  title_en: string;
  url: string;
  feed_url: string;
  source_type: FeedSourceType;
  domain_pillar: FeedDomainPillar;
  category_slug: string;
  interest_tags: string[];
  language: 'ar' | 'en';
  is_default_bundle: boolean;
  recipe_id: string | null;
  is_raqaiq_wird?: boolean;
}

export interface FeedCatalogManifest {
  version: number;
  updated_at: string;
  sources: FeedCatalogEntry[];
}

export interface FeedRecipeEntry {
  recipe_id: string;
  version: number;
  domain_pattern: string;
  source_type: FeedSourceType;
  selector_config: SelectorConfig;
}

export interface FeedRecipesManifest {
  version: number;
  updated_at: string;
  recipes: FeedRecipeEntry[];
}

export interface FeedDiscoveryCandidate {
  title: string;
  url: string;
  feedUrl: string;
  sourceType: FeedSourceType;
  via: 'platform' | 'html_link' | 'probe' | 'web_selector' | 'rsshub';
  selectorConfig?: SelectorConfig;
  youtubePlaylistId?: string;
  excludeShorts?: boolean;
}

export interface FeedResolveResult {
  inputUrl: string;
  normalizedUrl: string;
  candidates: FeedDiscoveryCandidate[];
  requiresCustomSelector: boolean;
  error?: string;
}

export interface FeedPackSourceEntry {
  title: string;
  url: string;
  feedUrl: string;
  sourceType: FeedSourceType;
  domainPillar: FeedDomainPillar;
  categorySlug: string;
  selectorConfig?: SelectorConfig | null;
  isRaqaiqWird?: boolean;
}

export interface FeedPackBundle {
  format: 'baglib-feeds';
  version: 1;
  exportedAt: string;
  title?: string;
  sources: FeedPackSourceEntry[];
  lists: { name: string }[];
  rules: {
    name: string;
    matchField: FeedRuleMatchField;
    pattern: string;
    isRegex: boolean;
    action: FeedRuleAction;
    listName?: string | null;
    enabled: boolean;
  }[];
}

export interface FeedOnboardingState {
  completed: boolean;
  selectedInterests: ScholarlyInterestTag[];
  raqaiqWirdEnabled: boolean;
  raqaiqPromptShown: boolean;
  raqaiqPromptDismissed: boolean;
  sessionCount: number;
  remoteRegistryUrl: string | null;
  lastRegistrySyncAt: string | null;
}

export interface FeedQueryFilter {
  smartView?: 'all_unread' | 'all' | 'raqaiq' | 'saved_later' | 'favorites';
  pillar?: FeedDomainPillar;
  categorySlug?: string;
  sourceId?: string;
  listId?: string;
  unreadOnly?: boolean;
  mediaType?: FeedMediaType;
  subject?: FeedSubjectFilter;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface FeedKnowledgeAnchor {
  id: string;
  knowledgeType: 'highlight' | 'quote' | 'note';
  quotedText: string;
  noteContent: string;
  color: string;
  feedItemId: string;
  feedItemUrl: string;
  feedItemTitle: string;
  anchorKind?: 'selection' | 'overview' | 'timestamp';
  timestampSeconds?: number | null;
  author?: string | null;
  createdAt: string;
}

export interface FeedBrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FeedBrowserState {
  attached: boolean;
  loading: boolean;
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  pickerActive: boolean;
  cacheKey?: string;
  tabId?: number;
}

export interface FeedBrowserActionEvent {
  type: 'highlight' | 'quote' | 'note';
  text: string;
  noteContent?: string;
  color?: string;
  url: string;
  title: string;
}

export type FeedSavePageResult =
  | { ok: true; status: 'saved' | 'already_saved'; item: FeedItem }
  | { ok: false; reason: 'invalid_url' | 'listing_page' | 'extract_failed'; error?: string };

export interface FeedCountsSnapshot {
  totalUnread: number;
  totalItems?: number;
  raqaiqUnread: number;
  savedCount: number;
  favoritesCount: number;
  bySource: Record<string, number>;
  byPillar: Record<FeedDomainPillar, number>;
  bySubject?: Partial<Record<ScholarlyInterestTag, number>>;
  unsortedUnread?: number;
}

export interface FeedSourceRemovalSummary {
  starredCount: number;
  savedLaterCount: number;
  listedCount: number;
  totalKeptCount: number;
  unkeptCount: number;
}

export interface FeedMarkAllReadResult {
  count: number;
  itemIds: string[];
}

export interface FeedSyncResult {
  syncedCount: number;
  newItemsCount: number;
  unchangedCount: number;
  failedSources: { sourceId: string; title: string; error: string }[];
  syncedAt: string;
}

export const FEED_RETENTION_CAP = 500;
/**
 * Old-news cleanup: unread Feed items older than this many days are removed (0 = never). Saved, favourite, listed,
 * read, and annotated items always stay, and each source keeps its few newest items so it never looks empty.
 */
export const FEED_CLEANUP_DAY_CHOICES = [1, 7, 14, 30, 0] as const;
export type FeedCleanupDays = (typeof FEED_CLEANUP_DAY_CHOICES)[number];
export const FEED_CLEANUP_DEFAULT_DAYS: FeedCleanupDays = 14;
export const FEED_CLEANUP_KEEP_PER_SOURCE = 5;
export function normalizeFeedCleanupDays(value: unknown): FeedCleanupDays {
  return (FEED_CLEANUP_DAY_CHOICES as readonly unknown[]).includes(value) ? (value as FeedCleanupDays) : FEED_CLEANUP_DEFAULT_DAYS;
}
export const FEED_IDLE_DELAY_MS = 10 * 60 * 1000;
export const FEED_MAX_CONCURRENT_FETCHES = 2;
export const FEED_REGISTRY_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const FEED_PARTITION = 'persist:baglib-feed';
/**
 * Sources marked "bypass extensions" open here: a session of its own with no extensions at all. The app's main
 * session is not clean enough, since an extension opted into "whole app" runs there too.
 */
export const FEED_CLEAN_PARTITION = 'persist:baglib-feed-clean';

/** Normalize Arabic & English text for FTS5 indexing and search without modifying stored originals. */
export function normalizeFeedTextForSearch(text: string): string {
  if (!text) return '';
  return normalizeArabicText(text, { normalizeTaaMarbuta: false }).trim().toLowerCase();
}

export interface EvaluatedRuleEffects {
  isFavorite: boolean;
  isSavedLater: boolean;
  isRead: boolean;
  isHidden: boolean;
  listIds: string[];
}

/** Evaluate user automation rules safely against an incoming feed item. */
export function evaluateFeedRules(
  item: {
    sourceId: string;
    title: string;
    summary: string;
    author: string | null;
    url: string;
  },
  rules: readonly FeedRule[],
): EvaluatedRuleEffects {
  const effects: EvaluatedRuleEffects = {
    isFavorite: false,
    isSavedLater: false,
    isRead: false,
    isHidden: false,
    listIds: [],
  };
  if (!rules.length) return effects;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.sourceId && rule.sourceId !== item.sourceId) continue;
    const pattern = rule.pattern.trim();
    if (!pattern) continue;

    let haystack = '';
    switch (rule.matchField) {
      case 'title':
        haystack = item.title;
        break;
      case 'summary':
        haystack = item.summary;
        break;
      case 'author':
        haystack = item.author || '';
        break;
      case 'url':
        haystack = item.url;
        break;
      case 'any':
      default:
        haystack = `${item.title}\n${item.summary}\n${item.author || ''}\n${item.url}`;
        break;
    }

    let matched = false;
    if (rule.isRegex) {
      try {
        // Bound regex length to avoid ReDoS vectors on user input
        if (pattern.length <= 240) {
          const re = new RegExp(pattern, 'iu');
          matched = re.test(haystack);
        }
      } catch {
        matched = false;
      }
    } else {
      const normalizedHaystack = normalizeFeedTextForSearch(haystack);
      const keywords = pattern
        .split(/[,،]/u)
        .map((k) => normalizeFeedTextForSearch(k.trim()))
        .filter(Boolean);
      matched = keywords.some((kw) => normalizedHaystack.includes(kw));
    }

    if (!matched) continue;

    switch (rule.action) {
      case 'star':
        effects.isFavorite = true;
        break;
      case 'save_later':
        effects.isSavedLater = true;
        break;
      case 'mark_read':
        effects.isRead = true;
        break;
      case 'hide':
        effects.isHidden = true;
        break;
      case 'add_to_list':
        if (rule.targetListId && !effects.listIds.includes(rule.targetListId)) {
          effects.listIds.push(rule.targetListId);
        }
        break;
    }
  }

  return effects;
}

export function extractYouTubePlaylistId(inputUrl: string): string | null {
  try {
    const u = new URL(inputUrl);
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(u.hostname)) return null;
    const list = u.searchParams.get('list');
    if (list && /^[a-zA-Z0-9_-]{8,}$/.test(list)) return list;
    return null;
  } catch {
    return null;
  }
}

export function extractYouTubeVideoId(inputUrl: string): string | null {
  try {
    const u = new URL(inputUrl);
    if (u.hostname === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    if (/(^|\.)youtube\.com$/i.test(u.hostname)) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) return v;
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{6,20})/i);
      if (m) return m[1];
    }
    return null;
  } catch {
    return null;
  }
}

export function isValidHttpUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Check whether the Raqa'iq Wird gentle nudge should appear in sessions 3–4 when not yet enabled or dismissed. */
export function shouldShowRaqaiqNudge(state: FeedOnboardingState): boolean {
  if (state.raqaiqWirdEnabled || state.raqaiqPromptShown || state.raqaiqPromptDismissed) return false;
  return state.sessionCount >= 3 && state.sessionCount <= 4;
}

export interface FeedDirectoryEntry extends FeedCatalogEntry {
  subscribed: boolean;
  enabled: boolean;
  sourceId: string | null;
  isDismissed: boolean;
}

export interface FeedBootstrapPayload {
  onboarding: FeedOnboardingState;
  sources: FeedSource[];
  lists: FeedList[];
  rules: FeedRule[];
  counts: FeedCountsSnapshot;
  directory: FeedDirectoryEntry[];
  showRaqaiqNudge: boolean;
}

export interface FeedRefreshRequest {
  scope: 'all' | 'pillar' | 'category' | 'source';
  value?: string;
}

export interface FeedPromoteResult {
  success: boolean;
  workId?: string;
  filePath?: string;
  format?: 'PDF' | 'EPUB' | 'HTML';
  error?: string;
  /** Highlights, quotes and notes copied onto the Library book. */
  notesCopied?: number;
}

export const FEED_OPEN_URL_EVENT = 'baglib:feed-open-url';

/**
 * Clean Reader picture blur (KEY-613). Browser extensions such as HaramBlur only run on websites, not in the Clean
 * Reader BagLib draws itself, so the reader can keep pictures blurred until clicked. 'auto' follows whether a
 * HaramBlur extension is turned on.
 */
export type FeedReaderBlurMode = 'auto' | 'on' | 'off';
export const FEED_READER_BLUR_MODES: readonly FeedReaderBlurMode[] = ['auto', 'on', 'off'];
export function normalizeFeedReaderBlurMode(value: unknown): FeedReaderBlurMode {
  return value === 'on' || value === 'off' ? value : 'auto';
}
/** Whether an extension name is a picture-blurring (modesty) extension. */
export function isBlurExtensionName(name: string | null | undefined): boolean {
  return /haram\s*blur/iu.test(name ?? '');
}
export function feedReaderBlurActive(mode: FeedReaderBlurMode, blurExtensionOn: boolean): boolean {
  return mode === 'on' || (mode === 'auto' && blurExtensionOn);
}

/** Where the Feed's source list comes from and when it was last checked online (KEY-616). */
export interface FeedRegistryStatus {
  autoUpdate: boolean;
  origin: 'online' | 'bundled';
  catalogVersion: number;
  catalogUpdatedAt: string;
  sourceCount: number;
  lastCheckedAt: string | null;
  lastCheckFailed: boolean;
}

/** A legal free copy of a paper found by Unpaywall from its DOI (KEY-617). */
export interface FeedOpenAccessResult {
  doi: string | null;
  copy: { doi: string; title: string | null; pdfUrl: string | null; landingUrl: string | null; version: string | null; license: string | null; hostType: string | null } | null;
}
