import type {
  FeedDomainPillar,
  FeedPackBundle,
  FeedPackSourceEntry,
  FeedRule,
  FeedRuleAction,
  FeedRuleMatchField,
  FeedSource,
  FeedSourceType,
  SelectorConfig,
} from './feed';
import { isValidHttpUrl } from './feed';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export interface OpmlSourceEntry {
  title: string;
  url: string;
  feedUrl: string;
  domainPillar: FeedDomainPillar;
  categorySlug: string;
}

export function serializeOpml(sources: readonly FeedSource[], title = 'BagLib Al-Rafid Subscriptions'): string {
  const byPillar = new Map<FeedDomainPillar, FeedSource[]>();
  for (const s of sources) {
    if (s.isDismissed) continue;
    const list = byPillar.get(s.domainPillar) ?? [];
    list.push(s);
    byPillar.set(s.domainPillar, list);
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    `  <head><title>${escapeXml(title)}</title><dateCreated>${new Date().toUTCString()}</dateCreated></head>`,
    '  <body>',
  ];

  for (const [pillar, items] of byPillar.entries()) {
    lines.push(`    <outline text="${escapeXml(pillar)}" title="${escapeXml(pillar)}">`);
    for (const s of items) {
      const feedUrl = s.feedUrl || s.url;
      const htmlUrl = s.url || feedUrl;
      lines.push(
        `      <outline type="rss" text="${escapeXml(s.title)}" title="${escapeXml(s.title)}" xmlUrl="${escapeXml(feedUrl)}" htmlUrl="${escapeXml(htmlUrl)}" category="${escapeXml(s.categorySlug || pillar)}" />`,
      );
    }
    lines.push('    </outline>');
  }

  lines.push('  </body>', '</opml>');
  return lines.join('\n');
}

export function parseOpml(opmlXml: string): OpmlSourceEntry[] {
  const entries: OpmlSourceEntry[] = [];
  if (!opmlXml || typeof opmlXml !== 'string') return entries;

  const stack: string[] = [];
  const tokenRe = /<outline\b([^>]*?)(\/?)>|<\/outline>/gi;
  let m: RegExpExecArray | null;

  const attr = (attrs: string, name: string): string => {
    const match = attrs.match(new RegExp(`\\b${name}=["']([^"']*)["']`, 'i'));
    return match ? unescapeXml(match[1]).trim() : '';
  };

  while ((m = tokenRe.exec(opmlXml)) !== null) {
    if (m[0].toLowerCase() === '</outline>') {
      stack.pop();
      continue;
    }
    const attrs = m[1];
    const selfClosing = m[2] === '/';
    const xmlUrl = attr(attrs, 'xmlUrl');
    const htmlUrl = attr(attrs, 'htmlUrl') || xmlUrl;
    const title = attr(attrs, 'title') || attr(attrs, 'text') || xmlUrl;
    const category = attr(attrs, 'category');

    if (xmlUrl && isValidHttpUrl(xmlUrl)) {
      const folder = stack[0]?.toLowerCase() ?? '';
      const pillar: FeedDomainPillar =
        folder === 'dunya' ? 'dunya' : folder === 'raqaiq' ? 'raqaiq' : 'akhirah';
      entries.push({
        title: title || xmlUrl,
        url: isValidHttpUrl(htmlUrl) ? htmlUrl : xmlUrl,
        feedUrl: xmlUrl,
        domainPillar: pillar,
        categorySlug: category || stack[stack.length - 1] || pillar,
      });
    } else if (!selfClosing && title) {
      stack.push(title);
    }
  }

  return entries;
}

const VALID_TYPES = new Set<FeedSourceType>(['rss', 'youtube_playlist', 'ojs_journal', 'web_selector']);
const VALID_PILLARS = new Set<FeedDomainPillar>(['akhirah', 'dunya', 'raqaiq']);
const VALID_FIELDS = new Set<FeedRuleMatchField>(['title', 'summary', 'author', 'url', 'any']);
const VALID_ACTIONS = new Set<FeedRuleAction>(['star', 'save_later', 'add_to_list', 'mark_read', 'hide']);

function sanitizeSelector(raw: unknown): SelectorConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.itemSelector !== 'string' || typeof obj.titleSelector !== 'string' || typeof obj.linkSelector !== 'string') {
    return null;
  }
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : undefined);
  return {
    itemSelector: obj.itemSelector.trim().slice(0, 300),
    titleSelector: obj.titleSelector.trim().slice(0, 300),
    linkSelector: obj.linkSelector.trim().slice(0, 300),
    dateSelector: str(obj.dateSelector),
    authorSelector: str(obj.authorSelector),
    summarySelector: str(obj.summarySelector),
    pdfLinkSelector: str(obj.pdfLinkSelector),
    thumbnailSelector: str(obj.thumbnailSelector),
    contentSelector: str(obj.contentSelector),
  };
}

