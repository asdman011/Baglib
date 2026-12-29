import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { StudyPlannerRepository } from '../../src/main/database/repositories/study-planner.repository';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { homeGreetingKey } from '../../src/renderer/components/dashboard/HomeDashboardView';
import { orderTodayCourses, TodayFocus } from '../../src/renderer/components/dashboard/TodayFocus';
import { QuickNoteScratchpad } from '../../src/renderer/components/dashboard/QuickNoteScratchpad';
import { StudyPlannerView } from '../../src/renderer/components/dashboard/StudyPlannerView';
import { formatMiniClock, PlannerMiniWidget } from '../../src/renderer/components/dashboard/PlannerMiniWidget';
import {
  formatNextOccurrenceWhen,
  formatTaskDueDate,
  formatTaskRecurrence,
  formatTaskReminderTime,
  reorderTaskLists,
  restoreDeletedTask,
} from '../../src/renderer/components/dashboard/planner-helpers';
import { buildPrayerStatusSnapshot, DEFAULT_ATHAN_SETTINGS } from '../../src/shared/athan-calculator';
import { OPEN_SETTINGS_WINDOW_EVENT } from '../../src/renderer/utils/settings-navigation';
import { STUDY_NOTE_OPEN } from '../../src/renderer/utils/study-navigation';
import { translations } from '../../src/renderer/translations';
import { sortPlannerTasks, type StudyTask, type TaskList } from '../../src/shared/study-planner';
import type { TodayCourseRow } from '../../src/shared/today-courses';
import type { BookItem } from '../../src/shared/types/work';
import type { SunnahCatalog } from '../../src/shared/types/sunnah';

function setupDom() {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const proto = window.HTMLElement.prototype as unknown as {
    showModal?: () => void;
    close?: () => void;
    getBoundingClientRect?: () => DOMRect;
  };
  if (typeof proto.showModal !== 'function') proto.showModal = () => {};
  if (typeof proto.close !== 'function') proto.close = () => {};
  proto.getBoundingClientRect = () =>
    ({ x: 100, y: 200, left: 100, right: 140, top: 200, bottom: 230, width: 40, height: 30, toJSON() {} } as DOMRect);
  Object.assign(window, { innerWidth: 1200, innerHeight: 800 });

  const localMap = new Map<string, string>();
  const storageStub = {
    getItem: (k: string) => localMap.get(k) ?? null,
    setItem: (k: string, v: string) => { localMap.set(k, String(v)); },
    removeItem: (k: string) => { localMap.delete(k); },
    clear: () => { localMap.clear(); },
  };
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  const keys = [
    'window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT', 'requestAnimationFrame',
    'HTMLElement', 'Node', 'Event', 'CustomEvent', 'localStorage', 'sessionStorage',
  ] as const;
  const prev = new Map(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const values: Record<string, unknown> = {
    window,
    document: window.document,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (cb: () => void) => {
      const id = setTimeout(() => { pendingTimers.delete(id); cb(); }, 0);
      pendingTimers.add(id);
      return id;
    },
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    Event: window.Event,
    CustomEvent: window.CustomEvent,
    localStorage: storageStub,
    sessionStorage: storageStub,
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storageStub });
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: storageStub });
  for (const [k, v] of Object.entries(values)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const restore = () => {
    for (const id of pendingTimers) clearTimeout(id);
    pendingTimers.clear();
    for (const [k, d] of prev) {
      if (d) Object.defineProperty(globalThis, k, d);
      else Reflect.deleteProperty(globalThis, k);
    }
  };
  return { window, restore };
}

