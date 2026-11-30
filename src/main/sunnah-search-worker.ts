import { parentPort, workerData } from 'node:worker_threads';
import { SunnahResearchCorpus } from './services/sunnah/research-corpus';
import type { PhraseQuery } from '../shared/phrase-search';
import type { SunnahResearchQuery } from '../shared/types/sunnah';
const corpus = new SunnahResearchCorpus(workerData.filename);
parentPort!.on('message', ({ id, query, phrase }: { id: number; query?: SunnahResearchQuery; phrase?: PhraseQuery }) => {
  try { parentPort!.postMessage({ id, ok: true, data: phrase ? corpus.phrase(phrase) : corpus.search(query!) }); }
  catch { parentPort!.postMessage({ id, ok: false }); }
});
