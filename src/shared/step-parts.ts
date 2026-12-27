/**
 * KEY-857: the part of a source that a pathway step asks for: pages 24 to 31, 12:40 to 25:00, 12 cards, 5 parts of a course.
 * Progress is measured on the part, never on the whole book or lecture.
 */
import { parseBookTarget, validStudyTarget } from './study-notes';

export const PART_UNITS = ['pages', 'seconds', 'cards', 'parts', 'whole'] as const;
export type PartUnit = typeof PART_UNITS[number];

export interface StepPart {
  id: string;
  /** `book:<work>` for a book and a lecture, `deck:<deck>`, `course:<course>`, or any place BagLib can open. */
  reference: string;
  title: string;
  unit: PartUnit;
  /** Null: the whole of it. For cards and parts of a course only the end is set: how many there are. */
  start: number | null;
  end: number | null;
  /** The furthest place reached inside the part: a page, a second, or how many cards or parts are done. */
  reached: number | null;
  done: boolean;
}
export type StepPartInput = Pick<StepPart, 'reference' | 'title' | 'unit' | 'start' | 'end'> & { id?: string };

export const deckReference = (deckId: string) => `deck:${deckId}`;
export const courseReference = (courseId: string) => `course:${courseId}`;
export const deckOfReference = (reference: string): string | null => /^deck:([\w-]{1,100})$/u.exec(reference)?.[1] ?? null;
export const courseOfReference = (reference: string): string | null => /^course:([^\s\[\]|#]{1,300})$/u.exec(reference)?.[1] ?? null;
export const validPartReference = (reference: unknown): reference is string => typeof reference === 'string' && reference.length <= 500
  && (deckOfReference(reference) !== null || courseOfReference(reference) !== null || validStudyTarget(reference));

/** What a link points at, without its page or moment: the same book is the same source wherever it is opened. */
export function sourceOfReference(reference: string): string {
  if (reference.startsWith('media:')) return `book:${reference.split(':')[1]}`;
  if (reference.startsWith('book:')) return `book:${parseBookTarget(reference)?.id ?? reference.slice(5)}`;
  return reference;
}

/** The link that opens a part where one goes on with it; null for a deck or a course, which have their own screens. */
export function placeReference(part: Pick<StepPart, 'reference' | 'unit' | 'start' | 'end' | 'reached' | 'done'>): string | null {
  const place = part.reached !== null && !partFinished(part) ? part.reached : part.start, source = sourceOfReference(part.reference);
  if (part.unit === 'seconds' && source.startsWith('book:')) return `media:${source.slice(5)}:${place ?? 0}`;
  if (part.unit === 'pages' && source.startsWith('book:') && place) return `${source}#p=${place}`;
  return validStudyTarget(part.reference) ? part.reference : null;
}

type Range = Pick<StepPart, 'unit' | 'start' | 'end' | 'reached' | 'done'>;
const first = (part: Range) => part.start ?? (part.unit === 'pages' ? 1 : 0);

/** The last page or moment is reached. The last seconds of a lecture are silence or a greeting. */
export function partFinished(part: Range): boolean {
  if (part.done) return true;
  if (part.end === null || part.reached === null || part.end <= 0) return false;
  return part.reached >= part.end - (part.unit === 'seconds' ? Math.min(3, (part.end - first(part)) / 20) : 0);
}

/** 0 to 1. On page 28 of 24 to 31 half is read; on page 31 all of it. */
export function partFraction(part: Range): number {
  if (partFinished(part)) return 1;
  if (part.end === null || part.reached === null) return 0;
  const from = first(part), size = part.unit === 'pages' ? part.end - from + 1 : part.end - from;
  return size <= 0 ? 0 : Math.min(.99, Math.max(0, (part.reached - from) / size));
}
export const partPercent = (part: Range): number => Math.round(partFraction(part) * 100);

/** Pages, seconds, cards or parts that are left; null when the part has no known end. */
export function partLeft(part: Range): number | null {
  if (part.end === null) return null;
  if (partFinished(part)) return 0;
  const reached = Math.max(first(part), part.reached ?? first(part));
  return part.unit === 'pages' ? part.end - reached + 1 : part.end - reached;
}
/** How much the part holds: 8 pages, 740 seconds, 12 cards. */
export function partSize(part: Range): number | null {
  if (part.end === null) return null;
  return part.unit === 'pages' ? part.end - first(part) + 1 : part.end - first(part);
}

export const partUnderWay = (part: Range): boolean => !partFinished(part) && partFraction(part) > 0;

/** A lecture without a start of its own is heard whole, however long it is. */
export const isWholeLecture = (part: Pick<StepPart, 'unit' | 'start'>): boolean => part.unit === 'seconds' && part.start === null;

/**
 * Lectures that were given pages, or minutes from their first to their last, are heard whole. Null when nothing needs mending.
 * `lengthOf` answers with the length of a lecture, null when it is not known, and undefined for what is no lecture.
 */
export function mendLectures(parts: readonly StepPart[], lengthOf: (workId: string) => number | null | undefined): StepPartInput[] | null {
  let mended = false;
  const rows = parts.map(({ id, reference, title, unit, start, end }): StepPartInput => {
    const row = { id, reference, title, unit, start, end }, source = sourceOfReference(reference);
    const length = source.startsWith('book:') && (unit === 'pages' || unit === 'seconds' && start === 0) ? lengthOf(source.slice(5)) : undefined;
    if (length === undefined || unit === 'seconds' && (length === null || end === null || end < length - 1)) return row;
    mended = true;
    return { ...row, unit: 'seconds', start: null, end: length === null ? null : Math.floor(length) };
  });
  return mended ? rows : null;
}

type StepLike = { done: boolean; parts?: readonly StepPart[] };
/** The part of a step to go on with: the first that is not finished. */
export const openPart = (step: StepLike): StepPart | null => step.parts?.find(part => !partFinished(part)) ?? step.parts?.[0] ?? null;
export function stepFraction(step: StepLike): number {
  if (step.done) return 1;
  const parts = step.parts ?? [];
  return parts.length ? parts.reduce((sum, part) => sum + partFraction(part), 0) / parts.length : 0;
}

/** The place counted for a part, or null when it lies outside the part and tells nothing about it. */
export function placeInPart(part: Pick<StepPart, 'unit' | 'start' | 'end'>, place: number): number | null {
  if (!Number.isFinite(place) || place < 0) return null;
  const value = Math.floor(place);
  if (part.unit === 'cards' || part.unit === 'parts') return value;
  if (part.unit === 'whole') return null;
  if (part.start !== null && value < part.start) return null;
  // A lecture that plays on past the end has been heard to the end; a page far behind the part has nothing to do with it.
  if (part.end !== null && value > part.end) return part.unit === 'seconds' && value <= part.end + 15 ? part.end : null;
  return value;
}

/** 12:40, or 1:02:05. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds)), hours = Math.floor(whole / 3600), minutes = Math.floor(whole / 60) % 60, rest = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
/** Reads 12:40, 1:02:05, or minutes alone; Arabic digits too. Null when it is not a time. */
export function readClock(text: string): number | null {
  const plain = text.trim().replace(/[٠-٩]/gu, digit => String(digit.charCodeAt(0) - 0x660)).replace(/[：٫]/gu, ':');
  if (!/^\d{1,4}(?::\d{1,2}){0,2}$/u.test(plain)) return null;
  const parts = plain.split(':').map(Number);
  if (parts.slice(1).some(value => value > 59)) return null;
  return parts.length === 1 ? parts[0] * 60 : parts.reduce((sum, value) => sum * 60 + value, 0);
}

/** A step that the open material belongs to, with what comes after it. */
export interface StepState {
  pathwayId: string;
  pathwayName: string;
  step: StepRef;
  /** The part of the step that is this material. */
  partId: string;
  next: StepRef | null;
  underWay: StepRef[];
}
export interface StepRef { id: string; pathwayId: string; title: string; done: boolean; parts: StepPart[] }

export function validateParts(value: unknown): StepPartInput[] {
  if (!Array.isArray(value) || value.length > 20) throw new Error('invalid-request');
  return value.map(row => {
    const part = row as Partial<StepPartInput> | null;
    const whole = (number: unknown) => {
      if (number === null || number === undefined) return null;
      if (typeof number !== 'number' || !Number.isInteger(number) || number < 0 || number > 1_000_000) throw new Error('invalid-request');
      return number;
    };
    if (!part || !validPartReference(part.reference) || !PART_UNITS.includes(part.unit as PartUnit) || typeof part.title !== 'string' || !part.title.trim()) throw new Error('invalid-request');
    const start = whole(part.start), end = whole(part.end);
    if (start !== null && end !== null && end < start) throw new Error('invalid-request');
    return { ...(typeof part.id === 'string' && part.id.length <= 100 ? { id: part.id } : {}), reference: part.reference, title: part.title.trim().slice(0, 500), unit: part.unit as PartUnit, start, end };
  });
}
