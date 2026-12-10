import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CatalogExport, CatalogRow } from '../../shared/catalog-export';
import {
  buildDataExportReadme,
  DATA_EXPORT_MAX_ZIP_PART_BYTES,
  hasAnySelectedExportPart,
  shouldStoreInZip,
  type DataExportCounts,
  type DataExportEstimate,
  type DataExportManifest,
  type DataExportOutputFormat,
  type DataExportParts,
  type DataExportProgress,
  type DataExportSummary,
  type DataExportWarning,
} from '../../shared/data-export';
import {
  DEFAULT_MAX_INNER_PATH_CHARS,
  DEFAULT_MAX_SEGMENT_BYTES,
  dedupeExportPath,
  fitExportInnerPath,
  sanitizeExportFilename,
  shortExportId,
} from '../../shared/export-names';
import type { ResearchEditorAssets } from '../../shared/research-editor';
import { readCatalog } from './catalog-maintenance';
import { annotateEpub, type EpubExportMark } from './epub-annotate';
import { parseEpubLocation } from '../../shared/epub-marks';
import {
  looksLikeAbsoluteFilePath,
  readPortableSettings,
} from './data-export-settings';
import {
  checkTargetFreeSpace,
  entrySizeBytes,
  FolderSink,
  ZipSink,
  type ExportSink,
  type PlannedExportEntry,
} from './data-export-sinks';
import { researchEditorAssets } from './research-editor-assets';
import { collectWritingExportEntries } from './writing-export.service';
import { SqliteKnowledgeRepository } from '../database/repositories/knowledge.repository';
import { StudyNotesService } from './study-notes';
import { exportableStudyNotes } from '../../shared/study-note-export';
import { ManuscriptRepository } from '../database/repositories/manuscript.repository';
import { extractManuscriptImageIds } from './manuscript-markdown';
import { notePictures } from '../../shared/note-pictures';
import type { ISettingsRepository } from '../database/repositories/settings.repository';

export interface DataExportJob {
  database: string;
  targetPath: string;
  format: DataExportOutputFormat;
  parts: DataExportParts;
  lang: 'ar' | 'en';
  appVersion: string;
  nowIso?: string;
  runId?: string;
  /** Test-only cap override for verifying multi-part ZIP splitting with small fixtures. */
  maxZipPartBytes?: number;
  /** KEY-605: PDFs prepared by the main process with all their marks (original path, lower-cased → copy). */
  preparedBookFiles?: Record<string, string>;
  /** KEY-605: warnings from that preparation. */
  preparedWarnings?: DataExportWarning[];
  /** Test-only override for simulating insufficient free space. */
  freeSpaceBytesOverride?: number;
}

export type DataExportWorkerMessage =
  | { progress: DataExportProgress }
  | { summary: DataExportSummary }
  | { error: string; code?: string; requiredBytes?: number; availableBytes?: number };

export interface ExportDataInput {
  db: Database.Database;
  assets: ResearchEditorAssets;
  targetPath: string;
  format: DataExportOutputFormat;
  parts: DataExportParts;
  lang?: 'ar' | 'en';
  appVersion?: string;
  now?: Date;
  runId?: string;
  maxZipPartBytes?: number;
  freeSpaceBytesOverride?: number;
  preparedBookFiles?: Record<string, string>;
  preparedWarnings?: DataExportWarning[];
  signal?: AbortSignal;
  progress?: (progress: DataExportProgress) => void;
}

interface NormalizedAuthor {
  id: string;
  name: string;
  role: string | null;
}

interface NormalizedSourceFile {
  format: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  fileHash: string | null;
  rawFilePath: string | null;
  exportedPath: string | null;
}

interface NormalizedSource {
  id: string;
  sourceType: string | null;
  status: string | null;
  addedAt: string | null;
  file: NormalizedSourceFile | null;
  physical: {
    shelf: string | null;
    room: string | null;
    bookcase: string | null;
    shelfSection: string | null;
    condition: string | null;
    purchaseDate: string | null;
    price: number | null;
  } | null;
  wishlist: {
    priority: number | null;
    targetFormat: string | null;
    notes: string | null;
  } | null;
}

interface NormalizedEdition {
  id: string;
  label: string | null;
  publisher: string | null;
  publicationYear: number | null;
  language: string | null;
  isbn: string | null;
  sources: NormalizedSource[];
}

interface NormalizedBook {
  id: string;
  workTypeId: string | null;
  workTypeName: string | null;
  title: string;
  authors: NormalizedAuthor[];
  language: string | null;
  description: string | null;
  readingStatus: string | null;
  readingProgress: number | null;
  primaryCategory: { id: string; nameAr: string | null; nameEn: string | null } | null;
  tags: string[];
  collections: { id: string; name: string | null; type: string | null }[];
  editions: NormalizedEdition[];
  metadata: Record<string, unknown> | null;
  createdAt: string | null;
}

export interface NormalizedHighlight {
  id: string;
  workId: string | null;
  bookTitle: string;
  bookAuthor: string;
  type: string;
  location: string;
  color: string | null;
  text: string;
  note: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('cancelled');
  }
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function stripPathsFromMetadata(value: unknown): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return looksLikeAbsoluteFilePath(value) ? undefined : value;
  if (Array.isArray(value)) {
    return value.map(stripPathsFromMetadata).filter(v => v !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/(?:file_?path|local_?path|cover_?path)$/iu.test(k)) continue;
      const cleaned = stripPathsFromMetadata(v);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return undefined;
}

function safeReadCatalog(db: Database.Database): CatalogExport {
  try {
    return readCatalog(db);
  } catch {
    const readTable = (name: string): CatalogRow[] => {
      try {
        return db.prepare(`SELECT * FROM "${name}"`).all() as CatalogRow[];
      } catch {
        return [];
      }
    };
    return {
      format: 'baglib-catalog',
      version: 1,
      exportedAt: new Date().toISOString(),
      tables: {
        work_type: readTable('work_type'),
        work: readTable('work'),
        author: readTable('author'),
        work_author: readTable('work_author'),
        edition: readTable('edition'),
        source: readTable('source'),
        file_source_detail: readTable('file_source_detail'),
        physical_source_detail: readTable('physical_source_detail'),
        wishlist_source_detail: readTable('wishlist_source_detail'),
        tag: readTable('tag'),
        work_tag: readTable('work_tag'),
        category: readTable('category'),
        collection: readTable('collection'),
        work_collection: readTable('work_collection'),
        personal_list: readTable('personal_list'),
        personal_list_item: readTable('personal_list_item'),
      },
    };
  }
}

