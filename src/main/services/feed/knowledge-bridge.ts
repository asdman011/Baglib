import { findDoiForItem, lookupOpenAccess } from './open-access';
import fs from 'node:fs';
import path from 'node:path';
import { app, net, session } from 'electron';
import { AssetBundlerService } from '../clipper/asset-bundler.service';
import type { ClippedImage } from '../../../shared/types/web-clipper';
import { getDatabase } from '../../database/connection';
import { SqliteKnowledgeRepository } from '../../database/repositories/knowledge.repository';
import { WorkRepository } from '../../database/repositories/work.repository';
import { EpubPackagerService } from '../clipper/epub-packager.service';
import { DigitalImportPipelineService } from '../digital/digital-import-pipeline.service';
import {
  extractYouTubeVideoId,
  FEED_PARTITION,
  isValidHttpUrl,
  type FeedItem,
  type FeedKnowledgeAnchor,
} from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { buildDesktopHeaders, conditionalFetchText } from './http-fetch';
import { extractArticleContent, extractCoverImageUrl, isLikelyTruncatedContent } from './reader-extract';

interface StoredFeedLocationAnchor {
  kind: 'feed';
  feedItemId: string;
  feedItemUrl: string;
  feedItemTitle: string;
  anchorKind?: 'selection' | 'overview' | 'timestamp';
  timestampSeconds?: number | null;
  author?: string | null;
}

export function serializeFeedAnchor(item: {
  feedItemId: string;
  feedItemUrl: string;
  feedItemTitle: string;
  anchorKind?: 'selection' | 'overview' | 'timestamp';
  timestampSeconds?: number | null;
  author?: string | null;
}): string {
  const payload: StoredFeedLocationAnchor = {
    kind: 'feed',
    feedItemId: item.feedItemId,
    feedItemUrl: item.feedItemUrl,
    feedItemTitle: item.feedItemTitle,
    anchorKind: item.anchorKind || 'selection',
    timestampSeconds:
      typeof item.timestampSeconds === 'number' && Number.isFinite(item.timestampSeconds)
        ? Math.max(0, Math.floor(item.timestampSeconds))
        : null,
    author: item.author ?? null,
  };
  return JSON.stringify(payload);
}

export function parseFeedAnchor(rawLocation: string | null | undefined): StoredFeedLocationAnchor | null {
  if (!rawLocation || !rawLocation.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(rawLocation) as Partial<StoredFeedLocationAnchor>;
    if (parsed.kind !== 'feed' || !parsed.feedItemId) return null;
    return {
      kind: 'feed',
      feedItemId: parsed.feedItemId,
      feedItemUrl: parsed.feedItemUrl || '',
      feedItemTitle: parsed.feedItemTitle || '',
      anchorKind: parsed.anchorKind || 'selection',
      timestampSeconds:
        typeof parsed.timestampSeconds === 'number' && Number.isFinite(parsed.timestampSeconds)
          ? parsed.timestampSeconds
          : null,
      author: parsed.author ?? null,
    };
  } catch {
    return null;
  }
}

function sanitizeFilename(title: string): string {
  return (title || 'feed-item')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90) || 'feed-item';
}

export interface SaveFeedKnowledgeInput {
  feedItemId: string;
  feedItemUrl: string;
  feedItemTitle: string;
  knowledgeType: 'highlight' | 'quote' | 'note';
  quotedText?: string;
  noteContent?: string;
  color?: string;
  anchorKind?: 'selection' | 'overview' | 'timestamp';
  timestampSeconds?: number | null;
  author?: string | null;
}

