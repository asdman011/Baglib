'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Joyride, type Step } from 'react-joyride';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { useTabView, useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import { firstBookLang, firstBookPlace } from '../../../shared/first-book';
import { FIRST_BOOK_CHAPTERS, resolveOnboardingArrowDelta, type TourId } from '../../../shared/onboarding';
import { findMark, readerPage, visibleBox, type Box } from './tour-dom';
import { CHAPTER_NAMES, chapterNumber, firstStepOf, nextToShow, pageOfStep, TOUR_NAMES, TOURS, viewOfTour, type TourMove, type TourStep } from './tour-model';

const LOST_AFTER = 1600, SKIP_AFTER = 4000, WRITTEN_AFTER = 1100, LOOK_EVERY = 100;
/** How long a step waits for something that comes from the internet or is being unpacked, and how soon it says so. */
const WAIT_AT_MOST = 240_000, SAY_WAITING_AFTER = 700;
/** A press needs a moment to do its work before the next step looks for what it opened. */
const AFTER_PRESS = 350;

/** The framed line of a page of the first book, as it is drawn now. */
function lineBox(workId: string | undefined, page: number): { line: Box; page: Box; element: HTMLElement } | null {
  const lang = firstBookLang(workId), place = lang && firstBookPlace(lang, page);
  const sheet = place && findMark(`.pdf-page-container[data-page-number="${page}"]`);
  if (!place || !sheet) return null;
  const { box } = sheet;
  return { element: sheet.element, page: box, line: { left: box.left + box.width * place.x, top: box.top + box.height * place.y, width: box.width * place.w, height: box.height * place.h } };
}
const around = (boxes: Box[]): Box => {
  const left = Math.min(...boxes.map(box => box.left)), top = Math.min(...boxes.map(box => box.top));
  return { left, top, width: Math.max(...boxes.map(box => box.left + box.width)) - left, height: Math.max(...boxes.map(box => box.top + box.height)) - top };
};
/** `ring` is what is framed; `stand` is what the card stands beside: the page, or the window the button is in. */
interface Place { ring: Box; stand: Box }
function locate(step: TourStep, workId: string | undefined): Place | null {
  const { marks = [], all, page } = step.target;
  const beside = step.beside && findMark(step.beside)?.box;
  if (all) {
    const boxes = marks.flatMap(mark => [...document.querySelectorAll(mark)].map(visibleBox).filter((box): box is Box => Boolean(box)));
    return boxes.length ? { ring: around(boxes), stand: beside || around(boxes) } : null;
  }
  for (const mark of marks) {
    const found = findMark(mark);
    if (found) return { ring: found.box, stand: beside || found.box };
  }
  if (!page) return null;
  const found = lineBox(workId, page);
  if (!found || found.line.top + found.line.height < 40 || found.line.top > window.innerHeight - 20) return null;
  return { ring: found.line, stand: { ...found.line, left: Math.max(0, found.page.left), width: Math.min(window.innerWidth, found.page.width) } };
}
type Side = 'left' | 'right' | 'top' | 'bottom';
/** The side of a box where the whole card fits, starting with the one the step asks for; none when it fits nowhere. */
function chooseSide(at: TourStep['at'], stand: Box, rtl: boolean): Side | undefined {
  const wide = 350, tall = 236;
  const room: Record<Side, boolean> = { left: stand.left > wide, right: window.innerWidth - stand.left - stand.width > wide, top: stand.top > tall, bottom: window.innerHeight - stand.top - stand.height > tall };
  const sides: Side[] = rtl ? ['left', 'right'] : ['right', 'left'];
  const order: Side[] = at === 'side' ? [...sides, 'bottom', 'top'] : at === 'above' ? ['top', 'bottom', ...sides] : ['bottom', 'top', ...sides];
  return order.find(side => room[side]);
}
/**
 * A drag that stops a letter short still takes the whole framed line, so the mark and the card are whole. Only for a drag
 * that began and ended at the line.
 */
