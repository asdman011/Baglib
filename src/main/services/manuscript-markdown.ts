import type { Manuscript, ManuscriptDocument } from '../../shared/manuscripts';
import { parseManuscriptSnapshot } from '../../shared/manuscript-snapshot';
import {
  deriveApparatus,
  readableCitation,
  researchSettings,
  type ApparatusBlock,
} from '../../shared/research-editor-apparatus';

/**
 * Pure (Electron-free) Markdown export helpers for research manuscripts and documents.
 * Shared by `ManuscriptExportService` (main process) and `writing-export.service.ts`
 * (main process / utilityProcess worker).
 */

export interface ParsedSnapshotBlock {
  id: string;
  flavour: string;
  props: Record<string, unknown>;
  children: ParsedSnapshotBlock[];
}

export interface ManuscriptMarkdownOptions {
  /** Optional rewrite for `affine:image` blocks; returning undefined keeps the `app://-/research-blob/<id>` URL. */
  resolveImageUrl?: (sourceId: string) => string | undefined;
  /** When true and a snapshot has no rendered body blocks, fall back to `doc.plain_text` if present. */
  fallbackPlainText?: boolean;
}

/** Extract note blocks, page title, and derived citation apparatus from a BlockSuite snapshot. */
export function extractManuscriptNoteBlocks(
  snapshotJson: string,
): { blocks: ParsedSnapshotBlock[]; title: string; apparatus: ReturnType<typeof deriveApparatus> } {
  const root = parseManuscriptSnapshot(snapshotJson) as unknown as { blocks: ParsedSnapshotBlock };
  let title = '';
  const noteChildren: ParsedSnapshotBlock[] = [];

  const visit = (block: ParsedSnapshotBlock) => {
    if (!block) return;
    if (block.flavour === 'affine:page' && block.props?.title) {
      const t = block.props.title as { delta?: { insert: string }[] } | string;
      title = typeof t === 'string' ? t : t?.delta?.map(d => d.insert).join('') || '';
    }
    if (block.flavour === 'affine:note' && Array.isArray(block.children)) {
      noteChildren.push(...block.children);
    } else if (Array.isArray(block.children)) {
      block.children.forEach(visit);
    }
  };

  visit(root.blocks);
  const apparatus = deriveApparatus(root.blocks as unknown as ApparatusBlock, researchSettings({}));
  return { blocks: noteChildren, title, apparatus };
}

/** Collect every image blob id (`sourceId` / `blobId`) referenced anywhere in a snapshot. */
export function extractManuscriptImageIds(snapshotJson: string): string[] {
  const ids = new Set<string>();
  try {
    const root = parseManuscriptSnapshot(snapshotJson) as unknown as { blocks?: ParsedSnapshotBlock };
    const visit = (block: ParsedSnapshotBlock | undefined) => {
      if (!block) return;
      if (block.flavour === 'affine:image' && block.props && typeof block.props === 'object') {
        const raw = block.props.sourceId ?? block.props.blobId;
        if (typeof raw === 'string' && raw.trim()) {
          ids.add(raw.trim());
        }
      }
      if (Array.isArray(block.children)) {
        for (const child of block.children) visit(child);
      }
    };
    visit(root.blocks);
  } catch {
    // Ignore malformed snapshots; markdown fallback handles plain_text safely.
  }
  return [...ids];
}