export function saveFeedKnowledge(input: SaveFeedKnowledgeInput): FeedKnowledgeAnchor {
  const db = getDatabase();
  const repo = new SqliteKnowledgeRepository(db);
  // A source keeps one whole-source overview: saving it again updates that record instead of adding another.
  // Copies left by earlier versions, which added a row on every save, go to the trash (recoverable there).
  const overviews =
    input.anchorKind === 'overview'
      ? listFeedKnowledge(input.feedItemId).filter((k) => k.anchorKind === 'overview' && k.knowledgeType === input.knowledgeType)
      : [];
  const existingOverview = overviews[overviews.length - 1];
  for (const stale of overviews.slice(0, -1)) repo.deleteKnowledge(stale.id);
  const saved = repo.saveKnowledge({
    id: existingOverview?.id,
    createdAt: existingOverview?.createdAt,
    workId: null,
    knowledgeType: input.knowledgeType,
    location: serializeFeedAnchor(input),
    quotedText: input.quotedText,
    noteContent: input.noteContent,
    contextNote: input.knowledgeType === 'quote' ? input.noteContent : undefined,
    color: input.color || 'amber',
    projectToReader: false,
  });

  return {
    id: saved.id,
    knowledgeType: input.knowledgeType,
    quotedText: saved.quotedText || input.quotedText || '',
    noteContent: saved.noteContent || saved.contextNote || input.noteContent || '',
    color: saved.color || input.color || 'amber',
    feedItemId: input.feedItemId,
    feedItemUrl: input.feedItemUrl,
    feedItemTitle: input.feedItemTitle,
    anchorKind: input.anchorKind || 'selection',
    timestampSeconds:
      typeof input.timestampSeconds === 'number' && Number.isFinite(input.timestampSeconds)
        ? Math.max(0, Math.floor(input.timestampSeconds))
        : null,
    author: input.author ?? null,
    createdAt: saved.createdAt,
  };
}

export function listFeedKnowledge(feedItemId?: string): FeedKnowledgeAnchor[] {
  const db = getDatabase();
  const repo = new SqliteKnowledgeRepository(db);
  // Only the feed's own records (no book, location written by serializeFeedAnchor), not the whole Library.
  const all = repo.getUnattachedKnowledgeByLocationPrefix('{"kind":"feed"');
  const results: FeedKnowledgeAnchor[] = [];

  for (const row of all) {
    if (row.workId) continue;
    const anchor = parseFeedAnchor(row.location);
    if (!anchor) continue;
    if (feedItemId && anchor.feedItemId !== feedItemId) continue;
    if (row.knowledgeType !== 'highlight' && row.knowledgeType !== 'quote' && row.knowledgeType !== 'note') {
      continue;
    }

    results.push({
      id: row.id,
      knowledgeType: row.knowledgeType,
      quotedText: row.quotedText || '',
      noteContent: row.noteContent || row.contextNote || '',
      color: row.color || 'amber',
      feedItemId: anchor.feedItemId,
      feedItemUrl: anchor.feedItemUrl,
      feedItemTitle: anchor.feedItemTitle,
      anchorKind: anchor.anchorKind || 'selection',
      timestampSeconds: anchor.timestampSeconds ?? null,
      author: anchor.author ?? null,
      createdAt: row.createdAt,
    });
  }

  return results;
}

export function deleteFeedKnowledge(knowledgeId: string): void {
  const db = getDatabase();
  const repo = new SqliteKnowledgeRepository(db);
  repo.deleteKnowledge(knowledgeId);
}

function getPromotedDir(): string {
  const userData = (() => {
    try {
      return app?.getPath?.('userData') || path.join(process.cwd(), '.baglib-data');
    } catch {
      return path.join(process.cwd(), '.baglib-data');
    }
  })();
  const dir = path.join(userData, 'partitions', 'feed-promoted');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function fetchPdfBytes(url: string): Promise<Buffer | null> {
  try {
    // The Feed session carries the user's sign-ins on journal sites (KEY-614); fall back to the app's network.
    const feedSession = (() => {
      try {
        return session?.fromPartition?.(FEED_PARTITION) ?? null;
      } catch {
        return null;
      }
    })();
    const fetcher = (url: string, init: RequestInit): Promise<Response> =>
      feedSession && typeof feedSession.fetch === 'function'
        ? feedSession.fetch(url, init)
        : net && typeof net.fetch === 'function'
          ? net.fetch(url, init)
          : fetch(url, init);
    const res = await fetcher(url, {
      redirect: 'follow',
      headers: buildDesktopHeaders('application/pdf,application/octet-stream;q=0.9,*/*;q=0.8'),
    });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
      return buf;
    }
    return null;
  } catch {
    return null;
  }
}

