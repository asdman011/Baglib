import type { DayShare, SrsBalance } from './srs-balance';

/**
 * Shared Anki 26.09.4 options, metadata parsers, step utilities, and SM-2 helpers.
 * Serialized into existing `srs_preset.anki_extra`, `deck.anki_extra`, and `app_settings`
 * (`srs.options.v1`) without requiring any database schema changes.
 */

export const SRS_OPTIONS_SETTING_KEY = 'srs.options.v1';

export type NewCardInsertOrder = 0 | 1; // 0: Sequential (due), 1: Random
export type NewCardGatherPriority = 0 | 1 | 2 | 3 | 4 | 5;
export type NewCardSortOrder = 0 | 1 | 2 | 3 | 4;
export type ReviewMix = 0 | 1 | 2; // 0: Mix with reviews, 1: After reviews, 2: Before reviews
export type ReviewCardOrder = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type QuestionAction = 0 | 1; // 0: Show answer, 1: Show reminder
export type AnswerAction = 0 | 1 | 2 | 3 | 4; // 0: Bury card, 1: Again, 2: Good, 3: Easy(no -> actually 2=Good,3=Hard), 4: Reminder

export interface AnkiPresetExtra {
  // Timers
  maxTaken: number;
  showTimer: boolean;
  stopTimerOnAnswer: boolean;
  // Audio
  disableAutoplay: boolean;
  skipQuestionWhenReplayingAnswer: boolean;
  waitForAudio: boolean;
  // Auto Advance
  secondsToShowQuestion: number;
  secondsToShowAnswer: number;
  questionAction: QuestionAction;
  answerAction: AnswerAction;
  // Burying
  buryNew: boolean;
  buryReviews: boolean;
  buryInterdayLearning: boolean;
  // New Cards (beyond learn_steps / per_day)
  newInsertionOrder: NewCardInsertOrder;
  graduatingIntervalGood: number;
  graduatingIntervalEasy: number;
  initialEase: number;
  // Lapses (beyond relearn_steps / leech_threshold / leech_action)
  minimumLapseInterval: number;
  lapseMultiplier: number;
  // Display Order
  newGatherPriority: NewCardGatherPriority;
  newSortOrder: NewCardSortOrder;
  newMix: ReviewMix;
  interdayLearningMix: ReviewMix;
  reviewOrder: ReviewCardOrder;
  // SM-2 / FSRS Advanced
  easyMultiplier: number;
  hardMultiplier: number;
  intervalMultiplier: number;
  historicalRetention: number;
  ignoreRevlogsBeforeDate: string;
  // Easy Days (Mon..Sun, 7 values: 1.0 = Normal, 0.5 = Reduced, 0.0 = Minimum)
  easyDaysPercentages: [number, number, number, number, number, number, number];
  paramSearch: string;
}

export const DEFAULT_ANKI_PRESET_EXTRA: AnkiPresetExtra = {
  maxTaken: 60,
  showTimer: false,
  stopTimerOnAnswer: false,
  disableAutoplay: false,
  skipQuestionWhenReplayingAnswer: false,
  waitForAudio: true,
  secondsToShowQuestion: 0,
  secondsToShowAnswer: 0,
  questionAction: 0,
  answerAction: 0,
  buryNew: false,
  buryReviews: false,
  buryInterdayLearning: false,
  newInsertionOrder: 0,
  graduatingIntervalGood: 1,
  graduatingIntervalEasy: 4,
  initialEase: 2.5,
  minimumLapseInterval: 1,
  lapseMultiplier: 0,
  newGatherPriority: 0,
  newSortOrder: 0,
  newMix: 1, // Show after reviews (Anki default & scheduler-parity contract)
  interdayLearningMix: 0, // Mix with reviews
  reviewOrder: 0, // Due date, then random
  easyMultiplier: 1.3,
  hardMultiplier: 1.2,
  intervalMultiplier: 1.0,
  historicalRetention: 0.9,
  ignoreRevlogsBeforeDate: '',
  easyDaysPercentages: [1, 1, 1, 1, 1, 1, 1],
  paramSearch: '',
};

export interface DeckTodayLimit {
  dayKey: string;
  value: number;
}

export interface DeckExtraMeta {
  collapsed: boolean;
  newLimit: number | null;
  reviewLimit: number | null;
  newLimitToday: DeckTodayLimit | null;
  reviewLimitToday: DeckTodayLimit | null;
  desiredRetention: number | null;
  emptied: boolean;
}

export const DEFAULT_DECK_EXTRA_META: DeckExtraMeta = {
  collapsed: false,
  newLimit: null,
  reviewLimit: null,
  newLimitToday: null,
  reviewLimitToday: null,
  desiredRetention: null,
  emptied: false,
};

