import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { PathwaysHome } from '../../src/renderer/components/dashboard/pathways/PathwaysHome';
import { PathwayPage } from '../../src/renderer/components/dashboard/pathways/PathwayPage';
import { PlannerLinkSearch } from '../../src/renderer/components/dashboard/PlannerLinkSearch';
import { savePathwayName } from '../../src/renderer/components/dashboard/pathways/pathway-ui';
import {
  focusEntry,
  highlightSearchParts,
  matchesPathwaySearch,
  pathwayFocus,
  reorderStageIds,
} from '../../src/shared/pathway-focus';
import { validateExamConfig } from '../../src/shared/curriculum-exam';
import type { PathwayDetail, PathwayItem } from '../../src/shared/pathways';

let order = 0;
const makeStep = (pathwayId: string, section: string, title: string, done = false): PathwayItem => ({
  id: `step-${++order}`,
  pathwayId,
  section,
  kind: 'step',
  reference: null,
  title,
  url: null,
  pinned: false,
  sortOrder: order,
  createdAt: '2026-12-01T00:00:00Z',
  done,
});

const makeResource = (pathwayId: string, section: string, title: string): PathwayItem => ({
  id: `res-${++order}`,
  pathwayId,
  section,
  kind: 'resource',
  reference: 'book:b1',
  title,
  url: null,
  pinned: false,
  sortOrder: ++order,
  createdAt: '2026-12-01T00:00:00Z',
  done: false,
});