function detectImageExt(buf: Buffer, contentType: string): string | null {
  if (buf.byteLength < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (contentType.includes('image/jpeg')) return 'jpg';
  if (contentType.includes('image/png')) return 'png';
  if (contentType.includes('image/webp')) return 'webp';
  if (contentType.includes('image/gif')) return 'gif';
  return null;
}

export async function downloadAndCacheCover(
  candidates: string[],
  itemId: string,
  outDir = getPromotedDir(),
  options?: {
    fetcher?: (url: string, init: RequestInit) => Promise<Response>;
    referer?: string;
  },
): Promise<string | null> {
  const coversDir = path.join(outDir, 'covers');
  fs.mkdirSync(coversDir, { recursive: true });
  const feedSession = (() => {
    if (options?.fetcher) return null;
    try {
      return session?.fromPartition?.(FEED_PARTITION) ?? null;
    } catch {
      return null;
    }
  })();
  const fetcher: (url: string, init: RequestInit) => Promise<Response> =
    options?.fetcher ??
    (feedSession && typeof feedSession.fetch === 'function'
      ? (url, init) => feedSession.fetch(url, init)
      : net && typeof net.fetch === 'function'
        ? (url, init) => net.fetch(url, init)
        : (url, init) => fetch(url, init));

  for (const rawUrl of candidates) {
    if (!rawUrl || !isValidHttpUrl(rawUrl)) continue;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const headers = buildDesktopHeaders('image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.8');
      if (options?.referer && isValidHttpUrl(options.referer)) {
        headers['Referer'] = options.referer;
      }
      const res = await fetcher(rawUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers,
      }).finally(() => clearTimeout(timer));
      if (!res.ok) continue;
      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      const ext = detectImageExt(buf, (res.headers.get('content-type') || '').toLowerCase());
      if (!ext) continue;
      const coverPath = path.join(coversDir, `${sanitizeFilename(itemId)}.${ext}`);
      fs.writeFileSync(coverPath, buf);
      // KEY-747: return a clean local filesystem path (not a file:// URL blocked by webSecurity: true).
      return coverPath;
    } catch {
      // Try next cover candidate
    }
  }
  return null;
}

export function persistBundledCoverFallback(
  offlineImages: readonly ClippedImage[],
  itemId: string,
  outDir = getPromotedDir(),
): string | null {
  for (const img of offlineImages) {
    if (!img?.data || img.data.byteLength < 12) continue;
    const buf = Buffer.isBuffer(img.data) ? img.data : Buffer.from(img.data);
    const ext = detectImageExt(buf, (img.mimeType || '').toLowerCase());
    if (!ext) continue;
    const coversDir = path.join(outDir, 'covers');
    fs.mkdirSync(coversDir, { recursive: true });
    const coverPath = path.join(coversDir, `${sanitizeFilename(itemId)}.${ext}`);
    fs.writeFileSync(coverPath, buf);
    return coverPath;
  }
  return null;
}

