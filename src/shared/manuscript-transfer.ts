import { emptySourceProps, type ResearchSourceKind, type ResearchSourceProps } from './research-editor-sources';
import { bookCfiTarget, bookStudyTarget } from './study-notes';

export const SEND_TO_MANUSCRIPT_EVENT = 'baglib:send-to-manuscript';

export interface SendToManuscriptPayload {
  kind: ResearchSourceKind | 'note-embed';
  props: ResearchSourceProps | (import('./manuscript-notes').NoteEmbedProps & { label?: string });
}

export function requestSendToManuscript(payload: SendToManuscriptPayload): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SEND_TO_MANUSCRIPT_EVENT, { detail: payload }));
  }
}

/** KEY-836: a passage as a note's own text: its words as a quotation, and under them the link to where they are. */
export function payloadNoteText({ kind, props }: SendToManuscriptPayload): string {
  const label = (text: string) => text.replace(/[[\]|\r\n]/gu, ' ').replace(/\s+/gu, ' ').trim();
  if (kind === 'note-embed') { const note = props as import('./manuscript-notes').NoteEmbedProps; return `![[${note.url}|${label(note.title || note.noteId)}]]`; }
  const source = props as ResearchSourceProps;
  const lines = kind === 'verse' && source.verses.length ? source.verses.map(verse => [verse.sadr, verse.ajuz].filter(Boolean).join(' … ')) : source.text.trim().split('\n');
  const words = kind === 'ayah' && !source.text.includes('﴿') ? lines.map(line => `﴿${line.trim()}﴾`) : lines;
  return `${words.map(line => `> ${line}`.trimEnd()).join('\n>\n')}\n>\n> — [[${source.url}|${label(source.label || source.url)}]]${source.grade ? ` · ${label(source.grade)}` : ''}`;
}

export function createBookQuotePayload(options: {
  book: { id: string; title: string; editionId?: string; sourceId?: string };
  text: string;
  page?: number;
  cfi?: string;
  chapter?: string;
}): SendToManuscriptPayload {
  const { book, text, page, cfi, chapter } = options;
  const url = cfi ? bookCfiTarget(book, cfi) : bookStudyTarget(book, page);
  const pageLabel = page ? `ص ${page}` : chapter || '1';
  const label = `${book.title} · ${pageLabel}`;
  return {
    kind: 'book-quote',
    props: {
      ...emptySourceProps(),
      url,
      label,
      text: text.trim(),
      workId: book.id,
      editionId: book.editionId || '',
      sourceId: book.sourceId || '',
      page: page || 1,
    },
  };
}

export function createQuranAyahPayload(options: {
  profile: 'hafs' | 'warsh';
  surah: number;
  ayah: number;
  surahName?: string;
  text: string;
}): SendToManuscriptPayload {
  const { profile, surah, ayah, surahName, text } = options;
  const url = `quran:${profile}:${surah}:${ayah}`;
  const label = surahName ? `${surahName} ${surah}:${ayah}` : `${surah}:${ayah}`;
  return {
    kind: 'ayah',
    props: {
      ...emptySourceProps(),
      url,
      label,
      text: text.trim(),
    },
  };
}

export function createHadithPayload(options: {
  collection: string;
  collectionLabel: string;
  chapterNumber: number;
  hadithId: string;
  hadithNumber: string;
  text: string;
  grade?: string;
}): SendToManuscriptPayload {
  const { collection, collectionLabel, chapterNumber, hadithId, hadithNumber, text, grade } = options;
  const url = `sunnah:${collection}:${chapterNumber}:${hadithId}`;
  const label = `${collectionLabel} · ${hadithNumber}`;
  return {
    kind: 'hadith',
    props: {
      ...emptySourceProps(),
      url,
      label,
      text: text.trim(),
      collection: collectionLabel,
      number: hadithNumber,
      grade: grade || '',
    },
  };
}

export function createPoetryVersePayload(options: {
  poemId: number;
  from: number;
  to: number;
  poetName?: string;
  poemTitle?: string;
  verses: { sadr: string; ajuz: string }[];
}): SendToManuscriptPayload {
  const { poemId, from, to, poetName = '', poemTitle = '', verses } = options;
  const url = `poetry:ashaar:${poemId}:${from}:${to}`;
  const label = [poetName, poemTitle].filter(Boolean).join(' — ') || `شعر ${poemId}`;
  return {
    kind: 'verse',
    props: {
      ...emptySourceProps(),
      url,
      label,
      verses,
      poet: poetName,
      poem: poemTitle,
      text: verses.map(v => [v.sadr, v.ajuz].filter(Boolean).join(' ... ')).join('\n'),
    },
  };
}

/** KEY-370: drag-and-drop of a reader passage into a note carries the same payload. */
export const SOURCE_DRAG_TYPE = 'application/x-baglib-source';
export function writeSourceDrag(dataTransfer: Pick<DataTransfer, 'setData'> | null, payload: SendToManuscriptPayload): void {
  if (!dataTransfer) return;
  dataTransfer.setData(SOURCE_DRAG_TYPE, JSON.stringify(payload));
  dataTransfer.setData('text/plain', ['text' in payload.props ? payload.props.text : payload.props.title, payload.props.label].filter(Boolean).join('\n'));
}
export function readSourceDrag(dataTransfer: Pick<DataTransfer, 'getData'> | null): SendToManuscriptPayload | null {
  try {
    const raw = dataTransfer?.getData(SOURCE_DRAG_TYPE);
    if (!raw) return null;
    const value = JSON.parse(raw) as SendToManuscriptPayload;
    const kinds = ['ayah', 'hadith', 'verse', 'book-quote', 'note-embed'];
    return value && kinds.includes(value.kind) && value.props && typeof value.props.url === 'string' ? value : null;
  } catch { return null; }
}
