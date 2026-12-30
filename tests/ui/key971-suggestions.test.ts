import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { isLoadFailure, loadFailedAfter } from '../../src/main/services/courses/coursera-embed';
import { courseraBarAddress, CourseraView } from '../../src/renderer/components/courses/CourseraView';
import { NewPathwayDialog } from '../../src/renderer/components/dashboard/pathways/NewPathwayDialog';
import { resolveLectureOpenPosition } from '../../src/renderer/components/lectures/lecture-media-state';
import { LectureSectionsDialog, restoreLectureSection } from '../../src/renderer/components/lectures/LectureDialogs';
import { LecturesView } from '../../src/renderer/components/lectures/LecturesView';
import { CompanionMiniWidget } from '../../src/renderer/components/dashboard/KhatmahDashboardModule';
import { TodayFocus } from '../../src/renderer/components/dashboard/TodayFocus';
import { buildPrayerStatusSnapshot, DEFAULT_ATHAN_SETTINGS } from '../../src/shared/athan-calculator';
import { translations } from '../../src/renderer/translations';
import type { CourseraViewState } from '../../src/shared/courses';
import type { Lecture, LectureSection } from '../../src/shared/lectures';
import type { LectureSeries } from '../../src/shared/lecture-series';

function setupDom(lang: 'en' | 'ar', options: { observeDom?: boolean } = {}) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const storage = new Map([['baglib-lang', lang]]);
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  };
  class MockObserver {
    observe() {}
    disconnect() {}
  }
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  const globals: Record<string, unknown> = {
    ResizeObserver: MockObserver,
    window,
    document: window.document,
    localStorage,
    React,
    Event: window.Event,
    CustomEvent: window.CustomEvent,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    ...(options.observeDom ? {
      MutationObserver: MockObserver,
      requestAnimationFrame: (cb: () => void) => {
        const id = setTimeout(() => { pendingTimers.delete(id); cb(); }, 0);
        pendingTimers.add(id);
        return id;
      },
      cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => {
        pendingTimers.delete(id);
        clearTimeout(id);
      },
    } : {}),
  };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  Object.defineProperty(window.HTMLElement.prototype, 'focus', {
    configurable: true,
    writable: true,
    value: function (this: HTMLElement) {
      (window.document as unknown as { activeElement: HTMLElement }).activeElement = this;
    },
  });
  Object.defineProperty(window.HTMLElement.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: function () { return [{}]; },
  });
  const tracks = Object.assign([], { addEventListener() {}, removeEventListener() {} });
  const mediaProperties = {
    textTracks: tracks,
    buffered: { length: 0 },
    currentTime: 0,
    duration: 468,
    playbackRate: 1,
    volume: 1,
    muted: false,
    paused: true,
    ended: false,
    readyState: 1,
    play: async () => {},
    pause: () => {},
    scrollTo: () => {},
  };
  const originals = new Map(Object.keys(mediaProperties).map(key => [key, Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, key)]));
  for (const [key, value] of Object.entries(mediaProperties)) {
    Object.defineProperty(window.HTMLElement.prototype, key, { configurable: true, writable: true, value });
  }
  const restore = () => {
    for (const id of pendingTimers) clearTimeout(id);
    pendingTimers.clear();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(window.HTMLElement.prototype, key, descriptor);
      else Reflect.deleteProperty(window.HTMLElement.prototype, key);
    }
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  };
  return { window, restore };
}

test('PTH-02 & PTH-11: isLoadFailure ignores aborts/subframes and courseraBarAddress avoids duplicate addresses', () => {
  assert.equal(isLoadFailure(-106, true), true);
  assert.equal(isLoadFailure(-3, true), false);
  assert.equal(isLoadFailure(-106, false), false);

  assert.equal(courseraBarAddress('coursera.org/my-learning', 'https://www.coursera.org/my-learning', 'Coursera'), 'coursera.org');
  assert.equal(courseraBarAddress('', 'https://www.coursera.org/learn/fiqh', 'Coursera'), 'coursera.org');
  assert.equal(courseraBarAddress('Algorithms, Part I', 'https://www.coursera.org/learn/algo', 'Coursera'), 'Algorithms, Part I');
  assert.equal(courseraBarAddress('', '', 'Coursera'), 'Coursera');
});

