import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { LecturesView } from '../../src/renderer/components/lectures/LecturesView';
import { translations } from '../../src/renderer/translations';
import type { LectureSeries } from '../../src/shared/lecture-series';

for (const lang of ['ar', 'en'] as const) {
  for (const hasTranscript of [false, true]) {
    test(`lecture player translated controls stay LTR, transcript visibility and study notes / ${lang} / ${hasTranscript}`, async () => {
      const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
      const storage = new Map([['baglib-lang', lang]]);
      const localStorage = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) };
      const globals = { ResizeObserver: class { observe() {} disconnect() {} }, window, document: window.document, localStorage, React, CustomEvent: window.CustomEvent, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
      const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
      for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
      const tracks = Object.assign([], { addEventListener() {}, removeEventListener() {} });
      const mediaProperties = { textTracks: tracks, buffered: { length: 0 }, currentTime: 0, duration: 120, playbackRate: 1, volume: 1, muted: false, paused: true, readyState: 1 };
      const originals = new Map(Object.keys(mediaProperties).map(key => [key, Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, key)]));
      for (const [key, value] of Object.entries(mediaProperties)) Object.defineProperty(window.HTMLElement.prototype, key, { configurable: true, writable: true, value });
      const empty = async () => [];
      const lecture = { id: 'lecture-one', title: '\u0627\u0644\u0639\u0650\u0644\u0652\u0645 Lecture 2', kind: 'video', path: 'D:/2.mp4', sections: [], sectionSource: 'none', addedAt: '' };
      let groups: LectureSeries[] = [{ id: 'series-one', name: 'Course', autoplayNext: false, createdAt: '', updatedAt: '', items: [{workId: lecture.id,title:lecture.title,completed:false}] }];
      const updates: unknown[] = [];
      Object.defineProperty(window, 'electronAPI', { configurable: true, value: {
        getAllBooks: empty, getAllNotes: empty, categories: { getTree: empty }, tags: { getAll: empty }, settings: { get: async () => undefined }, knowledge: { getAll: empty }, studyNotes: { list: empty, onChanged: () => () => {} },
        lectures: { list: async () => [lecture], subtitles: async () => hasTranscript ? { cues: [{ start: 20, end: 30, text: '\u0639\u0650\u0644\u0652\u0645 Knowledge' }] } : null, progress: async () => null, saveProgress: async () => {}, series: { list: async () => groups, update: async (id: string, changes: {autoplayNext: boolean}) => { updates.push({ id, changes }); groups = groups.map(group => ({...group, ...changes})); } } },
      } });
      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(LecturesView))));
        await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-select]')!.click());
        const bar = window.document.querySelector('[data-lecture-control-bar]')!;
        assert.equal(bar.getAttribute('dir'), 'ltr');
        assert.equal(bar.querySelector('[data-lecture-play]')!.getAttribute('aria-label'), translations[lang].lecturePlay);
        // KEY-823: under the video only the sentence and the line to write in; beside it what is said, or how to get it.
        const left = window.document.querySelector('.lecture-left')!;
        assert.deepEqual([...left.children].map(child => child.className.split(' ')[0]), ['lecture-stage', 'lecture-said', 'lecture-line']);
        assert.equal(window.document.querySelectorAll('[data-transcript-cue]').length, Number(hasTranscript));
        assert.equal(window.document.querySelectorAll('[data-lecture-no-transcript]').length, Number(!hasTranscript));
        assert.ok(window.document.querySelector('[data-lecture-note-editor]'));
        assert.equal(window.document.querySelector('[data-note-side-panel]'), null);
        assert.deepEqual([...window.document.querySelectorAll('[data-lecture-tab]')].map(tab => tab.textContent), [translations[lang].lectureTabSaid, `${translations[lang].lectureTabNotes} · ${lang === 'ar' ? '٠' : '0'}`]);
        // Everything else is in the menu, also what a series does.
        await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-more]')!.click());
        for (const mark of ['data-load-subtitles', 'data-lecture-transcribe', 'data-lecture-sections-open', 'data-lecture-book-open', 'data-lecture-add-to-list', 'data-lecture-back', 'data-lecture-forward', 'data-lecture-remove', 'data-screen-settings-entry']) assert.ok(window.document.querySelector(`[${mark}]`), mark);
        assert.equal(window.document.querySelector('[data-lecture-autoplay]')!.getAttribute('data-lecture-autoplay'), 'off');
        await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-autoplay]')!.click());
        assert.deepEqual(updates, [{ id: 'series-one', changes: { autoplayNext: true } }]);
      } finally {
        await act(async () => root.unmount());
        for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(window.HTMLElement.prototype, key, descriptor); else Reflect.deleteProperty(window.HTMLElement.prototype, key); }
        for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); }
      }
    });
  }
}

