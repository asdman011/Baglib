import type { MadePage, PageChange } from '../../../../shared/document-scan';
import type { MakeAnswer, MakeRequest } from './page-maker.worker';

/** Two pages at a time, so that the computer stays quick while a long document comes in. */
const HANDS = 2;
interface Hand { worker: Worker; busy: boolean }
let hands: Hand[] = [], jobs = 0, rest: ReturnType<typeof setTimeout> | undefined;
const waiting: { request: MakeRequest; done: (made: MadePage) => void; fail: (error: Error) => void }[] = [];

function next(): void {
  clearTimeout(rest);
  if (!waiting.length) { if (hands.length && hands.every(hand => !hand.busy)) rest = setTimeout(() => { for (const hand of hands) hand.worker.terminate(); hands = []; }, 30_000); return; }
  let hand = hands.find(item => !item.busy);
  if (!hand && hands.length < HANDS) { hand = { worker: new Worker(new URL('./page-maker.worker.ts', import.meta.url), { type: 'module' }), busy: false }; hands.push(hand); }
  if (!hand) return;
  const { request, done, fail } = waiting.shift()!, mine = hand;
  mine.busy = true;
  mine.worker.onmessage = (event: MessageEvent<MakeAnswer>) => { mine.busy = false; if ('made' in event.data) done(event.data.made); else fail(new Error(event.data.fault)); next(); };
  // A worker that broke down is replaced; its page is told as failed.
  mine.worker.onerror = event => { event.preventDefault(); mine.worker.terminate(); hands = hands.filter(item => item !== mine); fail(new Error(event.message || 'worker')); next(); };
  mine.worker.postMessage(request, [request.photo]);
  next();
}

export const makePage = (photo: ArrayBuffer, change: PageChange, cover = false): Promise<MadePage> => new Promise((done, fail) => { waiting.push({ request: { job: ++jobs, photo, change, cover }, done, fail }); next(); });
/** The cover of a book, cut out of its photo and seen from straight above, in its own colours (KEY-854). */
export const cutCover = async (photo: ArrayBuffer, crop?: { quad: number[] | null; turn: number }): Promise<ArrayBuffer> => (await makePage(photo, { trim: crop?.quad ? 'hand' : 'auto', quad: crop?.quad ?? null, tilt: 0, turn: crop?.turn ?? 0 }, true)).page;
