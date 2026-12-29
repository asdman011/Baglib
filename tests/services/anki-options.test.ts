import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { SrsService } from '../../src/main/services/srs';
import { DeckRepository } from '../../src/main/database/repositories/deck.repository';
import { AnkiExportService } from '../../src/main/services/anki/apkg-export';
import { AnkiImportService } from '../../src/main/services/anki/apkg-import';
import { CardMediaStore } from '../../src/main/services/card-media';
import {
  DEFAULT_ANKI_PRESET_EXTRA,
  easyDaysToBalance,
  formatAnkiSteps,
  getDisabledNewSortOrders,
  mergeAnkiPresetExtra,
  mixQueues,
  parseAnkiPresetExtra,
  parseAnkiSteps,
  scheduleSm2,
} from '../../src/shared/srs-options';
import { parseFilteredSearch } from '../../src/shared/srs';

function createDb(): { db: Database.Database; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-anki-opt-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const db = new Database(dbPath);
  runMigrations(db, migrations);
  return {
    db,
    cleanup: () => {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function insertCard(
  db: Database.Database,
  opts: {
    id: string;
    deckId: string;
    front?: string;
    back?: string;
    state?: 'new' | 'learning' | 'review' | 'relearning' | 'suspended';
    dueAt?: string;
    lastReview?: string | null;
    stability?: number | null;
    difficulty?: number | null;
    reps?: number;
    lapses?: number;
    position?: number;
    createdAt?: string;
    noteId?: string | null;
    ord?: number | null;
  },
) {
  const now = opts.createdAt ?? '2026-12-01T08:00:00.000Z';
  db.prepare(
    `INSERT INTO knowledge (id, knowledge_type, work_id, created_at, updated_at) VALUES (?, 'card', NULL, ?, ?)`,
  ).run(opts.id, now, now);
  db.prepare(
    `INSERT INTO card_detail (knowledge_id, front, back, source_kind, note_id, ord, language)
     VALUES (?, ?, ?, 'note', ?, ?, 'en')`,
  ).run(opts.id, opts.front ?? `Front ${opts.id}`, opts.back ?? `Back ${opts.id}`, opts.noteId ?? null, opts.ord ?? null);
  db.prepare(
    `INSERT INTO srs_state (knowledge_id, state, due_at, stability, difficulty, reps, lapses, last_review, new_position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    opts.id,
    opts.state ?? 'new',
    opts.dueAt ?? '2026-12-01T08:00:00.000Z',
    opts.stability ?? null,
    opts.difficulty ?? null,
    opts.reps ?? 0,
    opts.lapses ?? 0,
    opts.lastReview ?? null,
    opts.position ?? 0,
  );
  db.prepare(
    `INSERT INTO deck_card (deck_id, knowledge_id, position, added_at) VALUES (?, ?, ?, ?)`,
  ).run(opts.deckId, opts.id, opts.position ?? 0, now);
}

describe('Anki options, scheduler parity & Deck Overview', () => {
  it('parses and formats steps across s, m, h, d units', () => {
    const res = parseAnkiSteps('30s 1m 10 2h 1d');
    assert.equal(res.error, undefined);
    assert.deepEqual(res.steps, [0.5, 1, 10, 120, 1440]);
    assert.equal(formatAnkiSteps(res.steps), '30s 1m 10m 2h 1d');
    assert.equal(parseAnkiSteps('1m bad').error !== undefined, true);
    assert.deepEqual(parseAnkiSteps('').steps, []);
  });

  it('merges srs_preset.anki_extra while preserving unknown Anki keys', () => {
    const raw = JSON.stringify({
      someFutureKey: 'preserve-me',
      id: 42,
      new: { bury: false, delays: [1, 10], extraSub: 99 },
      rev: { perDay: 150 },
      lapse: { minInt: 1 },
    });
    const merged = mergeAnkiPresetExtra(
      raw,
      { showTimer: true, maxTaken: 90, initialEase: 2.7 },
      { newPerDay: 15, reviewsPerDay: 120 },
    );
    const parsedRaw = JSON.parse(merged);
    assert.equal(parsedRaw.someFutureKey, 'preserve-me');
    assert.equal(parsedRaw.new.extraSub, 99);
    assert.equal(parsedRaw.new.perDay, 15);
    assert.equal(parsedRaw.new.initialFactor, 2700);
    assert.equal(parsedRaw.timer, 1);

    const typed = parseAnkiPresetExtra(merged);
    assert.equal(typed.showTimer, true);
    assert.equal(typed.maxTaken, 90);
    assert.equal(typed.initialEase, 2.7);
  });

  it('disables conflicting new card sort orders per gather priority', () => {
    assert.deepEqual(getDisabledNewSortOrders(0), []);
    assert.deepEqual(getDisabledNewSortOrders(3), [2, 3]);
    assert.deepEqual(getDisabledNewSortOrders(4), [2, 3, 4]);
  });

  it('converts Mon..Sun Easy Days percentages to Sun..Sat SrsBalance', () => {
    assert.equal(easyDaysToBalance([1, 1, 1, 1, 1, 1, 1]), null);
    assert.equal(easyDaysToBalance([0, 0, 0, 0, 0, 0, 0]), null);
    // Friday reduced (0.5), Sunday minimum (0.0)
    const bal = easyDaysToBalance([1, 1, 1, 1, 0.5, 1, 0]);
    assert.ok(bal);
    assert.equal(bal.days[0], 'minimum'); // Sun
    assert.equal(bal.days[5], 'reduced'); // Fri
    assert.equal(bal.days[1], 'normal'); // Mon
  });

  it('mixQueues orders before, after, and interleaved proportionally', () => {
    assert.deepEqual(mixQueues(['r1', 'r2'], ['n1', 'n2'], 1), ['r1', 'r2', 'n1', 'n2']);
    assert.deepEqual(mixQueues(['r1', 'r2'], ['n1', 'n2'], 2), ['n1', 'n2', 'r1', 'r2']);
    const mixed = mixQueues(['r1', 'r2', 'r3', 'r4'], ['n1', 'n2'], 0);
    assert.equal(mixed.length, 6);
    assert.deepEqual(mixed.filter((x) => x.startsWith('r')), ['r1', 'r2', 'r3', 'r4']);
    assert.deepEqual(mixed.filter((x) => x.startsWith('n')), ['n1', 'n2']);
  });

  it('runs classic SM-2 when FSRS is disabled on collection options', () => {
    const snap = {
      state: 'new' as const,
      scheduledDays: 0,
      elapsedDays: 0,
      reps: 0,
      lapses: 0,
      stepIndex: 0,
      easeFactor: 2.5,
      lastReviewAt: null,
      dueAt: '2026-12-03T10:00:00.000Z',
    };
    const nowMs = Date.parse('2026-12-03T10:00:00.000Z');
    const step1 = scheduleSm2({
      snapshot: snap,
      rating: 3,
      extra: DEFAULT_ANKI_PRESET_EXTRA,
      learningSteps: [1, 10],
      relearningSteps: [10],
      maxInterval: 36500,
      nowMs,
      rolloverHour: 4,
    });
    assert.equal(step1.state, 'learning');
    assert.equal(step1.stepIndex, 1);

    const grad = scheduleSm2({
      snapshot: { ...snap, state: 'learning', stepIndex: 1, reps: 1 },
      rating: 3,
      extra: { ...DEFAULT_ANKI_PRESET_EXTRA, graduatingIntervalGood: 3 },
      learningSteps: [1, 10],
      relearningSteps: [10],
      maxInterval: 36500,
      nowMs,
      rolloverHour: 4,
    });
    assert.equal(grad.state, 'review');
    assert.equal(grad.scheduledDays, 3);
  });

  it('"study more today" is dated by the scheduler\'s own clock, not the real date (2026-12-04)', () => {
    const { db, cleanup } = createDb();
    try {
      const now = new Date('2020-01-15T12:00:00.000Z');
      const srs = new SrsService(db, () => now);
      const repo = new DeckRepository(db);
      const deck = repo.createDeck({ name: 'Clock' });
      repo.assignPreset(deck.id, repo.savePreset({ name: 'Two', newPerDay: 2, reviewsPerDay: 2 }).id);
      for (let i = 0; i < 6; i++) insertCard(db, { id: `k-${i}`, deckId: deck.id, state: 'new', position: i });
      assert.equal(srs.queue(deck.id).newCount, 2);
      assert.equal(srs.customStudy({ deckId: deck.id, action: 'increase_new', amount: 3 }).count, 5);
      assert.equal(srs.queue(deck.id).newCount, 5);
    } finally {
      cleanup();
    }
  });

  it('KEY-955: the extra review deck is named in the language of the app, and a renamed one is left alone', () => {
    const { db, cleanup } = createDb();
    try {
      const srs = new SrsService(db, () => new Date('2026-12-01T12:00:00.000Z'));
      const repo = new DeckRepository(db);
      const deck = repo.createDeck({ name: 'Extra' });
      insertCard(db, { id: 'x1', deckId: deck.id, state: 'new' });
      const run = (sessionName?: string) => srs.customStudy({ deckId: deck.id, action: 'preview_new', amount: 2, ...(sessionName ? { sessionName } : {}) }).deckId;
      const first = run();
      assert.equal(run('مراجعة إضافية'), first);
      assert.equal(repo.getDeck(first)!.name, 'مراجعة إضافية');
      assert.equal(run('Extra review'), first);
      repo.renameDeck(first, 'Mine');
      assert.notEqual(run('Extra review'), first);
      assert.equal(repo.getDeck(first)!.name, 'Mine');
      assert.equal(srs.countSearch('is:new'), 1);
      assert.equal(srs.countSearch('is:review prop:due<=7'), 0);
      assert.equal(srs.countSearch(' '), 0);
    } finally {
      cleanup();
    }
  });

  it('enforces per-deck limits, today-only limits, ignore-review-limit, and limitsStartFromTop in SrsService', () => {
    const { db, cleanup } = createDb();
    try {
      const now = new Date('2026-12-03T12:00:00.000Z');
      const srs = new SrsService(db, () => now);
      const repo = new DeckRepository(db);

      const parent = repo.createDeck({ name: 'Parent' });
      const child = repo.createDeck({ name: 'Child', parentId: parent.id });
      const pPreset = repo.savePreset({
        name: 'ParentP',
        newPerDay: 2,
        reviewsPerDay: 2,
      });
      repo.assignPreset(parent.id, pPreset.id);

      for (let i = 0; i < 6; i++) {
        insertCard(db, {
          id: `c-${i}`,
          deckId: child.id,
          state: 'new',
          position: i,
        });
      }

      // Default: parent cap (2) caps child even if child limit higher
      repo.updateDeckMeta({ deckId: child.id, newLimit: 5 }, 4);
      assert.equal(srs.queue(child.id).newCount, 2);

      // Disable limitsStartFromTop -> child uses its own 5 limit!
      srs.setCollectionOptions({ limitsStartFromTop: false });
      assert.equal(srs.queue(child.id).newCount, 5);

      // Today-only override takes precedence over deck limit
      repo.updateDeckMeta({ deckId: child.id, newLimitToday: 3 }, 4, now.getTime());
      assert.equal(srs.queue(child.id).newCount, 3);

      // Disable newCardsIgnoreReviewLimit when reviewsDone exhausts review cap
      insertCard(db, {
        id: 'rev-done',
        deckId: child.id,
        state: 'review',
        dueAt: '2026-12-01T10:00:00.000Z',
        lastReview: '2026-11-20T10:00:00.000Z',
        reps: 2,
        stability: 5,
        difficulty: 5,
      });
      repo.updateDeckMeta({ deckId: child.id, reviewLimit: 1 }, 4);
      srs.setCollectionOptions({ newCardsIgnoreReviewLimit: false });
      // With 1 review due & reviewLimit 1 -> remRev is 1 -> new cards capped to 1
      assert.equal(srs.queue(child.id).newCount, 1);

      // Clean up
    } finally {
      cleanup();
    }
  });

  it('implements Display Order, SM-2 end-to-end, deckOverview, customStudy & filtered rebuild/empty', () => {
    const { db, cleanup } = createDb();
    try {
      const now = new Date('2026-12-03T12:00:00.000Z');
      const srs = new SrsService(db, () => now);
      const repo = new DeckRepository(db);

      const deck = repo.createDeck({ name: 'DisplayDeck' });
      const preset = repo.savePreset({
        name: 'CustomDisplay',
        newPerDay: 20,
        reviewsPerDay: 50,
        extra: {
          newMix: 2, // BEFORE_REVIEWS
          reviewOrder: 3, // INTERVALS_ASCENDING
          showTimer: true,
        },
      });
      repo.assignPreset(deck.id, preset.id);

      insertCard(db, { id: 'n1', deckId: deck.id, state: 'new', position: 0 });
      insertCard(db, {
        id: 'r-long',
        deckId: deck.id,
        state: 'review',
        dueAt: '2026-12-03T08:00:00.000Z',
        lastReview: '2026-11-01T08:00:00.000Z',
        stability: 20,
        difficulty: 5,
        reps: 4,
      });
      insertCard(db, {
        id: 'r-short',
        deckId: deck.id,
        state: 'review',
        dueAt: '2026-12-03T08:00:00.000Z',
        lastReview: '2026-12-01T08:00:00.000Z',
        stability: 2,
        difficulty: 5,
        reps: 2,
      });

      const q = srs.queue(deck.id);
      assert.equal(q.cards[0].id, 'n1'); // BEFORE_REVIEWS
      assert.equal(q.cards[1].id, 'r-short'); // shortest interval first
      assert.equal(q.cards[2].id, 'r-long');
      assert.equal(q.activePresetExtra?.showTimer, true);

      // Overview before review
      const ov = srs.deckOverview(deck.id);
      assert.equal(ov.newCount, 1);
      assert.equal(ov.dueCount, 2);
      assert.equal(ov.congratsReason, 'none');

      // Switch to SM-2 and grade n1
      srs.setCollectionOptions({ fsrsEnabled: false });
      const afterGrade = srs.grade({
        id: 'n1',
        revision: q.cards[0].revision,
        rating: 4, // Easy -> graduatingIntervalEasy (4 days)
        durationMs: 2500,
        deckId: deck.id,
      });
      assert.equal(afterGrade.fsrsEnabled, false);
      const info = srs.cardInfo('n1');
      assert.ok(info);
      assert.equal(info.state, 'review');
      assert.equal(info.scheduledDays, 4);
      assert.equal(info.reviews.length, 1);

      // Custom study increase_new
      const cs = srs.customStudy({ deckId: deck.id, action: 'increase_new', amount: 15 });
      assert.equal(cs.createdFiltered, false);
      assert.equal(cs.count, 35);

      // Custom study preview_new creates filtered deck + empty/rebuild works
      insertCard(db, { id: 'n2', deckId: deck.id, state: 'new', createdAt: now.toISOString() });
      const filteredRes = srs.customStudy({ deckId: deck.id, action: 'preview_new', amount: 2 });
      assert.equal(filteredRes.createdFiltered, true);
      assert.equal(filteredRes.count >= 1, true);
      srs.emptyFilteredDeck(filteredRes.deckId);
      assert.equal(srs.queue(filteredRes.deckId).cards.length, 0);
      srs.rebuildFilteredDeck(filteredRes.deckId);
      assert.equal(srs.queue(filteredRes.deckId).cards.length >= 1, true);

      // assignPresetToSubtree
      const sub = repo.createDeck({ name: 'Sub', parentId: deck.id });
      const count = repo.assignPresetToSubtree(deck.id, preset.id);
      assert.equal(count, 2);
      assert.equal(repo.getDeck(sub.id)?.effectivePresetId, preset.id);
    } finally {
      cleanup();
    }
  });

  it('parses prop:due, added, and rated filtered search clauses', () => {
    const clauses = parseFilteredSearch('prop:due<=3 added:7 rated:5:1');
    assert.equal(clauses[0].kind, 'prop_due');
    assert.equal(clauses[0].numValue, 3);
    assert.equal(clauses[1].kind, 'added');
    assert.equal(clauses[1].numValue, 7);
    assert.equal(clauses[2].kind, 'rated');
    assert.equal(clauses[2].numValue, 5);
    assert.equal(clauses[2].gradeFilter, 1);
  });

  it('round-trips extended preset anki_extra through .apkg export and import', async () => {
    const { db: db1, cleanup: clean1 } = createDb();
    const { db: db2, cleanup: clean2 } = createDb();
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-apkg-opt-'));
    try {
      const repo1 = new DeckRepository(db1);
      const deck1 = repo1.createDeck({ name: 'RoundTripDeck' });
      const p1 = repo1.savePreset({
        name: 'RT Preset',
        newPerDay: 12,
        reviewsPerDay: 88,
        extra: {
          showTimer: true,
          stopTimerOnAnswer: true,
          disableAutoplay: true,
          buryInterdayLearning: true,
          newMix: 2,
          reviewOrder: 4,
          easyDaysPercentages: [1, 1, 1, 1, 0.5, 1, 0],
        },
      });
      repo1.assignPreset(deck1.id, p1.id);
      insertCard(db1, { id: 'rt-c1', deckId: deck1.id, state: 'new' });

      const media1 = new CardMediaStore(path.join(tmpOut, 'm1'));
      const media2 = new CardMediaStore(path.join(tmpOut, 'm2'));
      const pkgPath = path.join(tmpOut, 'rt.apkg');
      new AnkiExportService(db1, media1).exportToFile(pkgPath, { deckId: deck1.id });
      new AnkiImportService(db2, media2).importFile(pkgPath, { policy: 'always' });

      const repo2 = new DeckRepository(db2);
      const importedPreset = repo2.listPresets().find((p) => p.name === 'RT Preset');
      assert.ok(importedPreset);
      assert.equal(importedPreset.extra?.showTimer, true);
      assert.equal(importedPreset.extra?.stopTimerOnAnswer, true);
      assert.equal(importedPreset.extra?.disableAutoplay, true);
      assert.equal(importedPreset.extra?.newMix, 2);
      assert.equal(importedPreset.extra?.reviewOrder, 4);
      assert.deepEqual(importedPreset.extra?.easyDaysPercentages, [1, 1, 1, 1, 0.5, 1, 0]);
    } finally {
      clean1();
      clean2();
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  });
});