function withDom(run: (ctx: {
  window: Window & typeof globalThis;
  document: Document;
  $: <T extends Element = HTMLElement>(selector: string) => T | null;
  $$: <T extends Element = HTMLElement>(selector: string) => T[];
  reactProps: (el: Element) => Record<string, (...args: unknown[]) => unknown>;
  root: ReturnType<typeof createRoot>;
}) => Promise<void>) {
  return async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const globals = { window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    Object.defineProperty(window.HTMLElement.prototype, 'showModal', { configurable: true, value() {} });
    const root = createRoot(window.document.getElementById('root')!);
    const $ = <T extends Element = HTMLElement>(selector: string) => window.document.querySelector<T>(selector);
    const $$ = <T extends Element = HTMLElement>(selector: string) => [...window.document.querySelectorAll<T>(selector)];
    const reactProps = (el: Element) =>
      (el as unknown as Record<string, Record<string, (...args: unknown[]) => unknown>>)[
        Object.keys(el).find(key => key.startsWith('__reactProps$'))!
      ];
    try {
      await run({ window: window as unknown as Window & typeof globalThis, document: window.document, $, $$, reactProps, root });
    } finally {
      await act(async () => root.unmount());
      for (const [key, value] of previous) {
        if (value) Object.defineProperty(globalThis, key, value);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  };
}

test('PTH-05: reorderStageIds moves a stage up or down while keeping steps in stage order and non-steps in place', () => {
  const s1 = makeStep('p1', 'Start', 'One');
  const r1 = makeResource('p1', 'Start', 'Book A');
  const s2 = makeStep('p1', 'Start', 'Two');
  const s3 = makeStep('p1', 'Evidence', 'Three');
  const s4 = makeStep('p1', 'Review', 'Four');
  const items = [s1, r1, s2, s3, s4];

  assert.equal(reorderStageIds(items, 'Start', -1), null, 'first stage cannot move up');
  assert.equal(reorderStageIds(items, 'Review', 1), null, 'last stage cannot move down');

  const movedDown = reorderStageIds(items, 'Start', 1);
  assert.deepEqual(movedDown, [s3.id, r1.id, s1.id, s2.id, s4.id], 'Start swaps with Evidence while resource stays at slot 1');

  const movedUp = reorderStageIds(items, 'Review', -1);
  assert.deepEqual(movedUp, [s1.id, r1.id, s2.id, s4.id, s3.id], 'Review swaps with Evidence');
});

test('PTH-09: finished flag in exam config marks pathway complete without altering step progress', () => {
  const valid = validateExamConfig({ pathwayId: 'p1', examDate: '2026-12-01', finished: true });
  assert.equal(valid.finished, true);
  assert.equal('finished' in validateExamConfig({ pathwayId: 'p1', examDate: '2026-12-01', finished: false }), false);
  assert.throws(() => validateExamConfig({ pathwayId: 'p1', examDate: '2026-12-01', finished: 'yes' }));

  const pathway: PathwayDetail = {
    id: 'p1',
    name: 'Linear algebra',
    description: '',
    kind: 'curriculum',
    steps: 3,
    done: 1,
    resources: 0,
    lastActivity: '2026-12-10T00:00:00Z',
    items: [makeStep('p1', 'Week 1', 'Done step', true), makeStep('p1', 'Week 1', 'Open 1', false), makeStep('p1', 'Week 2', 'Open 2', false)],
  };

  const past = focusEntry(pathway, validateExamConfig({ pathwayId: 'p1', examDate: '2026-12-01' }), {}, '2026-12-29');
  assert.equal(past.complete, false);
  assert.equal(past.deadline?.pace, 'past');

  const finished = pathwayFocus({ pathways: [pathway], configs: { p1: valid }, today: '2026-12-29' });
  assert.equal(finished.featured, null);
  assert.equal(finished.upcoming.length, 0);
  assert.equal(finished.all[0]!.complete, true);
  assert.equal(finished.all[0]!.finishedByUser, true);
  assert.deepEqual([finished.all[0]!.done, finished.all[0]!.total], [1, 3], 'progress is preserved untouched');
});

test('PTH-12: Arabic search ignores vowel signs and highlights matching spans without detaching diacritics', () => {
  assert.equal(matchesPathwaySearch({ name: 'الجَبْرُ الخطي في ثمانية أسابيع' }, 'الجبر'), true);
  assert.equal(matchesPathwaySearch({ name: 'أُصُولُ الفقه للمبتدئين' }, 'اصول'), true);
  assert.equal(matchesPathwaySearch({ name: 'Linear algebra in eight weeks' }, 'ALGEBRA'), true);
  assert.equal(matchesPathwaySearch({ name: 'Linear algebra in eight weeks' }, 'chemistry'), false);

  const arParts = highlightSearchParts('الجَبْرُ الخطي', 'الجبر');
  assert.deepEqual(arParts, [{ text: 'الجَبْرُ', hit: true }, { text: ' الخطي', hit: false }]);

  const enParts = highlightSearchParts('Linear algebra in eight weeks', 'algebra');
  assert.deepEqual(enParts, [
    { text: 'Linear ', hit: false },
    { text: 'algebra', hit: true },
    { text: ' in eight weeks', hit: false },
  ]);
});

test('PTH-01: savePathwayName refuses empty names and preserves description and kind', async () => {
  const saved: unknown[] = [];
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: { electronAPI: { pathways: { save: async (input: unknown) => { saved.push(input); } } } },
  });
  try {
    const pathway = { id: 'p1', name: 'Old name', description: 'Keep me', kind: 'research' as const };
    assert.equal(await savePathwayName(pathway, '   '), 'empty');
    assert.equal(saved.length, 0);
    assert.equal(await savePathwayName(pathway, '  Old name  '), 'unchanged');
    assert.equal(saved.length, 0);
    assert.equal(await savePathwayName(pathway, '  New name  '), 'saved');
    assert.deepEqual(saved, [{ id: 'p1', name: 'New name', description: 'Keep me', kind: 'research' }]);
  } finally {
    if (prev) Object.defineProperty(globalThis, 'window', prev);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('PTH-01, PTH-05, PTH-09: PathwayPage rename, stage/step dots menu, and past-exam question', withDom(async ({ window, $, $$, reactProps, root }) => {
  const savedPathways: unknown[] = [];
  const savedConfigs: unknown[] = [];
  const reordered: unknown[] = [];
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      settings: { get: async () => undefined, set: async () => {} },
      pathways: {
        save: async (input: unknown) => { savedPathways.push(input); return input; },
        reorder: async (id: string, ids: string[]) => { reordered.push({ id, ids }); },
        setDone: async () => {},
        removeItem: async () => 'k1',
        remove: async () => 'k2',
        restore: async () => {},
      },
      pathwayExam: {
        saveConfig: async (cfg: unknown) => { savedConfigs.push(cfg); return cfg; },
      },
      pathwayPrerequisites: {
        renameSection: async () => {},
        deleteSection: async () => 'k3',
        save: async () => ({ success: true }),
      },
    },
  });

  const s1 = makeStep('p1', 'Week 1', 'Done step', true);
  const s2 = makeStep('p1', 'Week 1', 'Matrices', false);
  const s3 = makeStep('p1', 'Week 2', 'Vectors', false);
  const pathway: PathwayDetail = {
    id: 'p1', name: 'Linear algebra', description: 'Notes', kind: 'curriculum',
    steps: 3, done: 1, resources: 0, lastActivity: '2026-12-10T00:00:00Z',
    items: [s1, s2, s3],
  };
  const pastConfig = validateExamConfig({ pathwayId: 'p1', examDate: '2026-12-01' });
  const entry = focusEntry(pathway, pastConfig, {}, '2026-12-29');

  const renderPage = async (cfg = pastConfig, ent = entry) => {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null,
        createElement(PathwayPage, {
          pathway,
          entry: ent,
          config: cfg,
          prereqs: {},
          sources: { model: { views: [], present: null, next: ent.next, ordered: pathway.items }, margin: 0, open: () => {}, choices: [], setStep: () => {} },
          actions: { refresh: () => {}, fail: () => {}, open: () => {} },
          onBack: () => {},
          onRemoved: () => {},
          onTemplateSaved: () => {},
        }),
      )));
    });
  };

  await renderPage();

  // PTH-01: pencil opens inline rename, empty name is refused, valid name saves.
  assert.ok($('[data-pathway-rename]'), 'pencil button exists beside title');
  await act(async () => { $('[data-pathway-rename]')!.click(); });
  const form = $('[data-pathway-rename-form]')!;
  const input = $<HTMLInputElement>('[data-pathway-rename-input]')!;
  await act(async () => { reactProps(input).onChange({ target: { value: '   ' } }); });
  await act(async () => { reactProps(form).onSubmit({ preventDefault() {} }); });
  assert.ok($('[data-pathway-rename-error]'), 'empty name shows error and is refused');
  assert.equal(savedPathways.length, 0);
  await act(async () => { reactProps(input).onChange({ target: { value: 'Linear algebra II' } }); });
  await act(async () => { reactProps(form).onSubmit({ preventDefault() {} }); });
  assert.deepEqual(savedPathways, [{ id: 'p1', name: 'Linear algebra II', description: 'Notes', kind: 'curriculum' }]);

  // PTH-01: "Rename" in the page's ... menu opens the exact same inline form.
  await act(async () => { $('[data-pathway-more]')!.click(); });
  const menuRename = $('[data-menu-action="rename"]');
  assert.ok(menuRename, 'Rename item exists in page More menu');
  await act(async () => { menuRename.click(); });
  assert.ok($('[data-pathway-rename-form]'), 'page More menu opens the same rename form');
  await act(async () => { $('[data-pathway-rename-cancel]')!.click(); });
  assert.equal($('[data-pathway-rename-form]'), null);

  // PTH-05: three-dots buttons on stages and steps open menu and move stage.
  const stageMenuBtn = $('[data-pathway-stage-menu="Week 1"]');
  const stepMenuBtn = $(`[data-pathway-step-menu="${s2.id}"]`);
  assert.ok(stageMenuBtn, 'stage three-dots button exists');
  assert.ok(stepMenuBtn, 'step three-dots button exists');
  await act(async () => { stageMenuBtn.click(); });
  const moveDownItem = $('[data-menu-action="down"]');
  assert.ok(moveDownItem, 'Move down exists in stage menu');
  await act(async () => { moveDownItem.click(); });
  assert.equal(reordered.length, 1);

  // PTH-09: past-exam question is in-page with all three answers.
  assert.ok($('[data-pathway-past-exam]'), 'past-exam card rendered in-page');
  await act(async () => { $('[data-pathway-past-no-date]')!.click(); });
  assert.deepEqual(savedConfigs[0], { pathwayId: 'p1', examDate: null, milestones: [], finished: false });

  await act(async () => { $('[data-pathway-past-finish]')!.click(); });
  assert.deepEqual(savedConfigs[1], { pathwayId: 'p1', finished: true });

  // When rendered finished, next-step banner is gone and Reopen restores it.
  const finConfig = validateExamConfig({ pathwayId: 'p1', examDate: '2026-12-01', finished: true });
  const finEntry = focusEntry(pathway, finConfig, {}, '2026-12-29');
  await renderPage(finConfig, finEntry);
  assert.equal($('[data-pathway-next]'), null, 'next-step banner hidden when finished');
  assert.ok($('[data-pathway-finished-banner]'), 'finished banner shown');
  await act(async () => { $('[data-pathway-reopen]')!.click(); });
  assert.deepEqual(savedConfigs[2], { pathwayId: 'p1', finished: false });
  assert.equal($$('[data-pathway-past-exam]').length, 0);
}));

