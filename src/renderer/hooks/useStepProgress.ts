'use client';
// KEY-857: how far one is in the pathway step that the open material belongs to. It moves by itself while reading, listening or reviewing.

import { useCallback, useEffect, useRef, useState } from 'react';
import { partFinished, placeInPart, type StepPart, type StepState } from '../../shared/step-parts';
import { MATERIAL_ADDED_EVENT } from '../components/add-material/open';
import { STEP_OPENED_EVENT, STEPS_CHANGED_EVENT, stepOpenedFrom } from '../utils/use-open-part';

/** A page counts once it has been in view this long: leafing through a book is not reading it. */
export const PAGE_DWELL_MS = 2500;
/** A lecture tells how far it is this often. */
const TELL_SECONDS = 10;

export interface StepProgress { state: StepState; part: StepPart; /** The step was finished just now, or is ticked. */ finished: boolean; /** Finished by itself while it was open: its window shows without being asked for. */ news: boolean; seen: () => void; markDone: () => void; undo: () => void }

/** The step this material was opened from, else the first that has it; of its parts the one the place lies in. */
export function pickStep(states: readonly StepState[], openedFrom: string | undefined, place: number | null): StepState | null {
  const step = states.find(row => row.step.id === openedFrom)?.step.id ?? states[0]?.step.id;
  const rows = states.filter(row => row.step.id === step), partOf = (row: StepState) => row.step.parts.find(part => part.id === row.partId);
  return rows.find(row => { const part = partOf(row); return part && part.unit !== 'whole' && place !== null && placeInPart(part, place) !== null; })
    ?? rows.find(row => { const part = partOf(row); return part && !partFinished(part); }) ?? rows[0] ?? null;
}

/** `place`: the page in view, the second being played, or a number that changes with each reviewed card. */
export function useStepProgress({ reference, place, total }: { reference: string | null; place: number | null; total?: number }): StepProgress | null {
  const api = typeof window === 'undefined' ? undefined : window.electronAPI?.pathways;
  const [states, setStates] = useState<StepState[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [news, setNews] = useState(false);
  const placeNow = useRef(place), told = useRef<number | null>(null), hold = useRef(false), previous = useRef<number | null>(null);
  useEffect(() => { placeNow.current = place; });
  const load = useCallback(() => {
    if (!reference || !api?.stepsOf) { setStates([]); return; }
    void api.stepsOf(reference).then(rows => { setStates(rows); setChosen(pickStep(rows, stepOpenedFrom(reference), placeNow.current)?.partId ?? null); }, () => setStates([]));
  }, [api, reference]);
  useEffect(() => {
    setChosen(null); setStates([]); setNews(false); told.current = null; hold.current = false; previous.current = null;
    load();
    window.addEventListener(STEP_OPENED_EVENT, load); window.addEventListener(MATERIAL_ADDED_EVENT, load);
    return () => { window.removeEventListener(STEP_OPENED_EVENT, load); window.removeEventListener(MATERIAL_ADDED_EVENT, load); };
  }, [load]);
  // Two parts of one book in a step: the circle goes with the one that is open.
  const elsewhere = place !== null && states.length > 1 ? pickStep(states, states.find(row => row.partId === chosen)?.step.id, place)?.partId : undefined;
  useEffect(() => { if (elsewhere && elsewhere !== chosen) { told.current = null; setChosen(elsewhere); } }, [elsewhere, chosen]);
  const state = states.find(row => row.partId === chosen) ?? null, part = state?.step.parts.find(row => row.id === state.partId) ?? null;
  const partId = part?.id, unit = part?.unit, start = part?.start ?? null, end = part?.end ?? null, done = Boolean(state?.step.done);

  const tell = useCallback((at: number) => {
    if (!partId || !api) return;
    told.current = at;
    void api.reach(partId, at, total).then(({ state: next, finished }) => {
      if (!next) { load(); return; }
      setStates(rows => rows.map(row => row.step.id === next.step.id ? { ...next, partId: row.partId } : row));
      if (finished) setNews(true);
      window.dispatchEvent(new Event(STEPS_CHANGED_EVENT));
    }, () => {});
  }, [api, partId, total, load]);

  useEffect(() => {
    if (place === null || !partId || !unit || unit === 'whole' || done) return;
    if (unit === 'cards') { if (place > 0 && told.current !== place) tell(place); return; }
    if (unit === 'parts') { if (told.current !== place) tell(place); return; }
    const before = previous.current; previous.current = place;
    // Undo means "not finished yet": it finishes again only after one was back inside the part.
    if (hold.current) { if (end !== null && place < end - (unit === 'seconds' ? 5 : 0)) hold.current = false; else return; }
    const at = placeInPart({ unit, start, end }, place);
    if (unit === 'pages') {
      // Turning from the last page to the one after it: the last page was read, however quickly.
      if (at === null) { if (end !== null && place > end && place <= end + 2 && before !== null && before >= Math.max(start ?? 1, end - 1) && before <= end) tell(end); return; }
      if (told.current !== null && at <= told.current) return;
      const timer = setTimeout(() => tell(at), PAGE_DWELL_MS);
      return () => clearTimeout(timer);
    }
    if (at !== null && (told.current === null || at >= told.current + TELL_SECONDS || end !== null && at >= end - 3 && at > told.current)) tell(at);
  }, [place, partId, unit, start, end, done, tell]);

  const markDone = useCallback(() => {
    if (!state || !api) return;
    const id = state.step.id;
    void api.setDone(id, true).then(() => { setStates(rows => rows.map(row => row.step.id === id ? { ...row, step: { ...row.step, done: true } } : row)); window.dispatchEvent(new Event(STEPS_CHANGED_EVENT)); }, () => {});
  }, [api, state]);
  const undo = useCallback(() => {
    if (!state || !api) return;
    hold.current = true;
    void api.undoDone(state.step.id).then(() => { load(); window.dispatchEvent(new Event(STEPS_CHANGED_EVENT)); }, () => {});
  }, [api, state, load]);

  const seen = useCallback(() => setNews(false), []);
  if (!state || !part) return null;
  // The lecture is ahead of what was told last: the circle moves with it.
  const at = place !== null && (unit === 'pages' || unit === 'seconds') && !hold.current ? placeInPart(part, place) : null;
  const live = unit === 'seconds' && at !== null && at > (part.reached ?? -1) ? { ...part, reached: at } : part;
  return { state, part: live, finished: done, news, seen, markDone, undo };
}
