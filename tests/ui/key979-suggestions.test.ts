import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { AddonsProvider } from '../../src/renderer/components/features/useAddons';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { Modal } from '../../src/renderer/components/ui/Modal';
import { StatisticsWorkspace } from '../../src/renderer/components/statistics/StatisticsWorkspace';
import { findLastReadBook, hasRecordedStatisticsActivity } from '../../src/renderer/components/statistics/statistics-empty';
import { PacePanel, filterPaceChoices, formatPacePerDay, presetEndDate, previewPaceForDraft } from '../../src/renderer/components/statistics/PacePanel';
import { MaterialCount } from '../../src/renderer/components/library/MaterialCount';
import { PaginationBar } from '../../src/renderer/components/library/PaginationBar';
import { LibraryGridView } from '../../src/renderer/components/library/LibraryGridView';
import { PlannerListMenu } from '../../src/renderer/components/dashboard/PlannerListMenu';
import { DashboardQuranCard } from '../../src/renderer/components/dashboard/DashboardQuranCard';
import { dismissOverlaysForTour, hasUnsavedTypedContent, openPageOverlays, watchTyping } from '../../src/renderer/components/tours/tour-overlays';
import { pace, PACE_SETTING, type PaceGoal } from '../../src/shared/pace';
import { PLANNER_THEMES, type PlannerSort, type TaskList } from '../../src/shared/study-planner';
import { defaultAddonsState, toAddonStatusList } from '../../src/shared/addons';
import type { StatisticsSnapshot } from '../../src/shared/statistics-workspace';
import type { BookItem } from '../../src/shared/types/work';
import type { QuranMushafPage } from '../../src/shared/types/quran';
import { GLOBAL_SEARCH_HUB_OPEN_EVENT } from '../../src/renderer/utils/search-hub';
import { SOURCE_SEARCH_EVENT } from '../../src/renderer/utils/source-search-handoff';
import { invalidateQuranCatalogCache } from '../../src/renderer/utils/quran-catalog';
import { translations, type TranslationKey } from '../../src/renderer/translations';

function installDom() {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const storage = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, String(v)); },
    removeItem: (k: string) => { storage.delete(k); },
    clear: () => { storage.clear(); },
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: mockStorage });
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: mockStorage });
  if (typeof window.HTMLElement.prototype.showModal !== 'function') {
    Object.defineProperty(window.HTMLElement.prototype, 'showModal', { configurable: true, value() {} });
  }
  if (typeof window.HTMLElement.prototype.scrollIntoView !== 'function') {
    Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value() {} });
  }
  Object.defineProperty(window.HTMLElement.prototype, 'getClientRects', {
    configurable: true,
    value() { return this.closest('[hidden]') ? [] : [{}]; },
  });
  Object.defineProperty(window.HTMLElement.prototype, 'focus', {
    configurable: true,
    value() {
      (window.document as unknown as { activeElement: Element }).activeElement = this;
    },
  });
  const getComputedStyleStub = (element: HTMLElement) => ({
    visibility: element?.style?.visibility || 'visible',
    position: element?.style?.position || 'static',
    zIndex: element?.style?.zIndex || 'auto',
  });
  Object.defineProperty(window, 'getComputedStyle', { configurable: true, value: getComputedStyleStub });
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const globals: Record<string, unknown> = {
    React,
    window,
    document: window.document,
    getComputedStyle: getComputedStyleStub,
    localStorage: mockStorage,
    sessionStorage: mockStorage,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    KeyboardEvent: window.KeyboardEvent,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (cb: () => void) => {
      const id = setTimeout(() => { timers.delete(id); cb(); }, 0);
      timers.add(id);
      return id;
    },
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => {
      timers.delete(id);
      clearTimeout(id);
    },
  };
  const previous = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const restore = () => {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const [k, desc] of previous.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else Reflect.deleteProperty(globalThis, k);
    }
  };
  return { window, restore };
}

function emptySnapshot(): StatisticsSnapshot {
  return {
    reading: [],
    knowledge: [],
    reviews: [],
    due: [],
    completions: [],
    subjects: [],
    inProgress: 0,
    completed: 0,
    trueRetention: [],
  };
}

function makeBook(overrides: Partial<BookItem> = {}): BookItem {
  return {
    id: 'b-1',
    title: 'Introduction to Linear Algebra',
    author: 'G. Strang',
    bookType: 'digital',
    readingStatus: 'unread',
    readingProgress: 0,
    pagesCount: 300,
    ...overrides,
  };
}