function buildNormalizedBooks(catalog: CatalogExport): {
  books: NormalizedBook[];
  personalLists: {
    id: string;
    name: string;
    description: string | null;
    items: { workId: string; position: number | null; note: string | null }[];
  }[];
  activeWorkIds: Set<string>;
} {
  const { tables } = catalog;
  const workTypes = new Map(tables.work_type.map(r => [String(r.id), asString(r.name)]));
  const authorsById = new Map(tables.author.map(r => [String(r.id), asString(r.name) ?? '']));
  const tagsById = new Map(tables.tag.map(r => [String(r.id), asString(r.name) ?? '']));
  const categoriesById = new Map(
    tables.category.map(r => [
      String(r.id),
      { id: String(r.id), nameAr: asString(r.name_ar), nameEn: asString(r.name_en) },
    ]),
  );
  const collectionsById = new Map(
    tables.collection.map(r => [
      String(r.id),
      {
        id: String(r.id),
        name: asString(r.name),
        type: asString(r.collection_type),
      },
    ]),
  );

  const fileDetailBySource = new Map(tables.file_source_detail.map(r => [String(r.source_id), r]));
  const physDetailBySource = new Map(
    tables.physical_source_detail.map(r => [String(r.source_id), r]),
  );
  const wishDetailBySource = new Map(
    tables.wishlist_source_detail.map(r => [String(r.source_id), r]),
  );

  const sourcesByEdition = new Map<string, NormalizedSource[]>();
  for (const s of tables.source) {
    const id = String(s.id);
    const editionId = String(s.edition_id ?? '');
    if (!editionId) continue;
    const f = fileDetailBySource.get(id);
    const p = physDetailBySource.get(id);
    const w = wishDetailBySource.get(id);
    const rawFilePath = f ? asString(f.file_path) : null;

    const normalized: NormalizedSource = {
      id,
      sourceType: asString(s.source_type),
      status: asString(s.status),
      addedAt: asString(s.added_at),
      file: f
        ? {
            format: asString(f.file_format),
            fileName: rawFilePath ? path.basename(rawFilePath) : null,
            fileSizeBytes: asNumber(f.file_size_bytes),
            fileHash: asString(f.file_hash),
            rawFilePath,
            exportedPath: null,
          }
        : null,
      physical: p
        ? {
            shelf: asString(p.shelf),
            room: asString(p.room),
            bookcase: asString(p.bookcase),
            shelfSection: asString(p.shelf_section),
            condition: asString(p.condition),
            purchaseDate: asString(p.purchase_date),
            price: asNumber(p.price),
          }
        : null,
      wishlist: w
        ? {
            priority: asNumber(w.priority),
            targetFormat: asString(w.target_format),
            notes: asString(w.notes),
          }
        : null,
    };
    const list = sourcesByEdition.get(editionId) ?? [];
    list.push(normalized);
    sourcesByEdition.set(editionId, list);
  }

  const editionsByWork = new Map<string, NormalizedEdition[]>();
  for (const e of tables.edition) {
    const id = String(e.id);
    const workId = String(e.work_id ?? '');
    if (!workId) continue;
    const normalized: NormalizedEdition = {
      id,
      label: asString(e.label),
      publisher: asString(e.publisher),
      publicationYear: asNumber(e.publication_year),
      language: asString(e.language),
      isbn: asString(e.isbn),
      sources: sourcesByEdition.get(id) ?? [],
    };
    const list = editionsByWork.get(workId) ?? [];
    list.push(normalized);
    editionsByWork.set(workId, list);
  }

  const authorsByWork = new Map<string, NormalizedAuthor[]>();
  for (const wa of tables.work_author) {
    const workId = String(wa.work_id ?? '');
    const authorId = String(wa.author_id ?? '');
    const name = authorsById.get(authorId);
    if (!workId || !name) continue;
    const list = authorsByWork.get(workId) ?? [];
    list.push({ id: authorId, name, role: asString(wa.role) });
    authorsByWork.set(workId, list);
  }

  const tagsByWork = new Map<string, string[]>();
  for (const wt of tables.work_tag) {
    const workId = String(wt.work_id ?? '');
    const name = tagsById.get(String(wt.tag_id ?? ''));
    if (!workId || !name) continue;
    const list = tagsByWork.get(workId) ?? [];
    if (!list.includes(name)) list.push(name);
    tagsByWork.set(workId, list);
  }

  const collectionsByWork = new Map<
    string,
    { id: string; name: string | null; type: string | null }[]
  >();
  for (const wc of tables.work_collection) {
    const workId = String(wc.work_id ?? '');
    const col = collectionsById.get(String(wc.collection_id ?? ''));
    if (!workId || !col) continue;
    const list = collectionsByWork.get(workId) ?? [];
    list.push(col);
    collectionsByWork.set(workId, list);
  }

  const activeWorkIds = new Set<string>();
  const books: NormalizedBook[] = [];

  for (const w of tables.work) {
    if (w.deleted_at !== null && w.deleted_at !== undefined && w.deleted_at !== '') continue;
    const id = String(w.id);
    activeWorkIds.add(id);
    const workTypeId = asString(w.work_type_id);
    const primaryCatId = asString(w.primary_category_id);

    let parsedMeta: Record<string, unknown> | null = null;
    if (typeof w.metadata_json === 'string' && w.metadata_json.trim()) {
      try {
        const raw = JSON.parse(w.metadata_json) as unknown;
        const cleaned = stripPathsFromMetadata(raw);
        if (cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned)) {
          parsedMeta = cleaned as Record<string, unknown>;
        }
      } catch {
        parsedMeta = null;
      }
    }

    books.push({
      id,
      workTypeId,
      workTypeName: workTypeId ? (workTypes.get(workTypeId) ?? null) : null,
      title: asString(w.title) ?? '',
      authors: authorsByWork.get(id) ?? [],
      language: asString(w.original_language),
      description: asString(w.description),
      readingStatus: asString(w.reading_status),
      readingProgress: asNumber(w.reading_progress),
      primaryCategory: primaryCatId ? (categoriesById.get(primaryCatId) ?? null) : null,
      tags: tagsByWork.get(id) ?? [],
      collections: collectionsByWork.get(id) ?? [],
      editions: editionsByWork.get(id) ?? [],
      metadata: parsedMeta,
      createdAt: asString(w.created_at),
    });
  }

  books.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

  const itemsByList = new Map<
    string,
    { workId: string; position: number | null; note: string | null }[]
  >();
  for (const item of tables.personal_list_item) {
    const listId = String(item.list_id ?? '');
    const workId = String(item.work_id ?? '');
    if (!listId || !workId || !activeWorkIds.has(workId)) continue;
    const list = itemsByList.get(listId) ?? [];
    list.push({
      workId,
      position: asNumber(item.position),
      note: asString(item.note),
    });
    itemsByList.set(listId, list);
  }

  const personalLists = tables.personal_list.map(list => ({
    id: String(list.id),
    name: asString(list.name) ?? '',
    description: asString(list.description),
    items: itemsByList.get(String(list.id)) ?? [],
  }));

  return { books, personalLists, activeWorkIds };
}

