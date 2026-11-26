import { addCivilDays, civilDate, localDateTime } from './study-planner';

export interface ParsedTitleDate {
  /** Inclusive start index in the original title string. */
  start: number;
  /** Exclusive end index in the original title string. */
  end: number;
  /** Exact substring from the original title. */
  matchedText: string;
  /** Resolved civil date (YYYY-MM-DD). */
  dueDate: string;
  /** Resolved local datetime (YYYY-MM-DDTHH:mm) when a time was also recognised, else null. */
  reminderAt: string | null;
  /** Title with the recognised phrase removed and whitespace collapsed. */
  strippedTitle: string;
}

interface NormalizedText {
  text: string;
  /** Original UTF-16 start index for each character in `text`. */
  starts: number[];
  /** Original UTF-16 exclusive end index for each character in `text`. */
  ends: number[];
}

const ARABIC_DIACRITIC_RE = /[\u064B-\u065F\u0670\u0640]/u;
const ARABIC_DIGIT_BASE = 0x0660;
const EXTENDED_ARABIC_DIGIT_BASE = 0x06f0;

function normalizeChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= ARABIC_DIGIT_BASE && code <= ARABIC_DIGIT_BASE + 9) return String(code - ARABIC_DIGIT_BASE);
  if (code >= EXTENDED_ARABIC_DIGIT_BASE && code <= EXTENDED_ARABIC_DIGIT_BASE + 9) return String(code - EXTENDED_ARABIC_DIGIT_BASE);
  if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') return 'ا';
  if (ch === 'ى') return 'ي';
  // Deliberately do NOT substitute ة <-> ه (KEY-480: avoid false positives).
  return ch.toLowerCase();
}

function normalizeWithMap(input: string): NormalizedText {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ARABIC_DIACRITIC_RE.test(ch)) {
      if (ends.length > 0) ends[ends.length - 1] = i + 1;
      continue;
    }
    text += normalizeChar(ch);
    starts.push(i);
    ends.push(i + 1);
  }
  return { text, starts, ends };
}

const EN_WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const AR_WEEKDAYS: Record<string, number> = {
  احد: 0, الاحد: 0,
  اثنين: 1, الاثنين: 1,
  ثلاثاء: 2, الثلاثاء: 2,
  اربعاء: 3, الاربعاء: 3,
  خميس: 4, الخميس: 4,
  جمعة: 5, الجمعة: 5,
  سبت: 6, السبت: 6,
};

function nextWeekdayOffset(now: Date, targetDay: number): number {
  const delta = (targetDay - now.getDay() + 7) % 7;
  return delta === 0 ? 7 : delta;
}

interface TimeMatch {
  start: number;
  end: number;
  hours: number;
  minutes: number;
}

interface DateMatch {
  start: number;
  end: number;
  date: Date;
}

function isWordBoundaryBefore(text: string, idx: number): boolean {
  if (idx <= 0) return true;
  return !/[\p{L}\p{N}_]/u.test(text[idx - 1]);
}

function isWordBoundaryAfter(text: string, idx: number): boolean {
  if (idx >= text.length) return true;
  return !/[\p{L}\p{N}_]/u.test(text[idx]);
}

function findDateMatch(norm: string, now: Date): DateMatch | null {
  const patterns: Array<{ re: RegExp; resolve: (m: RegExpExecArray) => Date | null }> = [
    { re: /\btoday\b/gu, resolve: () => addCivilDays(now, 0) },
    { re: /\b(?:tomorrow|tmr|tmrw)\b/gu, resolve: () => addCivilDays(now, 1) },
    { re: /\bnext\s+week\b/gu, resolve: () => addCivilDays(now, 7) },
    {
      re: /\b(?:on\s+|next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/gu,
      resolve: m => {
        const day = EN_WEEKDAYS[m[1]];
        return day === undefined ? null : addCivilDays(now, nextWeekdayOffset(now, day));
      },
    },
    { re: /اليوم/gu, resolve: () => addCivilDays(now, 0) },
    { re: /بعد\s+غد/gu, resolve: () => addCivilDays(now, 2) },
    { re: /غدا/gu, resolve: () => addCivilDays(now, 1) },
    { re: /الاسبوع\s+(?:القادم|المقبل|الجاي)/gu, resolve: () => addCivilDays(now, 7) },
    {
      re: /(?:يوم\s+)?(الاحد|احد|الاثنين|اثنين|الثلاثاء|ثلاثاء|الاربعاء|اربعاء|الخميس|خميس|الجمعة|جمعة|السبت|سبت)/gu,
      resolve: m => {
        const day = AR_WEEKDAYS[m[1]];
        return day === undefined ? null : addCivilDays(now, nextWeekdayOffset(now, day));
      },
    },
  ];

  let best: DateMatch | null = null;
  for (const { re, resolve } of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(norm)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (!isWordBoundaryBefore(norm, start) || !isWordBoundaryAfter(norm, end)) continue;
      const date = resolve(m);
      if (!date) continue;
      if (!best || start < best.start || (start === best.start && end > best.end)) {
        best = { start, end, date };
      }
    }
  }
  return best;
}

function parseHourMinute(rawHour: number, rawMinute: number, meridiem?: string): { hours: number; minutes: number } | null {
  if (rawMinute < 0 || rawMinute > 59) return null;
  let hours = rawHour;
  if (meridiem) {
    const m = meridiem.trim();
    const isPm = m === 'pm' || m === 'مساء' || m === 'م' || m === 'عصرا' || m === 'ليلا' || (m === 'ظهرا' && hours < 12);
    const isAm = m === 'am' || m === 'صباحا' || m === 'ص';
    if (hours < 1 || hours > 12) return null;
    if (isPm && hours < 12) hours += 12;
    if (isAm && hours === 12) hours = 0;
  } else {
    if (hours < 0 || hours > 23) return null;
  }
  return { hours, minutes: rawMinute };
}