function blockToMarkdown(
  block: ParsedSnapshotBlock,
  footnoteMap: Map<string, number>,
  options?: ManuscriptMarkdownOptions,
): string {
  const flavour = block.flavour;
  const props = block.props || {};

  if (flavour === 'affine:paragraph') {
    const type = String(props.type || 'text');
    const deltas =
      (props.text as { delta?: { insert: string; attributes?: { footnote?: { label: string } } }[] })?.delta || [];
    let text = '';
    let offset = 0;

    for (const d of deltas) {
      let piece = d.insert || '';
      if (d.attributes?.footnote) {
        const key = block.id + ':' + offset;
        const num = footnoteMap.get(key);
        piece += `[^${num || d.attributes.footnote.label || 1}]`;
      }
      text += piece;
      offset += d.insert?.length || 0;
    }

    if (!text.trim()) return '';

    if (type === 'h1') return `## ${text}\n`;
    if (type === 'h2') return `### ${text}\n`;
    if (type === 'h3') return `#### ${text}\n`;
    if (type === 'quote') return `> ${text}\n`;
    return `${text}\n`;
  }

  if (flavour === 'affine:list') {
    const type = String(props.type || 'bulleted');
    const text = (props.text as { delta?: { insert: string }[] })?.delta?.map(d => d.insert).join('') || '';
    return type === 'numbered' ? `1. ${text}` : `- ${text}`;
  }

  if (flavour === 'baglib:ayah') {
    const text = String(props.text || '');
    const label = String(props.label || 'القرآن الكريم');
    const url = String(props.url || '');
    return `> ﴿ ${text} ﴾\n> [${label}](${url})\n`;
  }

  if (flavour === 'baglib:hadith') {
    const text = String(props.text || '');
    const label = String(props.label || 'الحديث الشريف');
    const url = String(props.url || '');
    const grade = props.grade ? ` · ${props.grade}` : '';
    return `> ${text}\n> [${label}](${url})${grade}\n`;
  }

  if (flavour === 'baglib:verse') {
    const verses = (props.verses as { sadr: string; ajuz: string }[]) || [];
    const label = String(props.label || '');
    const url = String(props.url || '');
    const lines = verses.map(v => `${v.sadr}  ***  ${v.ajuz}`);
    return `${lines.join('\n')}\n[${label}](${url})\n`;
  }

  if (flavour === 'baglib:book-quote') {
    const text = String(props.text || '');
    const label = String(props.label || '');
    const url = String(props.url || '');
    return `> ${text}\n> [${label}](${url})\n`;
  }

  if (flavour === 'affine:image') {
    const caption = props.caption ? String(props.caption) : 'Image';
    const sourceId = String(props.sourceId || props.blobId || 'image');
    const resolved = options?.resolveImageUrl?.(sourceId);
    const url = resolved ?? `app://-/research-blob/${sourceId}`;
    return `![${caption}](${url})\n`;
  }

  return '';
}

/**
 * Renders one or more documents of a manuscript into Markdown, reusing the exact
 * BlockSuite block & citation apparatus rules from `ManuscriptExportService`.
 */
export function renderManuscriptDocumentsMarkdown(
  _manuscript: Manuscript,
  docs: readonly ManuscriptDocument[],
  options?: ManuscriptMarkdownOptions,
): string {
  const out: string[] = [];

  docs.forEach((doc, docIndex) => {
    if (docIndex > 0) out.push('\n---\n');

    let blocks: ParsedSnapshotBlock[] = [];
    let title = '';
    let apparatus: ReturnType<typeof deriveApparatus> | null = null;
    try {
      const extracted = extractManuscriptNoteBlocks(doc.snapshot);
      blocks = extracted.blocks;
      title = extracted.title;
      apparatus = extracted.apparatus;
    } catch {
      // Malformed snapshot: fall back to doc.title and doc.plain_text below.
    }

    const docTitle = doc.title || title || `Chapter ${docIndex + 1}`;
    out.push(`# ${docTitle}\n`);

    const footnotes: string[] = [];
    const footnoteMap = new Map<string, number>();

    if (apparatus) {
      apparatus.citations.forEach(c => {
        if (c.number !== null) {
          footnoteMap.set(c.key, c.number);
          footnotes.push(`[^${c.number}]: ${readableCitation(c.note)}`);
        }
      });
    }

    let renderedBodyCount = 0;
    const renderBlock = (block: ParsedSnapshotBlock) => {
      const md = blockToMarkdown(block, footnoteMap, options);
      if (md) {
        out.push(md);
        renderedBodyCount += 1;
      }
      if (Array.isArray(block.children) && block.children.length > 0) {
        for (const child of block.children) renderBlock(child);
      }
    };

    for (const block of blocks) {
      renderBlock(block);
    }

    if (options?.fallbackPlainText && renderedBodyCount === 0 && doc.plain_text?.trim()) {
      out.push(`${doc.plain_text.trim()}\n`);
    }

    if (footnotes.length > 0) {
      out.push('\n### الهوامش والمراجع (Footnotes)\n');
      out.push(footnotes.join('\n\n'));
    }
  });

  return out.join('\n');
}