function makeTranslator(lang: 'ar' | 'en') {
  return (key: TranslationKey, params?: Record<string, string | number>) => {
    let text = String(translations[lang][key] ?? key);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  };
}

describe('KEY-979: STA-07, STA-09, STA-10, LIB-15, TSK-10, HOM-10, FST-04', () => {
  it('STA-07: detects when nothing is recorded and picks last-read book or falls back to Library', () => {
    assert.equal(hasRecordedStatisticsActivity(emptySnapshot()), false);
    assert.equal(
      hasRecordedStatisticsActivity({ ...emptySnapshot(), reading: [{ date: '2025-01-01', seconds: 60, pages: 1, activeBooks: 1 }] }),
      true,
      'older recorded activity must not count as empty',
    );
    assert.equal(
      hasRecordedStatisticsActivity(emptySnapshot(), { pathways: 1 }),
      true,
    );

    const unread = makeBook({ id: 'b-unread', readingStatus: 'unread', readingProgress: 0 });
    const older = makeBook({ id: 'b-old', readingStatus: 'reading', lastReadLocation: '12' });
    const newer = makeBook({ id: 'b-new', readingStatus: 'reading', lastReadLocation: '45' });
    assert.equal(findLastReadBook([unread]), null);
    assert.equal(
      findLastReadBook(
        [unread, older, newer],
        [
          { bookId: 'b-old', title: older.title, pages: 300, totalReadTime: 0, totalReadPages: 0, lastOpen: 100 },
          { bookId: 'b-new', title: newer.title, pages: 300, totalReadTime: 0, totalReadPages: 0, lastOpen: 500 },
        ],
      )?.id,
      'b-new',
    );
  });

  it('STA-07 & STA-10: empty Statistics opens last-read book when present, Library when none, and keeps clearance', async () => {
    for (const hasLastBook of [true, false]) {
      const { window, restore } = installDom();
      const statuses = toAddonStatusList(defaultAddonsState());
      const booksList = hasLastBook
        ? [makeBook({ id: 'b-last', title: 'Riyad al-Salihin', readingStatus: 'reading', lastReadLocation: '14' })]
        : [makeBook({ id: 'b-unread', readingStatus: 'unread', readingProgress: 0 })];

      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => booksList,
          getAllNotes: async () => [],
          categories: { getTree: async () => [] },
          tags: { getAll: async () => [] },
          addons: { list: async () => statuses, setEnabled: async () => statuses, onChanged: () => () => {} },
          pathways: { list: async () => [] },
          quran: { khatmahList: async () => ({ ok: true, data: { plans: [] } }) },
          studyWird: { getConfig: async () => null },
          statistics: {
            workspace: async () => emptySnapshot(),
            getStreakStats: async () => ({ currentStreakDays: 0, longestStreakDays: 0, averagePagesPerHour: 0 }),
            getAllBookStats: async () =>
              hasLastBook
                ? [{ bookId: 'b-last', title: 'Riyad al-Salihin', pages: 300, totalReadTime: 0, totalReadPages: 0, lastOpen: 900 }]
                : [],
          },
        },
      });

      let ws!: ReturnType<typeof useWorkspace>;
      function Harness() {
        ws = useWorkspace();
        return createElement(StatisticsWorkspace);
      }

      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(
            createElement(
              AddonsProvider,
              null,
              createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness))),
            ),
          );
        });
        await act(async () => new Promise(r => setTimeout(r, 50)));

        const emptyEl = window.document.querySelector('[data-statistics-empty-state]');
        assert.ok(emptyEl, 'empty state must render when nothing at all is recorded');
        assert.equal(window.document.querySelector('[data-statistics-simple]'), null, 'empty KPI grid must not render');

        const btn = window.document.querySelector<HTMLButtonElement>('[data-statistics-empty-action]')!;
        assert.equal(btn.getAttribute('data-statistics-empty-action'), hasLastBook ? 'book' : 'library');

        await act(async () => btn.click());
        if (hasLastBook) {
          assert.equal(ws.viewMode, 'reader');
          assert.equal(ws.activeBook?.id, 'b-last');
          assert.equal(ws.readingPage, 14);
        } else {
          assert.equal(ws.viewMode, 'library');
        }
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    }

    // With recorded activity, Simple view renders and STA-10 leaves side clearance only below xl + bottom padding.
    const { window, restore } = installDom();
    const statuses = toAddonStatusList(defaultAddonsState());
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        categories: { getTree: async () => [] },
        tags: { getAll: async () => [] },
        addons: { list: async () => statuses, setEnabled: async () => statuses, onChanged: () => () => {} },
        pathways: { list: async () => [] },
        quran: { khatmahList: async () => ({ ok: true, data: { plans: [] } }) },
        studyWird: { getConfig: async () => null },
        statistics: {
          workspace: async () => ({ ...emptySnapshot(), reading: [{ date: '2025-10-01', seconds: 1200, pages: 12, activeBooks: 1 }] }),
          getStreakStats: async () => ({ currentStreakDays: 0, longestStreakDays: 1, averagePagesPerHour: 10 }),
          getAllBookStats: async () => [],
        },
      },
    });
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(
          createElement(
            AddonsProvider,
            null,
            createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(StatisticsWorkspace))),
          ),
        );
      });
      await act(async () => new Promise(r => setTimeout(r, 50)));

      assert.equal(window.document.querySelector('[data-statistics-empty-state]'), null);
      const workspaceEl = window.document.querySelector('[data-statistics-workspace]')!;
      assert.ok(workspaceEl.className.includes('pb-24'), 'scroll container clears floating assistant button at bottom');
      const moreBar = window.document.querySelector('[data-statistics-more-bar]')!;
      assert.ok(moreBar.className.includes('pe-20') && moreBar.className.includes('xl:pe-4'), 'only leaves side room where button overlaps on narrow windows');
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });

  it('STA-09: preview pace matches saved pace calculation, rejects past dates, never invents unknown book length, keeps existing goals', async () => {
    const today = '2026-12-30';
    const monthEnd = presetEndDate('month', today);
    const amount = { done: 108, total: 300, unit: 'pages' as const };
    const beforeSave = previewPaceForDraft(amount, today, monthEnd);
    const afterSave = pace({ start: today, end: monthEnd, startDone: amount.done }, amount, today);
    assert.ok(beforeSave);
    assert.equal(beforeSave.perDay, afterSave.perDay, 'preview and post-save calculation must be identical');

    // Past date -> null
    assert.equal(previewPaceForDraft(amount, today, '2026-12-29'), null);
    // Unknown book length -> null (no invented number)
    assert.equal(previewPaceForDraft(null, today, monthEnd), null);
    assert.equal(previewPaceForDraft({ done: 0, total: 0, unit: 'pages' }, today, monthEnd), null);

    // Search filters Arabic & English titles
    const choices = [
      { title: 'Knowledge Between Baghdad, Cairo and Cordoba' },
      { title: 'أصول الفقه للمبتدئين' },
    ];
    assert.equal(filterPaceChoices(choices, 'knowledge').length, 1);
    assert.equal(filterPaceChoices(choices, 'اصول الفقه').length, 1);

    // Localized plural formatting
    assert.equal(formatPacePerDay(1, 'pages', 'en', makeTranslator('en')), '1 page a day');
    assert.equal(formatPacePerDay(7, 'pages', 'en', makeTranslator('en')), '7 pages a day');
    assert.equal(formatPacePerDay(7, 'pages', 'ar', makeTranslator('ar')), '٧ صفحات كل يوم');

    // Render PacePanel with an existing goal, a known-length book, and an unknown-length book
    const { window, restore } = installDom();
    const existingGoal: PaceGoal = {
      id: 'g-existing',
      kind: 'book',
      target: 'b-known',
      title: 'Knowledge Between Baghdad',
      start: '2026-12-01',
      end: '2027-01-30',
      startDone: 20,
    };
    const stored = new Map<string, unknown>([[PACE_SETTING, [existingGoal]]]);
    const booksList = [
      makeBook({ id: 'b-known', title: 'Knowledge Between Baghdad', pagesCount: 300, readingProgress: 36 }),
      makeBook({ id: 'b-unknown', title: 'Mystery Draft', pagesCount: 0, readingProgress: 0 }),
    ];

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => booksList,
        getAllNotes: async () => [],
        categories: { getTree: async () => [] },
        tags: { getAll: async () => [] },
        settings: {
          get: async (key: string) => stored.get(key),
          set: async (key: string, val: unknown) => { stored.set(key, val); return true; },
        },
        courses: { snapshot: async () => ({ courses: [] }) },
        studyInsights: {
          progressSummary: async (_kind: string, id: string) =>
            id === 'b-known'
              ? { readingCoverage: { totalBookPages: 300, readPagesCount: 108 } }
              : { readingCoverage: { totalBookPages: 0, readPagesCount: 0 } },
        },
      },
    });

    let ws!: ReturnType<typeof useWorkspace>;
    function Harness() {
      ws = useWorkspace();
      return createElement(PacePanel, { pathways: [], plans: [] });
    }
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness))));
      });
      await act(async () => ws.toggleLanguage());
      await act(async () => new Promise(r => setTimeout(r, 60)));

      // Existing goal still renders
      assert.ok(window.document.querySelector('[data-pace-row="g-existing"]'), 'existing end date keeps working');

      // Open modal
      const addBtn = window.document.querySelector<HTMLButtonElement>('[data-pace-add]')!;
      await act(async () => addBtn.click());
      await act(async () => new Promise(r => setTimeout(r, 60)));

      // Known book shows live preview
      const previewEl = window.document.querySelector('[data-pace-preview]');
      assert.ok(previewEl, 'known book shows live pace preview before saving');

      // Selecting unknown-length book shows no-length message and disables Save (no invented number)
      const unknownChoice = window.document.querySelector<HTMLButtonElement>('[data-pace-choice="book:b-unknown"]')!;
      await act(async () => unknownChoice.click());
      await act(async () => new Promise(r => setTimeout(r, 60)));
      assert.equal(window.document.querySelector('[data-pace-preview]'), null, 'unknown book must not show invented pace');
      assert.ok(window.document.querySelector('[data-pace-unknown]'), 'unknown book explains length is missing');
      const saveBtn = window.document.querySelector<HTMLButtonElement>('[data-pace-save]')!;
      assert.equal(saveBtn.disabled, true);

      // Switch back to known book, choose "Another day..." and verify past date is rejected in UI
      const knownChoice = window.document.querySelector<HTMLButtonElement>('[data-pace-choice="book:b-known"]')!;
      await act(async () => knownChoice.click());
      await act(async () => new Promise(r => setTimeout(r, 40)));
      const otherPreset = window.document.querySelector<HTMLButtonElement>('[data-pace-preset="other"]')!;
      await act(async () => otherPreset.click());
      const dateInput = window.document.querySelector<HTMLInputElement>('[data-pace-end]')!;
      assert.ok(dateInput, 'custom date input opens on Another day...');
      assert.ok((dateInput.getAttribute('min') || '') >= '2026-01-01', 'date input sets min to today');
      const propsKey = Object.keys(dateInput).find(k => k.startsWith('__reactProps$'))!;
      await act(async () => {
        (dateInput as unknown as Record<string, { onChange: (e: unknown) => void }>)[propsKey].onChange({
          target: { value: '2020-01-01' },
        });
      });
      assert.ok(window.document.querySelector('[data-pace-date-error]'), 'past date shows error');
      assert.equal(window.document.querySelector<HTMLButtonElement>('[data-pace-save]')!.disabled, true, 'past date disables save');
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });

  it('LIB-15: MaterialCount shows fraction when narrowed, PaginationBar hides on single page, and Library search offers Search everything without repeating query', async () => {
    const { window, restore } = installDom();
    const booksList = [
      makeBook({ id: 'b-alg', title: 'Introduction to Linear Algebra', readingStatus: 'reading' }),
      makeBook({ id: 'b-other', title: 'History of Science', readingStatus: 'unread' }),
    ];

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => booksList,
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        categories: { getTree: async () => [] },
        tags: { getAll: async () => [] },
        settings: { get: async () => undefined, set: async () => true },
        series: { list: async () => [] },
        personalLists: { list: async () => [], membership: async () => ({}) },
        trash: { count: async () => 0 },
        storage: { issueCount: async () => 0 },
      },
    });

    const dispatched: Array<{ query?: string; scope?: string }> = [];
    window.addEventListener(GLOBAL_SEARCH_HUB_OPEN_EVENT, event => {
      dispatched.push((event as CustomEvent<{ query?: string; scope?: string }>).detail);
    });

    // 1. PaginationBar hides on 1 page and renders on 2+ pages
    let ws!: ReturnType<typeof useWorkspace>;
    function UnitHarness({ totalPages, narrowed }: { totalPages: number; narrowed: boolean }) {
      ws = useWorkspace();
      return createElement(
        'div',
        null,
        createElement(MaterialCount, { items: narrowed ? [booksList[0]] : booksList, total: booksList.length }),
        createElement(PaginationBar, {
          currentPage: 1,
          totalPages,
          totalCount: totalPages > 1 ? 30 : 1,
          pageSize: 24,
          onPageChange: () => {},
          onPageSizeChange: () => {},
        }),
      );
    }

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(UnitHarness, { totalPages: 1, narrowed: true })));
      });
      await act(async () => ws.toggleLanguage());

      assert.equal(window.document.querySelector('[data-material-count]')?.textContent, '1 of 2');
      assert.equal(window.document.querySelector('select'), null, 'PaginationBar must be hidden when everything fits on one page');

      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(UnitHarness, { totalPages: 2, narrowed: false })));
      });
      assert.equal(window.document.querySelector('[data-material-count]')?.textContent, '2 items');
      assert.ok(window.document.querySelector('select'), 'PaginationBar must render when results span multiple pages');

      // 2. Full LibraryGridView search keeps title quiet, drops search chip, preserves non-search filter chips, and opens large search with same word
      await act(async () => {
        root.render(
          createElement(
            AddonsProvider,
            null,
            createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(LibraryGridView))),
          ),
        );
      });
      await act(async () => new Promise(r => setTimeout(r, 80)));

      // Dispatch source search event to apply query immediately
      await act(async () => {
        window.dispatchEvent(new window.CustomEvent(SOURCE_SEARCH_EVENT, { detail: { source: 'library', query: 'algebra' } }));
      });
      await act(async () => new Promise(r => setTimeout(r, 80)));

      const header = window.document.querySelector('[data-collection-header]')!;
      assert.ok(!header.textContent?.includes('"algebra"'), 'page title must not repeat the search query');
      assert.equal(window.document.querySelector('[data-filter-word="search"]'), null, 'search word must not appear as a chip');
      assert.equal(window.document.querySelector('[data-library-search-inside]')?.tagName, 'BUTTON');

      // Non-search filters keep their chips (e.g. Series only toggle inside FilterMenu)
      const filterBtn = window.document.querySelector<HTMLButtonElement>('[data-filter-button="library"]');
      if (filterBtn) {
        await act(async () => filterBtn.click());
        const seriesSwitch = window.document.querySelector<HTMLButtonElement>('[role="switch"]');
        if (seriesSwitch) {
          await act(async () => seriesSwitch.click());
          assert.ok(window.document.querySelector('[data-filter-word="series-only"]'), 'non-search filter keeps its chip');
          assert.equal(window.document.querySelector('[data-filter-word="search"]'), null, 'search query still has no chip');
          await act(async () => seriesSwitch.click());
        }
      }

      await act(async () => {
        window.document.querySelector<HTMLButtonElement>('[data-library-search-inside]')!.click();
      });
      assert.deepEqual(dispatched, [{ query: 'algebra', scope: 'fulltext' }]);
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });

  it('TSK-10: PlannerListMenu has compact 9 lines, keeps all submenus, and supports arrows + step-by-step Escape', async () => {
    const { window, restore } = installDom();
    const list: TaskList = {
      id: 'study',
      name: 'Study',
      icon: null,
      groupName: 'Learning',
      sortOrder: 1,
      theme: 'green',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };
    const actions: string[] = [];
    const sortItems: readonly Exclude<PlannerSort, 'manual'>[] = ['importance', 'due', 'alpha', 'created'];
    const sortLabels: Record<Exclude<PlannerSort, 'manual'>, TranslationKey> = {
      importance: 'plannerSortImportance',
      due: 'plannerSortDue',
      alpha: 'plannerSortAlpha',
      created: 'plannerSortCreated',
    };

    const props = {
      t: makeTranslator('en'), controlClassName: 'btn', selectedList: list, defaultListId: 'tasks', sort: 'due' as PlannerSort, sortItems, sortLabels,
      subject: '', subjects: ['Fiqh', 'History'], hideCompleted: false,
      onManageList: (l: TaskList) => actions.push(`manage:${l.id}`), onDuplicateList: () => actions.push('duplicate'),
      onChooseSort: (s: PlannerSort) => actions.push(`sort:${s}`), onClearSort: () => actions.push('sort:manual'), onChooseSubject: (s: string) => actions.push(`subject:${s}`),
      onToggleHideCompleted: () => actions.push('hide'), onChooseTheme: (th: string | null) => actions.push(`theme:${th ?? 'none'}`),
      onPrintList: () => actions.push('print'), onCopyList: () => actions.push('copy'), onOpenSettings: () => actions.push('settings'), onDeleteList: (l: TaskList) => actions.push(`delete:${l.id}`),
    };
    Object.defineProperty(globalThis, 'KeyboardEvent', { configurable: true, writable: true, value: window.KeyboardEvent });
    const root = createRoot(window.document.getElementById('root')!);
    const find = (selector: string) => window.document.querySelector<HTMLButtonElement>(selector);
    const press = (selector: string) => act(async () => { find(selector)!.click(); });
    const key = (name: string) => act(async () => { window.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), { key: name })); });
    const menus = () => window.document.querySelectorAll('[data-baglib-menu]').length;
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(PlannerListMenu, props))));
      await press('[data-planner-list-menu]');
      assert.equal(menus(), 1, 'the menu of BagLib opens');
      assert.equal(window.document.querySelectorAll('[data-baglib-menu] [role="menuitem"]').length, 9, 'nine lines');

      for (const [line, choices] of [['sort', '[data-planner-sort]'], ['subject', '[data-planner-subject-option]'], ['theme', '[data-planner-theme-option]'], ['export', '[data-planner-print], [data-planner-copy]']] as const) {
        await press(`[data-menu-action="${line}"]`);
        assert.equal(menus(), 2, `${line} opens beside the menu`);
        assert.equal(window.document.querySelectorAll(choices).length, { sort: 5, subject: 3, theme: PLANNER_THEMES.length + 1, export: 2 }[line]);
        await key('Escape');
        assert.equal(menus(), 1, 'Escape goes one step back');
      }
      await key('Escape');
      assert.equal(menus(), 0, 'and then closes the menu');

      await press('[data-planner-list-menu]');
      await press('[data-planner-edit-list]');
      await press('[data-planner-list-menu]');
      await press('[data-menu-action="theme"]');
      await press('[data-planner-theme-option="sea"]');
      assert.deepEqual(actions, ['manage:study', 'theme:sea']);
      assert.equal(menus(), 0);
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });

  it('HOM-10: DashboardQuranCard keeps stable height while loading, removes max-h clip and bottom fade, and preserves Quran SVG text', async () => {
    const { window, restore } = installDom();
    invalidateQuranCatalogCache();
    const statuses = toAddonStatusList(defaultAddonsState());
    let resolvePage!: (page: QuranMushafPage) => void;
    const pendingPage = new Promise<QuranMushafPage>(resolve => { resolvePage = resolve; });
    const sampleSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 293 459"><g data-surah="1" data-aya="7"><text>وَلَا الضَّالِّينَ</text></g></svg>';

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        categories: { getTree: async () => [] },
        tags: { getAll: async () => [] },
        settings: { get: async () => null, set: async () => true },
        addons: { list: async () => statuses, setEnabled: async () => statuses, onChanged: () => () => {} },
        quran: {
          readerCatalog: async () => ({
            ok: true,
            data: {
              sources: [
                { id: 'quran-script/312', kind: 'script', name: 'Hafs', language: 'ar', profile: 'hafs' },
                { id: 'mushaf-layout/v4', kind: 'mushaf-layout', name: 'V4', language: 'ar', profile: 'hafs' },
              ],
              presets: [],
            },
          }),
          khatmahList: async () => ({ ok: true, data: { plans: [], notificationsSupported: false } }),
          mushafPage: async () => ({ ok: true, data: await pendingPage }),
          onChanged: () => () => {},
        },
      },
    });

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(AddonsProvider, null, createElement(WorkspaceProvider, null, createElement(DashboardQuranCard))));
      });

      const loadingBox = window.document.querySelector('[data-dashboard-quran-loading]');
      assert.ok(loadingBox, 'loading state renders before page arrives');
      assert.ok(loadingBox.className.includes('flex-1') && loadingBox.className.includes('min-h-[22rem]'), 'loading box holds stable height so Home does not jump');

      await act(async () => {
        resolvePage({
          pack: 'mushaf-layout/v4',
          script: 'quran-script/312',
          profile: 'hafs',
          pageNumber: 1,
          totalPages: 604,
          surahStart: 1,
          ayahStart: 1,
          surahEnd: 1,
          ayahEnd: 7,
          svg: sampleSvg,
          words: [],
        });
        await new Promise(r => setTimeout(r, 60));
      });

      const preview = window.document.querySelector('[data-dashboard-quran-preview]')!;
      assert.ok(preview, 'preview renders once loaded');
      assert.equal(preview.getAttribute('data-dashboard-quran-fit'), 'svg');
      assert.ok(!preview.className.includes('max-h-[440px]'), 'must not cap preview height at 440px');
      assert.equal(preview.querySelector('.bg-gradient-to-t'), null, 'must not render a bottom fade overlay over Quran lines');
      assert.ok(preview.innerHTML.includes('وَلَا الضَّالِّينَ'), 'Quran text is completely unchanged');
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });

  it('FST-04: closes clean open dialogs before a guide starts, never closes unsaved typed text silently, and respects a window confirmation dialog', async () => {
    const flushTick = () => act(async () => { await new Promise(r => setTimeout(r, 15)); });

    // 1. Clean Modal closes on dismissOverlaysForTour -> returns true
    {
      const { window, restore } = installDom();
      function CleanDialogHarness() {
        const [open, setOpen] = useState(true);
        return createElement(
          WorkspaceProvider,
          null,
          createElement(Modal, { open, onClose: () => setOpen(false), title: 'Book details' }, createElement('p', null, 'Overview only')),
        );
      }
      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(CleanDialogHarness)));
        assert.equal(openPageOverlays(window.document).length, 1);

        const cleared = await dismissOverlaysForTour(flushTick, window.document);
        assert.equal(cleared, true, 'clean dialog closes so the guide can begin');
        assert.equal(openPageOverlays(window.document).length, 0);
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    }

    // 2. Modal with unsaved typed text is NOT closed silently -> returns false
    {
      const { window, restore } = installDom();
      let closedSilently = false;
      function DirtyTextHarness() {
        const [open, setOpen] = useState(true);
        const [note, setNote] = useState('');
        return createElement(
          WorkspaceProvider,
          null,
          createElement(
            Modal,
            { open, onClose: () => { closedSilently = true; setOpen(false); }, title: 'Write note' },
            createElement('textarea', { value: note, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setNote(e.target.value) }),
          ),
        );
      }
      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(DirtyTextHarness)));
        const area = window.document.querySelector<HTMLTextAreaElement>('textarea')!;
        // As in the app: React has already made the first value equal to what was typed.
        const stop = watchTyping(window.document);
        area.value = 'Unsaved reflection';
        area.defaultValue = 'Unsaved reflection';
        assert.equal(hasUnsavedTypedContent(openPageOverlays(window.document)[0]), false);
        area.dispatchEvent(new window.Event('input', { bubbles: true }));
        stop();
        assert.equal(hasUnsavedTypedContent(openPageOverlays(window.document)[0]), true);

        const cleared = await dismissOverlaysForTour(flushTick, window.document);
        assert.equal(cleared, false, 'guide must not begin when a window has unsaved typed text');
        assert.equal(closedSilently, false, 'window with unsaved typed text must never be closed silently');
        assert.equal(openPageOverlays(window.document).length, 1);
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    }

    // 3. Modal that opens its own confirmation dialog on Escape stays open and blocks the guide
    {
      const { window, restore } = installDom();
      function GuardedDialogHarness() {
        const [open, setOpen] = useState(true);
        const [confirming, setConfirming] = useState(false);
        return createElement(
          WorkspaceProvider,
          null,
          createElement(
            Modal,
            { open, onClose: () => setConfirming(true), title: 'Book details' },
            createElement('p', null, 'Changed checkbox'),
            confirming && createElement('div', { role: 'dialog', 'aria-modal': 'true', 'data-confirm-discard': 'true' }, 'Discard changes?'),
          ),
        );
      }
      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(GuardedDialogHarness)));
        const cleared = await dismissOverlaysForTour(flushTick, window.document);
        assert.equal(cleared, false, 'must stop when dialog asks its own unsaved-changes question');
        assert.ok(window.document.querySelector('[data-confirm-discard]'), 'the window confirmation question remains visible');
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    }
  });
});
