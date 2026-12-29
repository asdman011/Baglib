import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { StudyPlannerView } from '../../src/renderer/components/dashboard/StudyPlannerView';
import { PlannerTaskDetails } from '../../src/renderer/components/dashboard/PlannerTaskDetails';
import { SettingsDirectory } from '../../src/renderer/components/layout/SettingsDirectory';
import {
  DEFAULT_PLANNER_PREFERENCES,
  PLANNER_PREFS_KEY,
  civilDate,
  addCivilDays,
  type StudyTask,
  type TaskList,
} from '../../src/shared/study-planner';

function setupDom() {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const proto = window.HTMLElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  if (typeof proto.showModal !== 'function') proto.showModal = () => {};
  if (typeof proto.close !== 'function') proto.close = () => {};
  const storage = new Map<string, string>();
  const sessionStorageStub = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, String(v)); },
    removeItem: (k: string) => { storage.delete(k); },
    clear: () => { storage.clear(); },
  };
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  const prev = new Map(
    ['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT', 'requestAnimationFrame', 'HTMLElement', 'Node', 'sessionStorage'].map(k => [
      k,
      Object.getOwnPropertyDescriptor(globalThis, k),
    ]),
  );
  for (const [k, v] of Object.entries({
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
    sessionStorage: sessionStorageStub,
  })) {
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

test('KEY-733: Planner sidebar has two fixed lists, inline new list/group, no settings popover, and side suggestions panel', async () => {
  const { window, restore } = setupDom();
  const today = civilDate(new Date());
  const fiveDaysAgo = civilDate(addCivilDays(new Date(), -5));
  const inTwoDays = civilDate(addCivilDays(new Date(), 2));
  const nowIso = new Date().toISOString();

  const lists: TaskList[] = [
    { id: 'tasks', name: 'Tasks', icon: null, groupName: null, sortOrder: 0, createdAt: nowIso, updatedAt: nowIso },
    { id: 'study', name: 'الدراسة', icon: '📚', groupName: 'الجامعة', sortOrder: 1, createdAt: nowIso, updatedAt: nowIso },
  ];
  const tasks: StudyTask[] = [
    {
      id: 'rep-1',
      title: 'مراجعة يومية',
      description: 'ملاحظة',
      status: 'open',
      startDate: null,
      dueDate: fiveDaysAgo,
      priority: 0,
      sortOrder: 0,
      references: [],
      listId: 'study',
      recurrence: { kind: 'daily' },
      important: false,
      myDay: null,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'soon-1',
      title: 'اختبار قادم',
      description: '',
      status: 'open',
      startDate: null,
      dueDate: inTwoDays,
      priority: 0,
      sortOrder: 1,
      references: [],
      listId: 'tasks',
      important: false,
      myDay: null,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'recent-1',
      title: 'فكرة جديدة',
      description: '',
      status: 'open',
      startDate: null,
      dueDate: null,
      priority: 0,
      sortOrder: 2,
      references: [],
      listId: 'tasks',
      important: false,
      myDay: null,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  const settingsStore = new Map<string, unknown>([
    ['planner.groups.v1', ['الجامعة']],
    [PLANNER_PREFS_KEY, { ...DEFAULT_PLANNER_PREFERENCES }],
  ]);

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      settings: {
        get: async (key: string, def?: unknown) => (settingsStore.has(key) ? settingsStore.get(key) : def),
        set: async (key: string, val: unknown) => { settingsStore.set(key, val); return true; },
      },
      planner: {
        list: async () => [...tasks],
        lists: async () => [...lists],
        saveList: async (input: { name: string; icon: string | null; groupName: string | null; sortOrder: number; id?: string }) => {
          const created: TaskList = {
            id: input.id || `list-${lists.length + 1}`,
            name: input.name,
            icon: input.icon,
            groupName: input.groupName,
            sortOrder: input.sortOrder,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          const idx = lists.findIndex(l => l.id === created.id);
          if (idx >= 0) lists[idx] = created;
          else lists.push(created);
          return created;
        },
        removeList: async () => {},
        renameGroup: async () => {},
        save: async (input: Partial<StudyTask> & { id?: string }) => {
          const idx = tasks.findIndex(t => t.id === input.id);
          if (idx >= 0) {
            tasks[idx] = { ...tasks[idx], ...input, updatedAt: new Date().toISOString() } as StudyTask;
            return tasks[idx];
          }
          const created = { ...input, id: `task-${tasks.length + 1}`, createdAt: nowIso, updatedAt: nowIso } as StudyTask;
          tasks.push(created);
          return created;
        },
        remove: async () => {},
        timeTotals: async () => ({}),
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
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness)))));
    await act(async () => new Promise(r => setTimeout(r, 30)));
    await act(async () => workspace.toggleLanguage()); // switch to English for readable assertions

    // 1. Fixed lists: My Day and All only; no Important; no settings gear/popover
    assert.ok(window.document.querySelector('[data-planner-my-day]'));
    assert.ok(window.document.querySelector('[data-planner-all]'));
    assert.equal(window.document.querySelector('[data-planner-important]'), null);
    assert.equal(window.document.querySelector('[data-planner-settings-open]'), null);
    assert.equal(window.document.querySelector('[data-planner-settings-popover]'), null);
    assert.ok(window.document.querySelector('[data-planner-sidebar-separator]'));
    assert.ok(window.document.querySelector('[data-planner-sidebar-footer]'));

    // 2. Inline new list: click -> Enter saves "Untitled list" without opening management dialog
    const newListBtn = window.document.querySelector('[data-planner-new-list]') as HTMLButtonElement;
    await act(async () => newListBtn.click());
    const inlineInput = window.document.querySelector('[data-planner-inline-name]') as HTMLInputElement;
    assert.ok(inlineInput, 'inline name input should appear immediately');
    assert.equal(inlineInput.value, 'Untitled list');
    assert.equal(window.document.querySelector('[data-planner-management]'), null);

    const commitInput = (el: HTMLInputElement) => {
      el.dispatchEvent(new window.Event('focusout', { bubbles: true }));
    };

    await act(async () => { commitInput(inlineInput); });
    await act(async () => new Promise(r => setTimeout(r, 30)));
    assert.ok(lists.some(l => l.name === 'Untitled list'));

    // 3. Inline new group: click -> commit saves "Untitled group", second click -> "Untitled group 2"
    const newGroupBtn = window.document.querySelector('[data-planner-new-group]') as HTMLButtonElement;
    await act(async () => newGroupBtn.click());
    const groupInput1 = window.document.querySelector('[data-planner-inline-name]') as HTMLInputElement;
    assert.equal(groupInput1.value, 'Untitled group');
    await act(async () => { commitInput(groupInput1); });
    await act(async () => new Promise(r => setTimeout(r, 30)));
    assert.ok((settingsStore.get('planner.groups.v1') as string[]).includes('Untitled group'));

    await act(async () => newGroupBtn.click());
    const groupInput2 = window.document.querySelector('[data-planner-inline-name]') as HTMLInputElement;
    assert.equal(groupInput2.value, 'Untitled group 2');
    await act(async () => { commitInput(groupInput2); });
    await act(async () => new Promise(r => setTimeout(r, 30)));
    assert.ok((settingsStore.get('planner.groups.v1') as string[]).includes('Untitled group 2'));

    // 4. Switch to My Day and open Suggestions side panel
    const myDayBtn = window.document.querySelector('[data-planner-my-day]') as HTMLButtonElement;
    await act(async () => myDayBtn.click());
    const lightbulb = window.document.querySelector('[data-planner-suggestions-open]') as HTMLButtonElement;
    assert.ok(lightbulb);
    await act(async () => lightbulb.click());

    assert.ok(window.document.querySelector('[data-planner-suggestions-pane]'));
    assert.ok(window.document.querySelector('[data-planner-suggestions-section="earlier"]'));
    assert.ok(window.document.querySelector('[data-planner-suggestions-section="later"]'));
    assert.ok(window.document.querySelector('[data-planner-suggestions-section="recent"]'));
    assert.ok(window.document.querySelector('[data-planner-suggestion="rep-1"]'));

    // Add suggestion to My Day via + button
    const addBtn = window.document.querySelector('[data-planner-suggestion-add="recent-1"]') as HTMLButtonElement;
    await act(async () => addBtn.click());
    await act(async () => new Promise(r => setTimeout(r, 30)));
    assert.equal(tasks.find(t => t.id === 'recent-1')?.myDay, today);
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('KEY-733: Planner settings live in SettingsDirectory Planner section and update planner.prefs.v1', async () => {
  const { window, restore } = setupDom();
  const store = new Map<string, unknown>([
    [PLANNER_PREFS_KEY, { ...DEFAULT_PLANNER_PREFERENCES }],
  ]);
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      settings: {
        get: async (key: string, def?: unknown) => (store.has(key) ? store.get(key) : def),
        set: async (key: string, val: unknown) => { store.set(key, val); return true; },
      },
    },
  });

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(SettingsDirectory, { initialSection: 'planner' }))));
    await act(async () => new Promise(r => setTimeout(r, 25)));

    const soundSwitch = window.document.querySelector('[data-planner-pref="playCompletionSound"]') as HTMLButtonElement | null;
    assert.ok(soundSwitch, 'Planner section must render playCompletionSound switch');
    assert.equal(soundSwitch.getAttribute('aria-checked'), 'false');

    await act(async () => soundSwitch.click());
    await act(async () => new Promise(r => setTimeout(r, 25)));
    assert.equal(soundSwitch.getAttribute('aria-checked'), 'true');
    assert.equal((store.get(PLANNER_PREFS_KEY) as { playCompletionSound: boolean }).playCompletionSound, true);
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('KEY-733: PlannerTaskDetails removes Start date and Status and replaces StudyLinkPicker with compact link input', async () => {
  const { window, restore } = setupDom();
  const nowIso = new Date().toISOString();
  const sampleTask: StudyTask = {
    id: 't1',
    title: 'قراءة الفصل الأول',
    description: '',
    status: 'open',
    startDate: '2026-12-10',
    dueDate: '2026-12-20',
    priority: 1,
    sortOrder: 0,
    references: [],
    listId: 'tasks',
    important: false,
    myDay: null,
    completedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [{ id: 'b1', title: 'صحيح البخاري', author: 'البخاري', categories: ['الحديث'] }],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      settings: { get: async () => undefined, set: async () => true },
      planner: { save: async (input: StudyTask) => ({ ...input, updatedAt: new Date().toISOString() }) },
    },
  });

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(
      WorkspaceProvider,
      null,
      createElement(
        ToastProvider,
        null,
        createElement(PlannerTaskDetails, {
          task: sampleTask,
          lists: [{ id: 'tasks', name: 'Tasks', icon: null, groupName: null, sortOrder: 0, createdAt: nowIso, updatedAt: nowIso }],
          subjects: ['الحديث'],
          onSaved: () => {},
          onDeleted: () => {},
          onClose: () => {},
        }),
      ),
    )));
    await act(async () => new Promise(r => setTimeout(r, 25)));

    const moreBtn = window.document.querySelector('[data-planner-detail-more]') as HTMLButtonElement;
    await act(async () => moreBtn.click());

    assert.ok(window.document.querySelector('[data-planner-detail-subject]'), 'Subject kept');
    assert.ok(window.document.querySelector('[data-planner-detail-priority]'), 'Priority kept');
    assert.equal(window.document.querySelector('[data-study-link-picker]'), null, 'Old StudyLinkPicker removed');
    assert.ok(window.document.querySelector('[data-planner-link-input]'), 'New single-line link input present');

    // KEY-956: due date and reminder are rows with a name and an answer; a date input opens only with "Pick a date"
    assert.equal(window.document.querySelectorAll('input[type="date"]').length, 0);
    assert.ok(window.document.querySelector('[data-planner-detail-due]'));
    // Only one select (Priority) — Status select removed
    const selects = window.document.querySelectorAll('select');
    assert.equal(selects.length, 1);
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});