function csvQuote(value: string | number | null | undefined): string {
  return `"${String(value ?? '').replace(/"/gu, '""')}"`;
}

/**
 * Generates `library/books.csv` starting with a UTF-8 BOM (`\uFEFF`) so Microsoft Excel
 * displays Arabic titles and author names cleanly without encoding prompts.
 */
export function renderBooksCsv(books: readonly NormalizedBook[]): string {
  const headers = [
    'id',
    'title',
    'authors',
    'work_type',
    'language',
    'edition',
    'publisher',
    'publication_year',
    'isbn',
    'category',
    'tags',
    'reading_status',
    'reading_progress',
    'source_types',
    'formats',
    'physical_location',
    'exported_files',
    'description',
    'created_at',
  ];

  const lines = [headers.map(csvQuote).join(',')];

  for (const book of books) {
    const primaryEdition = book.editions[0];
    const allSources = book.editions.flatMap(ed => ed.sources);
    const sourceTypes = [...new Set(allSources.map(s => s.sourceType).filter(Boolean))].join('; ');
    const formats = [...new Set(allSources.map(s => s.file?.format).filter(Boolean))].join('; ');
    const physicalLocations = allSources
      .map(s =>
        s.physical
          ? [s.physical.room, s.physical.bookcase, s.physical.shelf, s.physical.shelfSection]
              .filter(Boolean)
              .join(' / ')
          : '',
      )
      .filter(Boolean)
      .join('; ');
    const exportedFiles = allSources
      .map(s => s.file?.exportedPath)
      .filter(Boolean)
      .join('; ');
    const category = book.primaryCategory
      ? [book.primaryCategory.nameAr, book.primaryCategory.nameEn].filter(Boolean).join(' / ')
      : '';

    lines.push(
      [
        book.id,
        book.title,
        book.authors.map(a => a.name).join('; '),
        book.workTypeName ?? book.workTypeId ?? '',
        book.language ?? primaryEdition?.language ?? '',
        primaryEdition?.label ?? '',
        primaryEdition?.publisher ?? '',
        primaryEdition?.publicationYear ?? '',
        primaryEdition?.isbn ?? '',
        category,
        book.tags.join('; '),
        book.readingStatus ?? '',
        book.readingProgress ?? '',
        sourceTypes,
        formats,
        physicalLocations,
        exportedFiles,
        book.description ?? '',
        book.createdAt ?? '',
      ]
        .map(csvQuote)
        .join(','),
    );
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function escapeBibValue(value: string): string {
  return value.replace(/[\\{}]/gu, ' ').replace(/\r?\n/gu, ' ').replace(/\s+/gu, ' ').trim();
}

function bibEntryType(workTypeId: string | null): string {
  switch (workTypeId) {
    case 'wt-research-paper':
    case 'wt-article':
      return 'article';
    case 'wt-thesis':
      return 'phdthesis';
    case 'wt-video':
    case 'wt-podcast':
    case 'wt-lecture':
      return 'misc';
    default:
      return 'book';
  }
}

/**
 * Generates `library/books.bib` (UTF-8 BibTeX) importable by Zotero, JabRef, and BibLaTeX.
 */
export function renderBooksBibtex(books: readonly NormalizedBook[]): string {
  const usedKeys = new Set<string>();
  const entries: string[] = [];

  for (const book of books) {
    const primaryEdition = book.editions[0];
    const year = primaryEdition?.publicationYear;
    const asciiAuthor =
      book.authors[0]?.name.replace(/[^a-zA-Z0-9]/gu, '').slice(0, 14) ||
      book.title.replace(/[^a-zA-Z0-9]/gu, '').slice(0, 14) ||
      'baglib';
    const baseKey = `${asciiAuthor}${year ? String(year) : ''}_${shortExportId(book.id, 6)}`;
    let citeKey = baseKey;
    for (let i = 2; usedKeys.has(citeKey.toLowerCase()); i += 1) {
      citeKey = `${baseKey}_${i}`;
    }
    usedKeys.add(citeKey.toLowerCase());

    const fields: [string, string][] = [];
    if (book.title) fields.push(['title', book.title]);
    if (book.authors.length > 0) {
      fields.push(['author', book.authors.map(a => a.name).join(' and ')]);
    }
    if (primaryEdition?.publisher) fields.push(['publisher', primaryEdition.publisher]);
    if (year !== null && year !== undefined) fields.push(['year', String(year)]);
    if (primaryEdition?.label) fields.push(['edition', primaryEdition.label]);
    if (primaryEdition?.isbn) fields.push(['isbn', primaryEdition.isbn]);
    const lang = book.language ?? primaryEdition?.language;
    if (lang) fields.push(['language', lang]);
    if (book.tags.length > 0) fields.push(['keywords', book.tags.join(', ')]);
    if (book.description) fields.push(['abstract', book.description]);

    const body = fields
      .map(([name, val]) => `  ${name} = {${escapeBibValue(val)}}`)
      .join(',\n');

    entries.push(`@${bibEntryType(book.workTypeId)}{${citeKey},\n${body}\n}`);
  }

  return entries.length > 0 ? `${entries.join('\n\n')}\n` : '% BagLib BibTeX export (no works)\n';
}

function renderBooksJson(
  books: readonly NormalizedBook[],
  personalLists: {
    id: string;
    name: string;
    description: string | null;
    items: { workId: string; position: number | null; note: string | null }[];
  }[],
  exportedAtIso: string,
): string {
  const portableBooks = books.map(book => ({
    ...book,
    editions: book.editions.map(ed => ({
      ...ed,
      sources: ed.sources.map(src => ({
        ...src,
        file: src.file
          ? {
              format: src.file.format,
              fileName: src.file.fileName,
              fileSizeBytes: src.file.fileSizeBytes,
              fileHash: src.file.fileHash,
              exportedPath: src.file.exportedPath,
            }
          : null,
      })),
    })),
  }));

  return JSON.stringify(
    {
      format: 'baglib-books',
      version: 1,
      exportedAt: exportedAtIso,
      books: portableBooks,
      personalLists,
    },
    null,
    2,
  );
}

/**
 * Collects all non-deleted highlights and book annotations from `annotations` and `knowledge`
 * (deduplicated by `id`), excluding soft-deleted works and deleted knowledge items.
 */
function readHighlights(
  db: Database.Database,
  booksById: Map<string, NormalizedBook>,
  activeWorkIds: Set<string>,
): NormalizedHighlight[] {
  const byId = new Map<string, NormalizedHighlight>();
  const deletedKnowledgeIds = new Set<string>();

  try {
    const rows = db
      .prepare('SELECT id FROM knowledge WHERE deleted_at IS NOT NULL')
      .all() as { id: string }[];
    for (const row of rows) deletedKnowledgeIds.add(row.id);
  } catch {
    // Minimal DB without knowledge table.
  }

  const bookMeta = (workId: string | null, formerTitle?: string | null) => {
    const book = workId ? booksById.get(workId) : undefined;
    return {
      title: book?.title || formerTitle || 'Untitled',
      author: book?.authors.map(a => a.name).join(', ') || '',
    };
  };

  // 1. Read from `annotations` table (reader highlights, underlines, bookmarks, annotations)
  try {
    const rows = db
      .prepare(
        `SELECT id, book_id, type, location_cfi_or_page, selected_text, note_content, color, tags, created_at, updated_at
         FROM annotations`,
      )
      .all() as {
      id: string;
      book_id: string | null;
      type: string;
      location_cfi_or_page: string;
      selected_text: string | null;
      note_content: string | null;
      color: string | null;
      tags: string | null;
      created_at: string;
      updated_at: string;
    }[];

    for (const row of rows) {
      if (deletedKnowledgeIds.has(row.id)) continue;
      if (row.book_id && !activeWorkIds.has(row.book_id)) continue;
      // Skip ink-only records with no text/note or pure study notes (which live in writing)
      if (row.type === 'study_note') continue;

      let parsedTags: string[] = [];
      if (row.tags) {
        try {
          const t = JSON.parse(row.tags) as unknown;
          if (Array.isArray(t)) parsedTags = t.filter((x): x is string => typeof x === 'string');
        } catch {
          parsedTags = [];
        }
      }

      const meta = bookMeta(row.book_id);
      byId.set(row.id, {
        id: row.id,
        workId: row.book_id,
        bookTitle: meta.title,
        bookAuthor: meta.author,
        type: row.type || 'highlight',
        location: row.location_cfi_or_page || '',
        color: row.color || null,
        text: row.selected_text || '',
        note: row.note_content || '',
        tags: parsedTags,
        createdAt: row.created_at || '',
        updatedAt: row.updated_at || row.created_at || '',
      });
    }
  } catch {
    // Minimal DB without annotations table.
  }

  // 2. Read from `knowledge` table (highlight, quote, bookmark, question) and merge by id
  try {
    const rows = db
      .prepare(
        `SELECT
          k.id,
          k.work_id AS workId,
          k.knowledge_type AS knowledgeType,
          k.location,
          k.created_at AS createdAt,
          k.updated_at AS updatedAt,
          hd.quoted_text AS highlightText,
          hd.color AS highlightColor,
          nd.content AS noteContent,
          qd.quoted_text AS quoteText,
          qd.context_note AS contextNote,
          bd.label AS bookmarkLabel,
          qud.question_text AS questionText
         FROM knowledge k
         LEFT JOIN highlight_detail hd ON k.id = hd.knowledge_id
         LEFT JOIN note_detail nd ON k.id = nd.knowledge_id
         LEFT JOIN quote_detail qd ON k.id = qd.knowledge_id
         LEFT JOIN bookmark_detail bd ON k.id = bd.knowledge_id
         LEFT JOIN question_detail qud ON k.id = qud.knowledge_id
         WHERE k.deleted_at IS NULL
           AND k.knowledge_type IN ('highlight', 'quote', 'bookmark', 'question')`,
      )
      .all() as {
      id: string;
      workId: string | null;
      knowledgeType: string;
      location: string | null;
      createdAt: string | null;
      updatedAt: string | null;
      highlightText: string | null;
      highlightColor: string | null;
      noteContent: string | null;
      quoteText: string | null;
      contextNote: string | null;
      bookmarkLabel: string | null;
      questionText: string | null;
    }[];

    const tagsByKnowledge = new Map<string, string[]>();
    try {
      const tagRows = db
        .prepare(
          `SELECT kt.knowledge_id AS knowledgeId, t.name
           FROM knowledge_tag kt
           JOIN tag t ON t.id = kt.tag_id`,
        )
        .all() as { knowledgeId: string; name: string }[];
      for (const tr of tagRows) {
        const list = tagsByKnowledge.get(tr.knowledgeId) ?? [];
        list.push(tr.name);
        tagsByKnowledge.set(tr.knowledgeId, list);
      }
    } catch {
      // Ignore if tag tables absent.
    }

    for (const row of rows) {
      if (row.workId && !activeWorkIds.has(row.workId)) continue;
      const existing = byId.get(row.id);
      const text =
        row.highlightText ||
        row.quoteText ||
        row.bookmarkLabel ||
        row.questionText ||
        existing?.text ||
        '';
      const note = row.contextNote || row.noteContent || existing?.note || '';
      const color = row.highlightColor || existing?.color || null;
      const mergedTags = [
        ...new Set([...(existing?.tags ?? []), ...(tagsByKnowledge.get(row.id) ?? [])]),
      ];
      const meta = bookMeta(row.workId ?? existing?.workId ?? null);

      byId.set(row.id, {
        id: row.id,
        workId: row.workId ?? existing?.workId ?? null,
        bookTitle: meta.title,
        bookAuthor: meta.author,
        type: existing?.type || row.knowledgeType,
        location: row.location || existing?.location || '',
        color,
        text,
        note,
        tags: mergedTags,
        createdAt: row.createdAt || existing?.createdAt || '',
        updatedAt: row.updatedAt || existing?.updatedAt || row.createdAt || '',
      });
    }
  } catch {
    // Minimal DB without knowledge tables.
  }

  return [...byId.values()].sort((a, b) => {
    const locA = Number.parseInt(a.location, 10);
    const locB = Number.parseInt(b.location, 10);
    const numCmp =
      (Number.isNaN(locA) ? Number.MAX_SAFE_INTEGER : locA) -
      (Number.isNaN(locB) ? Number.MAX_SAFE_INTEGER : locB);
    return (
      a.bookTitle.localeCompare(b.bookTitle) ||
      numCmp ||
      a.location.localeCompare(b.location) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id)
    );
  });
}

function renderBookHighlightsMarkdown(
  bookTitle: string,
  bookAuthor: string,
  items: readonly NormalizedHighlight[],
): string {
  const lines: string[] = [`# ${bookTitle}`, ''];
  if (bookAuthor) {
    lines.push(`- **Author / المؤلف:** ${bookAuthor}`);
  }
  lines.push(`- **Highlights / التظليلات:** ${items.length}`, '', '---', '');

  for (const item of items) {
    const headerParts: string[] = [];
    if (item.location) headerParts.push(`Location ${item.location}`);
    if (item.type) headerParts.push(`\`${item.type}\``);
    if (item.color) headerParts.push(`colour: ${item.color}`);
    lines.push(`## ${headerParts.join(' · ') || 'Highlight'}`, '');

    if (item.text.trim()) {
      const quoted = item.text
        .trim()
        .split(/\r?\n/u)
        .map(line => `> ${line}`)
        .join('\n');
      lines.push(quoted, '');
    }

    if (item.note.trim()) {
      lines.push(`**Note / ملاحظة:** ${item.note.trim()}`, '');
    }

    if (item.tags.length > 0) {
      lines.push(`*Tags:* ${item.tags.map(t => `\`${t}\``).join(', ')}`, '');
    }

    if (item.createdAt) {
      lines.push(`*Created:* \`${item.createdAt}\``, '');
    }

    lines.push('---', '');
  }

  return lines.join('\n');
}