function findTimeMatch(norm: string): TimeMatch | null {
  const candidates: TimeMatch[] = [];

  // English: "at 5pm", "5 pm", "5:30pm", "at 17:00", "17:00", "at 5"
  const enAmPm = /(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gu;
  let m: RegExpExecArray | null;
  while ((m = enAmPm.exec(norm)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!isWordBoundaryBefore(norm, start)) continue;
    const parsed = parseHourMinute(Number(m[1]), m[2] ? Number(m[2]) : 0, m[3]);
    if (parsed) candidates.push({ start, end, ...parsed });
  }

  const time24 = /(?:at\s+|في\s+|الساعة\s+|الساعه\s+)?([01]?\d|2[0-3]):([0-5]\d)(?:\s*(am|pm|صباحا|ص|مساء|م))?/gu;
  while ((m = time24.exec(norm)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!isWordBoundaryBefore(norm, start) || !isWordBoundaryAfter(norm, end)) continue;
    const parsed = parseHourMinute(Number(m[1]), Number(m[2]), m[3]);
    if (parsed) candidates.push({ start, end, ...parsed });
  }

  // Arabic: "الساعة 5", "الساعة 5 مساءً", "5 مساءً"
  const arTime = /(?:في\s+)?(?:(الساعة|الساعه|ساعة)\s+)?(\d{1,2})(?::(\d{2}))?(?:\s*(صباحا|ص|مساء|م|ظهرا|عصرا|ليلا))?/gu;
  while ((m = arTime.exec(norm)) !== null) {
    const hasPrefix = Boolean(m[1]);
    const hasSuffix = Boolean(m[4]);
    const hasMinutes = Boolean(m[3]);
    if (!hasPrefix && !hasSuffix && !hasMinutes) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (!isWordBoundaryBefore(norm, start) || !isWordBoundaryAfter(norm, end)) continue;
    const parsed = parseHourMinute(Number(m[2]), m[3] ? Number(m[3]) : 0, m[4]);
    if (parsed) candidates.push({ start, end, ...parsed });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);
  return candidates[0];
}

/**
 * Recognise a date and/or time phrase typed inside a Planner task title (Arabic or English).
 * Returns null if no supported phrase is found.
 */
export function parsePlannerTitleDate(title: string, now = new Date()): ParsedTitleDate | null {
  if (!title.trim()) return null;
  const { text: norm, starts, ends } = normalizeWithMap(title);
  const dateMatch = findDateMatch(norm, now);
  const timeMatch = findTimeMatch(norm);
  if (!dateMatch && !timeMatch) return null;

  let normStart: number;
  let normEnd: number;

  if (dateMatch && timeMatch) {
    const first = dateMatch.start <= timeMatch.start ? dateMatch : timeMatch;
    const second = first === dateMatch ? timeMatch : dateMatch;
    const gap = norm.slice(first.end, second.start);
    // Combine adjacent date + time (or separated by whitespace / simple connector like "at" / "في")
    if (/^\s*(?:at|on|في)?\s*$/u.test(gap)) {
      normStart = first.start;
      normEnd = second.end;
    } else {
      normStart = dateMatch.start;
      normEnd = dateMatch.end;
    }
  } else if (dateMatch) {
    normStart = dateMatch.start;
    normEnd = dateMatch.end;
  } else {
    normStart = timeMatch!.start;
    normEnd = timeMatch!.end;
  }

  const baseDate = dateMatch ? dateMatch.date : addCivilDays(now, 0);
  const dueDate = civilDate(baseDate);
  let reminderAt: string | null = null;
  if (timeMatch) {
    const dt = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), timeMatch.hours, timeMatch.minutes, 0, 0);
    reminderAt = localDateTime(dt);
  }

  const start = starts[normStart];
  const end = ends[normEnd - 1];
  const matchedText = title.slice(start, end);
  const stripped = `${title.slice(0, start)} ${title.slice(end)}`.replace(/\s{2,}/gu, ' ').trim();

  return {
    start,
    end,
    matchedText,
    dueDate,
    reminderAt,
    strippedTitle: stripped || title.trim(),
  };
}

/**
 * Find character ranges `[start, end)` in `text` matching whitespace-separated terms in `query`
 * using the same Arabic-aware normalization (without ة/ه substitution).
 */
export function matchQueryRanges(text: string, query: string): Array<[number, number]> {
  const trimmed = query.trim();
  if (!trimmed || !text) return [];
  const { text: haystack, starts, ends } = normalizeWithMap(text);
  const terms = normalizeWithMap(trimmed).text.split(/\s+/u).filter(Boolean);
  if (terms.length === 0) return [];
  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    let from = 0;
    while (from < haystack.length) {
      const idx = haystack.indexOf(term, from);
      if (idx === -1) break;
      const start = starts[idx];
      const end = ends[idx + term.length - 1];
      if (start !== undefined && end !== undefined) ranges.push([start, end]);
      from = idx + term.length;
    }
  }
  if (ranges.length === 0) return [];
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = ranges[i];
    if (curr[0] <= prev[1]) prev[1] = Math.max(prev[1], curr[1]);
    else merged.push(curr);
  }
  return merged;
}