export interface SrsCollectionOptions {
  /** Global FSRS switch (default true; turning off uses Anki SM-2 algorithm). */
  fsrsEnabled: boolean;
  /** Collection-wide toggle in Anki Daily Limits (default true to match parent cap semantics & existing parity tests). */
  newCardsIgnoreReviewLimit: boolean;
  /** Collection-wide toggle in Anki Daily Limits ("Limits start from top"). */
  limitsStartFromTop: boolean;
  /** Opt-in BagLib pre-reveal confidence tracking (disabled by default for Anki immediate-reveal flow). */
  trackSelfAssessment: boolean;
  /** Collection-wide toggle in Anki Easy Days (KEY-519 spreading). */
  easyDaysSpreadingEnabled: boolean;
  /**
   * Anki's "Learn ahead limit" (Preferences > Scheduling, `learn_ahead_secs`): a card in a learning step that falls due
   * within this many minutes is counted now and is shown early when nothing else is left, so a card answered "Again"
   * stays in the session instead of ending it. 0 turns this off.
   */
  learnAheadMinutes: number;
}

export const DEFAULT_COLLECTION_OPTIONS: SrsCollectionOptions = {
  fsrsEnabled: true,
  newCardsIgnoreReviewLimit: true,
  limitsStartFromTop: true,
  trackSelfAssessment: false,
  easyDaysSpreadingEnabled: true,
  learnAheadMinutes: 20,
};

/** The latest moment a learning card may be shown or answered early (Anki's learn ahead limit). */
export function learnAheadCutoff(nowMs: number, options: Pick<SrsCollectionOptions, 'learnAheadMinutes'>): number {
  return nowMs + Math.max(0, options.learnAheadMinutes) * 60_000;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asFiniteNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function asOptionalLimit(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return clamp(Math.floor(n), 0, 9999);
}

function asEnumInt<T extends number>(value: unknown, allowed: readonly T[], fallback: T): T {
  const n = Number(value);
  if (Number.isInteger(n) && (allowed as readonly number[]).includes(n)) {
    return n as T;
  }
  return fallback;
}

export function normalizeEasyDays(
  raw: unknown,
): [number, number, number, number, number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 7) {
    return [...DEFAULT_ANKI_PRESET_EXTRA.easyDaysPercentages] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
  }
  return raw.map((v) => {
    const n = asFiniteNumber(v, 1);
    if (n <= 0.25) return 0;
    if (n <= 0.75) return 0.5;
    return 1;
  }) as [number, number, number, number, number, number, number];
}

/**
 * Computes the BagLib SRS day key (`YYYY-MM-DD`) in local time offset by `rolloverHour`.
 */
