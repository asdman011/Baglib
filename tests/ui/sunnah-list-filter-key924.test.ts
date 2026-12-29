import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import type { SunnahCatalog, SunnahChapter, SunnahHadith } from '../../src/shared/types/sunnah';
import { translations } from '../../src/renderer/translations';

// Ignore CSS side-effect imports (sunnah.css) under Node tsx test runner.
(Module as unknown as { _extensions: Record<string, () => void> })._extensions['.css'] = () => {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SunnahView } = require('../../src/renderer/components/sunnah/SunnahView') as typeof import('../../src/renderer/components/sunnah/SunnahView');

function buildChapter(count: number): SunnahChapter {
  const hadiths: SunnahHadith[] = Array.from({ length: count }, (_, idx) => {
    const n = idx + 1;
    return {
      id: `Bukhari:1:${n}`,
      researchId: n,
      number: String(n),
      section: { number: '1', title: { ar: 'باب', en: 'Section' } },
      text: {
        ar: { full: `متن الحديث رقم ${n}`, isnad: '', matn: `متن الحديث رقم ${n}` },
        en: { full: `Hadith text number ${n}`, isnad: '', matn: `Hadith text number ${n}` },
      },
      comment: '',
      grade: { ar: '', en: '' },
    };
  });
  return {
    collection: 'Bukhari',
    number: 1,
    title: { ar: 'بدء الوحي', en: 'Revelation' },
    hadithCount: count,
    hadiths,
  };
}

async function renderSunnah(
  lang: 'ar' | 'en',
  options: {
    mode?: 'single' | 'chapter';
    chapterSize?: number;
    listItems: Record<string, string[]>;
  },
  run: (document: Document) => Promise<void>
) {
  const chapter = buildChapter(options.chapterSize ?? 35);
  const catalog: SunnahCatalog = {
    version: 1,
    sha256: 'abc',
    importedAt: new Date().toISOString(),
    hadithCount: chapter.hadithCount,
    research: true,
    collections: [
      {
        id: 'Bukhari',
        hadithCount: chapter.hadithCount,
        chapters: [{ number: 1, title: chapter.title, hadithCount: chapter.hadithCount }],
      },
    ],
  };

  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const storage = new Map<string, string>();
  if (options.mode) {
    storage.set('baglib:sunnah:position:v1', JSON.stringify({
      collection: 'Bukhari', chapter: 1, hadith: '', mode: options.mode, english: true, size: 24,
    }));
  }
  const localStorageMock = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, String(v)); },
    removeItem: (k: string) => { storage.delete(k); },
    clear: () => storage.clear(),
  };
  class FakeIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const globals = {
    React,
    window,
    document: window.document,
    localStorage: localStorageMock,
    IntersectionObserver: FakeIntersectionObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorageMock });

  const lists = Object.entries(options.listItems).map(([id, refs], index) => ({
    id,
    name: id === 'starred' ? '' : `List ${id}`,
    kind: id === 'starred' ? 'starred' : 'custom',
    position: index,
    counts: { book: 0, note: 0, ayah: 0, hadith: refs.length, poem: 0, feed: 0 },
  }));

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      settings: { get: async () => null, set: async () => {} },
      studyNotes: { list: async () => [] },
      passageHighlights: { list: async () => [] },
      sunnah: {
        catalog: async () => ({ ok: true, data: catalog }),
        chapter: async () => ({ ok: true, data: chapter }),
        search: async () => ({ ok: true, data: [] }),
      },
      personalLists: {
        invoke: async (action: string, ...args: unknown[]) => {
          if (action === 'all') return { ok: true, data: lists };
          if (action === 'membership') return { ok: true, data: {} };
          if (action === 'items') {
            const listId = args[0] as string;
            return {
              ok: true,
              data: (options.listItems[listId] ?? []).map(ref => ({
                listId, itemKind: 'hadith', itemRef: ref, label: ref, addedAt: 1,
              })),
            };
          }
          if (action === 'filter') {
            const ids = args[1] as string[];
            const refs = [...new Set(ids.flatMap(id => options.listItems[id] ?? []))];
            return { ok: true, data: refs };
          }
          return { ok: true, data: [] };
        },
        onChanged: () => () => {},
      },
    },
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(SunnahView);
  }
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness))));
    });
    if (lang === 'en') await act(async () => workspace.toggleLanguage());
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
    await run(window.document as unknown as Document);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