function createReadOnlySettings(db: Database.Database): ISettingsRepository {
  return {
    get<T = unknown>(key: string, defaultValue?: T): T | undefined {
      try {
        const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
          | { value: string }
          | undefined;
        if (!row) return defaultValue;
        try {
          return JSON.parse(row.value) as T;
        } catch {
          return row.value as unknown as T;
        }
      } catch {
        return defaultValue;
      }
    },
    set() {
      throw new Error('readonly-export');
    },
    delete() {
      throw new Error('readonly-export');
    },
    getAll() {
      return {};
    },
  };
}

/**
 * Computes a fast, read-only size and item count estimate for all five export categories.
 */
export async function estimateDataExportFromDb(
  db: Database.Database,
  assets: ResearchEditorAssets,
): Promise<DataExportEstimate> {
  // 1. Settings
  const portableSettings = readPortableSettings(db);
  const settingsBytes = Buffer.byteLength(
    JSON.stringify({ format: 'baglib-portable-settings', version: 1, settings: portableSettings.settings }, null, 2),
    'utf8',
  );

  // 2. Writing (notes + research documents + referenced pictures)
  let notesCount = 0;
  let manuscriptsCount = 0;
  let documentsCount = 0;
  let writingBytes = 0;
  const pictureIds = new Set<string>();

  try {
    const settingsRepo = createReadOnlySettings(db);
    const notesService = new StudyNotesService(settingsRepo, db);
    const knowledgeRepo = new SqliteKnowledgeRepository(db);
    const notes = exportableStudyNotes(notesService.list(), knowledgeRepo.getAllKnowledge());
    notesCount = notes.length;
    for (const note of notes) {
      writingBytes += Buffer.byteLength(note.title || '', 'utf8') + Buffer.byteLength(note.content || '', 'utf8') + 240;
      for (const pic of notePictures(note.content || '')) pictureIds.add(pic.id);
    }
  } catch {
    // Minimal DB without study notes.
  }

  try {
    const manuscriptRepo = new ManuscriptRepository(db);
    const manuscripts = manuscriptRepo.list(false);
    for (const ms of manuscripts) {
      const docs = manuscriptRepo.documents(ms.id, false);
      if (docs.length === 0) continue;
      manuscriptsCount += 1;
      documentsCount += docs.length;
      for (const doc of docs) {
        writingBytes += Buffer.byteLength(doc.title || '', 'utf8') + Buffer.byteLength(doc.plain_text || '', 'utf8') + 200;
        for (const id of extractManuscriptImageIds(doc.snapshot)) pictureIds.add(id);
      }
    }
  } catch {
    // Minimal DB without manuscripts.
  }

  let picturesCount = 0;
  for (const id of pictureIds) {
    try {
      const blob = await assets.get(id);
      if (blob && blob.bytes.length > 0) {
        picturesCount += 1;
        writingBytes += blob.bytes.length;
      }
    } catch {
      // Ignore unreadable blob ids.
    }
  }

  // 3. Books & Digital Book Copies
  const catalog = safeReadCatalog(db);
  const { books, activeWorkIds } = buildNormalizedBooks(catalog);
  const booksById = new Map(books.map(b => [b.id, b]));
  const booksBytes =
    books.length > 0
      ? Buffer.byteLength(renderBooksCsv(books), 'utf8') +
        Buffer.byteLength(renderBooksBibtex(books), 'utf8') +
        Buffer.byteLength(JSON.stringify(books), 'utf8')
      : 128;

  let bookFilesCount = 0;
  let bookFilesBytes = 0;
  let missingFilesCount = 0;
  const seenFilePaths = new Set<string>();

  for (const book of books) {
    for (const ed of book.editions) {
      for (const src of ed.sources) {
        const rawPath = src.file?.rawFilePath;
        if (!rawPath) continue;
        const normKey = rawPath.toLowerCase();
        if (seenFilePaths.has(normKey)) continue;
        seenFilePaths.add(normKey);
        try {
          const info = await stat(rawPath);
          if (info.isFile()) {
            bookFilesCount += 1;
            bookFilesBytes += info.size;
          } else {
            missingFilesCount += 1;
          }
        } catch {
          missingFilesCount += 1;
        }
      }
    }
  }

  // 4. Highlights
  const highlights = readHighlights(db, booksById, activeWorkIds);
  const highlightsBytes =
    highlights.length > 0
      ? highlights.reduce(
          (sum, h) =>
            sum +
            Buffer.byteLength(h.text, 'utf8') * 2 +
            Buffer.byteLength(h.note, 'utf8') * 2 +
            260,
          0,
        )
      : 128;

  return {
    settings: {
      count: portableSettings.exportedCount,
      bytes: portableSettings.exportedCount > 0 ? settingsBytes : 0,
    },
    writing: {
      count: notesCount + documentsCount,
      bytes: writingBytes,
      notesCount,
      manuscriptsCount,
      documentsCount,
      picturesCount,
    },
    books: {
      count: books.length,
      bytes: books.length > 0 ? booksBytes : 0,
    },
    highlights: {
      count: highlights.length,
      bytes: highlights.length > 0 ? highlightsBytes : 0,
    },
    bookFiles: {
      count: bookFilesCount,
      bytes: bookFilesBytes,
      missingCount: missingFilesCount,
    },
  };
}

