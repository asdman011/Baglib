import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { LecturesView } from '../../src/renderer/components/lectures/LecturesView';
import { readMediaPlaybackState } from '../../src/renderer/components/lectures/lecture-media-state';
import { translations } from '../../src/renderer/translations';
import type { LectureSeries } from '../../src/shared/lecture-series';

test('KEY-728: readMediaPlaybackState never reads buffered and never throws on hostile media elements', () => {
  let bufferedTouched = false;
  const element = {
    paused: false,
    ended: false,
    currentTime: 42.5,
    duration: 180,
    volume: 0.75,
    muted: false,
    playbackRate: 1.5,
    textTracks: [{ mode: 'hidden' }, { mode: 'showing' }],
    get buffered() {
      bufferedTouched = true;
      throw new DOMException(
        "Failed to execute 'end' on 'TimeRanges': The index provided (4) is greater than or equal to the maximum bound (4).",
        'IndexSizeError',
      );
    },
  };

  const state = readMediaPlaybackState(element, true);
  assert.equal(bufferedTouched, false, 'buffered getter must never be accessed');
  assert.deepEqual(state, {
    playing: true,
    now: 42.5,
    duration: 180,
    volume: 0.75,
    muted: false,
    rate: 1.5,
    fullscreen: true,
    captions: true,
    hasCaptions: true,
  });

  // Non-finite and throwing getters fall back safely without throwing.
  const hostile = {
    get paused(): boolean { throw new Error('boom'); },
    get ended(): boolean { throw new Error('boom'); },
    currentTime: Number.NaN,
    duration: Number.POSITIVE_INFINITY,
    volume: 3,
    muted: false,
    playbackRate: 0,
    get textTracks(): ArrayLike<{ mode?: string }> { throw new Error('tracks boom'); },
  };
  const safe = readMediaPlaybackState(hostile, false);
  assert.deepEqual(safe, {
    playing: false,
    now: 0,
    duration: 0,
    volume: 1,
    muted: false,
    rate: 1,
    fullscreen: false,
    captions: false,
    hasCaptions: false,
  });
});