export function serializeFeedPack(
  sources: readonly FeedSource[],
  lists: readonly { id: string; name: string }[],
  rules: readonly FeedRule[],
  title = 'BagLib Community Feed Pack',
): string {
  const listNameById = new Map(lists.map(l => [l.id, l.name]));
  const bundle: FeedPackBundle = {
    format: 'baglib-feeds',
    version: 1,
    exportedAt: new Date().toISOString(),
    title,
    sources: sources
      .filter(s => !s.isDismissed)
      .map((s): FeedPackSourceEntry => {
        let parsedSelector: SelectorConfig | null = null;
        if (s.selectorConfigJson) {
          try {
            parsedSelector = sanitizeSelector(JSON.parse(s.selectorConfigJson));
          } catch {
            parsedSelector = null;
          }
        }
        return {
          title: s.title,
          url: s.url,
          feedUrl: s.feedUrl,
          sourceType: s.sourceType,
          domainPillar: s.domainPillar,
          categorySlug: s.categorySlug,
          selectorConfig: parsedSelector,
          isRaqaiqWird: s.isRaqaiqWird,
        };
      }),
    lists: lists.map(l => ({ name: l.name })),
    rules: rules.map(r => ({
      name: r.name,
      matchField: r.matchField,
      pattern: r.pattern,
      isRegex: r.isRegex,
      action: r.action,
      listName: r.targetListId ? (listNameById.get(r.targetListId) ?? null) : null,
      enabled: r.enabled,
    })),
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseFeedPack(jsonText: string): FeedPackBundle {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('invalid-feed-pack');
  }
  if (!raw || typeof raw !== 'object') throw new Error('invalid-feed-pack');
  const obj = raw as Record<string, unknown>;
  if (obj.format !== 'baglib-feeds' || !Array.isArray(obj.sources)) {
    throw new Error('invalid-feed-pack');
  }

  const sources: FeedPackSourceEntry[] = [];
  for (const entry of obj.sources) {
    if (!entry || typeof entry !== 'object') continue;
    const s = entry as Record<string, unknown>;
    const url = typeof s.url === 'string' ? s.url.trim() : '';
    const feedUrl = typeof s.feedUrl === 'string' ? s.feedUrl.trim() : url;
    if (!isValidHttpUrl(url) && !isValidHttpUrl(feedUrl)) continue;
    const sourceType: FeedSourceType = VALID_TYPES.has(s.sourceType as FeedSourceType)
      ? (s.sourceType as FeedSourceType)
      : 'rss';
    const domainPillar: FeedDomainPillar = VALID_PILLARS.has(s.domainPillar as FeedDomainPillar)
      ? (s.domainPillar as FeedDomainPillar)
      : 'akhirah';
    sources.push({
      title: typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 200) : (url || feedUrl),
      url: isValidHttpUrl(url) ? url : feedUrl,
      feedUrl: isValidHttpUrl(feedUrl) ? feedUrl : url,
      sourceType,
      domainPillar,
      categorySlug: typeof s.categorySlug === 'string' && s.categorySlug.trim() ? s.categorySlug.trim().slice(0, 80) : domainPillar,
      selectorConfig: sanitizeSelector(s.selectorConfig),
      isRaqaiqWird: Boolean(s.isRaqaiqWird),
    });
  }

  const lists: { name: string }[] = Array.isArray(obj.lists)
    ? obj.lists
        .filter((l): l is { name: string } => Boolean(l && typeof l === 'object' && typeof (l as Record<string, unknown>).name === 'string'))
        .map(l => ({ name: l.name.trim().slice(0, 120) }))
        .filter(l => Boolean(l.name))
    : [];

  const rules: FeedPackBundle['rules'] = Array.isArray(obj.rules)
    ? obj.rules
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object' && typeof (r as Record<string, unknown>).pattern === 'string'))
        .map(r => ({
          name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 120) : 'Rule',
          matchField: VALID_FIELDS.has(r.matchField as FeedRuleMatchField) ? (r.matchField as FeedRuleMatchField) : 'any',
          pattern: String(r.pattern).slice(0, 240),
          isRegex: Boolean(r.isRegex),
          action: VALID_ACTIONS.has(r.action as FeedRuleAction) ? (r.action as FeedRuleAction) : 'star',
          listName: typeof r.listName === 'string' ? r.listName.trim() : null,
          enabled: r.enabled !== false,
        }))
    : [];

  return {
    format: 'baglib-feeds',
    version: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    title: typeof obj.title === 'string' ? obj.title : undefined,
    sources,
    lists,
    rules,
  };
}
