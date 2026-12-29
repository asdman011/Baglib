import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import Database from 'better-sqlite3';
import { mkdtemp, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { LecturesView } from '../../src/renderer/components/lectures/LecturesView';
import { LectureContinueNext } from '../../src/renderer/components/lectures/LectureContinueNext';
import { classifyLectureDrop, droppedFileName } from '../../src/renderer/components/lectures/lecture-drop';
import { ADD_MATERIAL_EVENT, type AddRequest } from '../../src/renderer/components/add-material/open';
import { translations } from '../../src/renderer/translations';
import { LectureLibrary } from '../../src/main/services/lectures/lecture-library';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import type { Lecture } from '../../src/shared/lectures';
import type { LectureSeries } from '../../src/shared/lecture-series';

function setupDom(lang: 'en' | 'ar', options: { containerWidth?: number } = {}) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const storage = new Map([['baglib-lang', lang]]);
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  };
  const width = options.containerWidth ?? 1200;
  class MockResizeObserver {
    private cb: (entries: Array<{ contentRect: { width: number } }>) => void;
    constructor(cb: (entries: Array<{ contentRect: { width: number } }>) => void) {
      this.cb = cb;
    }
    observe(target: HTMLElement) {
      Object.defineProperty(target, 'clientWidth', { configurable: true, value: width });
      this.cb([{ contentRect: { width } }]);
    }
    disconnect() {}
  }
  const globals = {
    ResizeObserver: MockResizeObserver,
    window,
    document: window.document,
    localStorage,
    React,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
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
    buffered: { length: 0 },
    currentTime: 27,
    duration: 468,
    playbackRate: 1,
    volume: 1,
    muted: false,
    paused: true,
    readyState: 1,
    scrollTo() {},
  };
  const originals = new Map(Object.keys(mediaProperties).map(key => [key, Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, key)]));
  for (const [key, value] of Object.entries(mediaProperties)) {
    Object.defineProperty(window.HTMLElement.prototype, key, { configurable: true, writable: true, value });
  }
  const restore = () => {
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

test('LEC-10: classifyLectureDrop separates media, Library books, extensionless folders, and other files', () => {
  const result = classifyLectureDrop([
    'D:/talks/lesson1.mp4',
    'D:/talks/audio.WAV',
    'D:/books/book.pdf',
    'D:/books/kitab.EPUB',
    'D:/books/doc.docx',
    'D:/folder-of-talks',
    'D:/other/archive.zip',
    'D:/other/old.avi',
  ]);
  assert.deepEqual(result.media, ['D:/talks/lesson1.mp4', 'D:/talks/audio.WAV']);
  assert.deepEqual(result.books, ['D:/books/book.pdf', 'D:/books/kitab.EPUB', 'D:/books/doc.docx']);
  assert.deepEqual(result.folders, ['D:/folder-of-talks']);
  assert.deepEqual(result.other, ['D:/other/archive.zip', 'D:/other/old.avi']);
  assert.equal(droppedFileName('D:\\BagLib\\books\\book.pdf'), 'book.pdf');
  assert.equal(droppedFileName('/home/user/talk.wav'), 'talk.wav');
});

test('LEC-11: LectureLibrary.update renames a lecture without touching the disk file and refuses empty names', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'baglib-lec11-'));
  const db = new Database(':memory:');
  runMigrations(db, migrations);
  try {
    const filePath = path.join(directory, 'VID-20260311-WA0007.mp3');
    await writeFile(filePath, Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00'));
    const service = new LectureLibrary(db);
    const [added] = await service.add([filePath]);
    assert.ok(added);

    assert.throws(() => service.update(added.id, { title: '' }), /invalid-request/);
    assert.throws(() => service.update(added.id, { title: '   ' }), /invalid-request/);

    const renamed = service.update(added.id, { title: '  On patience  ' });
    assert.equal(renamed.title, 'On patience');
    assert.equal(service.list()[0].title, 'On patience');
    assert.equal(service.list()[0].path, path.resolve(filePath));
    assert.equal((await stat(filePath)).isFile(), true, 'original file on disk keeps its name');
  } finally {
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

for (const lang of ['en', 'ar'] as const) {
  test(`LEC-03: next lecture card announces once, lets user stay here or play now (${lang})`, async () => {
    const { window, restore } = setupDom(lang);
    const empty = async () => [];
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: empty,
        getAllNotes: empty,
        categories: { getTree: empty },
        tags: { getAll: empty },
        settings: { get: async () => undefined },
        knowledge: { getAll: empty },
        studyNotes: { list: empty, onChanged: () => () => {} },
      },
    });
    const root = createRoot(window.document.getElementById('root')!);
    let playedNext = 0;
    try {
      await act(async () =>
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(LectureContinueNext, {
              title: 'What stays',
              seriesName: 'How to read a book',
              duration: 25 * 60,
              autoplay: true,
              onNext: () => { playedNext += 1; },
            }),
          ),
        ),
      );
      const card = window.document.querySelector('[data-lecture-next]')!;
      assert.equal(card.getAttribute('aria-live'), null, 'countdown card must not re-announce every second');
      const announce = window.document.querySelector('[data-lecture-next-announce]')!;
      assert.equal(announce.getAttribute('aria-live'), 'polite');
      const initialAnnouncement = announce.textContent;
      assert.ok(initialAnnouncement?.includes('What stays'));
      assert.ok(window.document.querySelector('[data-lecture-next-countdown]'));
      assert.equal(window.document.querySelector('[data-lecture-next-play]')!.textContent, translations[lang].lectureNextPlayNow);
      assert.equal(window.document.querySelector('[data-lecture-next-cancel]')!.textContent, translations[lang].lectureNextStayHere);

      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-next-cancel]')!.click());
      assert.equal(window.document.querySelector('[data-lecture-next-countdown]'), null);
      assert.equal(window.document.querySelector('[data-lecture-next-cancel]'), null);
      assert.equal(announce.textContent, translations[lang].lectureNextAnnounceCancelled);
      assert.equal(playedNext, 0);

      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-next-play]')!.click());
      assert.equal(playedNext, 1);
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  });
}