test('HOM-14: greeting is Peace be upon you between 22:00 and Fajr, and day greetings otherwise', () => {
  const at = (h: number, m: number) => new Date(2026, 11, 28, h, m, 0);
  assert.equal(homeGreetingKey(at(22, 0), '05:35'), 'dashGreetingNight');
  assert.equal(homeGreetingKey(at(3, 30), '05:35'), 'dashGreetingNight');
  assert.equal(homeGreetingKey(at(5, 34), '05:35'), 'dashGreetingNight');
  assert.equal(homeGreetingKey(at(5, 35), '05:35'), 'dashGreetingMorning');
  assert.equal(homeGreetingKey(at(11, 59), '05:35'), 'dashGreetingMorning');
  assert.equal(homeGreetingKey(at(12, 0), '05:35'), 'dashGreetingAfternoon');
  assert.equal(homeGreetingKey(at(17, 0), '05:35'), 'dashGreetingEvening');
  assert.equal(homeGreetingKey(at(21, 59), '05:35'), 'dashGreetingEvening');
  // Without prayer times, falls back to 04:00
  assert.equal(homeGreetingKey(at(3, 30), undefined), 'dashGreetingNight');
  assert.equal(homeGreetingKey(at(4, 0), undefined), 'dashGreetingMorning');
});

test('HOM-08: started courses stand before unstarted courses, while user saved order always wins', () => {
  const row = (id: string, done: number, percent: number, lastActivityMs: number): TodayCourseRow => ({
    id,
    sourceId: id,
    kind: 'pathway',
    name: id,
    nextTitle: 'Step 1',
    nextKind: 'step',
    nextSection: null,
    nextState: 'next',
    nextMinutes: null,
    nextDetail: null,
    provider: null,
    logoUrl: null,
    position: null,
    estimatedCompletion: null,
    imageUrl: null,
    resumeSeconds: 0,
    done,
    total: 4,
    percent,
    progressIsPercent: false,
    lastActivityMs,
    pace: null,
    openTarget: { kind: 'pathway', pathwayId: id, stepId: 's1' },
  });

  const rows = [
    row('unstarted-newest', 0, 0, 9000),
    row('started-older', 1, 25, 2000),
    row('started-recent', 2, 50, 5000),
    row('unstarted-older', 0, 0, 1000),
  ];

  // Default: started (most recent first), then unstarted (most recent first)
  assert.deepEqual(
    orderTodayCourses(rows, []).map(r => r.id),
    ['started-recent', 'started-older', 'unstarted-newest', 'unstarted-older'],
  );

  // User's own order always wins even if an unstarted course is placed first
  assert.deepEqual(
    orderTodayCourses(rows, ['unstarted-older', 'started-older']).map(r => r.id),
    ['unstarted-older', 'started-older', 'started-recent', 'unstarted-newest'],
  );
});