for (const lang of ['ar', 'en'] as const) {
  test(`KEY-728: folder sidebar, no header, Import in ⋯ menu, and calm timeline (${lang})`, async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const storage = new Map([['baglib-lang', lang]]);
    const localStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    };
    const globals = {
      window,
      document: window.document,
      localStorage,
      React,
      CustomEvent: window.CustomEvent,
      HTMLElement: window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    const tracks = Object.assign([], { addEventListener() {}, removeEventListener() {} });
    const mediaProperties = {
      textTracks: tracks,
      currentTime: 10,
      duration: 100,
      playbackRate: 1,
      volume: 1,
      muted: false,
      paused: true,
      readyState: 1,
    };
    const originals = new Map(Object.keys(mediaProperties).map(key => [key, Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, key)]));
    for (const [key, value] of Object.entries(mediaProperties)) {
      Object.defineProperty(window.HTMLElement.prototype, key, { configurable: true, writable: true, value });
    }

    const empty = async () => [];
    const lec1 = { id: 'lec-1', title: 'درس العقيدة الأول', kind: 'video', path: 'D:/1.mp4', sections: [], sectionSource: 'none', addedAt: '' };
    const lec2 = { id: 'lec-2', title: 'Unfiled Talk', kind: 'video', path: 'D:/2.mp4', sections: [], sectionSource: 'none', addedAt: '' };
    let groups: LectureSeries[] = [
      {
        id: 'series-1',
        name: 'سلسلة العقيدة الطويلة جداً',
        autoplayNext: false,
        createdAt: '',
        updatedAt: '',
        items: [{ workId: lec1.id, title: lec1.title, completed: false }],
      },
      {
        id: 'series-2',
        name: 'Empty Series',
        autoplayNext: false,
        createdAt: '',
        updatedAt: '',
        items: [],
      },
    ];
    const addCalls: boolean[] = [];
    const createdNames: string[] = [];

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
          add: async (folder: boolean) => { addCalls.push(folder); return []; },
          subtitles: async () => null,
          progress: async () => null,
          saveProgress: async () => {},
          series: {
            list: async () => groups,
            create: async (name: string) => {
              createdNames.push(name);
              const created: LectureSeries = { id: 'series-new', name, autoplayNext: false, createdAt: '', updatedAt: '', items: [] };
              groups = [...groups, created];
              return created;
            },
            update: async () => {},
            remove: async () => {},
            assign: async () => {},
            reorder: async () => {},
          },
        },
      },
    });

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(LecturesView))));

      // 1. Header removed and old Add/Import folder buttons removed.
      assert.equal(window.document.querySelector('h1'), null, 'screen header h1 must be removed');
      assert.equal(window.document.querySelector('[data-lecture-add-folder]'), null);
      assert.equal(window.document.querySelector('[data-lecture-add-file]'), null);

      // 2. Folder column shows All lectures, user series, and No series.
      assert.ok(window.document.querySelector('[data-lecture-folder-pane]'));
      assert.ok(window.document.querySelector('[data-lecture-folder="all"]'));
      assert.ok(window.document.querySelector('[data-lecture-folder="series-1"]'));
      assert.ok(window.document.querySelector('[data-lecture-folder="series-2"]'));
      assert.ok(window.document.querySelector('[data-lecture-folder="none"]'));

      // Initially "All lectures" shows both lectures.
      assert.equal(window.document.querySelectorAll('[data-lecture-row]').length, 2);

      // Select series-1 -> only lec1 is listed, and series ⋯ button appears.
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-folder="series-1"]')!.click());
      assert.equal(window.document.querySelectorAll('[data-lecture-row]').length, 1);
      assert.ok(window.document.querySelector(`[data-lecture-row="${lec1.id}"]`));
      const seriesMore = window.document.querySelector<HTMLButtonElement>('[data-series-more-menu="series-1"]');
      assert.ok(seriesMore, 'selected series exposes its ⋯ actions button');

      // Open series ⋯ popover -> Rename, Autoplay, CoursePictureButton, Delete all present.
      await act(async () => seriesMore.click());
      const popover = window.document.querySelector('[data-series-actions-popover="series-1"]');
      assert.ok(popover);
      assert.ok(popover.querySelector('[data-series-rename]'));
      assert.ok(popover.querySelector('[data-series-autoplay]'));
      assert.ok(popover.querySelector('[data-course-picture="series:series-1"]'));
      assert.ok(popover.querySelector('[data-series-delete]'));

      // Select "No series" -> only lec2 is listed.
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-folder="none"]')!.click());
      assert.equal(window.document.querySelectorAll('[data-lecture-row]').length, 1);
      assert.ok(window.document.querySelector(`[data-lecture-row="${lec2.id}"]`));

      // 3. Screen ⋯ menu holds Import above Settings for this screen.
      const details = window.document.querySelector<HTMLDetailsElement>('[data-screen-more-menu="lectures"]');
      assert.ok(details);
      const propsKey = Object.keys(details).find(key => key.startsWith('__reactProps'))!;
      const onToggle = (details as unknown as Record<string, { onToggle: (e: { currentTarget: { open: boolean } }) => void }>)[propsKey].onToggle;
      await act(async () => {
        details.open = true;
        onToggle({ currentTarget: { open: true } });
      });
      const menuItems = [...details.querySelectorAll('[role="menuitem"]')];
      assert.equal(menuItems.length, 2);
      assert.equal(menuItems[0].getAttribute('data-screen-menu-item'), 'import-lectures');
      assert.ok(menuItems[0].textContent?.includes(translations[lang].lectureImport));
      assert.equal(menuItems[1].getAttribute('data-screen-settings-entry'), 'courses');
      await act(async () => (menuItems[0] as HTMLButtonElement).click());
      assert.deepEqual(addCalls, [true]);

      // 4. Open lecture and verify calm timeline (no buffered bar, no focus-visible:opacity-100).
      await act(async () => window.document.querySelector<HTMLButtonElement>(`[data-lecture-row="${lec2.id}"] [data-lecture-select]`)!.click());
      const timelineInput = window.document.querySelector<HTMLInputElement>('[data-lecture-timeline]');
      assert.ok(timelineInput);
      assert.ok(!timelineInput.className.includes('focus-visible:opacity-100'), 'native range slider must never become visible on focus');
      const wrapper = window.document.querySelector('[data-lecture-timeline-wrapper]')!;
      assert.equal(wrapper.querySelectorAll('.bg-white\\/35').length, 0, 'buffered white overlay must be removed');
      assert.ok(wrapper.querySelector('[data-lecture-timeline-played]'), 'pale-sky played bar stays');
    } finally {
      await act(async () => root.unmount());
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(window.HTMLElement.prototype, key, descriptor);
        else Reflect.deleteProperty(window.HTMLElement.prototype, key);
      }
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
}