function takeWholeLine(workId: string | undefined, page: number): void {
  const found = lineBox(workId, page), selection = window.getSelection();
  if (!found || !selection || selection.isCollapsed) return;
  const words = [...found.element.querySelectorAll('.textLayer span')].filter(span => {
    const box = span.getBoundingClientRect(), middle = box.top + box.height / 2;
    return !span.children.length && Boolean(span.textContent?.trim()) && middle > found.line.top && middle < found.line.top + found.line.height;
  });
  if (!words.length || !words.some(word => selection.containsNode(word, true))) return;
  const range = document.createRange();
  range.setStart(words[0].firstChild!, 0);
  range.setEnd(words[words.length - 1].firstChild!, words[words.length - 1].textContent!.length);
  selection.removeAllRanges();
  selection.addRange(range);
}
/** The note box writes in an editor rather than in a field. */
const editorOf = (mark: string) => findMark(mark)?.element.querySelector<HTMLElement>('.cm-content') ?? null;
const written = (mark: string) => { const editor = editorOf(mark); return (editor ? editor.querySelector('.cm-placeholder') ? '' : editor.textContent : (findMark(mark)?.element as HTMLTextAreaElement | undefined)?.value)?.trim() ?? ''; };
/** Writes into a field the way typing does, so the app takes it as the person's own words. */
function writeInto(mark: string, text: string): void {
  const editor = editorOf(mark);
  if (editor) { editor.focus({ preventScroll: true }); document.execCommand('insertText', false, text); return; }
  const field = findMark(mark)?.element as HTMLTextAreaElement | HTMLInputElement | undefined;
  if (!field) return;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.focus({ preventScroll: true });
}
const same = (a: Box | null, b: Box | null) => a === b || Boolean(a && b && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

interface CardProps {
  tour: TourId; step: TourStep; index: number; lost: boolean; waiting: boolean; canGoBack: boolean;
  onNext: () => void; onBack: () => void; onClose: () => void; onFind: () => void; onAddBooks: () => void; onTidy: () => void;
}
function TourCard({ tour, step, index, lost, waiting, canGoBack, onNext, onBack, onClose, onFind, onAddBooks, onTidy }: CardProps) {
  const { t, dir, lang } = useThemeLanguage();
  const total = TOURS[tour].length, reads = !waiting && (step.end.by === 'next' || lost);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');
  const where = tour === 'firstBook' && step.chapter
    ? t('tourPart', { part: number(chapterNumber(step.chapter)), total: number(FIRST_BOOK_CHAPTERS.length), name: t(CHAPTER_NAMES[step.chapter]) })
    : t('tourStep', { step: number(index + 1), total: number(total), name: t(TOUR_NAMES[tour]) });
  const reached = tour === 'firstBook' && step.chapter ? chapterNumber(step.chapter) : index + 1;
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    const delta = resolveOnboardingArrowDelta(event.key, dir);
    if (!delta || !reads) return;
    event.preventDefault();
    if (delta > 0) onNext(); else if (canGoBack) onBack();
  };
  return (
    <div dir={dir} role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-body" data-tour-card={step.id} data-tour={tour} data-tour-lost={lost || undefined} data-tour-waiting={waiting || undefined}
      onKeyDown={onKeyDown} className="tour-card w-[min(19rem,calc(100vw-2rem))] rounded-2xl border border-subtle bg-surface p-4 text-start text-main shadow-2xl">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted"><bdi>{where}</bdi></p>
        <button type="button" data-tour-close onClick={onClose} aria-label={t('tourLeave')} title={t('tourLeave')} className="-me-1.5 -mt-1.5 rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" aria-hidden="true" /></button>
      </div>
      <div className="mt-1.5 flex gap-1" aria-hidden="true">
        {Array.from({ length: tour === 'firstBook' ? FIRST_BOOK_CHAPTERS.length : total }, (_, place) => <span key={place} className={`h-1 flex-1 rounded-full ${place < reached ? 'bg-primary' : 'bg-border'}`} />)}
      </div>
      <div aria-live="polite">
        <h2 id="tour-title" className="mt-3 text-base font-bold leading-relaxed text-text">{t(lost ? 'tourLostTitle' : step.title)}</h2>
        <p id="tour-body" className="mt-1 text-sm leading-relaxed text-muted">{t(lost ? 'tourLostBody' : waiting ? step.waiting! : step.body)}</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {lost ? <Button size="sm" data-tour-find onClick={onFind}>{t('tourFindPlace')}</Button> : null}
        {!lost && step.addBooks ? <Button size="sm" data-tour-add-books onClick={onAddBooks}>{t('addBooks')}</Button> : null}
        {!lost && !waiting && step.end.by === 'next' ? <Button size="sm" variant={step.addBooks ? 'secondary' : 'primary'} data-tour-next onClick={onNext} icon={index === total - 1 ? <Check className="size-3.5" /> : undefined}>
          {t(step.next ?? 'tourNext')}{index < total - 1 && <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />}
        </Button> : null}
        {!lost && step.tidy ? <Button size="sm" variant="secondary" data-tour-tidy onClick={onTidy}>{t('tourTidyDeck')}</Button> : null}
        {!lost && !waiting && step.fill && (!('without' in step.end) || !step.end.without || !findMark(step.end.without)) ? <Button size="sm" variant="secondary" data-tour-fill onClick={() => writeInto(step.fill!.into, t(step.fill!.text))}>{t(step.fill.label)}</Button> : null}
        {canGoBack && reads && !lost && !step.tidy ? <Button size="sm" variant="ghost" data-tour-back onClick={onBack} icon={<ArrowLeft className="size-3.5 rtl:rotate-180" />}>{t('tourBack')}</Button> : null}
        {!reads ? <button type="button" data-tour-skip onClick={onNext} className="ms-auto rounded-lg px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus">{t('tourSkipStep')}</button> : null}
      </div>
    </div>
  );
}

