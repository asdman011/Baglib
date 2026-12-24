'use client';

import { useEffect, useRef, useState } from 'react';
import type { QuranReaderSource } from '../../../shared/types/quran';
import { GHARIB_BOOKS, gharibMeanings, type WordMeaning } from '../../../shared/quran-gharib';
import { commentaryOf, nodesText } from './quran-books';

/** The Arabic book of uncommon words that is installed, if there is one. */
export const gharibSource = (sources: readonly QuranReaderSource[], profile: string | undefined) => GHARIB_BOOKS.map(id => sources.find(source => source.kind === 'tafsir' && source.resourceId === id && source.profile === profile)).find(source => !!source);
/** The English meanings of words that are installed. */
export const wordTranslation = (sources: readonly QuranReaderSource[], profile: string | undefined, chosen: string) => sources.find(source => source.kind === 'word-translation' && source.profile === profile && source.id === chosen) ?? sources.find(source => source.kind === 'word-translation' && source.profile === profile);

type Ayah = Map<number, WordMeaning>;
/**
 * What the word under the pointer means, in the language chosen. A word the Arabic book does not explain has no meaning shown:
 * the book explains only the uncommon ones.
 */
export function useWordMeaning({ choice, script, sources, profile, meanings, word }: { choice: 'off' | 'en' | 'ar'; script: string; sources: readonly QuranReaderSource[]; profile: string | undefined; meanings: string; word: { surah: number; ayah: number; word?: number } | null }): WordMeaning | undefined {
  const source = choice === 'ar' ? gharibSource(sources, profile)?.id : choice === 'en' ? wordTranslation(sources, profile, meanings)?.id : undefined;
  const [known, setKnown] = useState<ReadonlyMap<string, Ayah>>(() => new Map());
  const asked = useRef(new Set<string>());
  const key = source && word ? `${choice}|${script}|${source}|${word.surah}:${word.ayah}` : '';
  useEffect(() => {
    if (!key || !word || asked.current.has(key)) return;
    asked.current.add(key);
    let alive = true;
    const { surah, ayah } = word;
    const load = async (): Promise<Ayah> => {
      const passage = await window.electronAPI.quran.read({ script, surah, from: ayah, ...(choice === 'en' ? { meanings: source } : {}) });
      const words = passage.ok ? passage.data.ayahs.find(item => item.number === ayah)?.words.filter(item => !item.marker) ?? [] : [];
      if (choice === 'en') return new Map(words.flatMap(item => item.meaning ? [[item.position, { meaning: item.meaning }] as const] : []));
      const book = await commentaryOf({ script, pack: source!, surah, ayah });
      // Some passages are written for several ayahs together; only the words of this one are found in it.
      return book ? gharibMeanings(nodesText(book.nodes), words) : new Map();
    };
    void load().then(found => { if (alive) setKnown(before => new Map([...before].slice(-300)).set(key, found)); else asked.current.delete(key); }).catch(() => asked.current.delete(key));
    return () => { alive = false; };
    // The ayah and the choice are in the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return word?.word ? known.get(key)?.get(word.word) : undefined;
}
