import { useSyncExternalStore } from 'react';
import { HIGHLIGHTS_CHANGED_EVENT, isPassageHighlightColor, parseQuranHighlight, wordInRange, type PassageHighlightColor } from '../../shared/passage-highlights';
import { passageTarget, sameWords, wordsOfTarget } from '../../shared/passage-words';
import { parseQuranTarget } from '../../shared/study-notes';

/**
 * KEY-838: the colours that passages have in the Quran, the Sunnah and the poems, so that words which are highlighted there
 * have the same colour over a note on them. The list is read once for all the notes on the screen, and again when a
 * highlight changes.
 */
interface Mark { location: string; color: PassageHighlightColor; words: string }
let marks: readonly Mark[] = [];
let stop: (() => void) | null = null;
const readers = new Set<() => void>();

async function read() {
  const all = await Promise.resolve(window.electronAPI?.knowledge?.getAll?.() ?? []).catch(() => []);
  if (!Array.isArray(all)) return;
  marks = all.flatMap(item => item.knowledgeType === 'highlight' && !item.workId && typeof item.location === 'string' && isPassageHighlightColor(item.color) ? [{ location: item.location, color: item.color, words: item.quotedText ?? '' }] : []);
  readers.forEach(reader => reader());
}
function subscribe(reader: () => void) {
  readers.add(reader);
  if (!stop) {
    const again = () => void read();
    window.addEventListener(HIGHLIGHTS_CHANGED_EVENT, again);
    stop = () => window.removeEventListener(HIGHLIGHTS_CHANGED_EVENT, again);
    void read();
  }
  return () => { readers.delete(reader); if (!readers.size) { stop?.(); stop = null; } };
}
const NONE: readonly Mark[] = [];
export const usePassageMarks = (): readonly Mark[] => useSyncExternalStore(subscribe, () => marks, () => NONE);

/** The colour these words have where they stand; `said` is the words, by which a hadith's highlights are known. */
export function passageColor(all: readonly Mark[], target: string, said: string): PassageHighlightColor | undefined {
  const quran = parseQuranTarget(target);
  if (quran) {
    const first = { surah: quran.surah, ayah: quran.from, word: quran.word ?? 1 }, last = { surah: quran.surah, ayah: quran.to, word: quran.word ? quran.lastWord ?? quran.word : Number.MAX_SAFE_INTEGER };
    return all.find(mark => { const range = parseQuranHighlight(mark.location); return !!range && range.profile === quran.profile && wordInRange(first, range) && wordInRange(last, range); })?.color;
  }
  const whole = passageTarget(target), here = all.filter(mark => mark.location === target || mark.location === whole);
  if (target.startsWith('sunnah:')) return here.find(mark => said && sameWords(mark.words, said))?.color;
  return (here.find(mark => mark.location === target) ?? (wordsOfTarget(target) ? undefined : here[0]))?.color;
}

const BOOK_COLORS: Record<string, PassageHighlightColor> = { yellow: 'amber', green: 'emerald', red: 'rose', pink: 'rose', blue: 'sky', purple: 'violet' };
/** A colour of a comment in a book, by the names the readers use. */
export const markColor = (color?: string): PassageHighlightColor | undefined => color ? isPassageHighlightColor(color) ? color : BOOK_COLORS[color] : undefined;