export function srsDayKey(nowMs: number, rolloverHour: number): string {
  const safeHour = Number.isFinite(rolloverHour) ? clamp(Math.floor(rolloverHour), 0, 23) : 4;
  const shifted = new Date(nowMs - safeHour * 3_600_000);
  const year = shifted.getFullYear();
  const month = String(shifted.getMonth() + 1).padStart(2, '0');
  const day = String(shifted.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseAnkiPresetExtra(rawJson: string | null | undefined): AnkiPresetExtra {
  if (!rawJson || !rawJson.trim()) {
    return {
      ...DEFAULT_ANKI_PRESET_EXTRA,
      easyDaysPercentages: [...DEFAULT_ANKI_PRESET_EXTRA.easyDaysPercentages],
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return {
      ...DEFAULT_ANKI_PRESET_EXTRA,
      easyDaysPercentages: [...DEFAULT_ANKI_PRESET_EXTRA.easyDaysPercentages],
    };
  }
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_ANKI_PRESET_EXTRA,
      easyDaysPercentages: [...DEFAULT_ANKI_PRESET_EXTRA.easyDaysPercentages],
    };
  }

  const rawNew = isRecord(raw.new) ? raw.new : {};
  const rawRev = isRecord(raw.rev) ? raw.rev : {};
  const rawLapse = isRecord(raw.lapse) ? raw.lapse : {};

  const ints = Array.isArray(rawNew.ints) ? rawNew.ints : [];
  const rawInitialFactor = asFiniteNumber(rawNew.initialFactor, 2500);
  const initialEase = clamp(rawInitialFactor > 20 ? rawInitialFactor / 1000 : rawInitialFactor, 1.3, 10);

  return {
    maxTaken: clamp(Math.round(asFiniteNumber(raw.maxTaken, DEFAULT_ANKI_PRESET_EXTRA.maxTaken)), 30, 3600),
    showTimer: Boolean(typeof raw.timer === 'number' ? raw.timer : raw.showTimer ?? DEFAULT_ANKI_PRESET_EXTRA.showTimer),
    stopTimerOnAnswer: Boolean(raw.stopTimerOnAnswer ?? DEFAULT_ANKI_PRESET_EXTRA.stopTimerOnAnswer),
    disableAutoplay:
      typeof raw.autoplay === 'boolean'
        ? !raw.autoplay
        : Boolean(raw.disableAutoplay ?? DEFAULT_ANKI_PRESET_EXTRA.disableAutoplay),
    skipQuestionWhenReplayingAnswer:
      typeof raw.replayq === 'boolean'
        ? !raw.replayq
        : Boolean(raw.skipQuestionWhenReplayingAnswer ?? DEFAULT_ANKI_PRESET_EXTRA.skipQuestionWhenReplayingAnswer),
    waitForAudio:
      typeof raw.waitForAudio === 'boolean'
        ? raw.waitForAudio
        : DEFAULT_ANKI_PRESET_EXTRA.waitForAudio,
    secondsToShowQuestion: clamp(asFiniteNumber(raw.secondsToShowQuestion, 0), 0, 3600),
    secondsToShowAnswer: clamp(asFiniteNumber(raw.secondsToShowAnswer, 0), 0, 3600),
    questionAction: asEnumInt(raw.questionAction, [0, 1] as const, 0),
    answerAction: asEnumInt(raw.answerAction, [0, 1, 2, 3, 4] as const, 0),
    buryNew: Boolean(rawNew.bury ?? DEFAULT_ANKI_PRESET_EXTRA.buryNew),
    buryReviews: Boolean(rawRev.bury ?? DEFAULT_ANKI_PRESET_EXTRA.buryReviews),
    buryInterdayLearning: Boolean(raw.buryInterdayLearning ?? DEFAULT_ANKI_PRESET_EXTRA.buryInterdayLearning),
    newInsertionOrder: asEnumInt(rawNew.order, [0, 1] as const, 0),
    graduatingIntervalGood: clamp(Math.round(asFiniteNumber(ints[0], DEFAULT_ANKI_PRESET_EXTRA.graduatingIntervalGood)), 1, 9999),
    graduatingIntervalEasy: clamp(Math.round(asFiniteNumber(ints[1], DEFAULT_ANKI_PRESET_EXTRA.graduatingIntervalEasy)), 1, 9999),
    initialEase,
    minimumLapseInterval: clamp(Math.round(asFiniteNumber(rawLapse.minInt, DEFAULT_ANKI_PRESET_EXTRA.minimumLapseInterval)), 1, 9999),
    lapseMultiplier: clamp(asFiniteNumber(rawLapse.mult, DEFAULT_ANKI_PRESET_EXTRA.lapseMultiplier), 0, 1),
    newGatherPriority: asEnumInt(raw.newGatherPriority, [0, 1, 2, 3, 4, 5] as const, 0),
    newSortOrder: asEnumInt(raw.newSortOrder, [0, 1, 2, 3, 4] as const, 0),
    newMix: asEnumInt(raw.newMix, [0, 1, 2] as const, 1),
    interdayLearningMix: asEnumInt(raw.interdayLearningMix, [0, 1, 2] as const, 0),
    reviewOrder: asEnumInt(raw.reviewOrder, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const, 0),
    easyMultiplier: clamp(asFiniteNumber(rawRev.ease4, DEFAULT_ANKI_PRESET_EXTRA.easyMultiplier), 1, 5),
    hardMultiplier: clamp(asFiniteNumber(rawRev.hardFactor, DEFAULT_ANKI_PRESET_EXTRA.hardMultiplier), 0.5, 5),
    intervalMultiplier: clamp(asFiniteNumber(rawRev.ivlFct, DEFAULT_ANKI_PRESET_EXTRA.intervalMultiplier), 0.1, 10),
    historicalRetention: clamp(asFiniteNumber(raw.sm2Retention, DEFAULT_ANKI_PRESET_EXTRA.historicalRetention), 0.7, 0.99),
    ignoreRevlogsBeforeDate:
      typeof raw.ignoreRevlogsBeforeDate === 'string' ? raw.ignoreRevlogsBeforeDate : '',
    easyDaysPercentages: normalizeEasyDays(raw.easyDaysPercentages),
    paramSearch: typeof raw.weightSearch === 'string' ? raw.weightSearch : '',
  };
}

/**
 * Merges `patch` into an existing `srs_preset.anki_extra` JSON string while
 * preserving all unknown/future Anki keys (e.g. `someFutureKey`, `id`, `name`, `mod`).
 */
export function mergeAnkiPresetExtra(
  existingRawJson: string | null | undefined,
  patch: Partial<AnkiPresetExtra> = {},
  coreSync?: {
    newPerDay?: number;
    reviewsPerDay?: number;
    maxInterval?: number;
    learnSteps?: number[];
    relearnSteps?: number[];
    leechThreshold?: number;
    leechAction?: 'suspend' | 'tag';
    desiredRetention?: number;
    fsrsParams?: number[] | null;
  },
): string {
  let base: Record<string, unknown> = {};
  if (existingRawJson && existingRawJson.trim()) {
    try {
      const parsed = JSON.parse(existingRawJson);
      if (isRecord(parsed)) base = { ...parsed };
    } catch {
      base = {};
    }
  }

  const current = parseAnkiPresetExtra(existingRawJson);
  const next: AnkiPresetExtra = {
    ...current,
    ...patch,
    easyDaysPercentages: patch.easyDaysPercentages
      ? normalizeEasyDays(patch.easyDaysPercentages)
      : current.easyDaysPercentages,
  };

  // Validate dependent sort order when gather priority excludes it
  const disabledSort = getDisabledNewSortOrders(next.newGatherPriority);
  if (disabledSort.includes(next.newSortOrder)) {
    next.newSortOrder = 0;
  }

  const baseNew = isRecord(base.new) ? { ...base.new } : {};
  const baseRev = isRecord(base.rev) ? { ...base.rev } : {};
  const baseLapse = isRecord(base.lapse) ? { ...base.lapse } : {};

  baseNew.bury = next.buryNew;
  baseNew.order = next.newInsertionOrder;
  baseNew.ints = [next.graduatingIntervalGood, next.graduatingIntervalEasy, 0];
  baseNew.initialFactor = Math.round(next.initialEase * 1000);
  if (coreSync?.learnSteps !== undefined) baseNew.delays = coreSync.learnSteps;
  if (coreSync?.newPerDay !== undefined) baseNew.perDay = coreSync.newPerDay;

  baseRev.bury = next.buryReviews;
  baseRev.ease4 = next.easyMultiplier;
  baseRev.hardFactor = next.hardMultiplier;
  baseRev.ivlFct = next.intervalMultiplier;
  if (coreSync?.reviewsPerDay !== undefined) baseRev.perDay = coreSync.reviewsPerDay;
  if (coreSync?.maxInterval !== undefined) baseRev.maxIvl = coreSync.maxInterval;

  baseLapse.minInt = next.minimumLapseInterval;
  baseLapse.mult = next.lapseMultiplier;
  if (coreSync?.relearnSteps !== undefined) baseLapse.delays = coreSync.relearnSteps;
  if (coreSync?.leechThreshold !== undefined) baseLapse.leechFails = coreSync.leechThreshold;
  if (coreSync?.leechAction !== undefined) {
    baseLapse.leechAction = coreSync.leechAction === 'tag' ? 1 : 0;
  }

  base.new = baseNew;
  base.rev = baseRev;
  base.lapse = baseLapse;
  base.maxTaken = next.maxTaken;
  base.timer = next.showTimer ? 1 : 0;
  base.stopTimerOnAnswer = next.stopTimerOnAnswer;
  base.autoplay = !next.disableAutoplay;
  base.replayq = !next.skipQuestionWhenReplayingAnswer;
  base.waitForAudio = next.waitForAudio;
  base.secondsToShowQuestion = next.secondsToShowQuestion;
  base.secondsToShowAnswer = next.secondsToShowAnswer;
  base.questionAction = next.questionAction;
  base.answerAction = next.answerAction;
  base.buryInterdayLearning = next.buryInterdayLearning;
  base.newGatherPriority = next.newGatherPriority;
  base.newSortOrder = next.newSortOrder;
  base.newMix = next.newMix;
  base.interdayLearningMix = next.interdayLearningMix;
  base.reviewOrder = next.reviewOrder;
  base.sm2Retention = next.historicalRetention;
  base.ignoreRevlogsBeforeDate = next.ignoreRevlogsBeforeDate;
  base.easyDaysPercentages = next.easyDaysPercentages;
  base.weightSearch = next.paramSearch;
  if (coreSync?.desiredRetention !== undefined) {
    base.desiredRetention = coreSync.desiredRetention;
  }
  if (coreSync?.fsrsParams !== undefined && coreSync.fsrsParams !== null) {
    base.fsrsParams6 = coreSync.fsrsParams;
  }

  return JSON.stringify(base);
}

export function parseDeckExtra(
  rawJson: string | null | undefined,
  todayDayKey?: string,
): DeckExtraMeta {
  if (!rawJson || !rawJson.trim()) {
    return { ...DEFAULT_DECK_EXTRA_META };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return { ...DEFAULT_DECK_EXTRA_META };
  }
  if (!isRecord(raw)) {
    return { ...DEFAULT_DECK_EXTRA_META };
  }

  const parseToday = (val: unknown): DeckTodayLimit | null => {
    if (!isRecord(val)) return null;
    const dayKey = typeof val.dayKey === 'string' ? val.dayKey : '';
    const n = asOptionalLimit(val.value);
    if (!dayKey || n === null) return null;
    if (todayDayKey && dayKey !== todayDayKey) return null;
    return { dayKey, value: n };
  };

  let desiredRetention: number | null = null;
  if (typeof raw.baglibDesiredRetention === 'number' && Number.isFinite(raw.baglibDesiredRetention)) {
    desiredRetention = clamp(raw.baglibDesiredRetention, 0.7, 0.99);
  } else if (typeof raw.desiredRetention === 'number' && Number.isFinite(raw.desiredRetention) && raw.desiredRetention > 0) {
    desiredRetention = clamp(
      raw.desiredRetention > 1 ? raw.desiredRetention / 100 : raw.desiredRetention,
      0.7,
      0.99,
    );
  }

  return {
    collapsed: Boolean(raw.collapsed ?? false),
    newLimit: asOptionalLimit(raw.baglibNewLimit ?? raw.newLimit),
    reviewLimit: asOptionalLimit(raw.baglibReviewLimit ?? raw.reviewLimit),
    newLimitToday: parseToday(raw.baglibNewLimitToday),
    reviewLimitToday: parseToday(raw.baglibReviewLimitToday),
    desiredRetention,
    emptied: Boolean(raw.baglibEmptied ?? false),
  };
}

export function mergeDeckExtra(
  existingRawJson: string | null | undefined,
  patch: Partial<DeckExtraMeta>,
): string {
  let base: Record<string, unknown> = {};
  if (existingRawJson && existingRawJson.trim()) {
    try {
      const parsed = JSON.parse(existingRawJson);
      if (isRecord(parsed)) base = { ...parsed };
    } catch {
      base = {};
    }
  }

  if (patch.collapsed !== undefined) base.collapsed = Boolean(patch.collapsed);

  if (patch.newLimit !== undefined) {
    if (patch.newLimit === null) delete base.baglibNewLimit;
    else base.baglibNewLimit = clamp(Math.floor(patch.newLimit), 0, 9999);
  }
  if (patch.reviewLimit !== undefined) {
    if (patch.reviewLimit === null) delete base.baglibReviewLimit;
    else base.baglibReviewLimit = clamp(Math.floor(patch.reviewLimit), 0, 9999);
  }
  if (patch.newLimitToday !== undefined) {
    if (patch.newLimitToday === null) delete base.baglibNewLimitToday;
    else {
      base.baglibNewLimitToday = {
        dayKey: patch.newLimitToday.dayKey,
        value: clamp(Math.floor(patch.newLimitToday.value), 0, 9999),
      };
    }
  }
  if (patch.reviewLimitToday !== undefined) {
    if (patch.reviewLimitToday === null) delete base.baglibReviewLimitToday;
    else {
      base.baglibReviewLimitToday = {
        dayKey: patch.reviewLimitToday.dayKey,
        value: clamp(Math.floor(patch.reviewLimitToday.value), 0, 9999),
      };
    }
  }
  if (patch.desiredRetention !== undefined) {
    if (patch.desiredRetention === null) {
      delete base.baglibDesiredRetention;
      delete base.desiredRetention;
    } else {
      const clamped = clamp(patch.desiredRetention, 0.7, 0.99);
      base.baglibDesiredRetention = clamped;
      base.desiredRetention = Math.round(clamped * 100);
    }
  }
  if (patch.emptied !== undefined) {
    if (patch.emptied) base.baglibEmptied = true;
    else delete base.baglibEmptied;
  }

  return JSON.stringify(base);
}

export function parseCollectionOptions(rawInput: unknown): SrsCollectionOptions {
  if (!rawInput) {
    return { ...DEFAULT_COLLECTION_OPTIONS };
  }
  try {
    const parsed =
      typeof rawInput === 'string'
        ? rawInput.trim()
          ? JSON.parse(rawInput)
          : null
        : rawInput;
    if (!isRecord(parsed)) return { ...DEFAULT_COLLECTION_OPTIONS };
    return {
      fsrsEnabled:
        typeof parsed.fsrsEnabled === 'boolean'
          ? parsed.fsrsEnabled
          : DEFAULT_COLLECTION_OPTIONS.fsrsEnabled,
      newCardsIgnoreReviewLimit:
        typeof parsed.newCardsIgnoreReviewLimit === 'boolean'
          ? parsed.newCardsIgnoreReviewLimit
          : DEFAULT_COLLECTION_OPTIONS.newCardsIgnoreReviewLimit,
      limitsStartFromTop:
        typeof parsed.limitsStartFromTop === 'boolean'
          ? parsed.limitsStartFromTop
          : DEFAULT_COLLECTION_OPTIONS.limitsStartFromTop,
      trackSelfAssessment:
        typeof parsed.trackSelfAssessment === 'boolean'
          ? parsed.trackSelfAssessment
          : DEFAULT_COLLECTION_OPTIONS.trackSelfAssessment,
      easyDaysSpreadingEnabled:
        typeof parsed.easyDaysSpreadingEnabled === 'boolean'
          ? parsed.easyDaysSpreadingEnabled
          : DEFAULT_COLLECTION_OPTIONS.easyDaysSpreadingEnabled,
      learnAheadMinutes: (() => {
        const minutes = parsed.learnAheadMinutes == null || parsed.learnAheadMinutes === '' ? NaN : Number(parsed.learnAheadMinutes);
        return Number.isFinite(minutes) && minutes >= 0 ? Math.min(1440, Math.floor(minutes)) : DEFAULT_COLLECTION_OPTIONS.learnAheadMinutes;
      })(),
    };
  } catch {
    return { ...DEFAULT_COLLECTION_OPTIONS };
  }
}

/**
 * Parses an Anki steps string (e.g., `"1m 10m"`, `"30s 10 2h 1d"`) into positive minutes.
 * Returns empty array for empty input (Anki treats empty steps as graduating immediately / disabled).
 */
export function parseAnkiSteps(text: string): { steps: number[]; error?: string } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { steps: [] };
  }
  const tokens = trimmed.split(/[\s,]+/).filter(Boolean);
  const steps: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)\s*(s|m|h|d)?$/i.exec(token);
    if (!match) {
      return { steps: [], error: `Invalid step token "${token}"` };
    }
    const rawNum = Number(match[1]);
    if (!Number.isFinite(rawNum) || rawNum <= 0) {
      return { steps: [], error: `Step duration must be greater than zero` };
    }
    const unit = (match[2] ?? 'm').toLowerCase();
    let minutes = rawNum;
    if (unit === 's') minutes = rawNum / 60;
    else if (unit === 'h') minutes = rawNum * 60;
    else if (unit === 'd') minutes = rawNum * 1440;
    if (minutes > 525_600) {
      return { steps: [], error: `Step duration cannot exceed 365 days` };
    }
    steps.push(Number(minutes.toFixed(4)));
  }
  return { steps };
}