export interface TourPlayerProps {
  tour: TourId;
  startAt?: string;
  onStep: (step: TourStep) => void;
  /** The person did what the step asked. */
  onDone: (step: TourStep) => void;
  onMove: (move: TourMove) => void;
  onAddBooks: () => void;
  onTidy: () => void;
  onLeave: (step: TourStep) => void;
  onEnd: () => void;
}

/**
 * Plays one tour with React Joyride, one step at a time. The step is chosen here, from what happens in the app; Joyride
 * places the card beside a frame that follows the button or the line, and the app stays fully usable underneath.
 */
export default function TourPlayer({ tour, startAt, onStep, onDone, onMove, onAddBooks, onTidy, onLeave, onEnd }: TourPlayerProps) {
  const { dir } = useThemeLanguage();
  const { activeBook, viewMode } = useTabView();
  const steps = TOURS[tour];
  const [index, setIndex] = useState(() => {
    const asked = steps.findIndex(step => step.id === startAt);
    // What is already so is left out at the beginning too.
    return asked >= 0 ? asked : Math.max(0, steps.findIndex(step => !(step.unless && 'mark' in step.unless && findMark(step.unless.mark))));
  });
  const [place, setPlace] = useState<Place | null>(null);
  const [lost, setLost] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const step = steps[index];
  const live = useRef({ workId: activeBook?.id, viewMode, onStep, onDone, onMove, onEnd, onLeave });
  useLayoutEffect(() => { live.current = { workId: activeBook?.id, viewMode, onStep, onDone, onMove, onEnd, onLeave }; });
  // A screen that is still opening gets more time before the guide says that something is missing.
  const begun = useRef(false);

  const show = useCallback((next: number) => { setLost(false); setWaiting(false); setPlace(null); setIndex(next); }, []);
  const forward = useCallback((done: boolean) => {
    if (done) live.current.onDone(step);
    if (step.move) live.current.onMove(step.move);
    let next = index + 1;
    const known = (candidate: TourStep) => candidate.unless && ('view' in candidate.unless ? live.current.viewMode === candidate.unless.view : Boolean(findMark(candidate.unless.mark)));
    while (next < steps.length && known(steps[next])) next += 1;
    if (next >= steps.length) live.current.onEnd(); else show(next);
  }, [index, show, step, steps]);

  useEffect(() => { live.current.onStep(step); }, [step]);

  // Look at the screen ten times a second: has it happened, and where is the thing now?
  useEffect(() => {
    let missingSince = 0, over = false, lastText = '', textSince = 0, last: Place | null = null;
    const started = Date.now();
    const finish = () => { if (over) return; over = true; forward(true); };
    const { end } = step, home = viewOfTour(tour);
    const count = (mark: string) => [...document.querySelectorAll(mark)].filter(visibleBox).length;
    const before = end.by === 'more' ? count(end.mark) : 0;
    const look = () => {
      if (over) return;
      const { workId, viewMode: view } = live.current;
      if (end.by === 'shown' && findMark(end.mark) && (!end.without || !findMark(end.without))) { finish(); return; }
      if (end.by === 'gone' && Date.now() - started > 400 && !findMark(end.mark)) { finish(); return; }
      if (end.by === 'page' && firstBookLang(workId) && readerPage() >= end.page) { finish(); return; }
      if (end.by === 'view' && view === end.view) { finish(); return; }
      if (end.by === 'more' && count(end.mark) > before) { finish(); return; }
      if (end.by === 'written') {
        const text = written(end.mark);
        if (text !== lastText) { lastText = text; textSince = Date.now(); }
        else if (text.length > 1 && Date.now() - textSince > WRITTEN_AFTER) { finish(); return; }
      }
      const found = locate(step, workId);
      if (found) {
        missingSince = 0;
        begun.current = true;
        if (!last || !same(last.ring, found.ring) || !same(last.stand, found.stand)) { last = found; setPlace(found); }
        setLost(false);
        setWaiting(false);
        return;
      }
      if (!missingSince) { missingSince = Date.now(); return; }
      const missing = Date.now() - missingSince;
      // On another screen, or away from the page of the first book: the guide offers the way back.
      const away = home ? view !== home : view !== 'cards' || step.chapter !== 'remember' || Boolean(step.target.page);
      if (step.waiting && !(home && away) && missing < WAIT_AT_MOST) {
        if (missing > SAY_WAITING_AFTER) { last = null; setPlace(null); setWaiting(true); }
        return;
      }
      if (missing < (begun.current ? LOST_AFTER : 8000)) return;
      setWaiting(false);
      const back = step.retry ? steps.findIndex(entry => entry.id === step.retry) : -1;
      if (back >= 0) { over = true; show(back); return; }
      if (!away) {
        // A window over the screen: the guide waits until it is closed.
        if (missing < SKIP_AFTER || findMark('[aria-modal="true"]')) { if (last) { last = null; setPlace(null); } return; }
        const next = nextToShow(steps, index, entry => Boolean(locate(entry, workId)));
        over = true;
        if (next >= 0) show(next); else live.current.onLeave(step);
        return;
      }
      last = null;
      setPlace(null);
      setLost(true);
    };
    const happened = () => finish();
    if (end.by === 'event') window.addEventListener(end.name, happened);
    let after: number | undefined;
    const pressed = (event: MouseEvent) => {
      const marks = end.by === 'pressed' ? (end.mark ? [end.mark] : step.target.marks ?? []) : [];
      if (after === undefined && event.target instanceof Element && marks.some(mark => (event.target as Element).closest(mark))) after = window.setTimeout(finish, AFTER_PRESS);
    };
    const changed = (event: Event) => { if (end.by === 'changed' && event.target instanceof Element && event.target.closest(end.mark)) finish(); };
    if (end.by === 'pressed') document.addEventListener('click', pressed, true);
    if (end.by === 'changed') document.addEventListener('change', changed, true);
    look();
    const timer = window.setInterval(look, LOOK_EVERY);
    return () => {
      window.clearInterval(timer); window.clearTimeout(after);
      if (end.by === 'event') window.removeEventListener(end.name, happened);
      document.removeEventListener('click', pressed, true); document.removeEventListener('change', changed, true);
    };
  }, [forward, index, show, step, steps, tour]);

  // The framed line is brought into view once, when its step begins.
  const page = step.target.page ?? 0;
  useEffect(() => {
    if (!page) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const found = lineBox(live.current.workId, page);
      tries += 1;
      if (!found && tries < 60) return;
      window.clearInterval(timer);
      if (!found || (found.line.top > 90 && found.line.top + found.line.height < window.innerHeight - 90)) return;
      for (let node = found.element.parentElement; node; node = node.parentElement) {
        if (node.scrollHeight <= node.clientHeight + 4 || !/auto|scroll/u.test(getComputedStyle(node).overflowY)) continue;
        node.scrollBy({ top: found.line.top - window.innerHeight * 0.42 });
        break;
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [page, step]);

  // The drag over the framed line: see takeWholeLine.
  const drags = Boolean(page) && step.end.by === 'shown';
  useEffect(() => {
    if (!drags) return;
    let began = false;
    const atLine = (event: MouseEvent) => {
      const line = lineBox(live.current.workId, page)?.line;
      return Boolean(line) && event.clientX > line!.left - 60 && event.clientX < line!.left + line!.width + 60 && event.clientY > line!.top - 26 && event.clientY < line!.top + line!.height + 26;
    };
    const down = (event: MouseEvent) => { began = event.button === 0 && atLine(event); };
    const up = (event: MouseEvent) => { if (began && atLine(event)) takeWholeLine(live.current.workId, page); began = false; };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mouseup', up, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('mouseup', up, true); };
  }, [drags, page]);

  const find = () => {
    const home = viewOfTour(tour);
    if (home) live.current.onMove({ open: 'view', view: home });
    else if (page || step.id === 'turn') live.current.onMove({ open: 'book', page: page || 1 });
    else {
      // The step belongs to something that was open then: its part begins again.
      const first = firstStepOf(step.chapter!);
      live.current.onMove({ open: 'book', page: pageOfStep(first) });
      show(steps.findIndex(entry => entry.id === first));
    }
    // The screen or the book needs a moment to open.
    begun.current = false;
    setLost(false);
  };
  const card = <TourCard tour={tour} step={step} index={index} lost={lost} waiting={waiting} canGoBack={index > 0 && steps[index - 1].end.by === 'next' && !steps[index - 1].move}
    onNext={() => forward(false)} onBack={() => show(index - 1)} onClose={() => onLeave(step)} onFind={find} onAddBooks={onAddBooks} onTidy={onTidy} />;
  // Joyride keeps the component it was given, so it only gives the place, and the card is drawn into it.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const Tooltip = useMemo(() => function TourSlot() { return <div ref={setSlot} data-tour-slot />; }, []);

  // A window that leaves no room beside it: the card stands beside the button or the field itself.
  const rtl = dir === 'rtl';
  const near = !place ? null : chooseSide(step.at, place.stand, rtl) ? place.stand : place.ring;
  const side: Side = (near ? chooseSide(step.at, near, rtl) : undefined) ?? 'bottom';
  // Beside a window, the card stands level with the button in it.
  const stand = !place || !near ? null : side === 'left' || side === 'right' ? { ...near, top: place.ring.top, height: place.ring.height } : near;
  const joyrideSteps = useMemo<Step[]>(() => [{
    id: step.id, target: '[data-tour-stand]', content: '', placement: side, isFixed: true,
  }], [step, side]);

  if (typeof document === 'undefined') return null;
  if (lost || waiting) return createPortal(<div className="fixed bottom-24 z-[9620] ltr:right-6 rtl:left-6" dir={dir}>{card}</div>, document.body);
  if (!place || !stand) return null;
  const pad = page ? 5 : 6;
  return <>
    {createPortal(<>
      <div data-tour-stand aria-hidden="true" className="pointer-events-none fixed" style={{ ...stand }} />
      <div data-tour-ring={step.id} aria-hidden="true" className={`tour-ring pointer-events-none fixed z-[9600] rounded-xl ${step.focus ? 'tour-ring-focus' : ''}`}
        style={{ left: place.ring.left - pad, top: place.ring.top - pad, width: place.ring.width + pad * 2, height: place.ring.height + pad * 2 }} />
    </>, document.body)}
    <Joyride key={`${step.id}:${side}`} run steps={joyrideSteps} tooltipComponent={Tooltip}
      options={{ hideOverlay: true, disableFocusTrap: true, dismissKeyAction: false, overlayClickAction: false, skipBeacon: true, skipScroll: true, zIndex: 9610, offset: 14, arrowColor: 'var(--color-surface)' }} />
    {slot && createPortal(card, slot)}
  </>;
}