test('LEC-04: note line lifts toasts and Keep button saves note at stored start moment', async () => {
  const { window, restore } = setupDom('en');
  const empty = async () => [];
  const lec: Lecture = { id: '11111111-1111-4111-8111-111111111111', title: 'The second reading', kind: 'video', path: 'D:/2.mp4', sections: [], sectionSource: 'none', addedAt: '' };
  const savedNotes: Array<{ title: string; content: string }> = [];
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: empty,
      getAllNotes: empty,
      categories: { getTree: empty },
      tags: { getAll: empty },
      settings: {
        get: async (key: string) => key === `lecture.note.draft.v1:${lec.id}` ? { text: 'Ask him: and on a screen?', at: 27 } : undefined,
        set: async () => undefined,
      },
      knowledge: { getAll: empty },
      studyNotes: {
        list: empty,
        save: async (input: { title: string; content: string }) => { savedNotes.push(input); return { id: 'n1', ...input }; },
        onChanged: () => () => {},
      },
      lectures: {
        list: async () => [lec],
        subtitles: async () => null,
        progress: async () => null,
        saveProgress: async () => {},
        series: { list: empty },
      },
    },
  });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(LecturesView)))));
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-select]')!.click());

    assert.ok(window.document.documentElement.style.getPropertyValue('--toast-lift'), 'toasts must be lifted above the note line');
    assert.equal(window.document.querySelector('[data-lecture-note-save-hint]')!.textContent, 'Enter keeps it at 0:27');
    const keepBtn = window.document.querySelector<HTMLButtonElement>('[data-lecture-note-save]')!;
    assert.equal(keepBtn.textContent, 'Keep');

    await act(async () => keepBtn.click());
    assert.equal(savedNotes.length, 1);
    assert.ok(savedNotes[0].content.startsWith(`[[media:${lec.id}:27|`));
    assert.ok(savedNotes[0].content.includes('Ask him: and on a screen?'));
    assert.equal(window.document.querySelector('[data-lecture-note-save]'), null);
  } finally {
    await act(async () => root.unmount());
    assert.equal(window.document.documentElement.style.getPropertyValue('--toast-lift'), '');
    restore();
  }
});