export function formatAnkiSteps(steps: readonly number[]): string {
  if (!steps || steps.length === 0) return '';
  return steps
    .map((minutes) => {
      if (!Number.isFinite(minutes) || minutes <= 0) return '1m';
      if (minutes < 1) {
        const secs = Math.round(minutes * 60);
        if (Math.abs(secs / 60 - minutes) < 0.005 && secs > 0) return `${secs}s`;
        return `${Number(minutes.toFixed(2))}m`;
      }
      if (minutes >= 1440 && Math.abs(minutes % 1440) < 1e-4) {
        return `${Math.round(minutes / 1440)}d`;
      }
      if (minutes >= 60 && Math.abs(minutes % 60) < 1e-4) {
        return `${Math.round(minutes / 60)}h`;
      }
      return `${Number(minutes.toFixed(2))}m`;
    })
    .join(' ');
}

/**
 * Matches Anki's `DisplayOrder.svelte` logic disabling conflicting new-card sort options
 * when gather priority already randomizes notes or cards.
 */
export function getDisabledNewSortOrders(
  gatherPriority: NewCardGatherPriority,
): NewCardSortOrder[] {
  if (gatherPriority === 3) {
    // RANDOM_NOTES: TEMPLATE_THEN_RANDOM and RANDOM_NOTE_THEN_TEMPLATE are redundant
    return [2, 3];
  }
  if (gatherPriority === 4) {
    // RANDOM_CARDS: TEMPLATE_THEN_RANDOM, RANDOM_NOTE_THEN_TEMPLATE, RANDOM_CARD
    return [2, 3, 4];
  }
  return [];
}