/** Opens a SQLite database file read-only and computes the live data export estimate. */
export async function estimateDataExport(databasePath: string): Promise<DataExportEstimate> {
  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    db.pragma('busy_timeout = 15000');
    const assets = researchEditorAssets(databasePath);
    return await estimateDataExportFromDb(db, assets);
  } finally {
    db.close();
  }
}

export interface DataExportPlan {
  entries: PlannedExportEntry[];
  counts: DataExportCounts;
  warnings: DataExportWarning[];
  estimatedOutputBytes: number;
}

/**
 * Single planner shared by both FolderSink and ZipSink: collects and formats every
 * selected category into a deterministic, sanitized, deduplicated list of entries.
 */
export async function planDataExport(input: {
  db: Database.Database;
  assets: ResearchEditorAssets;
  parts: DataExportParts;
  lang: 'ar' | 'en';
  exportedAt: Date;
  signal?: AbortSignal;
  progress?: (progress: DataExportProgress) => void;
  /** KEY-605: PDFs already copied with all their marks by the main process. */
  preparedBookFiles?: Record<string, string>;
  preparedWarnings?: DataExportWarning[];
  /** KEY-605: where EPUB copies with marks are written before they go into the export. */
  scratchDir?: string;
}): Promise<DataExportPlan> {
  const { db, assets, parts, lang, exportedAt, signal, progress } = input;
  const exportedAtIso = exportedAt.toISOString();

  checkAborted(signal);
  if (!hasAnySelectedExportPart(parts)) {
    throw new Error('empty-selection');
  }

  const usedPaths = new Set<string>(['readme.md', 'manifest.json']);
  const entries: PlannedExportEntry[] = [];
  const warnings: DataExportWarning[] = [];
  const counts: DataExportCounts = {
    settings: 0,
    settingsExcluded: 0,
    notes: 0,
    manuscripts: 0,
    documents: 0,
    pictures: 0,
    books: 0,
    highlights: 0,
    bookFiles: 0,
  };

  const addBufferEntry = (
    rawPath: string,
    data: Buffer,
    store: boolean,
    category: 'text' | 'bookFile' = 'text',
  ): string => {
    const safePath = dedupeExportPath(rawPath, usedPaths, {
      maxSegmentBytes: DEFAULT_MAX_SEGMENT_BYTES,
      maxPathChars: DEFAULT_MAX_INNER_PATH_CHARS,
      style: 'parens',
    });
    entries.push({
      path: safePath,
      source: { kind: 'buffer', data },
      store,
      category,
    });
    return safePath;
  };

  // 1. Settings (portable preferences only)
  if (parts.settings) {
    checkAborted(signal);
    progress?.({
      stage: 'settings',
      item: 'settings/settings.json',
      bytesDone: 0,
      bytesTotal: 1,
      itemsDone: 0,
      itemsTotal: 1,
    });
    const portable = readPortableSettings(db);
    counts.settings = portable.exportedCount;
    counts.settingsExcluded = portable.excludedCount;
    const payload = JSON.stringify(
      {
        format: 'baglib-portable-settings',
        version: 1,
        exportedAt: exportedAtIso,
        note: 'Sign-ins, API keys, passwords, app-lock hashes, device-only settings, local absolute file paths, window/layout state, and recent-file lists are excluded.',
        settings: portable.settings,
      },
      null,
      2,
    );
    addBufferEntry('settings/settings.json', Buffer.from(payload, 'utf8'), false, 'text');
    progress?.({
      stage: 'settings',
      item: 'settings/settings.json',
      bytesDone: 1,
      bytesTotal: 1,
      itemsDone: 1,
      itemsTotal: 1,
    });
  }

  // 2. Notes and research documents (reusing KEY-598 directly)
  if (parts.writing) {
    checkAborted(signal);
    const collected = await collectWritingExportEntries({
      db,
      assets,
      lang,
      signal,
      progress: wp => {
        progress?.({
          stage: 'writing',
          item: wp.stage === 'documents' ? 'documents/' : 'notes/',
          bytesDone: wp.done,
          bytesTotal: Math.max(1, wp.total),
          itemsDone: wp.done,
          itemsTotal: Math.max(1, wp.total),
        });
      },
    });
    counts.notes = collected.notesCount;
    counts.manuscripts = collected.manuscriptsCount;
    counts.documents = collected.documentsCount;
    counts.pictures = collected.notesPicturesCount + collected.documentsPicturesCount;

    for (const item of collected.entries) {
      addBufferEntry(item.path, item.data, item.store, 'text');
    }
  }

  // Read catalog once when any of books / highlights / bookFiles is selected.
  const needCatalog = parts.books || parts.highlights || parts.bookFiles;
  const catalogData = needCatalog ? buildNormalizedBooks(safeReadCatalog(db)) : null;
  const booksById = catalogData
    ? new Map(catalogData.books.map(b => [b.id, b]))
    : new Map<string, NormalizedBook>();

  // 3. Plan digital book copies FIRST (so exported paths can also be referenced in books.json / books.csv)
  const bookFileEntries: PlannedExportEntry[] = [];
  if (parts.bookFiles && catalogData) {
    checkAborted(signal);
    const seenSources = new Set<string>();
    const totalCandidates = catalogData.books.reduce(
      (sum, b) => sum + b.editions.reduce((s, ed) => s + ed.sources.filter(src => src.file?.rawFilePath).length, 0),
      0,
    );
    let checked = 0;

    for (const warning of input.preparedWarnings ?? []) {
      warnings.push({ ...warning, ...(warning.workId && booksById.get(warning.workId)?.title ? { title: booksById.get(warning.workId)!.title } : {}) });
    }
    let epubMarks: Map<string, EpubExportMark[]> | null = null;
    const marksOf = (workId: string) => {
      if (!epubMarks) {
        epubMarks = new Map();
        for (const h of readHighlights(db, booksById, catalogData.activeWorkIds)) {
          if (!h.workId || !parseEpubLocation(h.location)) continue;
          const list = epubMarks.get(h.workId) ?? [];
          list.push({ id: h.id, location: h.location, text: h.text, note: h.note, color: h.color, createdAt: h.createdAt, updatedAt: h.updatedAt });
          epubMarks.set(h.workId, list);
        }
      }
      return epubMarks.get(workId) ?? [];
    };
    const copyWithMarks = async (rawPath: string, ext: string, workId: string, title: string, size: number): Promise<{ filePath: string; sizeBytes: number }> => {
      const prepared = input.preparedBookFiles?.[rawPath.toLowerCase()];
      if (prepared) {
        const preparedInfo = await stat(prepared).catch(() => null);
        if (preparedInfo?.isFile()) return { filePath: prepared, sizeBytes: preparedInfo.size };
      }
      if (ext.toLowerCase() !== '.epub' || !input.scratchDir) return { filePath: rawPath, sizeBytes: size };
      const marks = marksOf(workId);
      if (!marks.length) return { filePath: rawPath, sizeBytes: size };
      const result = annotateEpub(await readFile(rawPath), marks, lang);
      if (!result.output) {
        if (result.reason === 'protected' || result.reason === 'unreadable' || result.reason === 'too-large') {
          warnings.push({
            code: result.reason === 'protected' ? 'epub-marks-protected' : 'epub-marks-failed',
            message: result.reason === 'protected'
              ? 'This EPUB is copy-protected or signed, so it was copied unchanged. Its marks are in the highlights folder.'
              : 'The marks could not be put into this EPUB copy, so it was copied unchanged. Its marks are in the highlights folder.',
            workId, title, path: path.basename(rawPath), count: marks.length,
          });
        }
        return { filePath: rawPath, sizeBytes: size };
      }
      if (result.notesOnly > 0) {
        warnings.push({ code: 'epub-marks-partial', message: `${result.notesOnly} mark(s) could not be found in the text; they are listed in the notes chapter at the end of the book.`, workId, title, path: path.basename(rawPath), count: result.notesOnly });
      }
      await mkdir(input.scratchDir, { recursive: true });
      const out = path.join(input.scratchDir, `${randomUUID()}.epub`);
      await writeFile(out, result.output);
      return { filePath: out, sizeBytes: result.output.byteLength };
    };

    for (const book of catalogData.books) {
      for (const ed of book.editions) {
        for (const src of ed.sources) {
          const rawPath = src.file?.rawFilePath;
          if (!rawPath) continue;
          checkAborted(signal);
          checked += 1;
          progress?.({
            stage: 'bookFiles',
            item: book.title || path.basename(rawPath),
            bytesDone: checked,
            bytesTotal: Math.max(1, totalCandidates),
            itemsDone: checked,
            itemsTotal: Math.max(1, totalCandidates),
          });

          const normKey = rawPath.toLowerCase();
          if (seenSources.has(normKey)) continue;
          seenSources.add(normKey);

          try {
            const info = await stat(rawPath);
            if (!info.isFile()) {
              warnings.push({
                code: 'missing-book-file',
                message: `Book file is missing from disk: ${path.basename(rawPath)}`,
                workId: book.id,
                title: book.title,
                path: path.basename(rawPath),
              });
              continue;
            }
            await access(rawPath, fsConstants.R_OK);

            const ext = path.extname(rawPath) || (src.file?.format ? `.${src.file.format.toLowerCase()}` : '');
            const stemSeed = book.title || path.basename(rawPath, ext) || 'book';
            const fileName = sanitizeExportFilename(stemSeed, {
              fallback: 'book',
              extension: ext,
              maxBytes: DEFAULT_MAX_SEGMENT_BYTES,
              shortId: src.id || book.id,
            });
            const inner = fitExportInnerPath(['files'], fileName, DEFAULT_MAX_INNER_PATH_CHARS);
            const uniquePath = dedupeExportPath(inner, usedPaths, {
              maxSegmentBytes: DEFAULT_MAX_SEGMENT_BYTES,
              maxPathChars: DEFAULT_MAX_INNER_PATH_CHARS,
              style: 'parens',
            });

            if (src.file) {
              src.file.exportedPath = uniquePath;
            }
            // KEY-605: the exported copy carries the reader's marks (the original is never changed).
            const carried = await copyWithMarks(rawPath, ext, book.id, book.title, info.size);
            bookFileEntries.push({
              path: uniquePath,
              source: { kind: 'file', filePath: carried.filePath, sizeBytes: carried.sizeBytes },
              store: shouldStoreInZip(rawPath),
              category: 'bookFile',
              workId: book.id,
              title: book.title,
            });
            counts.bookFiles += 1;
          } catch (error) {
            const code = (error as NodeJS.ErrnoException)?.code;
            warnings.push({
              code: code === 'ENOENT' ? 'missing-book-file' : 'unreadable-book-file',
              message:
                code === 'ENOENT'
                  ? `Book file not found on disk: ${path.basename(rawPath)}`
                  : `Could not read book file: ${path.basename(rawPath)}`,
              workId: book.id,
              title: book.title,
              path: path.basename(rawPath),
            });
          }
        }
      }
    }
  }

  // 4. Book list (CSV with BOM, lossless JSON, BibTeX)
  if (parts.books && catalogData) {
    checkAborted(signal);
    counts.books = catalogData.books.length;
    progress?.({
      stage: 'books',
      item: 'library/books.csv',
      bytesDone: 0,
      bytesTotal: 3,
      itemsDone: 0,
      itemsTotal: 3,
    });
    const csv = renderBooksCsv(catalogData.books);
    addBufferEntry('library/books.csv', Buffer.from(csv, 'utf8'), false, 'text');

    const json = renderBooksJson(catalogData.books, catalogData.personalLists, exportedAtIso);
    addBufferEntry('library/books.json', Buffer.from(json, 'utf8'), false, 'text');

    const bib = renderBooksBibtex(catalogData.books);
    addBufferEntry('library/books.bib', Buffer.from(bib, 'utf8'), false, 'text');

    progress?.({
      stage: 'books',
      item: 'library/books.bib',
      bytesDone: 3,
      bytesTotal: 3,
      itemsDone: 3,
      itemsTotal: 3,
    });
  }

  // 5. Highlights and annotations (by-book Markdown + highlights.json)
  if (parts.highlights && catalogData) {
    checkAborted(signal);
    const highlights = readHighlights(db, booksById, catalogData.activeWorkIds);
    counts.highlights = highlights.length;

    const grouped = new Map<
      string,
      { workId: string; title: string; author: string; items: NormalizedHighlight[] }
    >();
    for (const h of highlights) {
      const key = h.workId || `unlinked:${h.bookTitle}`;
      let group = grouped.get(key);
      if (!group) {
        group = {
          workId: h.workId || 'unlinked',
          title: h.bookTitle,
          author: h.bookAuthor,
          items: [],
        };
        grouped.set(key, group);
      }
      group.items.push(h);
    }

    const totalGroups = Math.max(1, grouped.size + 1);
    let doneGroups = 0;

    for (const group of grouped.values()) {
      checkAborted(signal);
      const fileName = sanitizeExportFilename(group.title, {
        fallback: 'book',
        extension: '.md',
        maxBytes: DEFAULT_MAX_SEGMENT_BYTES,
        shortId: group.workId,
      });
      const innerPath = fitExportInnerPath(
        ['highlights', 'by-book'],
        fileName,
        DEFAULT_MAX_INNER_PATH_CHARS,
      );
      const md = renderBookHighlightsMarkdown(group.title, group.author, group.items);
      addBufferEntry(innerPath, Buffer.from(md, 'utf8'), false, 'text');
      doneGroups += 1;
      progress?.({
        stage: 'highlights',
        item: innerPath,
        bytesDone: doneGroups,
        bytesTotal: totalGroups,
        itemsDone: doneGroups,
        itemsTotal: totalGroups,
      });
    }

    const highlightsJson = JSON.stringify(
      {
        format: 'baglib-highlights',
        version: 1,
        exportedAt: exportedAtIso,
        booksCount: grouped.size,
        highlightsCount: highlights.length,
        highlights,
      },
      null,
      2,
    );
    addBufferEntry('highlights/highlights.json', Buffer.from(highlightsJson, 'utf8'), false, 'text');
    progress?.({
      stage: 'highlights',
      item: 'highlights/highlights.json',
      bytesDone: totalGroups,
      bytesTotal: totalGroups,
      itemsDone: totalGroups,
      itemsTotal: totalGroups,
    });
  }

  // Append digital book files after text entries
  for (const entry of bookFileEntries) {
    entries.push(entry);
  }

  const rawEntriesBytes = entries.reduce((sum, entry) => sum + entrySizeBytes(entry), 0);
  const estimatedOutputBytes = rawEntriesBytes + 256 * entries.length + 64 * 1024;

  return { entries, counts, warnings, estimatedOutputBytes };
}

