import { studyLinks, type StudyNote } from '../../../shared/study-notes';
import type { PoetrySavedItem } from '../../../shared/types/poetry';

export interface ParsedPoetryRef {
  poemId: number;
  from: number;
  to: number;
}

export interface DisplayedPoetryNote {
  id: string;
  source: 'saved' | 'study';
  poemId: number | null;
  reference: string;
  from: number;
  to: number;
  kind: 'note' | 'quote' | 'bookmark';
  poemLabel: string;
  verseLines: string[];
  userWords: string;
  createdAt: string;
}

const LINK_LINE_RE = /^\[\[[^\]]+\]\]$/u;
const INLINE_LINK_RE = /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/gu;

export function parsePoetryRef(target: string): ParsedPoetryRef | null {
  const match = /^poetry:ashaar:(\d+):(\d+):(\d+)/u.exec(target.trim());
  if (!match) return null;
  return { poemId: Number(match[1]), from: Number(match[2]), to: Number(match[3]) };
}

/** Removes internal `[[target|label]]` link syntax so computer links never appear in the UI. */
export function stripStudyLinkMarkup(text: string): string {
  return text
    .replace(INLINE_LINK_RE, (_all, _target: string, label?: string) => (label ? label.trim() : ''))
    .replace(/\[\[poetry:[^\s\]]*/gu, '')
    .trim();
}

export function splitVerseLines(raw: string): string[] {
  return raw
    .split(/\n/u)
    .flatMap(line => line.split(/\s*\*\*\*\s*/u))
    .map(line => line.trim())
    .filter(Boolean);
}

/** Formats a verse number or range (1-based) from 0-based source indices. */
export function verseRangeNumbers(from: number, to: number, paired: boolean): { start: number; end: number } {
  const start = (paired ? Math.floor(from / 2) : from) + 1;
  const end = (paired ? Math.floor(to / 2) : to) + 1;
  return { start, end: Math.max(start, end) };
}

export function displaySavedPoetryItem(item: PoetrySavedItem): DisplayedPoetryNote {
  const parsed = parsePoetryRef(item.reference);
  const rawNote = (item.note ?? '').replace(/\r\n/gu, '\n');
  let verseLines: string[] = [];
  let userWords = '';

  if (item.type === 'quote') {
    if (item.text) verseLines = splitVerseLines(stripStudyLinkMarkup(item.text));
    const blankIdx = rawNote.indexOf('\n\n');
    if (blankIdx !== -1) {
      userWords = stripStudyLinkMarkup(rawNote.slice(blankIdx + 2));
    }
  } else if (item.type === 'note') {
    const blocks = rawNote.split(/\n\n+/u);
    const headerLines = (blocks[0] ?? '')
      .split('\n')
      .map(line => line.trim())
      .filter(line => line && !LINK_LINE_RE.test(line));
    // Format from PoetryKnowledgeService.save: [linkLine, verseText..., citationLine]
    if (headerLines.length >= 2) {
      // Last line of first block is the citation (`poet — title — meter`), preceding lines are the verse text.
      const verseChunk = headerLines.slice(0, -1).join('\n');
      verseLines = splitVerseLines(stripStudyLinkMarkup(verseChunk));
    } else if (headerLines.length === 1) {
      verseLines = splitVerseLines(stripStudyLinkMarkup(headerLines[0]));
    }
    if (blocks.length > 1) {
      userWords = stripStudyLinkMarkup(blocks.slice(1).join('\n\n'));
    }
  }

  return {
    id: item.id,
    source: 'saved',
    poemId: parsed?.poemId ?? null,
    reference: item.reference,
    from: parsed?.from ?? 0,
    to: parsed?.to ?? 0,
    kind: item.type,
    poemLabel: stripStudyLinkMarkup(item.label),
    verseLines,
    userWords,
    createdAt: item.createdAt,
  };
}

export function displayStudyPoetryNote(note: StudyNote, preferredPoemId?: number): DisplayedPoetryNote | null {
  const links = studyLinks(note.content).filter(link => link.target.startsWith('poetry:ashaar:'));
  if (!links.length) return null;
  const chosen = (preferredPoemId !== undefined
    ? links.find(link => parsePoetryRef(link.target)?.poemId === preferredPoemId)
    : undefined) ?? links[0];
  const parsed = parsePoetryRef(chosen.target);

  const lines = note.content.replace(/\r\n/gu, '\n').split('\n');
  const quotedLines: string[] = [];
  const bodyLines: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (LINK_LINE_RE.test(trimmed)) continue;
    if (trimmed.startsWith('>')) {
      const cleaned = stripStudyLinkMarkup(trimmed.replace(/^>+\s*/u, ''));
      if (cleaned) quotedLines.push(...splitVerseLines(cleaned));
      continue;
    }
    const cleaned = stripStudyLinkMarkup(trimmed);
    if (cleaned) bodyLines.push(cleaned);
  }

  const userWords = bodyLines.join('\n') || stripStudyLinkMarkup(note.title);
  return {
    id: note.id,
    source: 'study',
    poemId: parsed?.poemId ?? null,
    reference: chosen.target,
    from: parsed?.from ?? 0,
    to: parsed?.to ?? 0,
    kind: 'note',
    poemLabel: stripStudyLinkMarkup(chosen.label || note.title),
    verseLines: quotedLines,
    userWords,
    createdAt: note.updatedAt || note.createdAt,
  };
}
