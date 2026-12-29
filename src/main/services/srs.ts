import { SRS_BALANCE_SETTING_KEY, readBalance, spreadInterval, type SrsBalance } from '../../shared/srs-balance';
import {
  DEFAULT_COLLECTION_OPTIONS,
  SRS_OPTIONS_SETTING_KEY,
  easyDaysToBalance,
  mixQueues,
  parseCollectionOptions,
  scheduleSm2,
  srsDayKey,
  learnAheadCutoff,
  type AnkiPresetExtra,
  type SrsCollectionOptions,
} from '../../shared/srs-options';
import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { createEmptyCard, fsrs, generatorParameters, State, type Card, type FSRS } from 'ts-fsrs';
import {
  getSrsDayBounds,
  parseFilteredSearch,
  SRS_ROLLOVER_SETTING_KEY,
  validateReview,
  type CardInfoData,
  type CustomStudyInput,
  type DeckItem,
  type DeckOverviewData,
  type DeckTreeNode,
  type GradeReviewInput,
  type LeechAlert,
  type StudiedTodayStats,
  type PropOperator,
  type ReviewCard,
  type ReviewQueue,
  type SrsCardState,
  type SrsEntryKind,
  type SrsPreset,
} from '../../shared/srs';
import { DeckRepository } from '../database/repositories/deck.repository';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';
import { MEMORIZATION_DECK_ID } from '../database/migrations/031_decks_and_scheduler';

interface Schedule {
  knowledge_id: string;
  state: SrsCardState;
  due_at: string;
  stability: number | null;
  difficulty: number | null;
  reps: number;
  lapses: number;
  last_review: string | null;
  learning_step?: number;
  buried_until?: string | null;
  new_position?: number | null;
  desired_retention?: number | null;
}

interface JoinedCardRow extends Schedule {
  questionKind: ReviewCard['questionKind'];
  payloadJson: string | null;
  cardRevision: number;
  front: string;
  back: string;
  sourceKind: ReviewCard['sourceKind'];
  sourceRef: string | null;
  sourceLabel: string | null;
  language: string | null;
  workId: string | null;
  createdAt: string;
  noteId: string | null;
  ord: number | null;
  deckId?: string | null;
  deckPosition?: number;
}

const states: SrsCardState[] = ['new', 'learning', 'review', 'relearning'];
const revision = (row: Schedule) => JSON.stringify([row.state, row.due_at, row.reps, row.last_review]);

function compareProp(actual: number, op: PropOperator, expected: number): boolean {
  switch (op) {
    case '<':
      return actual < expected;
    case '<=':
      return actual <= expected;
    case '>':
      return actual > expected;
    case '>=':
      return actual >= expected;
    case '=':
      return Math.abs(actual - expected) < 1e-6;
  }
}

/** REV-11: one answer as it was before and after, so that a wrong press can be taken back exactly. */
interface GradeUndo {
  id: string;
  logId: string;
  /** Scheduling rows of the card and of the siblings the answer buried. */
  before: Array<Record<string, unknown>>;
  after: Array<Record<string, unknown>>;
  leechTagId: string | null;
  attemptId: string | null;
  deckId: string | null;
}
const MAX_UNDO = 50;
/** Kept as long as the app runs: a service lives for one call only. */
const gradeUndos = new WeakMap<Database, GradeUndo[]>();

const CUSTOM_STUDY_DECK_SETTING = 'srs.customStudyDeck.v1';

export class SrsService {
  private deckRepo: DeckRepository;
  private settings: SqliteSettingsRepository;
  private schedulerCache = new Map<string, { key: string; instance: FSRS }>();
  private defaultScheduler = fsrs({ enable_fuzz: false });
  private balance: { options: SrsBalance; loads: Map<number, number>; weekday: number } | null = null;
  private balanceLoads: { dayStartMs: number; loads: Map<number, number>; weekday: number } | null = null;

  constructor(
    private db: Database,
    private clock: () => Date = () => new Date()
  ) {
    this.deckRepo = new DeckRepository(db);
    this.settings = new SqliteSettingsRepository(db);
  }

  private hasDeckTables(): boolean {
    return Boolean(
      this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='deck'").get()
    );
  }

  private hasExtendedLogCols(): boolean {
    try {
      return Boolean(
        this.db.prepare("SELECT 1 FROM pragma_table_info('srs_review_log') WHERE name='entry_kind'").get()
      );
    } catch {
      return false;
    }
  }

  private hasExtendedStateCols(): boolean {
    try {
      return Boolean(
        this.db.prepare("SELECT 1 FROM pragma_table_info('srs_state') WHERE name='learning_step'").get()
      );
    } catch {
      return false;
    }
  }

  private hasNoteCols(): boolean {
    try {
      return Boolean(
        this.db.prepare("SELECT 1 FROM pragma_table_info('card_detail') WHERE name='note_id'").get()
      );
    } catch {
      return false;
    }
  }

  private activeKnowledge(): string {
    const columns = this.db.prepare('PRAGMA table_info(knowledge)').all() as { name: string }[];
    return columns.some(column => column.name === 'deleted_at') ? ' AND k.deleted_at IS NULL' : '';
  }

  getRolloverHour(): number {
    try {
      const raw = this.settings.get<number | string>(SRS_ROLLOVER_SETTING_KEY, 4);
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.min(23, Math.max(0, Math.floor(n)));
    } catch {}
    return 4;
  }

  getCollectionOptions(): SrsCollectionOptions {
    try {
      return parseCollectionOptions(this.settings.get<unknown>(SRS_OPTIONS_SETTING_KEY, null));
    } catch {
      return { ...DEFAULT_COLLECTION_OPTIONS };
    }
  }

  setCollectionOptions(patch: Partial<SrsCollectionOptions>): SrsCollectionOptions {
    const next = parseCollectionOptions({ ...this.getCollectionOptions(), ...(patch ?? {}) });
    this.settings.set(SRS_OPTIONS_SETTING_KEY, next);
    return next;
  }

  /** KEY-519: spreading of due dates and easy days; off until the user turns it on. */
  getBalance(): SrsBalance {
    try { return readBalance(this.settings.get<unknown>(SRS_BALANCE_SETTING_KEY, null)); } catch { return readBalance(null); }
  }

  setBalance(value: unknown): SrsBalance {
    const balance = readBalance(value);
    this.settings.set(SRS_BALANCE_SETTING_KEY, balance);
    return balance;
  }

  private getReviewLoads(dayStart: Date): { loads: Map<number, number>; weekday: number } {
    const dayStartMs = dayStart.getTime();
    if (this.balanceLoads && this.balanceLoads.dayStartMs === dayStartMs) {
      return { loads: this.balanceLoads.loads, weekday: this.balanceLoads.weekday };
    }
    const loads = new Map<number, number>();
    const rows = this.db
      .prepare(`SELECT due_at FROM srs_state WHERE state = 'review' AND due_at >= ?`)
      .all(dayStart.toISOString()) as { due_at: string }[];
    for (const row of rows) {
      const day = Math.floor((Date.parse(row.due_at) - dayStartMs) / 86_400_000);
      loads.set(day, (loads.get(day) ?? 0) + 1);
    }
    this.balanceLoads = { dayStartMs, loads, weekday: dayStart.getDay() };
    return { loads, weekday: dayStart.getDay() };
  }

  /** How many cards are due on each day from today, and today's weekday; read once for a queue or an answer. */
  private loadBalance(dayStart: Date): void {
    this.balanceLoads = null;
    const balance = this.getBalance();
    this.balance = null;
    if (!balance.spread) return;
    const { loads, weekday } = this.getReviewLoads(dayStart);
    this.balance = { options: balance, loads, weekday };
  }

  /** The answer's card on the day with the most room. Learning steps and short intervals stay as they are. */
  private spread(
    next: Card,
    before: Schedule,
    maximum: number,
    easyDaysPercentages?: readonly number[] | null,
    spreadEasyDays = true,
    dayStart?: Date,
  ): Card {
    const presetBalance = easyDaysToBalance(easyDaysPercentages, spreadEasyDays);
    let activeOptions: SrsBalance | null = null;
    let loads: Map<number, number> | null = null;
    let weekday = 0;

    if (presetBalance && presetBalance.spread && dayStart) {
      activeOptions = presetBalance;
      const computed = this.getReviewLoads(dayStart);
      loads = computed.loads;
      weekday = computed.weekday;
    } else if (this.balance) {
      activeOptions = this.balance.options;
      loads = this.balance.loads;
      weekday = this.balance.weekday;
    }

    if (!activeOptions || !activeOptions.spread || !loads || next.state !== State.Review || next.scheduled_days < 2.5) {
      return next;
    }
    const last =
      before.state === 'review' && before.last_review
        ? Math.round((Date.parse(before.due_at) - Date.parse(before.last_review)) / 86_400_000)
        : undefined;
    const days = spreadInterval(next.scheduled_days, {
      balance: activeOptions,
      maximum,
      loads,
      weekday,
      floor: last,
    });
    if (days === next.scheduled_days) return next;
    return { ...next, scheduled_days: days, due: new Date(next.due.getTime() + (days - next.scheduled_days) * 86_400_000) };
  }

  setRolloverHour(hour: number): number {
    const valid = Number.isFinite(Number(hour)) ? Math.min(23, Math.max(0, Math.floor(Number(hour)))) : 4;
    this.settings.set(SRS_ROLLOVER_SETTING_KEY, valid);
    return valid;
  }

  /**
   * Clears expired burials when a day rollover has passed.
   */
  private clearExpiredBurials(now: Date, dayStart: Date, rolloverHour: number): void {
    if (!this.hasExtendedStateCols()) return;
    const nowIso = now.toISOString();
    this.db
      .prepare(`UPDATE srs_state SET buried_until = NULL WHERE buried_until IS NOT NULL AND buried_until <= ?`)
      .run(nowIso);

    // If rollover hour was switched to midnight (0), any card buried yesterday for 04:00 today
    // has already crossed midnight rollover and should be unburied.
    if (rolloverHour === 0) {
      const fourAmTodayIso = new Date(dayStart.getTime() + 4 * 3600_000).toISOString();
      this.db
        .prepare(`UPDATE srs_state SET buried_until = NULL WHERE buried_until IS NOT NULL AND buried_until <= ?`)
        .run(fourAmTodayIso);
    }
  }

  private getEffectiveRetentionForDeck(deckId: string | null | undefined, preset: SrsPreset): number {
    if (!this.hasDeckTables() || !deckId) return preset.desiredRetention;
    const allDecks = this.deckRepo.listDecks();
    const byId = new Map(allDecks.map((d) => [d.id, d]));
    let curId: string | null = deckId;
    const seen = new Set<string>();
    while (curId && !seen.has(curId)) {
      seen.add(curId);
      const d = byId.get(curId);
      if (!d) break;
      if (d.limitsOverride?.desiredRetention !== null && d.limitsOverride?.desiredRetention !== undefined) {
        return d.limitsOverride.desiredRetention;
      }
      curId = d.parentId;
    }
    return preset.desiredRetention;
  }

  private getSchedulerForPreset(preset: SrsPreset, retentionOverride?: number): FSRS {
    const retention = retentionOverride ?? preset.desiredRetention;
    const cacheKey = `${preset.id}:${retention.toFixed(4)}:${preset.updatedAt}`;
    const cached = this.schedulerCache.get(cacheKey);
    if (cached && cached.key === cacheKey) {
      return cached.instance;
    }

    const learnSteps = preset.learnSteps.map(m => `${m}m` as `${number}m`);
    const relearnSteps = preset.relearnSteps.map(m => `${m}m` as `${number}m`);

    const params = generatorParameters({
      enable_fuzz: false,
      enable_short_term: learnSteps.length > 0 || relearnSteps.length > 0,
      learning_steps: learnSteps,
      relearning_steps: relearnSteps,
      request_retention: retention,
      maximum_interval: preset.maximumInterval,
      ...(preset.fsrsParams && preset.fsrsParams.length === 21 ? { w: preset.fsrsParams } : {}),
    });

    const instance = fsrs(params);
    this.schedulerCache.set(cacheKey, { key: cacheKey, instance });
    return instance;
  }