test('HOM-04, HOM-09, HOM-13: Home prayer change-city link, aligned Arabic book title, and Arabic digits', async () => {
  const { window, restore } = setupDom();
  const openedSettings: unknown[] = [];
  window.addEventListener(OPEN_SETTINGS_WINDOW_EVENT, ev => {
    openedSettings.push((ev as CustomEvent).detail);
  });

  const arBook: BookItem = {
    id: 'b-ar',
    title: 'الورقات',
    author: 'الجويني',
    format: 'digital',
    digitalFormat: 'pdf',
    filePath: 'D:\\waraqat.pdf',
    readingStatus: 'reading',
    readingProgress: 75,
    categories: [],
  } as BookItem;

  const cat: SunnahCatalog = {
    version: 1,
    sha256: 'x',
    importedAt: '',
    hadithCount: 1,
    collections: [{ id: 'Bukhari', hadithCount: 1, chapters: [{ number: 1, title: { ar: 'الصوم', en: 'Fasting' }, hadithCount: 1 }] }],
  };

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [arBook],
      getAllNotes: async () => [],
      categories: { getTree: async () => [] },
      tags: { getAll: async () => [] },
      settings: { get: async (_k: string, d: unknown) => d, set: async () => true },
      sunnah: {
        catalog: async () => ({ ok: true, data: cat }),
        chapter: async () => ({
          ok: true,
          data: {
            number: 1,
            title: { ar: 'الصوم', en: 'Fasting' },
            hadithCount: 1,
            collection: 'Bukhari',
            hadiths: [{
              id: 'h2003',
              number: '2003',
              section: { number: '1', title: { ar: '', en: '' } },
              comment: '',
              grade: { ar: 'صحيح', en: 'Sahih' },
              text: { ar: { full: '', isnad: '', matn: 'حديث اليوم' }, en: { full: '', isnad: '', matn: 'Hadith today' } },
            }],
          },
        }),
      },
      knowledgeCards: { reviewQueue: async () => ({ cards: [], due: 5, newCount: 5, nextDue: null, reviewedToday: 0 }) },
    },
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(TodayFocus, {
      onAddBooks: () => {},
      prayer: buildPrayerStatusSnapshot(DEFAULT_ATHAN_SETTINGS, new Date('2026-12-28T01:30:00Z')),
    });
  }

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
    });
    await act(async () => new Promise(r => setTimeout(r, 80)));

    // Arabic mode: HOM-13 checks Arabic digits on hadith number and prayer times (no ASCII digits)
    const hadithSourceAr = window.document.querySelector('[data-today-hadith-source]')?.textContent || '';
    assert.ok(hadithSourceAr.includes('٢٠٠٣'), `Expected Arabic digits ٢٠٠٣ in ${hadithSourceAr}`);
    assert.equal(/[0-9]/.test(hadithSourceAr), false, `No Latin digits in Arabic hadith source: ${hadithSourceAr}`);

    const prayerTextAr = window.document.querySelector('[data-today-prayer]')?.textContent || '';
    assert.equal(/[0-9]/.test(prayerTextAr), false, `No Latin digits in Arabic prayer card: ${prayerTextAr}`);

    // HOM-04: "Change the city" button opens prayer settings panel
    const changeCityBtn = window.document.querySelector('[data-today-prayer-change-city]') as HTMLButtonElement;
    assert.ok(changeCityBtn, 'Change the city button should exist');
    assert.equal(changeCityBtn.textContent, translations.ar.todayPrayerChangeCity);
    await act(async () => changeCityBtn.click());
    assert.deepEqual(openedSettings[0], { section: 'prayer', panel: 'prayer' });

    // Switch to English: HOM-09 checks book title/author stay aligned to start (no dir="auto" on block <p>)
    await act(async () => workspace.toggleLanguage());
    await act(async () => new Promise(r => setTimeout(r, 40)));
    const spotlight = window.document.querySelector('[data-today-book-spotlight]')!;
    const titleP = spotlight.querySelector('p[title="الورقات"]');
    assert.ok(titleP, 'Arabic book title paragraph should exist');
    assert.equal(titleP.getAttribute('dir'), null, 'Book title paragraph must not set dir="auto" (uses <bdi> + text-start)');
    assert.ok(titleP.className.includes('text-start'));
    assert.ok(titleP.querySelector('bdi')?.textContent === 'الورقات');
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('HOM-06, HOM-07, HOM-15: Quick note plain words, menu closes on Escape/outside click, saved toast opens note', async () => {
  const { window, restore } = setupDom();
  const savedNotes: Array<{ id: string; title: string; content: string }> = [];
  let openedNoteEventCount = 0;
  window.addEventListener(STUDY_NOTE_OPEN, () => { openedNoteEventCount += 1; });

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      categories: { getTree: async () => [] },
      tags: { getAll: async () => [] },
      settings: { get: async () => null, set: async () => true },
      studyNotes: {
        list: async () => [],
        save: async (note: { id?: string; title: string; content: string }) => {
          const saved = { id: note.id || 'note-950', title: note.title, content: note.content, aliases: [], tags: [], createdAt: '', updatedAt: '' };
          savedNotes.push(saved);
          return saved;
        },
        onChanged: () => () => {},
      },
      personalLists: { all: async () => [], add: async () => {} },
    },
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(QuickNoteScratchpad, { fill: true });
  }

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness))));
    });
    await act(async () => workspace.toggleLanguage()); // English
    await act(async () => new Promise(r => setTimeout(r, 400)));

    // HOM-07: plain words and no "Draft saved" when empty
    assert.equal(window.document.querySelector('[data-scratchpad-autosave-status]')?.textContent, '');
    assert.ok(window.document.body.textContent?.includes('Quick note'));
    assert.ok(window.document.body.textContent?.includes('Save to my notes'));
    assert.ok(window.document.body.textContent?.includes('Belongs to no book'));

    // HOM-06: open ... menu, close with Escape, re-open, close with outside pointerdown
    const moreBtn = window.document.querySelector('[data-note-more]') as HTMLButtonElement;
    assert.ok(moreBtn);
    await act(async () => moreBtn.click());
    assert.ok(window.document.querySelector('[data-note-more-menu]'), 'More menu should open');
    await act(async () => {
      window.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), { key: 'Escape' }));
    });
    assert.equal(window.document.querySelector('[data-note-more-menu]'), null, 'Escape should close More menu');

    await act(async () => moreBtn.click());
    assert.ok(window.document.querySelector('[data-note-more-menu]'));
    await act(async () => {
      window.document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
    });
    assert.equal(window.document.querySelector('[data-note-more-menu]'), null, 'Outside click should close More menu');

    // HOM-15: write note, save, toast offers "Open the note" and clicking it dispatches STUDY_NOTE_OPEN
    await act(async () => {
      const placeholder = window.document.querySelector('[data-quicknote-placeholder]') as HTMLElement;
      placeholder.click();
    });
    await act(async () => new Promise(r => setTimeout(r, 30)));
    const textarea = window.document.querySelector('textarea') as HTMLTextAreaElement | null;
    assert.ok(textarea, 'Editor textarea should render when researchEditorAvailable is false');
    const propsKey = Object.keys(textarea).find(k => k.startsWith('__reactProps$'))!;
    await act(async () => {
      (textarea as unknown as Record<string, { onChange: (e: unknown) => void }>)[propsKey].onChange({ target: { value: 'Qiyas needs four parts' } });
    });
    const saveBtn = window.document.querySelector('[data-scratchpad-save]') as HTMLButtonElement;
    assert.equal(saveBtn.disabled, false);
    await act(async () => saveBtn.click());
    await act(async () => new Promise(r => setTimeout(r, 30)));

    assert.equal(savedNotes.length, 1);
    const toastEl = window.document.querySelector('[data-feedback-toast]');
    assert.ok(toastEl, 'Saved toast should appear');
    assert.ok(toastEl.textContent?.includes('Saved in your notes'));
    const openBtn = [...toastEl.querySelectorAll('button')].find(b => b.textContent?.includes('Open the note'));
    assert.ok(openBtn, 'Toast should have Open the note button');
    await act(async () => openBtn.click());
    assert.equal(openedNoteEventCount, 1);
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('TSK-02, TSK-04, TSK-07, TSK-08: date formatting, list drag reorder, exact SQLite undo, and Tasks naming', async () => {
  // TSK-08: Tasks / المهام everywhere
  assert.equal(translations.en.plannerTitle, 'Tasks');
  assert.equal(translations.ar.plannerTitle, 'المهام');
  assert.equal(translations.en.settingsSectionPlanner, 'Tasks');
  assert.equal(translations.ar.settingsSectionPlanner, 'المهام');

  // TSK-04: human-readable dates, overdue plurals, recurrence & reminder words
  const tEn = (k: keyof typeof translations.en, p?: Record<string, string | number>) =>
    Object.entries(p ?? {}).reduce((s, [a, b]) => s.replaceAll(`{${a}}`, String(b)), translations.en[k]);
  const tAr = (k: keyof typeof translations.ar, p?: Record<string, string | number>) =>
    Object.entries(p ?? {}).reduce((s, [a, b]) => s.replaceAll(`{${a}}`, String(b)), translations.ar[k]);

  assert.deepEqual(formatTaskDueDate('2026-12-28', '2026-12-28', 'open', 'en', tEn), { label: 'Today', overdue: false });
  assert.deepEqual(formatTaskDueDate('2026-12-29', '2026-12-28', 'open', 'en', tEn), { label: 'Tomorrow', overdue: false });
  assert.deepEqual(formatTaskDueDate('2026-12-24', '2026-12-28', 'open', 'en', tEn), { label: '4 days late', overdue: true });
  assert.deepEqual(formatTaskDueDate('2026-12-27', '2026-12-28', 'open', 'ar', tAr), { label: 'متأخرة يومًا', overdue: true });
  assert.deepEqual(formatTaskDueDate('2026-12-26', '2026-12-28', 'open', 'ar', tAr), { label: 'متأخرة يومين', overdue: true });
  assert.deepEqual(formatTaskDueDate('2026-12-24', '2026-12-28', 'open', 'ar', tAr), { label: 'متأخرة ٤ أيام', overdue: true });
  assert.equal(formatTaskRecurrence({ kind: 'weekly' }, 'en', tEn), 'Every week');
  assert.equal(formatTaskRecurrence({ kind: 'weekly' }, 'ar', tAr), 'كل أسبوع');
  assert.equal(formatTaskReminderTime('2026-12-29T09:00', 'en'), '9:00');
  assert.equal(formatTaskReminderTime('2026-12-29T09:00', 'ar'), '٩:٠٠');
  assert.equal(formatNextOccurrenceWhen('2027-01-04', '2026-12-28', 'en', tEn), 'next Monday');
  assert.ok(formatNextOccurrenceWhen('2027-01-04', '2026-12-28', 'ar', tAr).includes('القادم'));

  // TSK-02: drag reorder helper
  const baseLists: TaskList[] = [
    { id: 'l1', name: 'One', icon: null, groupName: null, sortOrder: 0, createdAt: '', updatedAt: '' },
    { id: 'l2', name: 'Two', icon: null, groupName: null, sortOrder: 1, createdAt: '', updatedAt: '' },
    { id: 'l3', name: 'Three', icon: null, groupName: null, sortOrder: 2, createdAt: '', updatedAt: '' },
  ];
  const patches = reorderTaskLists(baseLists, 'l3', 'l1');
  assert.deepEqual(patches.map(p => [p.list.id, p.sortOrder]), [['l3', 0], ['l1', 1], ['l2', 2]]);

  // TSK-07: exact SQLite undo preserves note, steps, and exact position even with tied sortOrders
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  runMigrations(db, migrations);
  try {
    const repo = new StudyPlannerRepository(db);
    const first = repo.save({ title: 'First', description: 'note 1', status: 'open', startDate: null, dueDate: null, priority: 0, sortOrder: 0, references: [] });
    const middle = repo.save({
      title: 'Middle with steps',
      description: 'Detailed note to keep',
      status: 'open',
      startDate: null,
      dueDate: '2026-12-28',
      priority: 1,
      sortOrder: 0,
      references: [{ target: 'book:b1', label: 'Riyad' }],
      important: true,
      steps: [
        { id: 'st-1', title: 'Step one', done: true },
        { id: 'st-2', title: 'Step two', done: false },
      ],
    });
    const last = repo.save({ title: 'Last', description: '', status: 'open', startDate: null, dueDate: null, priority: 0, sortOrder: 0, references: [] });

    const beforeDelete = repo.list();
    const expectedManualOrder = sortPlannerTasks(beforeDelete, 'manual', 'en').map(t => t.title);

    repo.logTime({ taskId: middle.id, startedAt: '2026-12-28T10:00:00.000Z', endedAt: '2026-12-28T10:25:00.000Z' });
    repo.remove(middle.id, middle.updatedAt);

    const api = {
      restore: async (id: string) => repo.restore(id),
      save: async (input: Parameters<StudyPlannerRepository['save']>[0]) => repo.save(input),
    };
    const restored = await restoreDeletedTask(api, middle);
    assert.equal(restored.id, middle.id, 'links to the task still lead to it');
    assert.equal(repo.timeTotals()[middle.id], 25 * 60, 'the recorded study time is still on it');
    const afterUndo = sortPlannerTasks(repo.list(), 'manual', 'en');
    assert.deepEqual(afterUndo.map(t => t.title), expectedManualOrder, 'exact manual order restored even with tied sortOrder');

    // Also verify distinct sortOrders (10, 20, 30) restore the middle item in exact middle position
    const a = repo.save({ title: 'Order A', description: '', status: 'open', startDate: null, dueDate: null, priority: 0, sortOrder: 10, references: [] });
    const b = repo.save({ title: 'Order B', description: 'keep me', status: 'open', startDate: null, dueDate: null, priority: 0, sortOrder: 20, references: [] });
    const c = repo.save({ title: 'Order C', description: '', status: 'open', startDate: null, dueDate: null, priority: 0, sortOrder: 30, references: [] });
    repo.remove(b.id, b.updatedAt);
    await restoreDeletedTask(api, b);
    const distinctTitles = sortPlannerTasks(repo.list(), 'manual', 'en')
      .map(t => t.title)
      .filter(title => title.startsWith('Order '));
    assert.deepEqual(distinctTitles, ['Order A', 'Order B', 'Order C'], 'exact middle order restored for distinct sortOrders');
    assert.ok(a.id && c.id);
    assert.equal(restored.description, 'Detailed note to keep');
    assert.deepEqual(restored.steps, [
      { id: 'st-1', title: 'Step one', done: true },
      { id: 'st-2', title: 'Step two', done: false },
    ]);
    assert.equal(restored.important, true);
    assert.deepEqual(restored.references, [{ target: 'book:b1', label: 'Riyad' }]);

    // Deleting and restoring a completed recurring task must NOT create a duplicate successor
    const rep = repo.save({ title: 'Weekly review', description: '', status: 'open', startDate: null, dueDate: '2026-12-28', priority: 0, sortOrder: 5, references: [], recurrence: { kind: 'weekly' } });
    const doneRep = repo.save({ ...rep, status: 'completed', expectedUpdatedAt: rep.updatedAt });
    const countBeforeDel = repo.list().length;
    repo.remove(doneRep.id, doneRep.updatedAt);
    await restoreDeletedTask(api, doneRep);
    assert.equal(repo.list().length, countBeforeDel, 'restoring a completed repeating task does not spawn a duplicate');
    assert.ok(first.id && last.id);
  } finally {
    db.close();
  }
});