test('PTH-02: the finished error page of the browser does not clear the failure', () => {
  const after = (events: Array<'start' | 'finish' | 'fail'>) => events.reduce((failed, event) => loadFailedAfter(event, failed), false);
  assert.equal(after(['start', 'fail', 'finish']), true);
  assert.equal(after(['start', 'fail', 'finish', 'start', 'finish']), false);
});

test('PTH-02 & PTH-11: CourseraView shows calm offline card with Try again and moves secondary controls into ⋯ menu', async () => {
  const { window, restore } = setupDom('en', { observeDom: true });
  let viewListener: ((state: CourseraViewState) => void) | null = null;
  const commands: string[] = [];
  const offlineState: CourseraViewState = {
    url: 'https://www.coursera.org/my-learning',
    title: 'coursera.org/my-learning',
    canGoBack: false,
    canGoForward: true,
    loading: false,
    attached: false,
    signedIn: false,
    loadFailed: true,
  };
  const empty = async () => [];
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: empty,
      getAllNotes: empty,
      categories: { getTree: empty },
      tags: { getAll: empty },
      settings: { get: async () => undefined, set: async () => undefined },
      knowledge: { getAll: empty },
      studyNotes: { list: empty, onChanged: () => () => {} },
      pathways: { list: empty },
      courses: {
        snapshot: async () => null,
        notes: async () => ({ courses: {} }),
        viewShow: async () => offlineState,
        viewBounds: () => {},
        viewHide: () => {},
        viewSnapshot: async () => null,
        viewCommand: async (cmd: string) => { commands.push(cmd); return offlineState; },
        onViewState: (fn: (state: CourseraViewState) => void) => { viewListener = fn; return () => {}; },
        syncSession: async () => { throw new Error('coursera-sign-in-required'); },
      },
    },
  });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(CourseraView))));
    await act(async () => { viewListener?.(offlineState); });

    assert.ok(window.document.querySelector('[data-coursera-offline]'), 'calm offline message is shown');
    assert.ok(window.document.querySelector('[data-coursera-offline]')!.textContent!.includes(translations.en.courseraUnreachableTitle));
    assert.equal(window.document.querySelector('[data-coursera-notice]'), null, 'bottom password notice moved out of Coursera tab');
    assert.equal(window.document.querySelector('[data-coursera-url]'), null, 'address is not printed twice');
    assert.equal(window.document.querySelector('[data-coursera-title]')!.textContent, 'coursera.org');

    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-coursera-retry]')!.click());
    assert.deepEqual(commands, ['reload']);

    // Secondary controls live inside the ⋯ menu and remain reachable.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-screen-more-menu="coursera"]')!.click());
    for (const mark of ['data-coursera-forward', 'data-coursera-home', 'data-coursera-shot', 'data-coursera-course-notes', 'data-coursera-sync', 'data-coursera-external']) {
      assert.ok(window.document.querySelector(`[${mark}]`), `menu contains ${mark}`);
    }
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

for (const lang of ['en', 'ar'] as const) {
  test(`PTH-07: NewPathwayDialog keeps footer outside scrolling body and shows pluralized counts (${lang})`, async () => {
    const { window, restore } = setupDom(lang);
    const empty = async () => [];
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: empty,
        getAllNotes: empty,
        categories: { getTree: empty },
        tags: { getAll: empty },
        settings: { get: async () => undefined, set: async () => undefined },
        ai: { getSettings: async () => ({}) },
        knowledge: { getAll: empty },
        studyNotes: { list: empty, onChanged: () => () => {} },
      },
    });
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () =>
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(NewPathwayDialog, {
              open: true,
              templates: [],
              onClose: () => {},
              onCreated: () => {},
              onTemplateRemoved: () => {},
            }),
          ),
        ),
      );
      const body = window.document.querySelector('[data-pathway-create-body]')!;
      const footer = window.document.querySelector('[data-pathway-create-footer]')!;
      const submit = window.document.querySelector('[data-pathway-create-submit]')!;
      assert.ok(body.className.includes('overflow-y-auto'));
      assert.ok(footer.contains(submit));
      assert.equal(body.contains(footer), false, 'footer stays pinned below scrolling body');

      // Switch to ready plan so summary shows stage & step counts.
      const templateBtn = window.document.querySelector<HTMLButtonElement>('[data-pathway-create-mode="template"]')!;
      await act(async () => templateBtn.click());
      const summaryText = window.document.querySelector('[data-pathway-create-summary]')!.textContent ?? '';
      assert.ok(summaryText.length > 0, 'plan summary appears beside Create pathway');
      if (lang === 'ar') assert.equal(/[0-9]/.test(summaryText), false, 'Arabic summary uses Arabic digits');
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });
}