  private getPrimaryDeckForCard(cardId: string, preferredDeckId?: string | null): string | null {
    if (!this.hasDeckTables()) return null;
    if (preferredDeckId) {
      const deck = this.deckRepo.getDeck(preferredDeckId);
      if (deck && deck.kind === 'normal') {
        const inDeck = this.db
          .prepare(`SELECT 1 FROM deck_card WHERE deck_id = ? AND knowledge_id = ?`)
          .get(preferredDeckId, cardId);
        if (inDeck) return preferredDeckId;
      }
    }
    const row = this.db
      .prepare(
        `SELECT deck_id FROM deck_card
         WHERE knowledge_id = ?
         ORDER BY CASE WHEN deck_id = 'memorization' THEN 1 ELSE 0 END ASC, added_at ASC
         LIMIT 1`
      )
      .get(cardId) as { deck_id: string } | undefined;
    return row?.deck_id ?? null;
  }

  private getSchedulerForCard(cardId: string, preferredDeckId?: string | null): {
    scheduler: FSRS;
    preset: SrsPreset;
    effectiveRetention: number;
  } {
    if (!this.hasDeckTables()) {
      const fallbackPreset: SrsPreset = {
        id: 'default',
        name: 'Default',
        learnSteps: [1, 10],
        relearnSteps: [10],
        newPerDay: 20,
        reviewsPerDay: 200,
        desiredRetention: 0.9,
        maximumInterval: 36500,
        buryNew: false,
        buryReviews: false,
        buryInterday: false,
        leechThreshold: 8,
        leechAction: 'tag',
        newOrder: 'position',
        fsrsParams: null,
        ankiId: null,
        ankiExtra: null,
        createdAt: '',
        updatedAt: '',
      };
      return { scheduler: this.defaultScheduler, preset: fallbackPreset, effectiveRetention: 0.9 };
    }
    const deckId = this.getPrimaryDeckForCard(cardId, preferredDeckId);
    const preset = this.deckRepo.getEffectivePresetForDeck(deckId);
    const effectiveRetention = this.getEffectiveRetentionForDeck(deckId, preset);
    return {
      scheduler: this.getSchedulerForPreset(preset, effectiveRetention),
      preset,
      effectiveRetention,
    };
  }

  private computeNextCard(
    row: Schedule,
    card: Card,
    rating: 1 | 2 | 3 | 4,
    now: Date,
    dayStart: Date,
    rolloverHour: number,
    scheduler: FSRS,
    preset: SrsPreset,
    collectionOptions: SrsCollectionOptions,
  ): Card {
    const extra: AnkiPresetExtra = preset.extra ?? {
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
      buryNew: preset.buryNew,
      buryReviews: preset.buryReviews,
      buryInterdayLearning: preset.buryInterday,
      newInsertionOrder: preset.newOrder === 'random' ? 1 : 0,
      graduatingIntervalGood: 1,
      graduatingIntervalEasy: 4,
      initialEase: 2.5,
      minimumLapseInterval: 1,
      lapseMultiplier: 0,
      newGatherPriority: 0,
      newSortOrder: 0,
      newMix: 1,
      interdayLearningMix: 0,
      reviewOrder: 0,
      easyMultiplier: 1.3,
      hardMultiplier: 1.2,
      intervalMultiplier: 1.0,
      historicalRetention: 0.9,
      ignoreRevlogsBeforeDate: '',
      easyDaysPercentages: [1, 1, 1, 1, 1, 1, 1],
      paramSearch: '',
    };

    let rawNext: Card;
    if (collectionOptions.fsrsEnabled) {
      rawNext = scheduler.next(card, now, rating).card;
    } else {
      const prevScheduledDays =
        row.state === 'relearning'
          ? Math.max(1, Math.round(row.stability ?? 1))
          : row.state === 'review' && row.last_review
          ? Math.max(1, Math.round((Date.parse(row.due_at) - Date.parse(row.last_review)) / 86_400_000))
          : 0;
      const easeFactor =
        row.state === 'new' || !row.difficulty || row.difficulty < 1.3
          ? extra.initialEase
          : row.difficulty;
      const sm2Res = scheduleSm2({
        snapshot: {
          state: (row.state === 'suspended' ? 'review' : row.state) as 'new' | 'learning' | 'review' | 'relearning',
          scheduledDays: prevScheduledDays,
          elapsedDays: 0,
          reps: row.reps,
          lapses: row.lapses,
          stepIndex: row.learning_step ?? 0,
          easeFactor,
          lastReviewAt: row.last_review,
          dueAt: row.due_at,
        },
        rating,
        extra,
        learningSteps: preset.learnSteps,
        relearningSteps: preset.relearnSteps,
        maxInterval: preset.maximumInterval,
        nowMs: now.getTime(),
        rolloverHour,
      });
      rawNext = {
        ...card,
        state: Math.max(0, states.indexOf(sm2Res.state)) as State,
        due: new Date(sm2Res.dueAt),
        scheduled_days: sm2Res.scheduledDays,
        elapsed_days: sm2Res.elapsedDays,
        reps: sm2Res.reps,
        lapses: sm2Res.lapses,
        learning_steps: sm2Res.stepIndex,
        stability: sm2Res.scheduledDays,
        difficulty: sm2Res.easeFactor,
        last_review: now,
      };
    }

    return this.spread(
      rawNext,
      row,
      preset.maximumInterval,
      extra.easyDaysPercentages,
      collectionOptions.easyDaysSpreadingEnabled,
      dayStart,
    );
  }

  /**
   * Reconstructs the FSRS Card from `srs_state`, using `srs_state.learning_step` directly.
   */
  private cardFor(row: Schedule, now: Date): Card {
    const stateIdx = Math.max(0, states.indexOf(row.state));
    let card: Card = {
      ...createEmptyCard(now),
      due: new Date(row.due_at),
      state: stateIdx as State,
      stability: row.stability ?? 0,
      difficulty: row.difficulty ?? 0,
      reps: row.reps,
      lapses: row.lapses,
      learning_steps: row.learning_step ?? 0,
      last_review: row.last_review ? new Date(row.last_review) : undefined,
    };

    const previous = this.db
      .prepare(
        `SELECT state_before FROM srs_review_log
         WHERE knowledge_id = ?
         ORDER BY reviewed_at DESC, rowid DESC LIMIT 1`
      )
      .get(row.knowledge_id) as { state_before: string | null } | undefined;

    if (previous?.state_before) {
      try {
        const saved = JSON.parse(previous.state_before).after as Card | undefined;
        if (saved && saved.reps === row.reps && new Date(saved.due).toISOString() === row.due_at) {
          card = {
            ...saved,
            state: card.state,
            learning_steps: row.learning_step ?? saved.learning_steps ?? 0,
            due: new Date(saved.due),
            last_review: saved.last_review ? new Date(saved.last_review) : undefined,
          };
        }
      } catch {}
    }
    return card;
  }

  /** KEY-234 follow-up: the review screen shows the real next interval for each rating, not fixed guesses. */
  private intervals(
    row: Schedule,
    now: Date,
    dayStart: Date,
    rolloverHour: number,
    scheduler: FSRS,
    preset: SrsPreset,
    collectionOptions: SrsCollectionOptions,
  ): Partial<Record<1 | 2 | 3 | 4, number>> {
    const card = this.cardFor(row, now);
    const result: Partial<Record<1 | 2 | 3 | 4, number>> = {};
    for (const rating of [1, 2, 3, 4] as const) {
      const next = this.computeNextCard(
        row,
        card,
        rating,
        now,
        dayStart,
        rolloverHour,
        scheduler,
        preset,
        collectionOptions,
      );
      result[rating] = Math.max(
        1,
        Math.round((next.due.getTime() - now.getTime()) / 60000),
      );
    }
    return result;
  }

  private toReviewCard(
    row: JoinedCardRow,
    now: Date,
    preferredDeckId?: string | null,
    dayStart?: Date,
    rolloverHour?: number,
    collectionOptions?: SrsCollectionOptions,
  ): ReviewCard {
    const rh = rolloverHour ?? this.getRolloverHour();
    const ds = dayStart ?? getSrsDayBounds(now, rh).dayStart;
    const opts = collectionOptions ?? this.getCollectionOptions();
    const { scheduler, preset } = this.getSchedulerForCard(row.knowledge_id, preferredDeckId ?? row.deckId);
    return {
      id: row.knowledge_id,
      questionKind: row.questionKind,
      payload: row.payloadJson ? JSON.parse(row.payloadJson) : null,
      cardRevision: row.cardRevision,
      front: row.front,
      back: row.back,
      sourceKind: row.sourceKind,
      sourceRef: row.sourceRef,
      sourceLabel: row.sourceLabel,
      language: row.language,
      workId: row.workId,
      createdAt: row.createdAt,
      memorizing: row.state !== 'suspended',
      noteId: row.noteId,
      ord: row.ord,
      state: row.state,
      lapses: row.lapses,
      reps: row.reps,
      learningStep: row.learning_step ?? 0,
      buriedUntil: row.buried_until ?? null,
      deckId: preferredDeckId ?? row.deckId ?? null,
      revision: revision(row),
      intervals: this.intervals(row, now, ds, rh, scheduler, preset, opts),
    };
  }

  /**
   * Ensures any active card in `srs_state` that has no `deck_card` entry (for example in raw-SQL tests)
   * is linked into the built-in Memorization deck so deck-based queue gathering includes it.
   */
  private syncOrphanSrsCardsToMemorizationDeck(nowIso: string): void {
    if (!this.hasDeckTables()) return;
    const orphans = this.db
      .prepare(
        `SELECT s.knowledge_id
         FROM srs_state s
         JOIN knowledge k ON k.id = s.knowledge_id
         LEFT JOIN deck_card dc ON dc.knowledge_id = s.knowledge_id
         WHERE dc.knowledge_id IS NULL AND s.state <> 'suspended'${this.activeKnowledge()}`
      )
      .all() as Array<{ knowledge_id: string }>;

    if (orphans.length > 0) {
      this.deckRepo.ensureMemorizationDeck();
      const maxPos = (
        this.db
          .prepare(`SELECT COALESCE(MAX(position), 0) AS maxPos FROM deck_card WHERE deck_id = ?`)
          .get(MEMORIZATION_DECK_ID) as { maxPos: number }
      ).maxPos;
      let pos = maxPos;
      const insert = this.db.prepare(
        `INSERT OR IGNORE INTO deck_card (deck_id, knowledge_id, position, added_at) VALUES (?, ?, ?, ?)`
      );
      for (const o of orphans) {
        pos += 1;
        insert.run(MEMORIZATION_DECK_ID, o.knowledge_id, pos, nowIso);
      }
    }
  }