test('TSK-07 & TSK-11 UI: delete without confirm + Undo, and search empty state adds query as task', async () => {
  const { window, restore } = setupDom();
  let confirmCalled = 0;
  (window as unknown as { confirm: () => boolean }).confirm = () => { confirmCalled += 1; return false; };

  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  runMigrations(db, migrations);
  const repo = new StudyPlannerRepository(db);
  repo.save({
    title: 'Read the chapter on patience',
    description: 'Important reflection note',
    status: 'open',
    startDate: null,
    dueDate: '2026-12-28',
    priority: 0,
    sortOrder: 0,
    references: [],
    steps: [{ id: 's1', title: 'Part 1', done: true }],
  });

  const settingsStore = new Map<string, unknown>();
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      settings: {
        get: async (k: string, d?: unknown) => (settingsStore.has(k) ? settingsStore.get(k) : d),
        set: async (k: string, v: unknown) => { settingsStore.set(k, v); return true; },
      },
      planner: {
        list: async () => repo.list(),
        lists: async () => repo.lists(),
        saveList: async (input: Parameters<StudyPlannerRepository['saveList']>[0]) => repo.saveList(input),
        removeList: async (id: string, expected: string) => repo.removeList(id, expected),
        renameGroup: async (name: string, next: string | null) => repo.renameGroup(name, next),
        save: async (input: Parameters<StudyPlannerRepository['save']>[0]) => repo.save(input),
        remove: async (id: string, expected: string) => repo.remove(id, expected),
        restore: async (id: string) => repo.restore(id),
        timeTotals: async () => repo.timeTotals(),
      },
    },
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(StudyPlannerView);
  }
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness))));
    });
    await act(async () => new Promise(r => setTimeout(r, 30)));
    await act(async () => workspace.toggleLanguage());

    // TSK-11: Search for "zakat" -> names the word, clicking "+ Add" creates the task
    const searchInput = window.document.querySelector('[data-planner-search]') as HTMLInputElement;
    const propsKey = Object.keys(searchInput).find(k => k.startsWith('__reactProps$'))!;
    await act(async () => {
      (searchInput as unknown as Record<string, { onChange: (e: unknown) => void }>)[propsKey].onChange({ target: { value: 'zakat' } });
    });
    const emptyText = window.document.querySelector('[data-planner-empty-text]')?.textContent || '';
    assert.ok(emptyText.includes('zakat'), `Empty search message should name query: ${emptyText}`);
    const addBtn = window.document.querySelector('[data-planner-search-add]') as HTMLButtonElement;
    assert.ok(addBtn);
    await act(async () => addBtn.click());
    await act(async () => new Promise(r => setTimeout(r, 30)));
    assert.ok(repo.list().some(t => t.title === 'zakat'), 'Clicking Add should create the task');

    // TSK-07: Open details and delete -> NO window.confirm, toast with Undo, Undo restores note + steps
    const editBtn = [...window.document.querySelectorAll('[data-planner-edit]')].find(el => el.textContent?.includes('Read the chapter on patience')) as HTMLButtonElement;
    assert.ok(editBtn);
    await act(async () => editBtn.click());
    const deleteBtn = window.document.querySelector('[data-planner-detail-delete]') as HTMLButtonElement;
    assert.ok(deleteBtn);
    await act(async () => deleteBtn.click());
    await act(async () => new Promise(r => setTimeout(r, 40)));
    assert.equal(confirmCalled, 0, 'Deleting a task must not call window.confirm');
    assert.equal(repo.list().some(t => t.title === 'Read the chapter on patience'), false);

    const toastEl = window.document.querySelector('[data-feedback-toast]');
    assert.ok(toastEl?.textContent?.includes('Read the chapter on patience'));
    const undoBtn = [...toastEl!.querySelectorAll('button')].find(b => b.textContent === translations.en.undo);
    assert.ok(undoBtn, 'Delete toast should offer Undo');
    await act(async () => undoBtn.click());
    await act(async () => new Promise(r => setTimeout(r, 40)));

    const restored = repo.list().find(t => t.title === 'Read the chapter on patience');
    assert.ok(restored, 'Undo should restore the deleted task');
    assert.equal(restored.description, 'Important reflection note');
    assert.deepEqual(restored.steps, [{ id: 's1', title: 'Part 1', done: true }]);
  } finally {
    await act(async () => root.unmount());
    db.close();
    restore();
  }
});

