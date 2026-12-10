import { parentPort, workerData } from 'node:worker_threads';
import { SunnahResearchCorpus } from './services/sunnah/research-corpus';
import type { RenderingQuery } from '../shared/renderings';
import type { PhraseQuery } from '../shared/phrase-search';
import type { SunnahResearchQuery } from '../shared/types/sunnah';
const corpus = new SunnahResearchCorpus(workerData.filename);
parentPort!.on('message', ({ id, query, phrase, pairs, narrators, people, connect }: { id: number; query?: SunnahResearchQuery; phrase?: PhraseQuery; pairs?: RenderingQuery; narrators?: string; people?: { text: string; limit: number }; connect?: [string, string] }) => {
  // KEY-595: `people` is the plain name search used by the people search (its name index stays warm here).
  try { parentPort!.postMessage({ id, ok: true, data: connect ? corpus.narratorConnection(...connect) : people ? corpus.searchNarrators(people.text, people.limit) : narrators !== undefined ? corpus.searchNarrators(narrators, 20, true) : pairs ? corpus.pairs(pairs) : phrase ? corpus.phrase(phrase) : corpus.search(query!) }); }
  catch { parentPort!.postMessage({ id, ok: false }); }
});