test('PTH-12: PathwaysHome filters live directly under the field with highlights and restores on clear', withDom(async ({ window, $, $$, reactProps, root }) => {
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      settings: { get: async () => undefined, set: async () => {} },
      pathways: { save: async (input: unknown) => input, remove: async () => 'k' },
    },
  });

  const p1: PathwayDetail = {
    id: 'p1', name: 'Foundations of fiqh', description: '', kind: 'curriculum',
    steps: 1, done: 0, resources: 0, lastActivity: '2026-12-20T00:00:00Z',
    items: [makeStep('p1', 'Start', 'Read')],
  };
  const p2: PathwayDetail = {
    id: 'p2', name: 'الجَبْر الخطي في ثمانية أسابيع', description: '', kind: 'curriculum',
    steps: 1, done: 0, resources: 0, lastActivity: '2026-12-10T00:00:00Z',
    items: [makeStep('p2', 'Week 1', 'Matrices')],
  };
  const focus = pathwayFocus({ pathways: [p1, p2], configs: {}, today: '2026-12-29' });
  const data = { list: [p1, p2], details: { p1, p2 }, configs: {}, prereqs: {} };

  let ws!: ReturnType<typeof useWorkspace>;
  function Harness() {
    ws = useWorkspace();
    return createElement(PathwaysHome, {
      data,
      focus,
      actions: { refresh: () => {}, fail: () => {}, open: () => {} },
      onOpen: () => {},
      onCreate: () => {},
    });
  }

  await act(async () => {
    root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness))));
  });
  await act(async () => ws.toggleLanguage());

  assert.ok($('[data-pathway-focus]'), 'featured card shown before searching');
  const search = $<HTMLInputElement>('[data-pathways-search]')!;

  // Arabic search without vowel signs matches and marks the word; focus card hides.
  await act(async () => { reactProps(search).onChange({ target: { value: 'الجبر' } }); });
  assert.equal($('[data-pathway-focus]'), null, 'featured card hidden while searching');
  assert.ok($('[data-pathways-search-results]'), 'search results section shown');
  assert.equal($$('[data-pathway-row]').length, 1);
  assert.equal($('mark')?.textContent, 'الجَبْر');

  // No match shows one plain sentence.
  await act(async () => { reactProps(search).onChange({ target: { value: 'chemistry' } }); });
  assert.ok($('[data-pathways-no-match]'), 'plain no-match sentence shown');
  assert.equal($$('[data-pathway-row]').length, 0);

  // Clearing brings everything back.
  await act(async () => { $('[data-pathways-clear-search]')!.click(); });
  assert.ok($('[data-pathway-focus]'), 'featured card back after clearing');
  assert.equal($('[data-pathways-search-results]'), null);
}));