test('LEC-07: missing file replaces unusable player controls with calm card, Find the file, and Try again', async () => {
  const { window, restore } = setupDom('en');
  const empty = async () => [];
  let missing = true;
  const makeLecture = (): Lecture => ({
    id: 'lec-missing',
    title: 'A talk on the radio',
    kind: 'audio',
    path: 'D:\\Secret\\Folder\\A talk on the radio.wav',
    missing,
    sections: [],
    sectionSource: 'none',
    addedAt: '',
  });
  let relinkCalls = 0;
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: empty,
      getAllNotes: empty,
      categories: { getTree: empty },
      tags: { getAll: empty },
      settings: { get: async () => undefined },
      knowledge: { getAll: empty },
      studyNotes: { list: empty, onChanged: () => () => {} },
      lectures: {
        list: async () => [makeLecture()],
        relink: async () => { relinkCalls += 1; missing = false; return makeLecture(); },
        subtitles: async () => null,
        progress: async () => null,
        saveProgress: async () => {},
        series: { list: empty },
      },
    },
  });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(LecturesView))));
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-select]')!.click());

    const card = window.document.querySelector('[data-lecture-missing]')!;
    assert.ok(card.textContent?.includes(translations.en.lectureMissingTitle));
    assert.ok(card.textContent?.includes(translations.en.lectureMissingBody));
    assert.equal(window.document.querySelector('[data-lecture-missing-filename]')!.textContent, 'A talk on the radio.wav');
    assert.ok(!card.textContent?.includes('D:\\Secret\\Folder'), 'must not expose full disk path');
    assert.equal(window.document.querySelector('[data-lecture-play]'), null, 'must not show play button when missing');
    assert.equal(window.document.querySelector('[data-lecture-speed-menu]'), null, 'must not show speed menu when missing');
    assert.equal(window.document.querySelector('[data-lecture-write]'), null, 'must not show dead note button when missing');
    assert.ok(window.document.querySelector('[data-lecture-retry]'));

    // Menu must not offer transcribe when missing.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-more]')!.click());
    assert.equal(window.document.querySelector('[data-lecture-transcribe]'), null);

    // Find the file relinks and restores the player.
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-relink]')!.click());
    assert.equal(relinkCalls, 1);
    assert.equal(window.document.querySelector('[data-lecture-missing]'), null);
    assert.ok(window.document.querySelector('[data-lecture-play]'));
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('LEC-09: narrow lecture window opens search from magnifier and keeps active spoken sentence visible', async () => {
  const { window, restore } = setupDom('en', { containerWidth: 640 });
  const empty = async () => [];
  const lec: Lecture = { id: 'lec-narrow', title: 'The second reading', kind: 'video', path: 'D:/2.mp4', sections: [], sectionSource: 'none', addedAt: '' };
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: empty,
      getAllNotes: empty,
      categories: { getTree: empty },
      tags: { getAll: empty },
      settings: { get: async () => undefined },
      knowledge: { getAll: empty },
      studyNotes: { list: empty, onChanged: () => () => {} },
      lectures: {
        list: async () => [lec],
        subtitles: async () => ({
          cues: [
            { start: 0, end: 15, text: 'Welcome to the lecture.' },
            { start: 20, end: 35, text: 'And we write one line beside the place.' },
          ],
        }),
        progress: async () => ({ position: 27, rate: 1, completed: false }),
        saveProgress: async () => {},
        series: { list: empty },
      },
    },
  });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(LecturesView))));
    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-select]')!.click());

    const saidBox = window.document.querySelector<HTMLElement>('.lecture-said')!;
    assert.equal(saidBox.style.display, 'flex', 'current spoken sentence stays visible between film and notes');
    assert.equal(window.document.querySelector('[data-lecture-said]')!.textContent, 'And we write one line beside the place.');

    const toggle = window.document.querySelector<HTMLButtonElement>('[data-lecture-search-toggle]')!;
    assert.ok(toggle);
    await act(async () => toggle.click());
    assert.ok(window.document.querySelector('[data-lecture-search-close]'));
    const searchInput = window.document.querySelector<HTMLInputElement>('[data-transcript-search]')!;
    assert.ok(!searchInput.closest('.lecture-wide'), 'search opens in narrow window');

    await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-search-close]')!.click());
    assert.ok(window.document.querySelector('[data-lecture-search-toggle]'));
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('LEC-10: dropping a PDF offers Add to Library via existing add-material event; other files explain without button', async () => {
  const { window, restore } = setupDom('en');
  const empty = async () => [];
  const addRequests: AddRequest[] = [];
  window.addEventListener(ADD_MATERIAL_EVENT, event => addRequests.push((event as CustomEvent<AddRequest>).detail));
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: empty,
      getAllNotes: empty,
      categories: { getTree: empty },
      tags: { getAll: empty },
      settings: { get: async () => undefined },
      knowledge: { getAll: empty },
      studyNotes: { list: empty, onChanged: () => () => {} },
      getPathForFile: (file: { path?: string }) => file.path ?? '',
      lectures: { list: empty, addPaths: empty, series: { list: empty } },
    },
  });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(LecturesView)))));
    const dropTarget = window.document.querySelector('[data-lecture-drop]')!;

    const makeDropEvent = (filePath: string, name: string) => {
      const event = new window.Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', {
        value: { types: ['Files'], files: [{ name, path: filePath }] },
      });
      return event;
    };

    await act(async () => { dropTarget.dispatchEvent(makeDropEvent('D:/books/book.pdf', 'book.pdf')); });
    const toast = window.document.querySelector('[data-feedback-toast]')!;
    assert.ok(toast.textContent?.includes('book.pdf'));
    assert.ok(toast.textContent?.includes(translations.en.lectureDropTakesAudioVideo));
    const addBtn = [...toast.querySelectorAll('button')].find(btn => btn.textContent === translations.en.lectureDropAddToLibrary)!;
    assert.ok(addBtn);
    await act(async () => addBtn.click());
    assert.deepEqual(addRequests, [{ paths: ['D:/books/book.pdf'] }]);

    await act(async () => { dropTarget.dispatchEvent(makeDropEvent('D:/misc/notes.zip', 'notes.zip')); });
    const nextToast = window.document.querySelector('[data-feedback-toast]')!;
    assert.ok(nextToast.textContent?.includes('notes.zip'));
    assert.ok(nextToast.textContent?.includes(translations.en.lectureDropTakesAudioVideo));
    const noLibraryBtn = [...nextToast.querySelectorAll('button')].find(btn => btn.textContent === translations.en.lectureDropAddToLibrary);
    assert.equal(noLibraryBtn, undefined);
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('LEC-11: card menu renames, marks as heard, and uses Earlier/Later only when cards lie side by side', async () => {
  for (const [containerWidth, expectedUp, expectedDown] of [
    [1200, translations.en.lectureSeriesEarlier, translations.en.lectureSeriesLater],
    [300, translations.en.lectureSeriesUp, translations.en.lectureSeriesDown],
  ] as const) {
    const { window, restore } = setupDom('en', { containerWidth });
    const empty = async () => [];
    const lec1: Lecture = { id: 'lec-1', title: 'VID-001', kind: 'video', path: 'D:/1.mp4', sections: [], sectionSource: 'none', addedAt: '' };
    const lec2: Lecture = { id: 'lec-2', title: 'VID-002', kind: 'audio', path: 'D:/2.mp3', sections: [], sectionSource: 'none', addedAt: '' };
    const groups: LectureSeries[] = [{
      id: 'ser-1',
      name: 'Evening recordings',
      autoplayNext: false,
      createdAt: '',
      updatedAt: '',
      items: [
        { workId: lec1.id, title: lec1.title, completed: false },
        { workId: lec2.id, title: lec2.title, completed: false },
      ],
    }];
    const renamedCalls: Array<{ id: string; title?: string }> = [];
    const progressCalls: Array<{ id: string; completed: boolean; rate: number; position: number }> = [];
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: empty,
        getAllNotes: empty,
        categories: { getTree: empty },
        tags: { getAll: empty },
        settings: { get: async () => undefined },
        knowledge: { getAll: empty },
        studyNotes: { list: empty, onChanged: () => () => {} },
        lectures: {
          list: async () => [lec1, lec2],
          update: async (id: string, changes: { title?: string }) => {
            renamedCalls.push({ id, title: changes.title });
            return { ...lec2, title: changes.title ?? lec2.title };
          },
          progress: async () => ({ position: 42, rate: 1.5, completed: false }),
          saveProgress: async (id: string, p: { position: number; rate: number; completed: boolean }) => {
            progressCalls.push({ id, ...p });
          },
          series: { list: async () => groups, reorder: async () => {}, assign: async () => {} },
        },
      },
    });
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(LecturesView))));
      const moreBtn = window.document.querySelector<HTMLButtonElement>(`[data-lecture-row="${lec2.id}"] [data-lecture-card-more]`)!;
      await act(async () => moreBtn.click());

      assert.equal(window.document.querySelector('[data-series-up]')!.textContent, expectedUp);
      assert.equal(window.document.querySelector('[data-series-down]')!.textContent, expectedDown);
      assert.ok(window.document.querySelector('[data-lecture-card-transcribe]'));

      if (containerWidth === 1200) {
        await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-toggle-heard]')!.click());
        assert.deepEqual(progressCalls, [{ id: lec2.id, position: 42, rate: 1.5, completed: true }]);

        await act(async () => moreBtn.click());
        await act(async () => window.document.querySelector<HTMLButtonElement>('[data-lecture-rename]')!.click());
        const input = window.document.querySelector<HTMLInputElement>('[data-lecture-rename-input]')!;
        const save = window.document.querySelector<HTMLButtonElement>('[data-lecture-rename-save]')!;
        assert.equal(input.value, 'VID-002');
        assert.equal(save.disabled, false);

        const setInputValue = (val: string) => {
          const propsKey = Object.keys(input).find(key => key.startsWith('__reactProps$'))!;
          (input as unknown as Record<string, { onChange: (event: { target: { value: string }; currentTarget: { value: string } }) => void }>)[propsKey].onChange({
            target: { value: val },
            currentTarget: { value: val },
          });
        };
        await act(async () => setInputValue('   '));
        assert.equal(save.disabled, true, 'empty name must be refused');

        await act(async () => setInputValue('On patience'));
        assert.equal(save.disabled, false);
        await act(async () => window.document.querySelector<HTMLFormElement>('[data-lecture-rename-form]')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
        assert.deepEqual(renamedCalls, [{ id: lec2.id, title: 'On patience' }]);
      }
    } finally {
      await act(async () => root.unmount());
      restore();
    }
  }
});
