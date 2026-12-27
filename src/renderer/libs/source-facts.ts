import { useEffect, useMemo, useReducer } from 'react';
import { citation, commentSource, isSourceTarget, labelWithoutWords, noteSource, pageCitation, quotedPassage, type NoteSource, type SourceFacts } from '../../shared/note-source';
import { passageTarget, wholePassage, type MarkedPassage } from '../../shared/passage-words';
import { parseBookTarget, studyLinks } from '../../shared/study-notes';
import type { SunnahCollectionId } from '../../shared/types/sunnah';
import type { TranslationKey } from '../translations';
import { corpusFacts } from '../utils/corpus-lookup';
import { collectionKeys } from '../utils/sunnah-collections';

/**
 * KEY-819: what BagLib knows of the sources that notes stand under: the ayah's words, the hadith's number, the poet. They
 * do not change while BagLib runs, so each is read once. A source that cannot be read (its pack is not installed) is
 * asked for again the next time it is shown.
 */
type Facts = SourceFacts & { collectionId?: SunnahCollectionId };
const known = new Map<string, Facts>();
const asked = new Map<string, Promise<void>>();
const readable = (target: string) => isSourceTarget(target) && !target.startsWith('book:') && !target.startsWith('media:');

function ask(target: string): Promise<void> {
  if (known.has(target) || !readable(target)) return Promise.resolve();
  let job = asked.get(target);
  if (!job) {
    job = corpusFacts(target).then(facts => { if (facts) known.set(target, facts); }, () => {}).finally(() => { asked.delete(target); });
    asked.set(target, job);
  }
  return job;
}
/** Reads what a note's links are about before the note is shown; it is shown all the same when that takes too long. */
export async function readyFacts(content: string, wait = 1200): Promise<void> {
  const jobs = [...new Set(studyLinks(content).map(link => link.target))].filter(target => readable(target) && !known.has(target)).slice(0, 60).map(ask);
  if (jobs.length) await Promise.race([Promise.all(jobs), new Promise(resolve => setTimeout(resolve, wait))]);
}

export interface CiteWith { lang: 'ar' | 'en'; t: (key: TranslationKey) => string; books: readonly { id: string; title: string; author?: string }[] }
export function factsOf(target: string, by: CiteWith): SourceFacts {
  const book = parseBookTarget(target);
  if (book) { const found = by.books.find(item => item.id === book.id); return found ? { title: found.title, author: found.author || undefined } : {}; }
  const facts = known.get(target) ?? {};
  const name = facts.collectionId && collectionKeys[facts.collectionId];
  return name ? { ...facts, collection: by.t(name) } : facts;
}
export const cite = (target: string, label: string, by: CiteWith): string => citation(target, label, by.lang, factsOf(target, by));
/** A name in a line of the other direction keeps its own: a Latin author and title stand in their order in Arabic. */
const apart = (name: string) => `\u2068${name}\u2069`;
/** Where the passage over a note is from, as it is drawn there: its words are marked in the passage and are not named again. */
export function citeSource(source: Pick<NoteSource, 'target' | 'label' | 'pageOnly'>, passage: MarkedPassage, by: CiteWith): string {
  const facts = factsOf(source.target, by);
  if (source.pageOnly) return pageCitation(source.target, by.lang, facts, apart);
  if (!passage.marked) return citation(source.target, source.label, by.lang, facts, apart);
  const whole = passageTarget(source.target);
  return citation(whole, source.label === source.target ? whole : labelWithoutWords(source.target, source.label), by.lang, facts, apart);
}

/** The words of a source, once they are read. */
export const passageOf = (target: string): string => known.get(target)?.passage ?? '';

/** Draws again once the sources of these notes are read. */
export function useSourceFacts(targets: readonly (string | null | undefined)[]): number {
  const [version, again] = useReducer((value: number) => value + 1, 0);
  const wanted = targets.filter((target): target is string => !!target).join('\n');
  useEffect(() => {
    const jobs = wanted.split('\n').filter(target => target && readable(target) && !known.has(target)).map(ask);
    if (!jobs.length) return;
    let alive = true;
    void Promise.all(jobs).then(() => { if (alive) again(); });
    return () => { alive = false; };
  }, [wanted]);
  return version;
}

/** The source a note stands under, with its words as BagLib has them. */
export const sourceOf = (content: string): NoteSource | null => {
  const link = noteSource(content);
  return link && noteSource(content, known.get(link.target)?.passage);
};
const NOTHING: MarkedPassage = { before: '', marked: '', after: '' };
/** `shown`: what the note is about, also when that is not in its text (a comment on an ayah); `marked`: its words in the passage they stand in. */
export function useNoteSource(content: string, about: { sourceRef?: string; workId?: string } = {}): { source: NoteSource | null; shown: NoteSource | null; passage: string; marked: MarkedPassage } {
  const { sourceRef, workId } = about;
  const target = useMemo(() => (noteSource(content) ?? commentSource({ content, sourceRef, workId }))?.target ?? null, [content, sourceRef, workId]);
  const version = useSourceFacts([target]);
  return useMemo(() => {
    const source = sourceOf(content), shown = source ?? commentSource({ content, sourceRef, workId });
    const marked = shown ? quotedPassage(shown, known.get(shown.target)) : NOTHING;
    return { source, shown, passage: wholePassage(marked), marked };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, sourceRef, workId, version]);
}
