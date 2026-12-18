import Database from 'better-sqlite3';
import { parentPort, workerData } from 'node:worker_threads';
import { readChapterSummaries, SunnahResearchCorpus } from './services/sunnah/research-corpus';
import type { RenderingQuery } from '../shared/renderings';
import type { PhraseQuery } from '../shared/phrase-search';
import type { SunnahCollectionId, SunnahResearchQuery } from '../shared/types/sunnah';
if (workerData.summariesOnly) {
  // KEY-602: only the chapter counts, for the main process to open its corpus without the slow count.
  let db: Database.Database | undefined;
  try {
    db = new Database(workerData.filename, { readonly: true, fileMustExist: true });
    parentPort!.postMessage({ ok: true, data: readChapterSummaries(db) });
  } catch {
    parentPort!.postMessage({ ok: false });
  } finally {
    db?.close();
  }
} else {
  // KEY-740: the chapter counts come from the main process (kept in the profile or shipped), not counted again here.
  const corpus = new SunnahResearchCorpus(workerData.filename, Array.isArray(workerData.summaries) && workerData.summaries.length ? workerData.summaries : undefined);
  parentPort!.on('message', ({ id, query, phrase, pairs, narrators, people, chapter, connect }: { id: number; query?: SunnahResearchQuery; phrase?: PhraseQuery; pairs?: RenderingQuery; narrators?: string; people?: { text: string; limit: number }; chapter?: [SunnahCollectionId, number]; connect?: [string, string] }) => {
    // KEY-595: `people` is the plain name search used by the people search (its name index stays warm here).
    try { parentPort!.postMessage({ id, ok: true, data: connect ? corpus.narratorConnection(...connect) : chapter ? corpus.chapter(...chapter) : people ? corpus.searchNarrators(people.text, people.limit) : narrators !== undefined ? corpus.searchNarrators(narrators, 20, true) : pairs ? corpus.pairs(pairs) : phrase ? corpus.phrase(phrase) : corpus.search(query!) }); }
    catch { parentPort!.postMessage({ id, ok: false }); }
  });
}
