import type { QuranCommentary, QuranReaderSource, QuranRichNode } from '../../../shared/types/quran';
import { isGharibBook } from '../../../shared/quran-gharib';

/** What can stand under an ayah, or be read by itself: a translation, a tafsir (books of gharib are among them), or the word meanings. */
export type QuranBookKind = 'translation' | 'tafsir' | 'meanings';
export interface QuranBook { key: string; kind: QuranBookKind; source: QuranReaderSource }
const KINDS: readonly [QuranBookKind, QuranReaderSource['kind']][] = [['tafsir', 'tafsir'], ['translation', 'translation'], ['meanings', 'word-translation']];

export function quranBooks(sources: readonly QuranReaderSource[], profile: string | undefined): QuranBook[] {
  return KINDS.flatMap(([kind, source]) => sources.filter(item => item.kind === source && item.profile === profile).map(item => ({ key: `${kind}:${item.id}`, kind, source: item })));
}
/** The book chosen before, or a tafsir for an Arabic reader and a translation for the others. */
export function chosenBook(books: readonly QuranBook[], saved: string, lang: 'ar' | 'en'): QuranBook | undefined {
  // A book of gharib explains only some words, so it is never what a new reader is given for a tafsir.
  return books.find(book => book.key === saved) ?? books.find(book => book.kind === (lang === 'ar' ? 'tafsir' : 'translation') && !isGharibBook(book.source.resourceId)) ?? books[0];
}
/** The words of a book, a line for each of its paragraphs. */
export const nodesText = (nodes: readonly QuranRichNode[]): string => nodes.map(node => node.tag === 'text' ? node.text ?? '' : node.tag === 'br' ? '\n' : (inner => ['p', 'div', 'h2', 'h3'].includes(node.tag) ? `\n${inner}\n` : inner)(nodesText(node.children ?? []))).join('');

const kept = new Map<string, Promise<QuranCommentary | null>>();
const waiting: (() => void)[] = [];
let running = 0;
/** A tafsir's words on an ayah. A few at a time, since a long surah asks for hundreds. */
export function commentaryOf(query: { script: string; pack: string; surah: number; ayah: number }): Promise<QuranCommentary | null> {
  const key = JSON.stringify([query.script, query.pack, query.surah, query.ayah]);
  const known = kept.get(key);
  if (known) return known;
  const asked = new Promise<QuranCommentary | null>(resolve => {
    const run = () => {
      running++;
      void window.electronAPI.quran.commentary(query).then(result => resolve(result.ok ? result.data : null), () => { kept.delete(key); resolve(null); })
        .finally(() => { running--; waiting.shift()?.(); });
    };
    if (running < 4) run(); else waiting.push(run);
  });
  kept.set(key, asked);
  if (kept.size > 400) kept.delete(kept.keys().next().value!);
  return asked;
}
