import { startPageFilter, type Transport } from './page-filter-core';

/**
 * The page filter as BagLib puts it into embedded frames (KEY-638): YouTube inside the Feed reader, or videos and
 * pictures inside frames of web pages. Preloads do not run there, so BagLib collects this frame's questions and gives
 * the answers back itself (see frame-filter.ts); the page only ever gets verdicts and boxes back.
 */
declare const BAGLIB_MODESTY: { key: string; status: { active: boolean; facesOnly: boolean; blurPx: number } };
type Answer = Awaited<ReturnType<Transport['check']>>;
type Question = { id: number; request: { url?: string; bytes?: string; video?: boolean } };

const questions: Question[] = [];
const waiting = new Map<number, (answer: Answer) => void>();
let next = 1;
const failed = (): Answer => ({ verdict: 'error', width: 0, height: 0, boxes: [] });
const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

if (!(BAGLIB_MODESTY.key in window)) {
  Object.defineProperty(window, BAGLIB_MODESTY.key, {
    enumerable: false,
    value: Object.freeze({
      take: () => questions.splice(0),
      give: (answers: [number, Answer][]) => { for (const [id, answer] of answers) { waiting.get(id)?.(answer); waiting.delete(id); } },
    }),
  });
  void startPageFilter({
    preBlur: false,
    status: async () => BAGLIB_MODESTY.status,
    check: request => new Promise<Answer>(resolve => {
      const id = next++;
      waiting.set(id, resolve);
      questions.push({ id, request: { url: request.url, video: request.video, bytes: request.bytes ? toBase64(request.bytes) : undefined } });
      setTimeout(() => { if (waiting.delete(id)) resolve(failed()); }, 30_000);
    }),
  });
}