for (const lang of ['en', 'ar'] as const) {
  test(`KEY-924: list filter searches the whole chapter first (finds hadiths past 24) in ${lang}`, async () => {
    await renderSunnah(lang, {
      mode: 'chapter',
      chapterSize: 35,
      listItems: { starred: ['sunnah:Bukhari:1:Bukhari:1:30', 'sunnah:Bukhari:1:Bukhari:1:32'] },
    }, async document => {
      // Without filter: first 24 drawn + "Show more"
      assert.equal(document.querySelectorAll('[data-hadith-id]').length, 24);
      assert.ok(document.body.textContent?.includes(translations[lang].sunnahMore));

      // Turn on the Starred filter
      const chip = document.querySelector<HTMLButtonElement>('[data-list-filter-option="starred"]')!;
      assert.ok(chip, 'list filter chip present');
      await act(async () => { chip.click(); });
      for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });

      const shown = [...document.querySelectorAll('[data-hadith-id]')].map(el => el.getAttribute('data-hadith-id'));
      assert.deepEqual(shown, ['Bukhari:1:30', 'Bukhari:1:32'], 'hadiths past 24 must appear immediately without pressing more');
      assert.equal(document.querySelector('[data-sunnah-list-empty]'), null);
      assert.equal(
        [...document.querySelectorAll('button')].some(b => b.textContent?.trim() === translations[lang].sunnahMore),
        false,
        '"more" button must not appear when only 2 filtered hadiths exist'
      );
    });
  });

  test(`KEY-924: "more" pages within the filtered hadiths (24 then remaining) in ${lang}`, async () => {
    const refs = Array.from({ length: 28 }, (_, i) => `sunnah:Bukhari:1:Bukhari:1:${i + 6}`);
    await renderSunnah(lang, {
      mode: 'chapter',
      chapterSize: 35,
      listItems: { starred: refs },
    }, async document => {
      const chip = document.querySelector<HTMLButtonElement>('[data-list-filter-option="starred"]')!;
      await act(async () => { chip.click(); });
      for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });

      assert.equal(document.querySelectorAll('[data-hadith-id]').length, 24, 'first 24 of the 28 matching hadiths');
      const moreBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === translations[lang].sunnahMore);
      assert.ok(moreBtn, '"more" button must show for remaining 4 filtered hadiths');
      await act(async () => { moreBtn.click(); });
      assert.equal(document.querySelectorAll('[data-hadith-id]').length, 28, 'all 28 matching hadiths shown after clicking more');
      assert.equal(
        [...document.querySelectorAll('button')].some(b => b.textContent?.trim() === translations[lang].sunnahMore),
        false,
        '"more" disappears when all filtered hadiths are shown'
      );
    });
  });

  test(`KEY-924: empty chapter for chosen list shows plain message and clear-filter button in ${lang}`, async () => {
    await renderSunnah(lang, {
      mode: 'chapter',
      chapterSize: 35,
      listItems: { starred: ['sunnah:Bukhari:2:Bukhari:2:1'] },
    }, async document => {
      const chip = document.querySelector<HTMLButtonElement>('[data-list-filter-option="starred"]')!;
      await act(async () => { chip.click(); });
      for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });

      assert.equal(document.querySelectorAll('[data-hadith-id]').length, 0);
      const empty = document.querySelector('[data-sunnah-list-empty]');
      assert.ok(empty, 'must show list-empty message rather than blank screen');
      assert.ok(empty.textContent?.includes(translations[lang].sunnahListFilterEmpty));
      const clearBtn = empty.querySelector<HTMLButtonElement>('[data-sunnah-list-clear]');
      assert.ok(clearBtn, 'must show button that clears the filter');
      assert.equal(clearBtn.textContent?.trim(), translations[lang].listsFilterClear);

      await act(async () => { clearBtn.click(); });
      for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });
      assert.equal(document.querySelector('[data-sunnah-list-empty]'), null);
      assert.equal(document.querySelectorAll('[data-hadith-id]').length, 24, 'clearing filter restores chapter view');
    });
  });
}