/**
 * Converts Anki's Mon..Sun percentages `[1.0, 0.5, 0.0]` into BagLib's Sun..Sat `SrsBalance`.
 * Returns `null` when all days are Normal (1.0) or all are Minimum (0.0), leaving any collection-wide balance intact.
 */
export function easyDaysToBalance(
  percentages: readonly number[] | null | undefined,
  spread = true,
): SrsBalance | null {
  if (!percentages || percentages.length !== 7) return null;
  if (percentages.every((v) => v >= 0.75) || percentages.every((v) => v <= 0.25)) {
    return null;
  }

  const toLoad = (v: number): DayShare => {
    if (v <= 0.25) return 'minimum';
    if (v <= 0.75) return 'reduced';
    return 'normal';
  };

  // Anki order: [0:Mon, 1:Tue, 2:Wed, 3:Thu, 4:Fri, 5:Sat, 6:Sun]
  // JS Date.getDay() / BagLib order: [0:Sun, 1:Mon, 2:Tue, 3:Wed, 4:Thu, 5:Fri, 6:Sat]
  return {
    spread,
    days: [
      toLoad(percentages[6]),
      toLoad(percentages[0]),
      toLoad(percentages[1]),
      toLoad(percentages[2]),
      toLoad(percentages[3]),
      toLoad(percentages[4]),
      toLoad(percentages[5]),
    ],
  };
}