test('switching lectures before progress loads never overwrites saved position with 0 and keeps what was written on unmount', async () => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const storage = new Map([['baglib-lang', 'ar']]);
  const localStorage = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) };
  const globals = { ResizeObserver: class { observe() {} disconnect() {} }, window, document: window.document, localStorage, React, CustomEvent: window.CustomEvent, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const tracks = Object.assign([], { addEventListener() {}, removeEventListener() {} });
  const mediaProperties = { textTracks: tracks, buffered: { length: 0 }, currentTime: 0, duration: 180, playbackRate: 1, volume: 1, muted: false, paused: true, readyState: 1 };
  const originals = new Map(Object.keys(mediaProperties).map(key => [key, Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, key)]));
  for (const [key, value] of Object.entries(mediaProperties)) Object.defineProperty(window.HTMLElement.prototype, key, { configurable: true, writable: true, value });

  const empty = async () => [];
  const lec1 = { id: '11111111-1111-1111-1111-111111111111', title: 'المحاضرة الأولى', kind: 'video', path: 'D:/1.mp4', sections: [], sectionSource: 'none', addedAt: '' };
  const lec2 = { id: '22222222-2222-2222-2222-222222222222', title: 'المحاضرة الثانية', kind: 'video', path: 'D:/2.mp4', sections: [], sectionSource: 'none', addedAt: '' };
  const progressMap = new Map<string, { position: number; rate: number; completed: boolean }>([
    [lec1.id, { position: 45, rate: 1.25, completed: false }],
    [lec2.id, { position: 90, rate: 1.5, completed: true }],
  ]);
  const savedProgressCalls: Array<{ id: string; position: number }> = [];
  const savedNotes: Array<{ title: string; content: string }> = [];
  let resolveProgress1: ((val: unknown) => void) | null = null;

  Object.defineProperty(window, 'electronAPI', { configurable: true, value: {
    getAllBooks: empty, getAllNotes: empty, categories: { getTree: empty }, tags: { getAll: empty },
    settings: { get: async (key: string) => key === `lecture.note.draft.v1:${lec2.id}` ? { text: 'ملاحظة مكتوبة قبل الإغلاق مباشرة', at: 91 } : undefined, set: async () => undefined },
    knowledge: { getAll: empty },
    studyNotes: {
      list: async () => savedNotes.map((n, idx) => ({ id: `n-${idx}`, title: n.title, content: n.content, aliases: [], tags: [], createdAt: '', updatedAt: '' })),
      save: async (input: { title: string; content: string }) => { savedNotes.push(input); return input; },
      onChanged: () => () => {},
    },
    lectures: {
      list: async () => [lec1, lec2],
      subtitles: async () => null,
      progress: (id: string) => {
        if (id === lec1.id) {
          return new Promise(resolve => { resolveProgress1 = resolve; });
        }
        return Promise.resolve(progressMap.get(id) ?? null);
      },
      saveProgress: async (id: string, p: { position: number; rate: number; completed: boolean }) => {
        savedProgressCalls.push({ id, position: p.position });
        progressMap.set(id, p);
      },
      series: { list: empty },
    },
  } });

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(LecturesView))));
    // Select lecture 1, whose progress IPC is still pending, then immediately switch to lecture 2
    await act(async () => window.document.querySelector<HTMLButtonElement>(`[data-lecture-row="${lec1.id}"] [data-lecture-select]`)!.click());
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-back-to-list]')!.click());
    await act(async () => window.document.querySelector<HTMLButtonElement>(`[data-lecture-row="${lec2.id}"] [data-lecture-select]`)!.click());
    if (resolveProgress1) (resolveProgress1 as (v: unknown) => void)(progressMap.get(lec1.id));

    // Verify lecture 1's saved progress (45s) was NOT overwritten with 0 on unmount!
    assert.equal(progressMap.get(lec1.id)?.position, 45);
    assert.equal(savedProgressCalls.filter(c => c.id === lec1.id && c.position === 0).length, 0);

    // Words left in the line of lecture 2 are there again; leaving without Enter must keep them as a note.
    assert.equal(window.document.querySelector('[data-lecture-note-time]')!.textContent, '1:31');
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(window.HTMLElement.prototype, key, descriptor); else Reflect.deleteProperty(window.HTMLElement.prototype, key); }
    for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); }
  }
  assert.equal(savedNotes.length, 1, 'unsubmitted draft note must be flushed automatically on unmount');
  assert.ok(savedNotes[0].content.startsWith(`[[media:${lec2.id}:91|`), 'at the moment it was begun');
  assert.ok(savedNotes[0].content.includes('ملاحظة مكتوبة قبل الإغلاق مباشرة'));
});