test('PTH-13: PlannerLinkSearch in deep mode renders results in flow only while typing and shows one-line ayah hint', withDom(async ({ window, $, reactProps, root }) => {
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      settings: { get: async () => undefined, set: async () => {} },
      quran: { readerCatalog: async () => ({ ok: true, data: { sources: [], presets: [] } }), searchAyahs: async () => ({ ok: true, data: [] }) },
      sunnah: { search: async () => ({ ok: true, data: [] }) },
    },
  });

  await act(async () => {
    root.render(createElement(WorkspaceProvider, null, createElement(PlannerLinkSearch, {
      deep: true,
      notes: [{ id: 'n1', title: 'What the scholars say about intention', content: '', aliases: [], tags: [], createdAt: '', updatedAt: '' } as never],
      onSelect: () => {},
    })));
  });

  assert.equal($('[data-planner-link-results]'), null, 'no results container before typing');
  assert.ok($('[data-planner-ayah-hint]'), 'one-line ayah hint visible');

  const input = $<HTMLInputElement>('[data-planner-link-input]')!;
  await act(async () => { reactProps(input).onChange({ target: { value: 'intention' } }); });
  const results = $('[data-planner-link-results]')!;
  assert.ok(results, 'results shown when typing');
  assert.ok(!results.className.includes('absolute'), 'results are in normal flow so the window grows');
  assert.ok($('[data-planner-link-option="note:n1"]'), 'matching note shown');
  assert.ok($('[data-planner-ayah-hint]'), 'ayah hint shown below results when no ayah matched');

  await act(async () => { reactProps(input).onChange({ target: { value: '' } }); });
  assert.equal($('[data-planner-link-results]'), null, 'results collapse when cleared');
}));
