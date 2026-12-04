import fs from 'node:fs';
import path from 'node:path';
import { app, net } from 'electron';
import { getDatabase } from '../../database/connection';
import { SqliteKnowledgeRepository } from '../../database/repositories/knowledge.repository';
import { EpubPackagerService } from '../clipper/epub-packager.service';
import { DigitalImportPipelineService } from '../digital/digital-import-pipeline.service';
import type { FeedItem, FeedKnowledgeAnchor } from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { extractArticleContent } from './reader-extract';

interface StoredFeedLocationAnchor {
  kind: 'feed';
  feedItemId: string;
  feedItemUrl: string;
  feedItemTitle: string;
}

function serializeFeedAnchor(item: {
  feedItemId: string;
  feedItemUrl: string;
  feedItemTitle: string;
}): string {
  const payload: StoredFeedLocationAnchor = {
    kind: 'feed',
    feedItemId: item.feedItemId,
    feedItemUrl: item.feedItemUrl,
    feedItemTitle: item.feedItemTitle,
  };
  return JSON.stringify(payload);
}

function parseFeedAnchor(rawLocation: string | null | undefined): StoredFeedLocationAnchor | null {
  if (!rawLocation || !rawLocation.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(rawLocation) as Partial<StoredFeedLocationAnchor>;
    if (parsed.kind !== 'feed' || !parsed.feedItemId) return null;
    return {
      kind: 'feed',
      feedItemId: parsed.feedItemId,
      feedItemUrl: parsed.feedItemUrl || '',
      feedItemTitle: parsed.feedItemTitle || '',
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
}

export function saveFeedKnowledge(input: SaveFeedKnowledgeInput): FeedKnowledgeAnchor {
  const db = getDatabase();
  const repo = new SqliteKnowledgeRepository(db);
  const saved = repo.saveKnowledge({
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
    createdAt: saved.createdAt,
  };
}

export function listFeedKnowledge(feedItemId?: string): FeedKnowledgeAnchor[] {
  const db = getDatabase();
  const repo = new SqliteKnowledgeRepository(db);
  const all = repo.getAllKnowledge();
  const results: FeedKnowledgeAnchor[] = [];

  for (const row of all) {
    if (row.workId !== null) continue;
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
    const res = await net.fetch(url, {
      redirect: 'follow',
      headers: {
        'user-agent': 'BagLib-Desktop/1.0',
        accept: 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.8',
      },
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

export interface PromoteFeedItemResult {
  success: boolean;
  workId?: string;
  filePath?: string;
  format?: 'PDF' | 'EPUB' | 'HTML';
  error?: string;
}

/**
 * Promotes a Feed article or academic paper PDF into Baglib's canonical Library
 * (`Work -> Edition -> Source`) via `DigitalImportPipelineService`.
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
      return {
        success: imported.success,
        workId: imported.workId,
        filePath: pdfPath,
        format: 'PDF',
        error: imported.error,
      };
    }
  }

  // 2. Article EPUB promotion via Defuddle extraction + EpubPackagerService
  const extracted = await extractArticleContent(feedRepo, item);
  const contentHtml =
    extracted.contentHtml ||
    `<p>${(item.summary || item.title).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>`;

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
        images: [],
      },
      contentHtml,
      [],
    );
    const epubPath = path.join(outDir, `${baseName}.epub`);
    fs.writeFileSync(epubPath, epubBuffer);

    if (options?.importToLibrary === false) {
      return { success: true, filePath: epubPath, format: 'EPUB' };
    }

    const imported = await pipeline.importFile({
      filePath: epubPath,
      customTitle: extracted.title || item.title,
      customAuthor: extracted.author || item.author || undefined,
      readingStatus: 'unread',
      tags: ['feed-promoted'],
      duplicateAction: 'skip',
    });
    return {
      success: imported.success,
      workId: imported.workId,
      filePath: epubPath,
      format: 'EPUB',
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
    return {
      success: imported.success,
      workId: imported.workId,
      filePath: htmlPath,
      format: 'HTML',
      error: imported.error || (err instanceof Error ? err.message : String(err)),
    };
  }
}