test('TSK-09: mini timer shows today tasks, Nothing from the list, 15/25/50/Open presets, and Start is ready immediately', async () => {
  assert.equal(formatMiniClock(0, 25), '25:00');
  assert.equal(formatMiniClock(65, 25), '23:55');
  assert.equal(formatMiniClock(65, null), '01:05');

  const { window, restore } = setupDom();
  const logged: Array<{ taskId: string | null }> = [];
  const today = new Date().toISOString().slice(0, 10);
  const sampleTasks: StudyTask[] = [
    {
      id: 't1',
      title: 'Read chapter 1',
      description: '',
      status: 'open',
      startDate: null,
      dueDate: today,
      priority: 0,
      sortOrder: 0,
      references: [],
      myDay: today,
      completedAt: null,
      createdAt: '',
      updatedAt: '',
    },
  ];

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      planner: {
        list: async () => sampleTasks,
        logTime: async (input: { taskId: string | null; startedAt: string; endedAt: string }) => {
          logged.push({ taskId: input.taskId });
          return { log: { id: 'l1', ...input, seconds: 60 }, totalSeconds: 60 };
        },
        toggleMiniWindow: async () => ({ open: false }),
      },
    },
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(PlannerMiniWidget);
  }
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
    });
    await act(async () => workspace.toggleLanguage());
    await act(async () => new Promise(r => setTimeout(r, 30)));

    // Switch to Timer tab
    const timerTab = window.document.querySelector('[data-planner-mini-tab="timer"]') as HTMLButtonElement;
    await act(async () => timerTab.click());

    assert.ok(window.document.querySelector('[data-planner-timer-choice="t1"]'));
    assert.ok(window.document.querySelector('[data-planner-timer-choice="__none__"]'));
    assert.equal(window.document.querySelector('[data-planner-mini-clock]')?.textContent, '25:00');

    // Start button is immediately enabled
    const startBtn = window.document.querySelector('[data-planner-timer-start]') as HTMLButtonElement;
    assert.ok(startBtn);
    assert.equal(startBtn.disabled, false);

    // Choose 50 minutes preset and "Nothing from the list"
    await act(async () => {
      (window.document.querySelector('[data-planner-timer-preset="50"]') as HTMLButtonElement).click();
      (window.document.querySelector('[data-planner-timer-choice="__none__"]') as HTMLButtonElement).click();
    });
    assert.equal(window.document.querySelector('[data-planner-mini-clock]')?.textContent, '50:00');

    await act(async () => startBtn.click());
    assert.ok(window.document.querySelector('[data-planner-timer-stop]'), 'Timer should be running');
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});