test('LEC-06: restoreLectureSection restores exact section in sorted order, and dialog supports inline rename + undo on delete', async () => {
  const initial: LectureSection[] = [
    { title: 'Introduction', start: 0 },
    { title: 'The second reading', start: 15 },
    { title: 'The margin', start: 35 },
  ];
  const withoutMiddle = initial.filter((_, i) => i !== 1);
  assert.deepEqual(restoreLectureSection(withoutMiddle, initial[1]), initial);
  assert.deepEqual(restoreLectureSection(initial, initial[1]), initial, 'does not duplicate existing section');

  const { window, restore } = setupDom('en');
  const empty = async () => [];
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: empty,
      getAllNotes: empty,
      categories: { getTree: empty },
      tags: { getAll: empty },
      settings: { get: async () => undefined, set: async () => undefined },
      knowledge: { getAll: empty },
      studyNotes: { list: empty, onChanged: () => () => {} },
    },
  });
  let current: LectureSection[] = [...initial];
  const root = createRoot(window.document.getElementById('root')!);
  const render = async () => {
    const lecture: Lecture = {
      id: 'lec-sec',
      title: 'The second reading',
      kind: 'video',
      path: 'D:/2.mp4',
      sections: current,
      sectionSource: 'user',
      addedAt: '',
    };
    await act(async () =>
      root.render(
        createElement(
          WorkspaceProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(LectureSectionsDialog, {
              lecture,
              at: 27,
              onSave: async (next) => { current = next; await render(); },
              onClose: () => {},
            }),
          ),
        ),
      ),
    );
  };
  try {
    await render();
    // Rename second section in place.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-section-edit="1"]')!.click());
    const editInput = window.document.querySelector<HTMLInputElement>('[data-lecture-section-edit-input]')!;
    assert.equal(editInput.value, 'The second reading');
    await act(async () => {
      const propsKey = Object.keys(editInput).find(key => key.startsWith('__reactProps$'))!;
      const props = (editInput as unknown as Record<string, { onChange?: (e: { target: { value: string } }) => void }>)[propsKey];
      props.onChange?.({ target: { value: 'How to read it again' } });
    });
    const form = editInput.closest('form')!;
    await act(async () => {
      const propsKey = Object.keys(form).find(key => key.startsWith('__reactProps$'))!;
      const props = (form as unknown as Record<string, { onSubmit?: (e: { preventDefault: () => void }) => void }>)[propsKey];
      props.onSubmit?.({ preventDefault() {} });
    });
    assert.equal(current[1].title, 'How to read it again');
    assert.equal(current[1].start, 15);

    // Delete second section and bring it back via Undo toast.
    await act(async () => window.document.querySelectorAll<HTMLButtonElement>('[data-lecture-section-remove]')[1]!.click());
    assert.equal(current.length, 2);
    const undoBtn = [...window.document.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent === translations.en.undo);
    assert.ok(undoBtn, 'Undo button appears in toast after deleting a section');
    await act(async () => undoBtn.click());
    assert.equal(current.length, 3);
    assert.deepEqual(current[1], { title: 'How to read it again', start: 15 });
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('LEC-12: resolveLectureOpenPosition opens heard-to-end lectures at 0 and keeps mid-lecture positions intact', () => {
  assert.deepEqual(resolveLectureOpenPosition({ seek: null, savedPosition: 640, duration: 640, completed: true }), { start: 0, heardToEnd: true });
  assert.deepEqual(resolveLectureOpenPosition({ seek: null, savedPosition: 610, duration: 640, completed: true }), { start: 0, heardToEnd: true });
  assert.deepEqual(resolveLectureOpenPosition({ seek: null, savedPosition: 0, duration: 640, completed: true }), { start: 0, heardToEnd: true });
  assert.deepEqual(resolveLectureOpenPosition({ seek: null, savedPosition: 200, duration: 640, completed: true }), { start: 200, heardToEnd: false });
  assert.deepEqual(resolveLectureOpenPosition({ seek: null, savedPosition: 200, duration: 640, completed: false }), { start: 200, heardToEnd: false });
  assert.deepEqual(resolveLectureOpenPosition({ seek: 45, savedPosition: 640, duration: 640, completed: true }), { start: 45, heardToEnd: false });
});

test('LEC-05 & LEC-12: heard lecture opens at 0 with overlay while preserving completed; delete series/lecture uses Modal with Cancel focused', async () => {
  const { window, restore } = setupDom('en');
  const empty = async () => [];
  const lec1: Lecture = { id: 'lec-heard', title: 'Choosing a book', kind: 'video', path: 'D:/1.mp4', duration: 468, position: 468, completed: true, sections: [], sectionSource: 'none', addedAt: '' };
  const lec2: Lecture = { id: 'lec-mid', title: 'The second reading', kind: 'video', path: 'D:/2.mp4', duration: 468, position: 120, completed: false, sections: [], sectionSource: 'none', addedAt: '' };
  const groups: LectureSeries[] = [{
    id: 'ser-1',
    name: 'How to read a book',
    autoplayNext: false,
    createdAt: '',
    updatedAt: '',
    items: [
      { workId: lec1.id, title: lec1.title, completed: true },
      { workId: lec2.id, title: lec2.title, completed: false },
    ],
  }];
  const savedProgress: Array<{ id: string; position: number; completed: boolean }> = [];
  let seriesRemoved = 0;
  let confirmCalled = 0;
  (window as unknown as { confirm: () => boolean }).confirm = () => { confirmCalled += 1; return true; };

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: empty,
      getAllNotes: empty,
      categories: { getTree: empty },
      tags: { getAll: empty },
      settings: { get: async () => ({}), set: async () => undefined },
      knowledge: { getAll: empty },
      studyNotes: { list: empty, onChanged: () => () => {} },
      coursePictures: { choose: async () => null },
      lectures: {
        list: async () => [lec1, lec2],
        subtitles: async () => null,
        progress: async (id: string) => id === lec1.id
          ? { position: 468, rate: 1, completed: true }
          : { position: 120, rate: 1, completed: false },
        saveProgress: async (id: string, p: { position: number; rate: number; completed: boolean }) => {
          savedProgress.push({ id, position: p.position, completed: p.completed });
        },
        remove: async () => {},
        series: {
          list: async () => groups,
          remove: async () => { seriesRemoved += 1; },
          update: async () => {},
          assign: async () => {},
          reorder: async () => {},
        },
      },
    },
  });

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(LecturesView)))));

    // LEC-05: deleting a series opens BagLib's Modal with Cancel focused, never window.confirm.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-series-more-menu="ser-1"]')!.click());
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-series-delete]')!.click());
    assert.equal(confirmCalled, 0, 'window.confirm must not be called');
    const confirmModal = window.document.querySelector('[data-lecture-confirm="series-delete"]');
    assert.ok(confirmModal, 'in-app confirm modal opens');
    const cancelBtn = confirmModal!.querySelector<HTMLButtonElement>('[data-lecture-confirm-cancel]')!;
    assert.equal(window.document.activeElement, cancelBtn, 'Cancel is focused by default');
    await act(async () => cancelBtn.click());
    assert.equal(seriesRemoved, 0, 'Cancel keeps the series');

    // LEC-12: open heard-to-end lecture -> opens at 0 with overlay offering From the beginning & On to the next one.
    await act(async () => window.document.querySelector<HTMLButtonElement>(`[data-lecture-row="${lec1.id}"] [data-lecture-select]`)!.click());
    const video = window.document.querySelector<HTMLVideoElement>('[data-lecture-player]')!;
    assert.equal(video.currentTime, 0, 'heard-to-end lecture opens at 0');
    assert.ok(window.document.querySelector('[data-lecture-heard-prompt]'), 'heard prompt is shown');
    assert.ok(window.document.querySelector('[data-lecture-from-beginning]'));
    assert.ok(window.document.querySelector('[data-lecture-on-to-next]'));

    // Click "From the beginning" -> hides overlay and saves position 0 while keeping completed: true.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-from-beginning]')!.click());
    assert.equal(window.document.querySelector('[data-lecture-heard-prompt]'), null, 'overlay dismisses on play from beginning');
    assert.ok(savedProgress.some(entry => entry.id === lec1.id && entry.position === 0 && entry.completed === true), 'completed flag is never lost when restarting from 0');
    assert.equal(savedProgress.some(entry => entry.id === lec1.id && entry.completed === false), false, 'completed flag is never cleared');

    // Return to list and open mid-way lecture -> resumes at 120s with no heard prompt.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-back-to-list]')!.click());
    await act(async () => window.document.querySelector<HTMLButtonElement>(`[data-lecture-row="${lec2.id}"] [data-lecture-select]`)!.click());
    const video2 = window.document.querySelector<HTMLVideoElement>('[data-lecture-player]')!;
    assert.equal(video2.currentTime, 120, 'mid-lecture position is preserved');
    assert.equal(window.document.querySelector('[data-lecture-heard-prompt]'), null);

    // LEC-05: removing a lecture from the menu uses BagLib's Modal with Cancel focused, never window.confirm.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-more]')!.click());
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-remove]')!.click());
    assert.equal(confirmCalled, 0, 'window.confirm must not be called for lecture remove');
    const removeModal = window.document.querySelector('[data-lecture-confirm="lecture-remove"]');
    assert.ok(removeModal, 'in-app remove lecture modal opens');
    const removeCancel = removeModal!.querySelector<HTMLButtonElement>('[data-lecture-confirm-cancel]')!;
    assert.equal(window.document.activeElement, removeCancel, 'Cancel is focused by default on remove lecture');
    await act(async () => removeCancel.click());
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