/**
 * Plans and writes a complete human-readable BagLib data export through either FolderSink or ZipSink.
 */
export async function exportData(input: ExportDataInput): Promise<DataExportSummary> {
  // KEY-605: EPUB copies with the reader's marks are built here first, and removed once the export is written.
  const scratchDir = path.join(os.tmpdir(), `baglib-export-marks-${input.runId || randomUUID()}`);
  try {
    return await exportDataInto(input, scratchDir);
  } finally {
    await rm(scratchDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function exportDataInto(input: ExportDataInput, scratchDir: string): Promise<DataExportSummary> {
  const {
    db,
    assets,
    targetPath,
    format,
    parts,
    signal,
    progress,
    maxZipPartBytes = DATA_EXPORT_MAX_ZIP_PART_BYTES,
    freeSpaceBytesOverride,
  } = input;
  const lang: 'ar' | 'en' = input.lang === 'ar' ? 'ar' : 'en';
  const appVersion = input.appVersion || '0.0.0';
  const exportedAt = input.now ?? new Date();
  const runId = input.runId || randomUUID();

  checkAborted(signal);
  progress?.({
    stage: 'preparing',
    bytesDone: 0,
    bytesTotal: 1,
    itemsDone: 0,
    itemsTotal: 1,
  });

  const plan = await planDataExport({
    db,
    assets,
    parts,
    lang,
    exportedAt,
    signal,
    progress,
    preparedBookFiles: input.preparedBookFiles,
    preparedWarnings: input.preparedWarnings,
    scratchDir,
  });

  // Check free disk space on the target filesystem before writing any data.
  checkAborted(signal);
  const requiredBytes = Math.ceil(plan.estimatedOutputBytes * 1.05) + 2 * 1024 * 1024;
  await checkTargetFreeSpace(targetPath, requiredBytes, freeSpaceBytesOverride);

  const sink: ExportSink =
    format === 'folder'
      ? new FolderSink(targetPath, runId)
      : new ZipSink(targetPath, runId, maxZipPartBytes);

  const result = await sink.write(
    plan.entries,
    {
      buildReadme: ({ archiveParts, extraWarnings }) =>
        buildDataExportReadme({
          exportedAt,
          appVersion,
          outputFormat: format,
          parts,
          counts: plan.counts,
          archiveParts,
          warnings: [...plan.warnings, ...extraWarnings],
        }),
      buildManifest: ({ files, archiveParts, extraWarnings }): DataExportManifest => ({
        format: 'baglib-data-export',
        version: 1,
        exportedAt: exportedAt.toISOString(),
        appVersion,
        outputFormat: format,
        parts: { ...parts },
        counts: { ...plan.counts },
        ...(archiveParts && archiveParts.length > 1 ? { archiveParts: [...archiveParts] } : {}),
        files: [...files],
        warnings: [...plan.warnings, ...extraWarnings],
      }),
    },
    {
      signal,
      onProgress: update => {
        progress?.({
          stage: 'writingOutput',
          item: update.item,
          bytesDone: update.bytesDone,
          bytesTotal: update.bytesTotal,
          itemsDone: update.itemsDone,
          itemsTotal: update.itemsTotal,
        });
      },
    },
  );

  const allWarnings = [...plan.warnings, ...result.extraWarnings];
  progress?.({
    stage: 'done',
    bytesDone: result.totalBytes,
    bytesTotal: Math.max(1, result.totalBytes),
    itemsDone: result.files.length + 1,
    itemsTotal: result.files.length + 1,
  });

  return {
    outputFormat: format,
    outputPaths: result.outputPaths,
    primaryPath: result.outputPaths[0],
    totalBytes: result.totalBytes,
    filesCount: result.files.length + 1, // includes manifest.json
    counts: plan.counts,
    warnings: allWarnings,
  };
}

/** Runs one data-export job against a SQLite database file (opened read-only). */
export async function runDataExportJob(
  job: DataExportJob,
  signal?: AbortSignal,
  progress?: (progress: DataExportProgress) => void,
): Promise<DataExportSummary> {
  const db = new Database(job.database, { readonly: true, fileMustExist: true });
  try {
    db.pragma('busy_timeout = 15000');
    const assets = researchEditorAssets(job.database);
    const now = job.nowIso ? new Date(job.nowIso) : new Date();
    return await exportData({
      db,
      assets,
      targetPath: job.targetPath,
      format: job.format,
      parts: job.parts,
      lang: job.lang,
      appVersion: job.appVersion,
      now: Number.isNaN(now.getTime()) ? new Date() : now,
      runId: job.runId,
      maxZipPartBytes: job.maxZipPartBytes,
      freeSpaceBytesOverride: job.freeSpaceBytesOverride,
      preparedBookFiles: job.preparedBookFiles,
      preparedWarnings: job.preparedWarnings,
      signal,
      progress,
    });
  } finally {
    db.close();
  }
}