  /**
   * Computes how many New cards and how many Review cards were already studied today
   * within a set of deck IDs.
   */
  private getDoneTodayForDecks(
    deckIds: string[],
    dayStartIso: string,
    dayEndIso: string
  ): { newDone: number; reviewsDone: number } {
    if (deckIds.length === 0) return { newDone: 0, reviewsDone: 0 };
    const placeholders = deckIds.map(() => '?').join(',');

    // New cards introduced today: cards in these decks that have an entry_kind='learn' review today
    // where their state before that review was 'new' (or first learn review since last reset)
    // and whose current state is no longer 'new' (not subsequently Forgotten).
    const newDone = (
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT r.knowledge_id) AS count
           FROM srs_review_log r
           JOIN deck_card dc ON dc.knowledge_id = r.knowledge_id
           JOIN srs_state s ON s.knowledge_id = r.knowledge_id
           JOIN knowledge k ON k.id = r.knowledge_id
           WHERE dc.deck_id IN (${placeholders})
             AND r.reviewed_at >= ? AND r.reviewed_at < ?
             AND r.entry_kind = 'learn' AND r.rating >= 1
             AND s.state <> 'new'
             AND (r.state_before LIKE '%"state":0%' OR r.state_before IS NULL)
             ${this.activeKnowledge()}`
        )
        .get(...deckIds, dayStartIso, dayEndIso) as { count: number }
    ).count;

    const reviewsDone = (
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT r.knowledge_id) AS count
           FROM srs_review_log r
           JOIN deck_card dc ON dc.knowledge_id = r.knowledge_id
           JOIN knowledge k ON k.id = r.knowledge_id
           WHERE dc.deck_id IN (${placeholders})
             AND r.reviewed_at >= ? AND r.reviewed_at < ?
             AND r.entry_kind = 'review' AND r.rating >= 1
             ${this.activeKnowledge()}`
        )
        .get(...deckIds, dayStartIso, dayEndIso) as { count: number }
    ).count;

    return { newDone, reviewsDone };
  }

  /** REV-08: how many cards a practice deck with this search would hold. */
  countSearch(search: string): number {
    if (!search.trim()) return 0;
    const now = this.clock();
    const { dayStart, dayEnd } = getSrsDayBounds(now, this.getRolloverHour());
    return this.evaluateFilteredDeck({ id: 'count', filterSearch: search, filterLimit: 100_000, filterOrder: 'due' } as DeckItem, now, dayStart, dayEnd).cards.length;
  }

  /**
   * Evaluates a filtered deck's search query live without moving cards or writing `deck_card`.
   */
  private evaluateFilteredDeck(
    deck: DeckItem,
    now: Date,
    dayStart: Date,
    dayEnd: Date
  ): {
    cards: JoinedCardRow[];
    newCount: number;
    learningCount: number;
    dueCount: number;
    buriedCount: number;
    buriedNewCount: number;
    buriedLearnCount: number;
    buriedDueCount: number;
  } {
    if (deck.limitsOverride?.emptied) {
      return {
        cards: [],
        newCount: 0,
        learningCount: 0,
        dueCount: 0,
        buriedCount: 0,
        buriedNewCount: 0,
        buriedLearnCount: 0,
        buriedDueCount: 0,
      };
    }
    const clauses = parseFilteredSearch(deck.filterSearch || '');
    const includeSuspended = clauses.some(c => c.kind === 'is_suspended');
    const includeBuried = clauses.some(c => c.kind === 'is_buried');
    const nowIso = now.toISOString();
    const dayStartIso = dayStart.toISOString();
    const dayEndIso = dayEnd.toISOString();
    const noteCols = this.hasNoteCols()
      ? 'c.note_id AS noteId, c.ord AS ord'
      : 'NULL AS noteId, NULL AS ord';

    const allRows = this.db
      .prepare(
        `SELECT s.*, c.question_kind AS questionKind, c.payload_json AS payloadJson,
           (SELECT COALESCE(MAX(revision),0) FROM entity_version WHERE entity_type='knowledge' AND entity_id=k.id) AS cardRevision,
           c.front, c.back, c.source_kind AS sourceKind, c.source_ref AS sourceRef,
           c.source_label AS sourceLabel, c.language, k.work_id AS workId, k.created_at AS createdAt,
           ${noteCols}
         FROM srs_state s
         JOIN knowledge k ON k.id = s.knowledge_id
         JOIN card_detail c ON c.knowledge_id = k.id
         WHERE 1=1 ${this.activeKnowledge()}`
      )
      .all() as JoinedCardRow[];

    // Preload tags per card if any tag clause is present
    const hasTagClause = clauses.some(c => c.kind === 'tag');
    const cardTags = new Map<string, Set<string>>();
    if (hasTagClause) {
      const tagRows = this.db
        .prepare(
          `SELECT kt.knowledge_id, LOWER(t.name) AS name, LOWER(kt.tag_id) AS tagId
           FROM knowledge_tag kt
           LEFT JOIN tag t ON t.id = kt.tag_id`
        )
        .all() as Array<{ knowledge_id: string; name: string | null; tagId: string }>;
      for (const tr of tagRows) {
        const set = cardTags.get(tr.knowledge_id) ?? new Set<string>();
        if (tr.name) set.add(tr.name);
        if (tr.tagId) set.add(tr.tagId);
        cardTags.set(tr.knowledge_id, set);
      }
    }

    // Preload deck memberships if any deck clause is present
    const deckClauses = clauses.filter(c => c.kind === 'deck');
    const matchingDeckCardIds = new Map<string, Set<string>>();
    if (deckClauses.length > 0) {
      const allDecks = this.deckRepo.listDecks();
      for (const dc of deckClauses) {
        const targetName = (dc.strValue || '').toLowerCase();
        const matchedDeckIds = allDecks
          .filter(
            d =>
              d.name.toLowerCase() === targetName ||
              d.fullName.toLowerCase() === targetName ||
              d.fullName.toLowerCase().startsWith(`${targetName}::`)
          )
          .map(d => d.id);
        const cardSet = new Set<string>();
        if (matchedDeckIds.length > 0) {
          const ph = matchedDeckIds.map(() => '?').join(',');
          const rows = this.db
            .prepare(`SELECT knowledge_id FROM deck_card WHERE deck_id IN (${ph})`)
            .all(...matchedDeckIds) as Array<{ knowledge_id: string }>;
          for (const r of rows) cardSet.add(r.knowledge_id);
        }
        matchingDeckCardIds.set(targetName, cardSet);
      }
    }

    // Preload recent review logs if any `rated:` clause is present
    const ratedClauses = clauses.filter((c) => c.kind === 'rated');
    const ratedCardIds = new Map<string, Set<string>>();
    if (ratedClauses.length > 0) {
      for (const rc of ratedClauses) {
        const days = Math.max(1, Math.floor(rc.numValue ?? 1));
        const cutoffIso = new Date(now.getTime() - days * 86_400_000).toISOString();
        const key = `${days}:${rc.gradeFilter ?? 0}`;
        if (!ratedCardIds.has(key)) {
          const rows = (
            rc.gradeFilter
              ? this.db
                  .prepare(
                    `SELECT DISTINCT knowledge_id FROM srs_review_log WHERE reviewed_at >= ? AND rating = ?`,
                  )
                  .all(cutoffIso, rc.gradeFilter)
              : this.db
                  .prepare(`SELECT DISTINCT knowledge_id FROM srs_review_log WHERE reviewed_at >= ?`)
                  .all(cutoffIso)
          ) as Array<{ knowledge_id: string }>;
          ratedCardIds.set(key, new Set(rows.map((r) => r.knowledge_id)));
        }
      }
    }

    // If preview mode (filterReschedule === false), exclude cards already answered in this filtered run
    let previewedIds = new Set<string>();
    if (!deck.filterReschedule && this.hasExtendedLogCols()) {
      const runStartIso =
        deck.updatedAt && deck.updatedAt <= nowIso && deck.updatedAt > dayStartIso
          ? deck.updatedAt
          : dayStartIso;
      const doneRows = this.db
        .prepare(
          `SELECT DISTINCT knowledge_id FROM srs_review_log
           WHERE entry_kind = 'filtered' AND reviewed_at >= ? AND reviewed_at < ?`
        )
        .all(runStartIso, dayEndIso) as Array<{ knowledge_id: string }>;
      previewedIds = new Set(doneRows.map(r => r.knowledge_id));
    }

    const retrievabilityMap = new Map<string, number>();

    const matched = allRows.filter(row => {
      if (previewedIds.has(row.knowledge_id)) return false;

      const isBuried = Boolean(row.buried_until && row.buried_until > nowIso);
      const isSuspended = row.state === 'suspended';

      if (!includeSuspended && isSuspended) return false;
      if (!includeBuried && isBuried) return false;

      for (const clause of clauses) {
        switch (clause.kind) {
          case 'is_due': {
            if (isSuspended || isBuried) return false;
            if (row.state === 'new') return false;
            if (row.due_at > nowIso) return false;
            break;
          }
          case 'is_new': {
            if (row.state !== 'new') return false;
            break;
          }
          case 'is_learn': {
            if (row.state !== 'learning' && row.state !== 'relearning') return false;
            break;
          }
          case 'is_review': {
            if (row.state !== 'review') return false;
            break;
          }
          case 'is_suspended': {
            if (!isSuspended) return false;
            break;
          }
          case 'is_buried': {
            if (!isBuried) return false;
            break;
          }
          case 'is_lapsed': {
            if ((row.lapses ?? 0) <= 0) return false;
            break;
          }
          case 'prop_r': {
            if (row.state === 'new' || !row.stability || row.stability <= 0 || !row.last_review) {
              return false;
            }
            const elapsedDays = Math.max(
              0,
              (now.getTime() - Date.parse(row.last_review)) / 86_400_000
            );
            const r = this.defaultScheduler.forgetting_curve(elapsedDays, row.stability);
            retrievabilityMap.set(row.knowledge_id, r);
            if (!compareProp(r, clause.op!, clause.numValue!)) return false;
            break;
          }
          case 'prop_d': {
            if (row.difficulty === null || row.difficulty === undefined) return false;
            if (!compareProp(row.difficulty, clause.op!, clause.numValue!)) return false;
            break;
          }
          case 'prop_due': {
            if (row.state === 'new') return false;
            const daysUntilDue = (Date.parse(row.due_at) - dayStart.getTime()) / 86_400_000;
            if (!compareProp(daysUntilDue, clause.op!, clause.numValue!)) return false;
            break;
          }
          case 'added': {
            const days = Math.max(0, clause.numValue ?? 1);
            const cutoffMs = now.getTime() - days * 86_400_000;
            if (Date.parse(row.createdAt) < cutoffMs) return false;
            break;
          }
          case 'rated': {
            const key = `${Math.max(1, Math.floor(clause.numValue ?? 1))}:${clause.gradeFilter ?? 0}`;
            const set = ratedCardIds.get(key);
            if (!set || !set.has(row.knowledge_id)) return false;
            break;
          }
          case 'deck': {
            const target = (clause.strValue || '').toLowerCase();
            const set = matchingDeckCardIds.get(target);
            if (!set || !set.has(row.knowledge_id)) return false;
            break;
          }
          case 'tag': {
            const target = (clause.strValue || '').toLowerCase();
            const tags = cardTags.get(row.knowledge_id);
            if (!tags || !tags.has(target)) return false;
            break;
          }
          case 'source': {
            const target = clause.strValue || '';
            if (row.sourceKind.toLowerCase() !== target) return false;
            break;
          }
          case 'text': {
            const term = (clause.strValue || '').toLowerCase();
            if (
              !row.front.toLowerCase().includes(term) &&
              !row.back.toLowerCase().includes(term) &&
              !(row.sourceLabel || '').toLowerCase().includes(term)
            ) {
              return false;
            }
            break;
          }
        }
      }
      return true;
    });

    // Order matched cards
    const order = deck.filterOrder || 'due';
    if (order === 'retrievability_asc') {
      matched.sort((a, b) => {
        const ra =
          retrievabilityMap.get(a.knowledge_id) ??
          (a.stability && a.last_review
            ? this.defaultScheduler.forgetting_curve(
                Math.max(0, (now.getTime() - Date.parse(a.last_review)) / 86_400_000),
                a.stability
              )
            : 1);
        const rb =
          retrievabilityMap.get(b.knowledge_id) ??
          (b.stability && b.last_review
            ? this.defaultScheduler.forgetting_curve(
                Math.max(0, (now.getTime() - Date.parse(b.last_review)) / 86_400_000),
                b.stability
              )
            : 1);
        return ra - rb || a.due_at.localeCompare(b.due_at);
      });
    } else if (order === 'lapses_desc') {
      matched.sort((a, b) => b.lapses - a.lapses || a.due_at.localeCompare(b.due_at));
    } else if (order === 'added') {
      matched.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } else {
      matched.sort((a, b) => a.due_at.localeCompare(b.due_at) || a.knowledge_id.localeCompare(b.knowledge_id));
    }

    const limited = matched.slice(0, deck.filterLimit ?? 100);
    let newCount = 0;
    let learningCount = 0;
    let dueCount = 0;
    for (const c of limited) {
      if (c.state === 'new') newCount += 1;
      else if (c.state === 'learning' || c.state === 'relearning') learningCount += 1;
      else dueCount += 1;
    }

    return {
      cards: limited.map(c => ({ ...c, deckId: deck.id })),
      newCount,
      learningCount,
      dueCount,
      buriedCount: 0,
      buriedNewCount: 0,
      buriedLearnCount: 0,
      buriedDueCount: 0,
    };
  }

  /**
   * What every deck of one request shares. Loaded once and only for the decks that are asked for, so the
   * deck tree does not read every card and every daily limit again for each deck.
   */
  private normalDeckSnapshot(now: Date, dayStart: Date, dayEnd: Date) {
    const nowIso = now.toISOString();
    const dayStartIso = dayStart.toISOString();
    const dayEndIso = dayEnd.toISOString();
    const rolloverHour = this.getRolloverHour();
    const todayKey = srsDayKey(now.getTime(), rolloverHour);
    const collectionOptions = this.getCollectionOptions();

    this.syncOrphanSrsCardsToMemorizationDeck(nowIso);

    const allDecks = this.deckRepo.listDecks().filter(d => d.kind === 'normal');
    const byId = new Map(allDecks.map(d => [d.id, d]));
    const childrenMap = new Map<string | null, DeckItem[]>();
    for (const d of allDecks) {
      const list = childrenMap.get(d.parentId) ?? [];
      list.push(d);
      childrenMap.set(d.parentId, list);
    }

    const lazy = <T>(load: (id: string) => T) => {
      const values = new Map<string, T>();
      return (id: string): T => {
        if (!values.has(id)) values.set(id, load(id));
        return values.get(id)!;
      };
    };
    const subtreeIds = lazy((id: string): string[] => [
      id,
      ...(childrenMap.get(id) ?? []).flatMap(child => subtreeIds(child.id)),
    ]);
    const preset = lazy(id => this.deckRepo.getEffectivePresetForDeck(id));
    // Each deck's own remaining new & review budget based on its preset, deck overrides, today-only overrides, and subtree done today
    const budget = lazy(id => {
      const { newDone, reviewsDone } = this.getDoneTodayForDecks(subtreeIds(id), dayStartIso, dayEndIso);
      const deckItem = byId.get(id);
      const p = preset(id);
      const meta = deckItem?.limitsOverride;
      const effNewLimit =
        (meta?.newLimitToday?.dayKey === todayKey ? meta.newLimitToday.value : null) ??
        meta?.newLimit ??
        p.newPerDay;
      const effRevLimit =
        (meta?.reviewLimitToday?.dayKey === todayKey ? meta.reviewLimitToday.value : null) ??
        meta?.reviewLimit ??
        p.reviewsPerDay;
      const remRev = Math.max(0, effRevLimit - reviewsDone);
      let remNew = Math.max(0, effNewLimit - newDone);
      if (!collectionOptions.newCardsIgnoreReviewLimit) {
        remNew = Math.min(remNew, remRev);
      }
      return { remNew, remRev };
    });

    const noteCols = this.hasNoteCols()
      ? 'c.note_id AS noteId, c.ord AS ord'
      : 'NULL AS noteId, NULL AS ord';
    const activeCards = this.db.prepare(
      `SELECT s.*, dc.deck_id AS deckId, dc.position AS deckPosition,
         c.question_kind AS questionKind, c.payload_json AS payloadJson,
         (SELECT COALESCE(MAX(revision),0) FROM entity_version WHERE entity_type='knowledge' AND entity_id=k.id) AS cardRevision,
         c.front, c.back, c.source_kind AS sourceKind, c.source_ref AS sourceRef,
         c.source_label AS sourceLabel, c.language, k.work_id AS workId, k.created_at AS createdAt,
         ${noteCols}
       FROM deck_card dc
       JOIN srs_state s ON s.knowledge_id = dc.knowledge_id
       JOIN knowledge k ON k.id = s.knowledge_id
       JOIN card_detail c ON c.knowledge_id = k.id
       WHERE dc.deck_id = ? AND s.state <> 'suspended' ${this.activeKnowledge()}
       ORDER BY dc.position ASC, k.created_at ASC, k.id ASC`
    );
    const cards = lazy(id => activeCards.all(id) as JoinedCardRow[]);

    return { nowIso, nowMs: now.getTime(), todayKey, collectionOptions, byId, childrenMap, preset, budget, cards };
  }

  private deterministicHash(seed: string): number {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /**
   * Gathers cards across the normal deck hierarchy with per-deck presets, overrides,
   * Display Order rules, and parent deck limits capping children (Anki v3 style).
   */
  private gatherNormalDeckQueue(
    rootDeckId: string | undefined,
    snapshot: ReturnType<SrsService['normalDeckSnapshot']>
  ): {
    cards: JoinedCardRow[];
    newCount: number;
    learningCount: number;
    dueCount: number;
    buriedCount: number;
    buriedNewCount: number;
    buriedLearnCount: number;
    buriedDueCount: number;
  } {
    const { nowIso, nowMs, todayKey, collectionOptions, byId, childrenMap, preset: presetOf, budget, cards: cardsOf } = snapshot;
    // Anki's learn ahead limit: a card in a learning step that falls due soon stays in the session (and in the count).
    const aheadIso = new Date(learnAheadCutoff(nowMs, collectionOptions)).toISOString();

    const rootPreset = rootDeckId ? presetOf(rootDeckId) : this.deckRepo.getDefaultPreset();
    const rootExtra: AnkiPresetExtra = rootPreset.extra ?? {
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
      buryNew: rootPreset.buryNew,
      buryReviews: rootPreset.buryReviews,
      buryInterdayLearning: rootPreset.buryInterday,
      newInsertionOrder: rootPreset.newOrder === 'random' ? 1 : 0,
      graduatingIntervalGood: 1,
      graduatingIntervalEasy: 4,
      initialEase: 2.5,
      minimumLapseInterval: 1,
      lapseMultiplier: 0,
      newGatherPriority: 0,
      newSortOrder: 0,
      newMix: 1,
      interdayLearningMix: 0,
      reviewOrder: 0,
      easyMultiplier: 1.3,
      hardMultiplier: 1.2,
      intervalMultiplier: 1.0,
      historicalRetention: 0.9,
      ignoreRevlogsBeforeDate: '',
      easyDaysPercentages: [1, 1, 1, 1, 1, 1, 1],
      paramSearch: '',
    };

    const seenCards = new Set<string>();
    const seenBuried = new Set<string>();
    const seenBuriedNew = new Set<string>();
    const seenBuriedLearn = new Set<string>();
    const seenBuriedDue = new Set<string>();
    const gatheredLearning: JoinedCardRow[] = [];
    const gatheredReviews: JoinedCardRow[] = [];
    const gatheredNew: JoinedCardRow[] = [];
    const cardDeckName = new Map<string, string>();
    const cardGatherIndex = new Map<string, number>();

    const gatherNode = (
      deck: DeckItem,
      capNew: number,
      capRev: number
    ): { usedNew: number; usedRev: number } => {
      let remNew = Math.min(capNew, budget(deck.id).remNew);
      let remRev = Math.min(capRev, budget(deck.id).remRev);
      if (!collectionOptions.newCardsIgnoreReviewLimit) {
        remNew = Math.min(remNew, remRev);
      }
      let totalUsedNew = 0;
      let totalUsedRev = 0;

      const directCards = cardsOf(deck.id);
      const preset = presetOf(deck.id);
      const nodeGather = preset.extra?.newGatherPriority ?? rootExtra.newGatherPriority;

      const directNewCandidates: JoinedCardRow[] = [];
      const directLearnCandidates: JoinedCardRow[] = [];
      const directRevCandidates: JoinedCardRow[] = [];

      for (const row of directCards) {
        if (!cardDeckName.has(row.knowledge_id)) {
          cardDeckName.set(row.knowledge_id, deck.fullName);
        }
        if (row.buried_until && row.buried_until > nowIso) {
          seenBuried.add(row.knowledge_id);
          if (row.state === 'new') seenBuriedNew.add(row.knowledge_id);
          else if (row.state === 'learning' || row.state === 'relearning') seenBuriedLearn.add(row.knowledge_id);
          else seenBuriedDue.add(row.knowledge_id);
          continue;
        }
        if (seenCards.has(row.knowledge_id)) continue;

        if (row.state === 'new') {
          directNewCandidates.push(row);
        } else if (
          (row.state === 'learning' || row.state === 'relearning') &&
          row.due_at <= aheadIso
        ) {
          directLearnCandidates.push(row);
        } else if (row.state === 'review' && row.due_at <= nowIso) {
          directRevCandidates.push(row);
        }
      }

      // Learning cards (never capped by daily limits)
      directLearnCandidates.sort(
        (a, b) => a.due_at.localeCompare(b.due_at) || a.knowledge_id.localeCompare(b.knowledge_id)
      );
      for (const c of directLearnCandidates) {
        if (seenCards.has(c.knowledge_id)) continue;
        seenCards.add(c.knowledge_id);
        gatheredLearning.push(c);
      }

      // Review cards (up to remRev)
      directRevCandidates.sort(
        (a, b) => a.due_at.localeCompare(b.due_at) || a.knowledge_id.localeCompare(b.knowledge_id)
      );
      for (const c of directRevCandidates) {
        if (remRev <= 0) break;
        if (seenCards.has(c.knowledge_id)) continue;
        seenCards.add(c.knowledge_id);
        gatheredReviews.push(c);
        remRev -= 1;
        totalUsedRev += 1;
      }

      // New cards (up to remNew)
      if (nodeGather === 2) {
        directNewCandidates.sort(
          (a, b) =>
            (b.new_position ?? b.deckPosition ?? 0) - (a.new_position ?? a.deckPosition ?? 0) ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.knowledge_id.localeCompare(b.knowledge_id),
        );
      } else if (nodeGather === 3 || nodeGather === 5) {
        directNewCandidates.sort(
          (a, b) =>
            this.deterministicHash(`${todayKey}:${a.noteId ?? a.knowledge_id}`) -
              this.deterministicHash(`${todayKey}:${b.noteId ?? b.knowledge_id}`) ||
            (a.ord ?? 0) - (b.ord ?? 0),
        );
      } else if (nodeGather === 4 || preset.newOrder === 'random') {
        directNewCandidates.sort(
          (a, b) =>
            this.deterministicHash(`${todayKey}:${a.knowledge_id}`) -
            this.deterministicHash(`${todayKey}:${b.knowledge_id}`),
        );
      } else {
        directNewCandidates.sort(
          (a, b) =>
            (a.new_position ?? a.deckPosition ?? 0) - (b.new_position ?? b.deckPosition ?? 0) ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.knowledge_id.localeCompare(b.knowledge_id),
        );
      }
      for (const c of directNewCandidates) {
        if (remNew <= 0) break;
        if (seenCards.has(c.knowledge_id)) continue;
        seenCards.add(c.knowledge_id);
        cardGatherIndex.set(c.knowledge_id, gatheredNew.length);
        gatheredNew.push(c);
        remNew -= 1;
        totalUsedNew += 1;
      }

      // Children capped by remaining parent allowance
      for (const child of childrenMap.get(deck.id) ?? []) {
        const childUsed = gatherNode(child, remNew, remRev);
        remNew = Math.max(0, remNew - childUsed.usedNew);
        remRev = Math.max(0, remRev - childUsed.usedRev);
        totalUsedNew += childUsed.usedNew;
        totalUsedRev += childUsed.usedRev;
      }

      return { usedNew: totalUsedNew, usedRev: totalUsedRev };
    };

    if (rootDeckId) {
      const targetDeck = byId.get(rootDeckId);
      if (targetDeck) {
        let ancestorCapNew = budget(targetDeck.id).remNew;
        let ancestorCapRev = budget(targetDeck.id).remRev;
        if (collectionOptions.limitsStartFromTop) {
          let pId = targetDeck.parentId;
          const visited = new Set<string>([targetDeck.id]);
          while (pId && !visited.has(pId)) {
            visited.add(pId);
            const p = byId.get(pId);
            if (!p) break;
            ancestorCapNew = Math.min(ancestorCapNew, budget(p.id).remNew);
            ancestorCapRev = Math.min(ancestorCapRev, budget(p.id).remRev);
            pId = p.parentId;
          }
        }
        gatherNode(targetDeck, ancestorCapNew, ancestorCapRev);
      }
    } else {
      for (const topDeck of childrenMap.get(null) ?? []) {
        gatherNode(
          topDeck,
          budget(topDeck.id).remNew,
          budget(topDeck.id).remRev
        );
      }
    }

    // Apply Display Order sorting to gatheredNew
    if (rootExtra.newSortOrder === 2) {
      gatheredNew.sort(
        (a, b) =>
          (a.ord ?? 0) - (b.ord ?? 0) ||
          this.deterministicHash(`${todayKey}:${a.knowledge_id}`) -
            this.deterministicHash(`${todayKey}:${b.knowledge_id}`),
      );
    } else if (rootExtra.newSortOrder === 3) {
      gatheredNew.sort(
        (a, b) =>
          this.deterministicHash(`${todayKey}:${a.noteId ?? a.knowledge_id}`) -
            this.deterministicHash(`${todayKey}:${b.noteId ?? b.knowledge_id}`) ||
          (a.ord ?? 0) - (b.ord ?? 0),
      );
    } else if (rootExtra.newSortOrder === 4) {
      gatheredNew.sort(
        (a, b) =>
          this.deterministicHash(`${todayKey}:${a.knowledge_id}`) -
          this.deterministicHash(`${todayKey}:${b.knowledge_id}`),
      );
    } else if (rootExtra.newSortOrder === 0) {
      gatheredNew.sort(
        (a, b) =>
          (a.ord ?? 0) - (b.ord ?? 0) ||
          (cardGatherIndex.get(a.knowledge_id) ?? 0) - (cardGatherIndex.get(b.knowledge_id) ?? 0),
      );
    }

    // Split learning cards into intraday (stay first) vs interday (mixed with reviews per preset)
    const intradayLearning: JoinedCardRow[] = [];
    const interdayLearning: JoinedCardRow[] = [];
    // Due within the learn ahead limit but not yet: shown only when nothing else is left, as Anki does.
    const learningAhead: JoinedCardRow[] = [];
    for (const c of gatheredLearning) {
      const span = c.last_review ? Date.parse(c.due_at) - Date.parse(c.last_review) : 0;
      if (c.due_at > nowIso) learningAhead.push(c);
      else if (span >= 86_400_000) interdayLearning.push(c);
      else intradayLearning.push(c);
    }
    learningAhead.sort((a, b) => a.due_at.localeCompare(b.due_at) || a.knowledge_id.localeCompare(b.knowledge_id));
    intradayLearning.sort(
      (a, b) => a.due_at.localeCompare(b.due_at) || a.knowledge_id.localeCompare(b.knowledge_id)
    );
    interdayLearning.sort(
      (a, b) => a.due_at.localeCompare(b.due_at) || a.knowledge_id.localeCompare(b.knowledge_id)
    );

    // Apply Display Order sorting to gatheredReviews
    const ivlMs = (c: JoinedCardRow) =>
      c.last_review ? Math.max(86_400_000, Date.parse(c.due_at) - Date.parse(c.last_review)) : 86_400_000;
    const retOf = (c: JoinedCardRow) =>
      c.stability && c.stability > 0 && c.last_review
        ? this.defaultScheduler.forgetting_curve(Math.max(0, (nowMs - Date.parse(c.last_review)) / 86_400_000), c.stability)
        : 1;

    switch (rootExtra.reviewOrder) {
      case 1: // DAY_THEN_DECK
        gatheredReviews.sort(
          (a, b) =>
            Math.floor(Date.parse(a.due_at) / 86_400_000) - Math.floor(Date.parse(b.due_at) / 86_400_000) ||
            (cardDeckName.get(a.knowledge_id) ?? '').localeCompare(cardDeckName.get(b.knowledge_id) ?? '') ||
            a.due_at.localeCompare(b.due_at),
        );
        break;
      case 2: // DECK_THEN_DAY
        gatheredReviews.sort(
          (a, b) =>
            (cardDeckName.get(a.knowledge_id) ?? '').localeCompare(cardDeckName.get(b.knowledge_id) ?? '') ||
            Math.floor(Date.parse(a.due_at) / 86_400_000) - Math.floor(Date.parse(b.due_at) / 86_400_000) ||
            a.due_at.localeCompare(b.due_at),
        );
        break;
      case 3: // INTERVALS_ASCENDING
        gatheredReviews.sort((a, b) => ivlMs(a) - ivlMs(b) || a.due_at.localeCompare(b.due_at));
        break;
      case 4: // INTERVALS_DESCENDING
        gatheredReviews.sort((a, b) => ivlMs(b) - ivlMs(a) || a.due_at.localeCompare(b.due_at));
        break;
      case 5: // EASE_ASCENDING / DIFFICULTY DESCENDING
        gatheredReviews.sort((a, b) => (a.difficulty ?? 5) - (b.difficulty ?? 5) || a.due_at.localeCompare(b.due_at));
        break;
      case 6: // EASE_DESCENDING / DIFFICULTY ASCENDING
        gatheredReviews.sort((a, b) => (b.difficulty ?? 5) - (a.difficulty ?? 5) || a.due_at.localeCompare(b.due_at));
        break;
      case 7: // RETRIEVABILITY_ASCENDING
        gatheredReviews.sort((a, b) => retOf(a) - retOf(b) || a.due_at.localeCompare(b.due_at));
        break;
      case 11: // RETRIEVABILITY_DESCENDING
        gatheredReviews.sort((a, b) => retOf(b) - retOf(a) || a.due_at.localeCompare(b.due_at));
        break;
      case 12: // RELATIVE_OVERDUENESS
        gatheredReviews.sort((a, b) => {
          const oa = (nowMs - Date.parse(a.due_at)) / ivlMs(a);
          const ob = (nowMs - Date.parse(b.due_at)) / ivlMs(b);
          return ob - oa || a.due_at.localeCompare(b.due_at);
        });
        break;
      case 8: // RANDOM
        gatheredReviews.sort(
          (a, b) =>
            this.deterministicHash(`${todayKey}:r:${a.knowledge_id}`) -
            this.deterministicHash(`${todayKey}:r:${b.knowledge_id}`),
        );
        break;
      case 9: // ADDED
        gatheredReviews.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.knowledge_id.localeCompare(b.knowledge_id));
        break;
      case 10: // REVERSE_ADDED
        gatheredReviews.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.knowledge_id.localeCompare(b.knowledge_id));
        break;
      default: // 0: DAY (Due date, then deterministic)
        gatheredReviews.sort(
          (a, b) => a.due_at.localeCompare(b.due_at) || a.knowledge_id.localeCompare(b.knowledge_id),
        );
        break;
    }

    const mixedReviews = mixQueues(gatheredReviews, interdayLearning, rootExtra.interdayLearningMix);
    const mixedMain = mixQueues(mixedReviews, gatheredNew, rootExtra.newMix);
    const combined = [...intradayLearning, ...mixedMain, ...learningAhead];

    return {
      cards: combined,
      newCount: gatheredNew.length,
      learningCount: gatheredLearning.length,
      dueCount: gatheredReviews.length,
      buriedCount: seenBuried.size,
      buriedNewCount: seenBuriedNew.size,
      buriedLearnCount: seenBuriedLearn.size,
      buriedDueCount: seenBuriedDue.size,
    };
  }

  /**
   * Builds the full deck tree with New / Learning / Due / Buried counts for the Deck Manager UI.
   */
  deckTree(): DeckTreeNode[] {
    if (!this.hasDeckTables()) return [];
    const now = this.clock();
    const rolloverHour = this.getRolloverHour();
    const { dayStart, dayEnd } = getSrsDayBounds(now, rolloverHour);
    this.clearExpiredBurials(now, dayStart, rolloverHour);
    const snapshot = this.normalDeckSnapshot(now, dayStart, dayEnd);

    const allDecks = this.deckRepo.listDecks();
    const directCardCounts = new Map<string, number>();
    const countRows = this.db
      .prepare(
        `SELECT dc.deck_id AS deckId, COUNT(DISTINCT k.id) AS count
         FROM deck_card dc
         JOIN knowledge k ON k.id = dc.knowledge_id
         WHERE k.deleted_at IS NULL AND k.knowledge_type = 'card'
         GROUP BY dc.deck_id`
      )
      .all() as Array<{ deckId: string; count: number }>;
    for (const r of countRows) {
      directCardCounts.set(r.deckId, r.count);
    }

    const nodesById = new Map<string, DeckTreeNode>();
    for (const d of allDecks) {
      // Hide empty built-in Memorization deck if it has 0 cards and no children
      if (d.id === MEMORIZATION_DECK_ID && (directCardCounts.get(d.id) ?? 0) === 0) {
        continue;
      }

      const q =
        d.kind === 'filtered'
          ? this.evaluateFilteredDeck(d, now, dayStart, dayEnd)
          : this.gatherNormalDeckQueue(d.id, snapshot);

      const directCount =
        d.kind === 'filtered' ? q.cards.length : directCardCounts.get(d.id) ?? 0;

      nodesById.set(d.id, {
        ...d,
        cardsCount: directCount,
        totalCardsCount: directCount,
        newCount: q.newCount,
        learningCount: q.learningCount,
        dueCount: q.dueCount,
        buriedCount: q.buriedCount,
        children: [],
      });
    }

    const roots: DeckTreeNode[] = [];
    for (const node of nodesById.values()) {
      if (node.parentId && nodesById.has(node.parentId)) {
        nodesById.get(node.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    const sumTotalCards = (node: DeckTreeNode): number => {
      let total = node.cardsCount;
      for (const child of node.children) {
        total += sumTotalCards(child);
      }
      node.totalCardsCount = total;
      return total;
    };
    for (const root of roots) sumTotalCards(root);

    return roots;
  }

  queue(deckId?: string | null, leechAlert?: LeechAlert | null): ReviewQueue {
    const now = this.clock();
    const rolloverHour = this.getRolloverHour();
    const { dayStart, dayEnd } = getSrsDayBounds(now, rolloverHour);
    this.clearExpiredBurials(now, dayStart, rolloverHour);
    this.loadBalance(dayStart);

    const logFilter = this.hasExtendedLogCols()
      ? ` AND r.entry_kind IN ('learn', 'review', 'relearn', 'filtered') AND r.rating >= 1`
      : '';

    const reviewedToday = (
      this.db
        .prepare(
          `SELECT COUNT(*) AS count
           FROM srs_review_log r
           JOIN knowledge k ON k.id = r.knowledge_id
           WHERE r.reviewed_at >= ? AND r.reviewed_at < ?${logFilter}${this.activeKnowledge()}`
        )
        .get(dayStart.toISOString(), dayEnd.toISOString()) as { count: number }
    ).count;

    if (!this.hasDeckTables()) {
      const filter = `FROM srs_state s JOIN knowledge k ON k.id=s.knowledge_id JOIN card_detail c ON c.knowledge_id=k.id WHERE s.state <> 'suspended'${this.activeKnowledge()}`;
      const rows = this.db
        .prepare(
          `SELECT s.*, c.question_kind AS questionKind, c.payload_json AS payloadJson,
             (SELECT COALESCE(MAX(revision),0) FROM entity_version WHERE entity_type='knowledge' AND entity_id=k.id) AS cardRevision,
             c.front, c.back, c.source_kind AS sourceKind, c.source_ref AS sourceRef,
             c.source_label AS sourceLabel, c.language, k.work_id AS workId, k.created_at AS createdAt,
             NULL AS noteId, NULL AS ord
           ${filter} AND s.due_at <= ?
           ORDER BY s.due_at, s.knowledge_id LIMIT 50`
        )
        .all(now.toISOString()) as JoinedCardRow[];
      const due = (
        this.db.prepare(`SELECT COUNT(*) AS count ${filter} AND s.due_at <= ?`).get(now.toISOString()) as {
          count: number;
        }
      ).count;
      const nextDue = (
        this.db.prepare(`SELECT MIN(s.due_at) AS due ${filter} AND s.due_at > ?`).get(now.toISOString()) as {
          due: string | null;
        }
      ).due;
      return {
        cards: rows.map(r => this.toReviewCard(r, now)),
        due,
        newCount: rows.filter(r => r.state === 'new').length,
        learningCount: rows.filter(r => r.state === 'learning' || r.state === 'relearning').length,
        dueCount: rows.filter(r => r.state === 'review').length,
        buriedCount: 0,
        reviewedToday,
        nextDue,
      };
    }

    const cleanDeckId = deckId ? deckId.trim() : undefined;
    const targetDeck = cleanDeckId ? this.deckRepo.getDeck(cleanDeckId) : null;
    const collectionOptions = this.getCollectionOptions();
    const rootPreset =
      targetDeck && targetDeck.kind === 'normal'
        ? this.deckRepo.getEffectivePresetForDeck(targetDeck.id)
        : this.deckRepo.getDefaultPreset();

    const gathered =
      targetDeck && targetDeck.kind === 'filtered'
        ? this.evaluateFilteredDeck(targetDeck, now, dayStart, dayEnd)
        : this.gatherNormalDeckQueue(cleanDeckId, this.normalDeckSnapshot(now, dayStart, dayEnd));

    const totalDue = gathered.newCount + gathered.learningCount + gathered.dueCount;
    const boundedCards = gathered.cards
      .slice(0, 50)
      .map(row => this.toReviewCard(row, now, cleanDeckId, dayStart, rolloverHour, collectionOptions));

    // Next due timestamp for cards scheduled in the future
    let nextDue: string | null = null;
    if (cleanDeckId && targetDeck && targetDeck.kind === 'normal') {
      const subIds = [cleanDeckId, ...this.deckRepo.getDescendantIds(cleanDeckId)];
      const ph = subIds.map(() => '?').join(',');
      nextDue = (
        this.db
          .prepare(
            `SELECT MIN(s.due_at) AS due
             FROM srs_state s
             JOIN deck_card dc ON dc.knowledge_id = s.knowledge_id
             JOIN knowledge k ON k.id = s.knowledge_id
             WHERE dc.deck_id IN (${ph})
               AND s.state <> 'suspended'
               AND (s.buried_until IS NULL OR s.buried_until <= ?)
               AND s.due_at > ?${this.activeKnowledge()}`
          )
          .get(...subIds, now.toISOString(), now.toISOString()) as { due: string | null }
      ).due;
    } else {
      nextDue = (
        this.db
          .prepare(
            `SELECT MIN(s.due_at) AS due
             FROM srs_state s
             JOIN knowledge k ON k.id = s.knowledge_id
             WHERE s.state <> 'suspended'
               AND (s.buried_until IS NULL OR s.buried_until <= ?)
               AND s.due_at > ?${this.activeKnowledge()}`
          )
          .get(now.toISOString(), now.toISOString()) as { due: string | null }
      ).due;
    }

    return {
      cards: boundedCards,
      due: totalDue,
      newCount: gathered.newCount,
      learningCount: gathered.learningCount,
      dueCount: gathered.dueCount,
      buriedCount: gathered.buriedCount,
      reviewedToday,
      nextDue,
      deckId: targetDeck?.id ?? null,
      deckName: targetDeck?.fullName ?? null,
      isFiltered: targetDeck?.kind === 'filtered',
      filterReschedule: targetDeck?.kind === 'filtered' ? targetDeck.filterReschedule : true,
      activePresetExtra: rootPreset.extra,
      collectionOptions,
      fsrsEnabled: collectionOptions.fsrsEnabled,
      ...(leechAlert ? { leechAlert } : {}),
    };
  }

  grade(input: GradeReviewInput): ReviewQueue {
    const validated = validateReview(input);
    let leechAlert: LeechAlert | null = null;
    const logId = randomUUID();
    const undo: GradeUndo = { id: validated.id, logId, before: [], after: [], leechTagId: null, attemptId: validated.attemptId ?? null, deckId: validated.deckId ?? null };
    const stateRow = this.db.prepare('SELECT * FROM srs_state WHERE knowledge_id = ?');

    this.db.transaction(() => {
      const now = this.clock();
      const rolloverHour = this.getRolloverHour();
      const { dayStart, dayEnd } = getSrsDayBounds(now, rolloverHour);
      this.clearExpiredBurials(now, dayStart, rolloverHour);

      const noteSelect = this.hasNoteCols() ? ', c.note_id AS noteId, c.front AS cardFront' : ', NULL AS noteId, c.front AS cardFront';
      const row = this.db
        .prepare(
          `SELECT s.*${noteSelect}
           FROM srs_state s
           JOIN knowledge k ON k.id = s.knowledge_id
           JOIN card_detail c ON c.knowledge_id = k.id
           WHERE s.knowledge_id = ?${this.activeKnowledge()}`
        )
        .get(validated.id) as (Schedule & { noteId: string | null; cardFront: string }) | undefined;

      const targetDeck =
        validated.deckId && this.hasDeckTables() ? this.deckRepo.getDeck(validated.deckId) : null;
      const isFiltered = targetDeck?.kind === 'filtered';

      if (
        !row ||
        (!isFiltered && row.state === 'suspended') ||
        (!isFiltered && row.buried_until && row.buried_until > now.toISOString()) ||
        revision(row) !== validated.revision ||
        (!isFiltered && row.state !== 'new' && row.due_at > (row.state === 'learning' || row.state === 'relearning' ? new Date(learnAheadCutoff(now.getTime(), this.getCollectionOptions()) + 60_000).toISOString() : now.toISOString())) ||
        (row.last_review && Date.parse(row.last_review) > now.getTime())
      ) {
        throw new Error('review-changed');
      }

      undo.before.push(stateRow.get(validated.id) as Record<string, unknown>);
      const { scheduler, preset, effectiveRetention } = this.getSchedulerForCard(validated.id, validated.deckId);
      const collectionOptions = this.getCollectionOptions();
      const card = this.cardFor(row, now);
      this.loadBalance(dayStart);
      const next = this.computeNextCard(
        row,
        card,
        validated.rating,
        now,
        dayStart,
        rolloverHour,
        scheduler,
        preset,
        collectionOptions,
      );
      const maxTakenMs = (preset.extra?.maxTaken ?? 60) * 1000;
      const cappedDurationMs = Math.max(0, Math.min(validated.durationMs, maxTakenMs));

      // Determine entry_kind, interval, last_interval, factor
      // Only preview mode (a filtered deck that does not reschedule) logs `filtered`; a rescheduling
      // filtered deck logs the normal learn/review/relearn kinds, as Anki does, so it counts toward
      // the daily limits (KEY-407).
      const entryKind: SrsEntryKind = isFiltered && !targetDeck!.filterReschedule
        ? 'filtered'
        : row.state === 'new' || row.state === 'learning'
        ? 'learn'
        : row.state === 'relearning'
        ? 'relearn'
        : 'review';

      const interval =
        next.state === State.Review || next.scheduled_days >= 1
          ? Math.max(1, Math.round(next.scheduled_days))
          : -Math.max(1, Math.round((next.due.getTime() - now.getTime()) / 1000));

      const lastInterval =
        row.state === 'new' || !row.last_review
          ? 0
          : row.state === 'review'
          ? Math.max(1, Math.round((Date.parse(row.due_at) - Date.parse(row.last_review)) / 86_400_000))
          : -Math.max(1, Math.round((Date.parse(row.due_at) - Date.parse(row.last_review)) / 1000));

      const factor = next.difficulty ? Math.round(next.difficulty * 100) : null;

      if (this.hasExtendedLogCols()) {
        this.db
          .prepare(
            `INSERT INTO srs_review_log (
              id, knowledge_id, reviewed_at, rating, duration_ms, state_before,
              entry_kind, interval, last_interval, factor
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            logId,
            validated.id,
            now.toISOString(),
            validated.rating,
            cappedDurationMs,
            JSON.stringify({ version: 1, before: card, after: next }),
            entryKind,
            interval,
            lastInterval,
            factor
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO srs_review_log (id, knowledge_id, reviewed_at, rating, duration_ms, state_before)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            logId,
            validated.id,
            now.toISOString(),
            validated.rating,
            cappedDurationMs,
            JSON.stringify({ version: 1, before: card, after: next })
          );
      }

      // Preview mode in filtered decks: when filterReschedule is false, do NOT update srs_state
      if (isFiltered && !targetDeck!.filterReschedule) {
        return;
      }

      let nextStateName: SrsCardState = states[next.state] ?? 'review';

      // Leech check: when lapses increases and reaches preset.leechThreshold
      if (next.lapses > row.lapses && next.lapses >= preset.leechThreshold) {
        this.db
          .prepare(`INSERT OR IGNORE INTO tag (id, name, origin) VALUES ('tag-leech', 'leech', 'system')`)
          .run();
        const leechTag = this.db.prepare(`SELECT id FROM tag WHERE name = 'leech'`).get() as
          | { id: string }
          | undefined;
        if (leechTag) {
          const tagged = this.db
            .prepare(`INSERT OR IGNORE INTO knowledge_tag (knowledge_id, tag_id) VALUES (?, ?)`)
            .run(validated.id, leechTag.id);
          if (tagged.changes > 0) undo.leechTagId = leechTag.id;
        }
        const shouldSuspend = preset.leechAction === 'suspend';
        if (shouldSuspend) {
          nextStateName = 'suspended';
        }
        leechAlert = {
          cardId: validated.id,
          front: row.cardFront,
          lapses: next.lapses,
          suspended: shouldSuspend,
        };
      }

      if (this.hasExtendedStateCols()) {
        this.db
          .prepare(
            `UPDATE srs_state SET
              state = ?, due_at = ?, stability = ?, difficulty = ?, reps = ?, lapses = ?,
              last_review = ?, learning_step = ?, desired_retention = ?
             WHERE knowledge_id = ?`
          )
          .run(
            nextStateName,
            next.due.toISOString(),
            next.stability,
            next.difficulty,
            next.reps,
            next.lapses,
            now.toISOString(),
            next.learning_steps ?? 0,
            effectiveRetention,
            validated.id
          );
      } else {
        this.db
          .prepare(
            `UPDATE srs_state SET state = ?, due_at = ?, stability = ?, difficulty = ?, reps = ?, lapses = ?, last_review = ?
             WHERE knowledge_id = ?`
          )
          .run(
            nextStateName,
            next.due.toISOString(),
            next.stability,
            next.difficulty,
            next.reps,
            next.lapses,
            now.toISOString(),
            validated.id
          );
      }

      // Sibling burying: only siblings of the same note_id (never across different notes sharing a source_ref)
      if (
        row.noteId &&
        this.hasExtendedStateCols() &&
        (preset.buryNew || preset.buryReviews || preset.buryInterday)
      ) {
        const siblings = this.db
          .prepare(
            `SELECT s.knowledge_id, s.state, s.due_at
             FROM card_detail c
             JOIN srs_state s ON s.knowledge_id = c.knowledge_id
             JOIN knowledge k ON k.id = c.knowledge_id
             WHERE c.note_id = ? AND c.knowledge_id <> ? AND s.state <> 'suspended'${this.activeKnowledge()}`
          )
          .all(row.noteId, validated.id) as Array<{ knowledge_id: string; state: SrsCardState; due_at: string }>;

        const buryUntilIso = dayEnd.toISOString();
        const buryStmt = this.db.prepare(
          `UPDATE srs_state SET buried_until = ? WHERE knowledge_id = ?`
        );

        for (const sib of siblings) {
          const shouldBury =
            (sib.state === 'new' && preset.buryNew) ||
            (sib.state === 'review' && preset.buryReviews) ||
            // Anki never buries intraday learning siblings; `bury_interday` covers only learning
            // cards whose next step falls on a later day (KEY-407).
            ((sib.state === 'learning' || sib.state === 'relearning') &&
              preset.buryInterday &&
              sib.due_at >= buryUntilIso);
          if (shouldBury) {
            undo.before.push(stateRow.get(sib.knowledge_id) as Record<string, unknown>);
            buryStmt.run(buryUntilIso, sib.knowledge_id);
          }
        }
      }
    })();

    undo.after = undo.before.map(row => stateRow.get(row.knowledge_id as string) as Record<string, unknown>);
    gradeUndos.set(this.db, [...(gradeUndos.get(this.db) ?? []), undo].slice(-MAX_UNDO));
    return this.queue(validated.deckId, leechAlert);
  }

  /**
   * REV-11: takes the last answer back. The card and the siblings it buried get their scheduling rows back exactly as
   * they were, and the answer leaves the history. When one of them changed since (another answer, a new date, a
   * deletion), nothing is touched and 'undo-changed' is thrown. The card comes first in the queue again.
   */
  undoGrade(): ReviewQueue {
    const stack = gradeUndos.get(this.db) ?? [];
    const undo = stack[stack.length - 1];
    if (!undo) throw new Error('nothing-to-undo');
    try {
      this.db.transaction(() => {
        const alive = this.db.prepare(`SELECT 1 FROM knowledge k WHERE k.id = ?${this.activeKnowledge()}`).get(undo.id);
        const stateRow = this.db.prepare('SELECT * FROM srs_state WHERE knowledge_id = ?');
        // An expired burial is cleared when a queue is read, so only the card's own row must match in that column.
        const same = undo.after.every((row, index) => {
          const now = stateRow.get(row.knowledge_id as string) as Record<string, unknown> | undefined;
          return now && Object.keys(row).every(key => now[key] === row[key] || (index > 0 && key === 'buried_until' && now[key] === null));
        });
        if (!alive || !same) throw new Error('undo-changed');
        if (this.db.prepare('DELETE FROM srs_review_log WHERE id = ?').run(undo.logId).changes !== 1) throw new Error('undo-changed');
        for (const row of undo.before) {
          const columns = Object.keys(row).filter(key => key !== 'knowledge_id');
          this.db
            .prepare(`UPDATE srs_state SET ${columns.map(key => `"${key}" = @${key}`).join(', ')} WHERE knowledge_id = @knowledge_id`)
            .run(row);
        }
        if (undo.attemptId) {
          this.db.prepare('DELETE FROM practice_attempt WHERE id = ? AND knowledge_id = ?').run(undo.attemptId, undo.id);
        }
        if (undo.leechTagId) {
          this.db.prepare('DELETE FROM knowledge_tag WHERE knowledge_id = ? AND tag_id = ?').run(undo.id, undo.leechTagId);
        }
      })();
    } catch (error) {
      // What cannot be taken back now cannot be later either, and older answers must not be taken back out of order.
      if (error instanceof Error && error.message === 'undo-changed') gradeUndos.delete(this.db);
      throw error;
    }
    gradeUndos.set(this.db, stack.slice(0, -1));
    this.balanceLoads = null;
    const queue = this.queue(undo.deckId);
    const at = queue.cards.findIndex(card => card.id === undo.id);
    if (at > 0) queue.cards.unshift(...queue.cards.splice(at, 1));
    return queue;
  }

  /**
   * Manually buries a card until the next day rollover.
   */
  buryCard(cardId: string, deckId?: string | null): ReviewQueue {
    const now = this.clock();
    const rolloverHour = this.getRolloverHour();
    const { dayEnd } = getSrsDayBounds(now, rolloverHour);

    this.db
      .prepare(
        `UPDATE srs_state SET buried_until = ?
         WHERE knowledge_id = ? AND state <> 'suspended'`
      )
      .run(dayEnd.toISOString(), cardId);

    return this.queue(deckId);
  }

  /**
   * Manually buries all sibling cards of the same note (`card_detail.note_id`) until the next rollover.
   * Never buries cards of other notes even if they share the same `source_ref`.
   */
  buryNoteSiblings(cardId: string, deckId?: string | null): ReviewQueue {
    const now = this.clock();
    const rolloverHour = this.getRolloverHour();
    const { dayEnd } = getSrsDayBounds(now, rolloverHour);

    this.db.transaction(() => {
      const row = this.db
        .prepare(`SELECT note_id FROM card_detail WHERE knowledge_id = ?`)
        .get(cardId) as { note_id: string | null } | undefined;
      if (!row?.note_id) return;

      this.db
        .prepare(
          `UPDATE srs_state SET buried_until = ?
           WHERE knowledge_id IN (
             SELECT knowledge_id FROM card_detail WHERE note_id = ? AND knowledge_id <> ?
           ) AND state <> 'suspended'`
        )
        .run(dayEnd.toISOString(), row.note_id, cardId);
    })();

    return this.queue(deckId);
  }

  /**
   * Unburies a single card or all buried cards in a deck (or all decks).
   */
  unbury(deckId?: string | null, cardId?: string | null): ReviewQueue {
    if (cardId) {
      this.db.prepare(`UPDATE srs_state SET buried_until = NULL WHERE knowledge_id = ?`).run(cardId);
    } else if (deckId && this.hasDeckTables()) {
      const subIds = [deckId, ...this.deckRepo.getDescendantIds(deckId)];
      const ph = subIds.map(() => '?').join(',');
      this.db
        .prepare(
          `UPDATE srs_state SET buried_until = NULL
           WHERE knowledge_id IN (SELECT knowledge_id FROM deck_card WHERE deck_id IN (${ph}))`
        )
        .run(...subIds);
    } else {
      this.db.prepare(`UPDATE srs_state SET buried_until = NULL WHERE buried_until IS NOT NULL`).run();
    }
    return this.queue(deckId);
  }

  /**
   * Suspends or unsuspends a card.
   */
  suspendCard(cardId: string, suspended: boolean, deckId?: string | null): ReviewQueue {
    if (suspended) {
      this.db
        .prepare(`UPDATE srs_state SET state = 'suspended', buried_until = NULL WHERE knowledge_id = ?`)
        .run(cardId);
    } else {
      this.db
        .prepare(
          `UPDATE srs_state SET state = CASE WHEN reps = 0 THEN 'new' ELSE 'review' END
           WHERE knowledge_id = ? AND state = 'suspended'`
        )
        .run(cardId);
    }
    return this.queue(deckId);
  }

  /**
   * "Forget" action: resets the card to `new` state and records an `entry_kind = 'reset'` row with `rating = 0`.
   */
  forgetCard(cardId: string, deckId?: string | null): ReviewQueue {
    const now = this.clock();
    const nowIso = now.toISOString();

    this.db.transaction(() => {
      const prev = this.db.prepare(`SELECT * FROM srs_state WHERE knowledge_id = ?`).get(cardId) as
        | Schedule
        | undefined;
      if (!prev) throw new Error('invalid-request: card has no srs_state');

      this.db
        .prepare(
          `UPDATE srs_state SET
            state = 'new', due_at = ?, stability = NULL, difficulty = NULL,
            reps = 0, lapses = 0, last_review = NULL,
            learning_step = 0, buried_until = NULL, new_position = 0, desired_retention = NULL
           WHERE knowledge_id = ?`
        )
        .run(nowIso, cardId);

      this.db
        .prepare(
          `INSERT INTO srs_review_log (
            id, knowledge_id, reviewed_at, rating, duration_ms, state_before,
            entry_kind, interval, last_interval, factor
          ) VALUES (?, ?, ?, 0, 0, ?, 'reset', 0, NULL, NULL)`
        )
        .run(randomUUID(), cardId, nowIso, JSON.stringify({ version: 1, before: prev }));
    })();

    return this.queue(deckId);
  }

  /**
   * "Set due date" action: schedules the card `days` from today (or at an explicit ISO date)
   * and records an `entry_kind = 'rescheduled'` row with `rating = 0`.
   */
  setDueDate(cardId: string, days: number, deckId?: string | null): ReviewQueue {
    if (!Number.isInteger(days) || days < 0 || days > 36500) {
      throw new Error('invalid-request: days must be an integer between 0 and 36500');
    }
    const now = this.clock();
    const nowIso = now.toISOString();
    const rolloverHour = this.getRolloverHour();
    const { dayStart } = getSrsDayBounds(now, rolloverHour);

    const targetDate =
      days === 0
        ? now
        : new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + days, rolloverHour, 0, 0, 0);
    const targetIso = targetDate.toISOString();

    this.db.transaction(() => {
      const prev = this.db.prepare(`SELECT * FROM srs_state WHERE knowledge_id = ?`).get(cardId) as
        | Schedule
        | undefined;
      if (!prev) throw new Error('invalid-request: card has no srs_state');

      const nextState: SrsCardState =
        prev.state === 'new' || prev.state === 'learning' || prev.state === 'relearning'
          ? 'review'
          : prev.state;

      this.db
        .prepare(
          `UPDATE srs_state SET
            state = ?, due_at = ?, learning_step = 0, buried_until = NULL
           WHERE knowledge_id = ?`
        )
        .run(nextState, targetIso, cardId);

      const factor = prev.difficulty ? Math.round(prev.difficulty * 100) : null;
      this.db
        .prepare(
          `INSERT INTO srs_review_log (
            id, knowledge_id, reviewed_at, rating, duration_ms, state_before,
            entry_kind, interval, last_interval, factor
          ) VALUES (?, ?, ?, 0, 0, ?, 'rescheduled', ?, NULL, ?)`
        )
        .run(
          randomUUID(),
          cardId,
          nowIso,
          JSON.stringify({ version: 1, before: prev }),
          days,
          factor
        );
    })();

    return this.queue(deckId);
  }

  studiedToday(deckId?: string | null): StudiedTodayStats {
    const now = this.clock();
    const rolloverHour = this.getRolloverHour();
    const { dayStart, dayEnd } = getSrsDayBounds(now, rolloverHour);
    const dayStartIso = dayStart.toISOString();
    const dayEndIso = dayEnd.toISOString();
    const logFilter = this.hasExtendedLogCols()
      ? ` AND r.entry_kind IN ('learn', 'review', 'relearn', 'filtered') AND r.rating >= 1`
      : ` AND r.rating >= 1`;

    let deckJoin = '';
    let deckIds: string[] = [];
    const params: unknown[] = [dayStartIso, dayEndIso];
    if (deckId && this.hasDeckTables()) {
      const target = this.deckRepo.getDeck(deckId);
      if (target && target.kind === 'normal') {
        const subIds = [target.id, ...this.deckRepo.getDescendantIds(target.id)];
        const ph = subIds.map(() => '?').join(',');
        deckJoin = ` JOIN deck_card dc ON dc.knowledge_id = r.knowledge_id AND dc.deck_id IN (${ph})`;
        params.unshift(...subIds);
        deckIds = subIds;
      }
    }

    const tomorrowEnd = new Date(dayEnd.getTime() + 86_400_000).toISOString();
    const tomorrow = (this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM srs_state s JOIN knowledge k ON k.id = s.knowledge_id
         WHERE s.state IN ('learning', 'review', 'relearning') AND s.due_at >= ? AND s.due_at < ?
           ${deckIds.length ? `AND EXISTS (SELECT 1 FROM deck_card dc WHERE dc.knowledge_id = s.knowledge_id AND dc.deck_id IN (${deckIds.map(() => '?').join(',')}))` : ''}${this.activeKnowledge()}`
      )
      .get(dayEndIso, tomorrowEnd, ...deckIds) as { count: number }).count;

    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cards,
                COALESCE(SUM(r.duration_ms), 0) AS totalMs,
                COALESCE(SUM(CASE WHEN r.rating = 1 THEN 1 ELSE 0 END), 0) AS againCount
         FROM srs_review_log r
         JOIN knowledge k ON k.id = r.knowledge_id
         ${deckJoin}
         WHERE r.reviewed_at >= ? AND r.reviewed_at < ?${logFilter}${this.activeKnowledge()}`
      )
      .get(...params) as { cards: number; totalMs: number; againCount: number };

    const timeSeconds = Math.round((row.totalMs ?? 0) / 1000);
    const cards = row.cards ?? 0;
    return {
      cards,
      timeSeconds,
      secondsPerCard: cards > 0 ? Number((timeSeconds / cards).toFixed(1)) : 0,
      againCount: row.againCount ?? 0,
      tomorrow,
    };
  }

  deckOverview(deckId: string): DeckOverviewData {
    const now = this.clock();
    const rolloverHour = this.getRolloverHour();
    const { dayStart, dayEnd } = getSrsDayBounds(now, rolloverHour);
    this.clearExpiredBurials(now, dayStart, rolloverHour);

    const tree = this.deckTree();
    const findInTree = (nodes: DeckTreeNode[]): DeckTreeNode | null => {
      for (const n of nodes) {
        if (n.id === deckId) return n;
        const childHit = findInTree(n.children);
        if (childHit) return childHit;
      }
      return null;
    };

    const rawDeck = this.deckRepo.getDeck(deckId);
    if (!rawDeck) {
      throw new Error(`Deck not found: ${deckId}`);
    }

    const foundNode = findInTree(tree);
    let node: DeckTreeNode = foundNode ?? {
      ...rawDeck,
      cardsCount: 0,
      totalCardsCount: 0,
      newCount: 0,
      learningCount: 0,
      dueCount: 0,
      buriedCount: 0,
      children: [],
    };

    let buriedNewCount = 0;
    let buriedLearnCount = 0;
    let buriedDueCount = 0;

    if (rawDeck.kind === 'normal') {
      const q = this.gatherNormalDeckQueue(deckId, this.normalDeckSnapshot(now, dayStart, dayEnd));
      buriedNewCount = q.buriedNewCount;
      buriedLearnCount = q.buriedLearnCount;
      buriedDueCount = q.buriedDueCount;
      node = {
        ...node,
        newCount: q.newCount,
        learningCount: q.learningCount,
        dueCount: q.dueCount,
        buriedCount: q.buriedCount,
      };
    } else {
      const q = this.evaluateFilteredDeck(rawDeck, now, dayStart, dayEnd);
      node = {
        ...node,
        cardsCount: q.cards.length,
        totalCardsCount: q.cards.length,
        newCount: q.newCount,
        learningCount: q.learningCount,
        dueCount: q.dueCount,
        buriedCount: q.buriedCount,
      };
    }

    const subIds =
      rawDeck.kind === 'normal'
        ? [rawDeck.id, ...this.deckRepo.getDescendantIds(rawDeck.id)]
        : [];
    let suspendedCount = 0;
    let learnedCardsCount = 0;
    if (subIds.length > 0) {
      const ph = subIds.map(() => '?').join(',');
      const statsRow = this.db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN s.state = 'suspended' THEN 1 ELSE 0 END), 0) AS suspendedCount,
             COALESCE(SUM(CASE WHEN s.state <> 'new' AND s.state <> 'suspended' THEN 1 ELSE 0 END), 0) AS learnedCount
           FROM srs_state s
           JOIN deck_card dc ON dc.knowledge_id = s.knowledge_id
           JOIN knowledge k ON k.id = s.knowledge_id
           WHERE dc.deck_id IN (${ph})${this.activeKnowledge()}`
        )
        .get(...subIds) as { suspendedCount: number; learnedCount: number };
      suspendedCount = statsRow.suspendedCount ?? 0;
      learnedCardsCount = statsRow.learnedCount ?? 0;
    }

    const preset =
      rawDeck.kind === 'normal' ? this.deckRepo.getEffectivePresetForDeck(rawDeck.id) : null;
    const studiedToday = this.studiedToday(rawDeck.kind === 'normal' ? rawDeck.id : undefined);
    const hasDue = node.newCount + node.learningCount + node.dueCount > 0;
    const congratsReason: DeckOverviewData['congratsReason'] = hasDue
      ? 'none'
      : rawDeck.kind === 'normal' && node.totalCardsCount === 0
      ? 'empty'
      : 'finished';

    return {
      deck: node,
      preset,
      newCount: node.newCount,
      learnCount: node.learningCount,
      dueCount: node.dueCount,
      buriedNewCount,
      buriedLearnCount,
      buriedDueCount,
      totalInDeck: node.totalCardsCount,
      suspendedCount,
      learnedCardsCount,
      studiedToday,
      congratsReason,
    };
  }

  rebuildFilteredDeck(deckId: string): DeckItem {
    const deck = this.deckRepo.getDeck(deckId);
    if (!deck || deck.kind !== 'filtered') {
      throw new Error(`Filtered deck not found: ${deckId}`);
    }
    const rolloverHour = this.getRolloverHour();
    const now = this.clock().toISOString();
    this.deckRepo.updateDeckMeta({ deckId, emptied: false }, rolloverHour);
    this.db.prepare(`UPDATE deck SET updated_at = ? WHERE id = ?`).run(now, deckId);
    return this.deckRepo.getDeck(deckId)!;
  }

  emptyFilteredDeck(deckId: string): DeckItem {
    const deck = this.deckRepo.getDeck(deckId);
    if (!deck || deck.kind !== 'filtered') {
      throw new Error(`Filtered deck not found: ${deckId}`);
    }
    const rolloverHour = this.getRolloverHour();
    return this.deckRepo.updateDeckMeta({ deckId, emptied: true }, rolloverHour);
  }

  customStudy(input: CustomStudyInput): { deckId: string; createdFiltered: boolean; count: number } {
    const target = this.deckRepo.getDeck(input.deckId);
    if (!target) {
      throw new Error(`Deck not found: ${input.deckId}`);
    }
    const now = this.clock();
    const rolloverHour = this.getRolloverHour();
    const todayKey = srsDayKey(now.getTime(), rolloverHour);
    const amount = Math.max(0, Math.floor(Number(input.amount) || 0));

    if (input.action === 'increase_new' || input.action === 'increase_review') {
      const preset = this.deckRepo.getEffectivePresetForDeck(target.id);
      const meta = target.limitsOverride;
      if (input.action === 'increase_new') {
        const base =
          (meta?.newLimitToday?.dayKey === todayKey ? meta.newLimitToday.value : null) ??
          meta?.newLimit ??
          preset.newPerDay;
        const nextLimit = Math.min(9999, base + amount);
        this.deckRepo.updateDeckMeta({ deckId: target.id, newLimitToday: nextLimit }, rolloverHour, now.getTime());
        return { deckId: target.id, createdFiltered: false, count: nextLimit };
      }
      const base =
        (meta?.reviewLimitToday?.dayKey === todayKey ? meta.reviewLimitToday.value : null) ??
        meta?.reviewLimit ??
        preset.reviewsPerDay;
      const nextLimit = Math.min(9999, base + amount);
      this.deckRepo.updateDeckMeta({ deckId: target.id, reviewLimitToday: nextLimit }, rolloverHour, now.getTime());
      return { deckId: target.id, createdFiltered: false, count: nextLimit };
    }

    const deckClause = `deck:"${target.fullName}"`;
    let filterSearch = deckClause;
    let filterLimit = 9999;
    let filterOrder: 'due' | 'retrievability_asc' | 'lapses_desc' | 'added' = 'due';
    let filterReschedule = true;

    if (input.action === 'review_forgotten') {
      const days = Math.max(1, amount || 1);
      filterSearch = `${deckClause} rated:${days}:1`;
      filterReschedule = true;
    } else if (input.action === 'review_ahead') {
      const days = Math.max(1, amount || 1);
      filterSearch = `${deckClause} prop:due<=${days}`;
      filterReschedule = true;
    } else if (input.action === 'preview_new') {
      const days = Math.max(1, amount || 1);
      filterSearch = `${deckClause} is:new added:${days}`;
      filterReschedule = false;
    } else if (input.action === 'study_by_state') {
      filterLimit = Math.max(1, Math.min(9999, amount || 100));
      const modeClause =
        input.mode === 'new'
          ? 'is:new'
          : input.mode === 'due'
          ? 'is:due'
          : '';
      const tagClause = input.tag && input.tag.trim() ? `tag:"${input.tag.trim()}"` : '';
      filterSearch = [deckClause, modeClause, tagClause].filter(Boolean).join(' ');
      filterOrder = input.mode === 'random' ? 'lapses_desc' : 'due';
      filterReschedule = input.mode !== 'new';
    }

    // REV-15: the deck is named in the language of the app; it is known again by its id and the name it got, so a deck the user renamed is left alone.
    const sessionName = input.sessionName?.trim().slice(0, 120) || 'Custom Study Session';
    const known = this.settings.get<{ id: string; name: string } | null>(CUSTOM_STUDY_DECK_SETTING, null);
    const existing = this.deckRepo
      .listDecks()
      .find((d) => d.kind === 'filtered' && ((d.id === known?.id && d.name === known.name) || d.fullName === 'Custom Study Session' || d.fullName === sessionName));
    if (existing && existing.name !== sessionName) this.deckRepo.renameDeck(existing.id, sessionName);

    let sessionDeck: DeckItem;
    const nowIso = now.toISOString();
    if (existing) {
      this.db
        .prepare(
          `UPDATE deck
           SET filter_search = ?, filter_limit = ?, filter_order = ?, filter_reschedule = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          filterSearch,
          filterLimit,
          filterOrder,
          filterReschedule ? 1 : 0,
          nowIso,
          existing.id,
        );
      this.deckRepo.updateDeckMeta({ deckId: existing.id, emptied: false }, rolloverHour);
      sessionDeck = this.deckRepo.getDeck(existing.id)!;
    } else {
      sessionDeck = this.deckRepo.createFilteredDeck({
        name: sessionName,
        filterSearch,
        filterLimit,
        filterOrder,
        filterReschedule,
      });
    }
    this.settings.set(CUSTOM_STUDY_DECK_SETTING, { id: sessionDeck.id, name: sessionName });

    const { dayStart, dayEnd } = getSrsDayBounds(now, rolloverHour);
    const evaluated = this.evaluateFilteredDeck(sessionDeck, now, dayStart, dayEnd);
    return {
      deckId: sessionDeck.id,
      createdFiltered: true,
      count: evaluated.cards.length,
    };
  }

  reschedulePreset(presetId: string): { updated: number } {
    if (!this.hasDeckTables()) return { updated: 0 };
    const preset = this.deckRepo.getPreset(presetId);
    if (!preset) {
      throw new Error(`Preset not found: ${presetId}`);
    }
    const decks = this.deckRepo
      .listDecks()
      .filter((d) => d.kind === 'normal' && d.effectivePresetId === preset.id);
    if (decks.length === 0) return { updated: 0 };

    const deckIds = decks.map((d) => d.id);
    const ph = deckIds.map(() => '?').join(',');
    const cutoffStr = preset.extra?.ignoreRevlogsBeforeDate?.trim() || '';
    const cutoffMs = cutoffStr ? Date.parse(`${cutoffStr}T00:00:00.000Z`) : 0;

    const cards = this.db
      .prepare(
        `SELECT s.*, dc.deck_id AS deckId
         FROM srs_state s
         JOIN deck_card dc ON dc.knowledge_id = s.knowledge_id
         JOIN knowledge k ON k.id = s.knowledge_id
         WHERE dc.deck_id IN (${ph})
           AND s.state IN ('review', 'learning', 'relearning')
           AND s.last_review IS NOT NULL${this.activeKnowledge()}`
      )
      .all(...deckIds) as Array<Schedule & { deckId: string }>;

    const lastLogStmt = this.db.prepare(
      `SELECT reviewed_at, rating, state_before
       FROM srs_review_log
       WHERE knowledge_id = ? AND rating >= 1
       ORDER BY reviewed_at DESC, rowid DESC LIMIT 1`
    );
    const updateStmt = this.db.prepare(
      `UPDATE srs_state SET due_at = ?, stability = ?, difficulty = ?, desired_retention = ? WHERE knowledge_id = ?`
    );

    let updated = 0;
    const seen = new Set<string>();
    const tx = this.db.transaction(() => {
      for (const row of cards) {
        if (seen.has(row.knowledge_id)) continue;
        seen.add(row.knowledge_id);
        const log = lastLogStmt.get(row.knowledge_id) as
          | { reviewed_at: string; rating: 1 | 2 | 3 | 4; state_before: string | null }
          | undefined;
        if (!log || !log.state_before) continue;
        if (cutoffMs && Number.isFinite(cutoffMs) && Date.parse(log.reviewed_at) < cutoffMs) {
          continue;
        }
        try {
          const parsed = JSON.parse(log.state_before) as { before?: Card };
          if (!parsed?.before) continue;
          const beforeCard: Card = {
            ...parsed.before,
            due: new Date(parsed.before.due),
            last_review: parsed.before.last_review ? new Date(parsed.before.last_review) : undefined,
          };
          const retention = this.getEffectiveRetentionForDeck(row.deckId, preset);
          const scheduler = this.getSchedulerForPreset(preset, retention);
          const next = scheduler.next(beforeCard, new Date(log.reviewed_at), log.rating).card;
          updateStmt.run(
            next.due.toISOString(),
            next.stability,
            next.difficulty,
            retention,
            row.knowledge_id,
          );
          updated += 1;
        } catch {
          // skip malformed log
        }
      }
    });
    tx();
    return { updated };
  }

  cardInfo(cardId: string): CardInfoData | null {
    const noteJoin = this.hasNoteCols()
      ? `LEFT JOIN card_note cn ON cn.id = c.note_id LEFT JOIN card_note_type cnt ON cnt.id = cn.note_type_id`
      : '';
    const typeSelect = this.hasNoteCols()
      ? `, COALESCE(cnt.name, 'Basic') AS noteTypeName`
      : `, 'Basic' AS noteTypeName`;

    const row = this.db
      .prepare(
        `SELECT s.*, k.created_at AS createdAt${typeSelect}
         FROM srs_state s
         JOIN knowledge k ON k.id = s.knowledge_id
         JOIN card_detail c ON c.knowledge_id = k.id
         ${noteJoin}
         WHERE s.knowledge_id = ?${this.activeKnowledge()}`
      )
      .get(cardId) as (Schedule & { createdAt: string; noteTypeName: string }) | undefined;
    if (!row) return null;

    const primaryDeckId = this.getPrimaryDeckForCard(cardId);
    const deck = primaryDeckId ? this.deckRepo.getDeck(primaryDeckId) : null;

    const logs = this.db
      .prepare(
        `SELECT id, reviewed_at, rating, duration_ms, entry_kind, interval, state_before
         FROM srs_review_log
         WHERE knowledge_id = ? AND rating >= 1
         ORDER BY reviewed_at DESC, rowid DESC LIMIT 50`
      )
      .all(cardId) as Array<{
      id: string;
      reviewed_at: string;
      rating: 1 | 2 | 3 | 4;
      duration_ms: number;
      entry_kind?: string | null;
      interval?: number | null;
      state_before?: string | null;
    }>;

    const firstReviewAt = logs.length > 0 ? logs[logs.length - 1].reviewed_at : null;
    const scheduledDays =
      row.state === 'review' && row.last_review
        ? Math.max(0, Math.round((Date.parse(row.due_at) - Date.parse(row.last_review)) / 86_400_000))
        : Math.max(0, Math.round(row.stability ?? 0));

    return {
      cardId,
      deckName: deck?.fullName ?? 'Default',
      noteTypeName: row.noteTypeName,
      createdAt: row.createdAt,
      firstReviewAt,
      lastReviewAt: row.last_review,
      dueAt: row.due_at,
      state: (row.state === 'suspended' ? 'review' : row.state) as CardInfoData['state'],
      reps: row.reps,
      lapses: row.lapses,
      scheduledDays,
      stability: row.stability ?? 0,
      difficulty: row.difficulty ?? 0,
      suspended: row.state === 'suspended',
      buriedUntil: row.buried_until ?? null,
      flagged: 0,
      reviews: logs.map((l) => {
        let stateBefore = l.entry_kind ?? 'review';
        let stateAfter = row.state;
        try {
          if (l.state_before) {
            const parsed = JSON.parse(l.state_before) as {
              before?: { state?: number };
              after?: { state?: number };
            };
            if (typeof parsed.before?.state === 'number') {
              stateBefore = states[parsed.before.state] ?? stateBefore;
            }
            if (typeof parsed.after?.state === 'number') {
              stateAfter = states[parsed.after.state] ?? stateAfter;
            }
          }
        } catch {}
        return {
          id: l.id,
          reviewedAt: l.reviewed_at,
          rating: l.rating,
          durationMs: l.duration_ms,
          stateBefore,
          stateAfter,
          scheduledDays: l.interval ?? 0,
        };
      }),
    };
  }
}
