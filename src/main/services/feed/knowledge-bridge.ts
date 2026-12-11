import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, net } from 'electron';
import { getDatabase } from '../../database/connection';
import { SqliteKnowledgeRepository } from '../../database/repositories/knowledge.repository';
import { WorkRepository } from '../../database/repositories/work.repository';
import { EpubPackagerService } from '../clipper/epub-packager.service';
import { DigitalImportPipelineService } from '../digital/digital-import-pipeline.service';
import {
  extractYouTubeVideoId,
  isValidHttpUrl,
  type FeedItem,
  type FeedKnowledgeAnchor,
} from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { buildDesktopHeaders } from './http-fetch';
import { extractArticleContent, isLikelyTruncatedContent } from './reader-extract';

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
    const fetcher = net && typeof net.fetch === 'function' ? net.fetch : fetch;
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
  if (contentType.includes('image/jpeg')) return 'jpg';
  if (contentType.includes('image/png')) return 'png';
  if (contentType.includes('image/webp')) return 'webp';
  return null;
}

export async function downloadAndCacheCover(
  candidates: string[],
  itemId: string,
  outDir = getPromotedDir(),
): Promise<string | null> {
  const coversDir = path.join(outDir, 'covers');
  fs.mkdirSync(coversDir, { recursive: true });
  const fetcher = net && typeof net.fetch === 'function' ? net.fetch : fetch;

  for (const rawUrl of candidates) {
    if (!rawUrl || !isValidHttpUrl(rawUrl)) continue;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await fetcher(rawUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: buildDesktopHeaders('image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8'),
      }).finally(() => clearTimeout(timer));
      if (!res.ok) continue;
      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      const ext = detectImageExt(buf, (res.headers.get('content-type') || '').toLowerCase());
      if (!ext) continue;
      const coverPath = path.join(coversDir, `${sanitizeFilename(itemId)}.${ext}`);
      fs.writeFileSync(coverPath, buf);
      return pathToFileURL(coverPath).href;
    } catch {
      // Try next cover candidate
    }
  }
  return null;
}

function buildCoverCandidateUrls(item: FeedItem, extractedCoverUrl?: string | null): string[] {
  const candidates: string[] = [];
  const ytId = extractYouTubeVideoId(item.url);
  if (ytId) {
    candidates.push(
      `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
    );
  }
  if (extractedCoverUrl) candidates.push(extractedCoverUrl);
  if (item.thumbnailUrl && !candidates.includes(item.thumbnailUrl)) {
    candidates.push(item.thumbnailUrl);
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
  const outDir = getPromotedDir();
  const baseName = sanitizeFilename(item.title);
  const pipeline = DigitalImportPipelineService.getInstance();

  // 1. Academic journal PDF download flow (e.g. OJS pdf_paper / /article/download/)
  const pdfCandidateUrl =
    item.mediaUrl && (item.mediaType === 'pdf_paper' || /\.pdf($|\?)/i.test(item.mediaUrl) || /\/article\/download\//i.test(item.mediaUrl))
      ? item.mediaUrl
      : null;

  if (options?.preferPdf !== false && pdfCandidateUrl) {
    const pdfBytes = await fetchPdfBytes(pdfCandidateUrl);
    if (pdfBytes) {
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
      const cachedCover = item.thumbnailUrl
        ? await downloadAndCacheCover([item.thumbnailUrl], item.id, outDir)
        : null;
      persistWorkCoverAndSource(imported.workId, cachedCover, item);
      return {
        success: imported.success,
        workId: imported.workId,
        filePath: pdfPath,
        format: 'PDF',
        coverUrl: cachedCover,
        error: imported.error,
      };
    }
  }

  // 2. Full Clean Reader extraction (never settle for a 1-paragraph RSS snippet!)
  const forceFull = isLikelyTruncatedContent(item.contentHtml, item.contentMarkdown);
  const extracted = await extractArticleContent(feedRepo, item, { forceRefresh: forceFull });
  const coverCandidates = buildCoverCandidateUrls(item, extracted.coverImageUrl);
  const cachedCover = await downloadAndCacheCover(coverCandidates, item.id, outDir);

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
  const contentHtml = `${videoBlock}${bodyContent}${canonicalFooter}`;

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
      [],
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