export function extractFeedCoverCandidates(
  item: Pick<FeedItem, 'url' | 'thumbnailUrl' | 'contentHtml'>,
  extractedCoverUrl?: string | null,
  extraHtmls: readonly (string | null | undefined)[] = [],
): string[] {
  const candidates: string[] = [];
  const push = (url: string | null | undefined) => {
    if (!url || !isValidHttpUrl(url)) return;
    if (!candidates.includes(url)) candidates.push(url);
  };
  const ytId = extractYouTubeVideoId(item.url);
  if (ytId) {
    push(`https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`);
    push(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`);
  }
  push(extractedCoverUrl);
  for (const html of extraHtmls) {
    if (html) push(extractCoverImageUrl(html, item.url));
  }
  push(item.thumbnailUrl);
  if (item.contentHtml) {
    push(extractCoverImageUrl(item.contentHtml, item.url));
  }
  return candidates;
}

function persistWorkCoverAndSource(workId: string | undefined, coverUrl: string | null, item: FeedItem): void {
  if (!workId) return;
  try {
    const db = getDatabase();
    const workRepo = new WorkRepository(db);
    const existing = workRepo.getById(workId);
    if (!existing) return;
    workRepo.updateBook({
      ...existing,
      id: existing.id,
      title: existing.title,
      author: existing.author || item.author || '',
      coverImage: coverUrl || existing.coverImage,
      sourceUrl: existing.sourceUrl || item.url,
      onlineSource: existing.onlineSource || item.sourceTitle || undefined,
      recordingUrl: item.mediaType === 'video' ? existing.recordingUrl || item.url : existing.recordingUrl,
    });
  } catch {
    // Non-fatal if metadata enhancement fails
  }
}

export interface PromoteFeedItemResult {
  success: boolean;
  workId?: string;
  filePath?: string;
  format?: 'PDF' | 'EPUB' | 'HTML';
  coverUrl?: string | null;
  error?: string;
  /** Highlights, quotes and notes copied onto the Library book (KEY-614). */
  notesCopied?: number;
}

/**
 * Promotes a Feed article, video summary, or academic paper PDF into Baglib's canonical Library
 * (`Work -> Edition -> Source`) via `DigitalImportPipelineService`, ensuring full article extraction
 * and cached cover thumbnails on the created Work record.
 */
export async function promoteFeedItemToLibrary(
  feedRepo: FeedRepository,
  item: FeedItem,
  options?: { preferPdf?: boolean; importToLibrary?: boolean },
): Promise<PromoteFeedItemResult> {
  const result = await promoteFeedItemCore(feedRepo, item, options);
  // KEY-614: the reader's highlights, quotes and notes on this article follow it into the Library book.
  if (result.success && result.workId) {
    try {
      result.notesCopied = copyFeedKnowledgeToWork(item.id, result.workId);
    } catch {
      result.notesCopied = 0;
    }
  }
  return result;
}

/**
 * Copies a Feed article's highlights, quotes and notes onto its Library book. The Feed keeps its own records; each
 * copy remembers the record it came from, so saving the article again copies nothing twice.
 */
export function copyFeedKnowledgeToWork(feedItemId: string, workId: string): number {
  const repo = new SqliteKnowledgeRepository(getDatabase());
  const already = new Set<string>();
  for (const row of repo.getKnowledgeByWork(workId)) {
    const from = parsePromotedFrom(row.location);
    if (from) already.add(from);
  }
  let copied = 0;
  for (const k of listFeedKnowledge(feedItemId)) {
    if (already.has(k.id)) continue;
    repo.saveKnowledge({
      workId,
      knowledgeType: k.knowledgeType,
      location: JSON.stringify({ ...JSON.parse(serializeFeedAnchor(k)), promotedFrom: k.id }),
      quotedText: k.quotedText || undefined,
      noteContent: k.noteContent || undefined,
      contextNote: k.knowledgeType === 'quote' ? k.noteContent || undefined : undefined,
      color: k.color || 'amber',
      projectToReader: false,
    });
    copied += 1;
  }
  return copied;
}

function parsePromotedFrom(location: string | null | undefined): string | null {
  if (!location || !location.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(location) as { kind?: string; promotedFrom?: unknown };
    return parsed.kind === 'feed' && typeof parsed.promotedFrom === 'string' ? parsed.promotedFrom : null;
  } catch {
    return null;
  }
}

/** The PDF a scholarly page declares for itself (Highwire/Google Scholar `citation_pdf_url`), or null. */
export function findCitationPdfUrl(html: string, baseUrl: string): string | null {
  const metas = html.match(/<meta\b[^>]*>/giu) ?? [];
  for (const tag of metas) {
    if (!/\bname\s*=\s*["']citation_pdf_url["']/iu.test(tag)) continue;
    const content = /\bcontent\s*=\s*["']([^"']+)["']/iu.exec(tag)?.[1];
    if (!content) continue;
    try {
      const url = new URL(content.replace(/&amp;/gu, '&'), baseUrl);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
    } catch {
      // ignore a bad address
    }
  }
  return null;
}

async function promoteFeedItemCore(
  feedRepo: FeedRepository,
  item: FeedItem,
  options?: { preferPdf?: boolean; importToLibrary?: boolean },
): Promise<PromoteFeedItemResult> {
  const outDir = getPromotedDir();
  const baseName = sanitizeFilename(item.title);
  const pipeline = DigitalImportPipelineService.getInstance();

  // 1. Academic journal PDF download flow (e.g. OJS pdf_paper / /article/download/)
  let pdfCandidateUrl =
    item.mediaUrl && (item.mediaType === 'pdf_paper' || /\.pdf($|\?)/i.test(item.mediaUrl) || /\/article\/download\//i.test(item.mediaUrl))
      ? item.mediaUrl
      : null;
  // KEY-614: a paper's page names its own PDF (citation_pdf_url); fetch it through the Feed session, so the user's
  // sign-ins on the journal site apply.
  let pageHtml: string | null = null;
  if (!pdfCandidateUrl && options?.preferPdf !== false && item.url && !extractYouTubeVideoId(item.url)) {
    try {
      const page = await conditionalFetchText(item.url, { timeoutMs: 12_000 });
      if (page.status === 200 && page.text) {
        pageHtml = page.text;
        pdfCandidateUrl = findCitationPdfUrl(page.text, page.finalUrl || item.url);
      }
    } catch {
      // no page: keep the article route
    }
  }

  let pdfBytes = options?.preferPdf !== false && pdfCandidateUrl ? await fetchPdfBytes(pdfCandidateUrl) : null;
  // KEY-617: no PDF from the site (or it is behind a paywall): ask Unpaywall for a legal free copy by the DOI.
  if (!pdfBytes && options?.preferPdf !== false && item.url && !extractYouTubeVideoId(item.url)) {
    const doi = await findDoiForItem(item, { pageHtml });
    const copy = doi ? await lookupOpenAccess(doi) : null;
    if (copy?.pdfUrl) {
      pdfBytes = await fetchPdfBytes(copy.pdfUrl);
      if (pdfBytes) pdfCandidateUrl = copy.pdfUrl;
    }
  }

  if (options?.preferPdf !== false && pdfCandidateUrl && pdfBytes) {
    {
      const pdfPath = path.join(outDir, `${baseName}.pdf`);
      fs.writeFileSync(pdfPath, pdfBytes);

      if (options?.importToLibrary === false) {
        return { success: true, filePath: pdfPath, format: 'PDF' };
      }

      const imported = await pipeline.importFile({
        filePath: pdfPath,
        customTitle: item.title,
        customAuthor: item.author || undefined,
        readingStatus: 'unread',
        tags: ['feed-promoted'],
        duplicateAction: 'skip',
      });
      const pdfCoverCandidates = extractFeedCoverCandidates(item, null, [pageHtml]);
      const cachedCover = pdfCoverCandidates.length
        ? await downloadAndCacheCover(pdfCoverCandidates, item.id, outDir, { referer: item.url })
        : null;
      persistWorkCoverAndSource(imported.workId, cachedCover, item);
      return {
        success: imported.success,
        workId: imported.workId,
        filePath: pdfPath,
        format: 'PDF',
        coverUrl: cachedCover || imported.extractedMetadata?.coverDataUrl || null,
        error: imported.error,
      };
    }
  }

  // 2. Full Clean Reader extraction (never settle for a 1-paragraph RSS snippet!)
  const forceFull = isLikelyTruncatedContent(item.contentHtml, item.contentMarkdown);
  const extracted = await extractArticleContent(feedRepo, item, { forceRefresh: forceFull });
  const coverCandidates = extractFeedCoverCandidates(item, extracted.coverImageUrl, [pageHtml, extracted.contentHtml]);
  let cachedCover = await downloadAndCacheCover(coverCandidates, item.id, outDir, { referer: item.url });

  const ytId = extractYouTubeVideoId(item.url);
  const videoBlock = ytId
    ? `<figure>${coverCandidates[0] ? `<img src="${coverCandidates[0].replace(/"/g, '&quot;')}" alt="" />` : ''}<figcaption><a href="${item.url.replace(/"/g, '&quot;')}">${item.url.replace(/</g, '&lt;')}</a></figcaption></figure>`
    : '';
  const bodyContent =
    extracted.contentHtml ||
    `<p>${(item.summary || item.title).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>`;
  const canonicalFooter = item.url
    ? `<hr /><p><a href="${item.url.replace(/"/g, '&quot;')}">${item.url.replace(/</g, '&lt;')}</a></p>`
    : '';
  // KEY-614: the article's pictures are saved inside the book, so it reads the same offline.
  let offlineImages: ClippedImage[] = [];
  let bodyWithLocalImages = bodyContent;
  try {
    const bundled = await AssetBundlerService.getInstance().bundleAssets(bodyContent, item.url || '');
    bodyWithLocalImages = bundled.rewrittenHtml;
    offlineImages = bundled.images;
  } catch {
    // keep the online pictures
  }
  if (!cachedCover && offlineImages.length > 0) {
    cachedCover = persistBundledCoverFallback(offlineImages, item.id, outDir);
  }
  const contentHtml = `${videoBlock}${bodyWithLocalImages}${canonicalFooter}`;

  try {
    const epubBuffer = EpubPackagerService.getInstance().packageArticleToEpub(
      {
        title: extracted.title || item.title,
        byline: extracted.author || item.author || undefined,
        url: item.url,
        content: contentHtml,
        textContent: extracted.contentMarkdown || item.summary || item.title,
        length: contentHtml.length,
        publishedTime: item.publishedAt || undefined,
        coverImage: cachedCover || undefined,
        images: [],
      },
      contentHtml,
      offlineImages,
    );
    const epubPath = path.join(outDir, `${baseName}.epub`);
    fs.writeFileSync(epubPath, epubBuffer);

    if (options?.importToLibrary === false) {
      return { success: true, filePath: epubPath, format: 'EPUB', coverUrl: cachedCover };
    }

    const imported = await pipeline.importFile({
      filePath: epubPath,
      customTitle: extracted.title || item.title,
      customAuthor: extracted.author || item.author || undefined,
      readingStatus: 'unread',
      tags: ['feed-promoted'],
      duplicateAction: 'skip',
    });
    persistWorkCoverAndSource(imported.workId, cachedCover, item);
    return {
      success: imported.success,
      workId: imported.workId,
      filePath: epubPath,
      format: 'EPUB',
      coverUrl: cachedCover,
      error: imported.error,
    };
  } catch (err) {
    // Fallback to clean HTML artifact when EPUB packaging hits an edge case
    const htmlDoc = `<!doctype html><html dir="auto"><head><meta charset="utf-8"><title>${item.title.replace(/</g, '&lt;')}</title><meta name="author" content="${(item.author || '').replace(/"/g, '&quot;')}"></head><body><article>${contentHtml}</article></body></html>`;
    const htmlPath = path.join(outDir, `${baseName}.html`);
    fs.writeFileSync(htmlPath, htmlDoc, 'utf-8');

    const imported = await pipeline.importFile({
      filePath: htmlPath,
      customTitle: extracted.title || item.title,
      customAuthor: extracted.author || item.author || undefined,
      readingStatus: 'unread',
      tags: ['feed-promoted'],
      duplicateAction: 'skip',
    });
    persistWorkCoverAndSource(imported.workId, cachedCover, item);
    return {
      success: imported.success,
      workId: imported.workId,
      filePath: htmlPath,
      format: 'HTML',
      coverUrl: cachedCover,
      error: imported.error || (err instanceof Error ? err.message : String(err)),
    };
  }
}