for (const lang of ['en', 'ar'] as const) {
  test(`HOM-11 & HOM-12: unified day-view name, no "0 p" without wird, and responsive prayer list (${lang})`, async () => {
    const { window, restore } = setupDom(lang);
    const empty = async () => [];
    const snapshot = buildPrayerStatusSnapshot(DEFAULT_ATHAN_SETTINGS, new Date('2026-03-20T10:00:00Z'));
    let choseWird = 0;
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: empty,
        getAllNotes: empty,
        categories: { getTree: empty },
        tags: { getAll: empty },
        settings: { get: async () => undefined, set: async () => undefined },
        ai: { getSettings: async () => ({}) },
        knowledge: { getAll: empty },
        studyNotes: { list: empty, onChanged: () => () => {} },
        quran: {
          khatmahList: async () => ({ ok: true, data: { plans: [], notificationsSupported: true } }),
          onChanged: () => () => {},
        },
      },
    });
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () =>
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(
              'div',
              null,
              createElement(CompanionMiniWidget, {
                prayerSnapshot: snapshot,
                readingStreakDays: 3,
                onChooseWird: () => { choseWird += 1; },
              }),
              createElement(TodayFocus, {
                onAddBooks: () => {},
                prayer: snapshot,
              }),
            ),
          ),
        ),
      );
      const widget = window.document.querySelector('[data-companion-widget]')!;
      assert.equal(widget.getAttribute('aria-label'), translations[lang].dashCompanionTitle);
      assert.ok(widget.textContent!.includes(translations[lang].dashCompanionChooseWird));
      assert.equal(widget.textContent!.includes('0 p'), false);
      assert.equal(widget.textContent!.includes('0 ص'), false);
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-companion-choose-wird]')!.click());
      assert.equal(choseWird, 1);

      const prayerList = window.document.querySelector('[data-today-prayer-list]')!;
      assert.ok(prayerList.className.includes('flex-col'), 'narrow card stacks five prayers vertically');
      assert.ok(prayerList.className.includes('@min-[17rem]:grid-cols-5'), 'wide card restores 5-column row');
      const prayerCard = window.document.querySelector('[data-today-prayer]')!;
      assert.ok(prayerCard.className.includes('order-1'), 'next prayer stays first in small windows');
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });
}