/**
 * Combines `primary` (reviews) and `secondary` (new or interday learning) according to
 * Anki's ReviewMix setting (`0`: interleave proportionally, `1`: after, `2`: before).
 */
export function mixQueues<T>(primary: T[], secondary: T[], mode: ReviewMix): T[] {
  if (secondary.length === 0) return [...primary];
  if (primary.length === 0) return [...secondary];
  if (mode === 2) return [...secondary, ...primary];
  if (mode === 1) return [...primary, ...secondary];

  // Proportional interleave (0: mix with reviews)
  const total = primary.length + secondary.length;
  const out: T[] = [];
  let p = 0;
  let s = 0;
  for (let i = 0; i < total; i++) {
    const expectedSecondary = Math.floor(((i + 1) * secondary.length) / total);
    if (s < expectedSecondary && s < secondary.length) {
      out.push(secondary[s++]);
    } else if (p < primary.length) {
      out.push(primary[p++]);
    } else if (s < secondary.length) {
      out.push(secondary[s++]);
    }
  }
  return out;
}

export interface Sm2CardSnapshot {
  state: 'new' | 'learning' | 'review' | 'relearning';
  scheduledDays: number;
  elapsedDays: number;
  reps: number;
  lapses: number;
  stepIndex: number;
  easeFactor: number;
  lastReviewAt: string | null;
  dueAt: string;
}

export interface Sm2ScheduleResult {
  state: 'new' | 'learning' | 'review' | 'relearning';
  scheduledDays: number;
  elapsedDays: number;
  reps: number;
  lapses: number;
  stepIndex: number;
  easeFactor: number;
  dueAt: string;
}

function addDayBoundaryIso(nowMs: number, days: number, rolloverHour: number): string {
  const safeHour = clamp(Math.floor(rolloverHour), 0, 23);
  const shifted = new Date(nowMs - safeHour * 3_600_000);
  shifted.setHours(0, 0, 0, 0);
  shifted.setDate(shifted.getDate() + Math.max(1, Math.round(days)));
  return new Date(shifted.getTime() + safeHour * 3_600_000).toISOString();
}

/**
 * Pure SM-2 scheduler following Anki's classic algorithm when FSRS is disabled on the preset.
 */
export function scheduleSm2(input: {
  snapshot: Sm2CardSnapshot;
  rating: 1 | 2 | 3 | 4;
  extra: AnkiPresetExtra;
  learningSteps: readonly number[];
  relearningSteps: readonly number[];
  maxInterval: number;
  nowMs: number;
  rolloverHour: number;
}): Sm2ScheduleResult {
  const { snapshot, rating, extra, learningSteps, relearningSteps, maxInterval, nowMs, rolloverHour } = input;
  const maxIvl = Math.max(1, maxInterval);
  const steps = snapshot.state === 'relearning' ? relearningSteps : learningSteps;
  const baseEase = clamp(
    snapshot.state === 'new' || snapshot.easeFactor < 1.3 ? extra.initialEase : snapshot.easeFactor,
    1.3,
    10,
  );
  const elapsedDays = snapshot.lastReviewAt
    ? Math.max(0, Math.floor((nowMs - Date.parse(snapshot.lastReviewAt)) / 86_400_000))
    : 0;

  if (snapshot.state === 'new' || snapshot.state === 'learning' || snapshot.state === 'relearning') {
    const isRelearn = snapshot.state === 'relearning';
    const curStep = clamp(snapshot.stepIndex ?? 0, 0, Math.max(0, steps.length - 1));
    const gradGood = isRelearn
      ? Math.max(extra.minimumLapseInterval, Math.round(snapshot.scheduledDays || extra.minimumLapseInterval))
      : extra.graduatingIntervalGood;
    const gradEasy = isRelearn ? Math.max(gradGood + 1, extra.graduatingIntervalEasy) : extra.graduatingIntervalEasy;

    if (steps.length === 0) {
      const days =
        rating === 1 ? 1 : rating === 2 ? Math.max(1, gradGood) : rating === 3 ? gradGood : gradEasy;
      const clampedDays = Math.min(maxIvl, Math.max(1, days));
      return {
        state: 'review',
        scheduledDays: clampedDays,
        elapsedDays,
        reps: snapshot.reps + 1,
        lapses: snapshot.lapses,
        stepIndex: 0,
        easeFactor: baseEase,
        dueAt: addDayBoundaryIso(nowMs, clampedDays, rolloverHour),
      };
    }

    if (rating === 1) {
      const mins = steps[0] ?? 1;
      return {
        state: isRelearn ? 'relearning' : 'learning',
        scheduledDays: 0,
        elapsedDays,
        reps: snapshot.reps + 1,
        lapses: snapshot.lapses,
        stepIndex: 0,
        easeFactor: baseEase,
        dueAt: new Date(nowMs + mins * 60_000).toISOString(),
      };
    }
    if (rating === 2) {
      const first = steps[curStep] ?? 1;
      const second = steps[curStep + 1];
      const mins = second !== undefined ? (first + second) / 2 : first * 1.5;
      return {
        state: isRelearn ? 'relearning' : 'learning',
        scheduledDays: 0,
        elapsedDays,
        reps: snapshot.reps + 1,
        lapses: snapshot.lapses,
        stepIndex: curStep,
        easeFactor: baseEase,
        dueAt: new Date(nowMs + mins * 60_000).toISOString(),
      };
    }
    if (rating === 4) {
      const clampedDays = Math.min(maxIvl, Math.max(1, gradEasy));
      return {
        state: 'review',
        scheduledDays: clampedDays,
        elapsedDays,
        reps: snapshot.reps + 1,
        lapses: snapshot.lapses,
        stepIndex: 0,
        easeFactor: baseEase,
        dueAt: addDayBoundaryIso(nowMs, clampedDays, rolloverHour),
      };
    }
    // rating === 3 (Good)
    const nextIdx = curStep + 1;
    if (nextIdx < steps.length) {
      const mins = steps[nextIdx];
      return {
        state: isRelearn ? 'relearning' : 'learning',
        scheduledDays: 0,
        elapsedDays,
        reps: snapshot.reps + 1,
        lapses: snapshot.lapses,
        stepIndex: nextIdx,
        easeFactor: baseEase,
        dueAt: new Date(nowMs + mins * 60_000).toISOString(),
      };
    }
    const clampedDays = Math.min(maxIvl, Math.max(1, gradGood));
    return {
      state: 'review',
      scheduledDays: clampedDays,
      elapsedDays,
      reps: snapshot.reps + 1,
      lapses: snapshot.lapses,
      stepIndex: 0,
      easeFactor: baseEase,
      dueAt: addDayBoundaryIso(nowMs, clampedDays, rolloverHour),
    };
  }

  // Review state
  const currentIvl = Math.max(1, snapshot.scheduledDays || 1);
  const daysLate = Math.max(0, elapsedDays - currentIvl);
  const fct = extra.intervalMultiplier;

  if (rating === 1) {
    const lapseIvl = clamp(
      Math.max(extra.minimumLapseInterval, Math.round(currentIvl * extra.lapseMultiplier)),
      extra.minimumLapseInterval,
      maxIvl,
    );
    const nextEase = clamp(baseEase - 0.2, 1.3, 10);
    if (relearningSteps.length > 0) {
      return {
        state: 'relearning',
        scheduledDays: lapseIvl,
        elapsedDays,
        reps: snapshot.reps + 1,
        lapses: snapshot.lapses + 1,
        stepIndex: 0,
        easeFactor: nextEase,
        dueAt: new Date(nowMs + relearningSteps[0] * 60_000).toISOString(),
      };
    }
    return {
      state: 'review',
      scheduledDays: lapseIvl,
      elapsedDays,
      reps: snapshot.reps + 1,
      lapses: snapshot.lapses + 1,
      stepIndex: 0,
      easeFactor: nextEase,
      dueAt: addDayBoundaryIso(nowMs, lapseIvl, rolloverHour),
    };
  }

  const hardIvl = clamp(
    Math.round(currentIvl * extra.hardMultiplier * fct),
    Math.min(maxIvl, currentIvl + 1),
    maxIvl,
  );
  const goodBase = Math.round((currentIvl + daysLate / 2) * baseEase * fct);
  const goodIvl = clamp(goodBase, Math.min(maxIvl, hardIvl + 1), maxIvl);
  const easyIvl = clamp(
    Math.round((currentIvl + daysLate) * baseEase * extra.easyMultiplier * fct),
    Math.min(maxIvl, goodIvl + 1),
    maxIvl,
  );

  if (rating === 2) {
    return {
      state: 'review',
      scheduledDays: hardIvl,
      elapsedDays,
      reps: snapshot.reps + 1,
      lapses: snapshot.lapses,
      stepIndex: 0,
      easeFactor: clamp(baseEase - 0.15, 1.3, 10),
      dueAt: addDayBoundaryIso(nowMs, hardIvl, rolloverHour),
    };
  }
  if (rating === 3) {
    return {
      state: 'review',
      scheduledDays: goodIvl,
      elapsedDays,
      reps: snapshot.reps + 1,
      lapses: snapshot.lapses,
      stepIndex: 0,
      easeFactor: baseEase,
      dueAt: addDayBoundaryIso(nowMs, goodIvl, rolloverHour),
    };
  }
  // rating === 4
  return {
    state: 'review',
    scheduledDays: easyIvl,
    elapsedDays,
    reps: snapshot.reps + 1,
    lapses: snapshot.lapses,
    stepIndex: 0,
    easeFactor: clamp(baseEase + 0.15, 1.3, 10),
    dueAt: addDayBoundaryIso(nowMs, easyIvl, rolloverHour),
  };
}
