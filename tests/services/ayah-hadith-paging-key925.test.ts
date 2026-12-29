/** KEY-925: Quran ayah Hadith tab pages 20 at a time using offset in SunnahResearchCorpus.inRow(). */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { SunnahResearchCorpus } from '../../src/main/services/sunnah/research-corpus';
import { ayahOpening } from '../../src/shared/ayah-in-hadith';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { QuranVerseWindow } from '../../src/renderer/components/quran/QuranVerseWindow';
import type { SunnahSearchHit } from '../../src/shared/types/sunnah';
import { translations, type TranslationKey } from '../../src/renderer/translations';

const corpus = new SunnahResearchCorpus(resolve(__dirname, '../../tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite'));
after(() => corpus.close());

test('KEY-925: inRow() paging with offset matches one long answer with no duplicates or omissions', () => {
  const opening = ayahOpening('بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ')!;
  const all = corpus.search({ inRow: opening.spellings, limit: 120, offset: 0 });
  assert.ok(all.length > 40, `expected > 40 matching hadiths for Basmalah, got ${all.length}`);

  const paged: SunnahSearchHit[] = [];
  for (let offset = 0; offset < all.length; offset += 20) {
    const batch = corpus.search({ inRow: opening.spellings, limit: 20, offset });
    paged.push(...batch);
  }
  const combined = paged.slice(0, all.length);
  assert.deepEqual(
    combined.map(h => `${h.chapter.collection}:${h.hadith.id}:${h.hadith.researchId}`),
    all.map(h => `${h.chapter.collection}:${h.hadith.id}:${h.hadith.researchId}`),
    'concatenated pages must match one long answer in the exact same order'
  );
  assert.equal(new Set(combined.map(h => h.hadith.researchId)).size, combined.length, 'no duplicate hadiths');

  // Exhausting all matches for a smaller set (<= 100) returns [] past the end.
  const smaller = ayahOpening('قُلْ هُوَ اللَّهُ أَحَدٌ')!;
  const fullSmaller = corpus.search({ inRow: smaller.spellings, limit: 201, offset: 0 });
  assert.ok(fullSmaller.length > 20 && fullSmaller.length < 201, `expected 21..200 matches, got ${fullSmaller.length}`);
  const walked: SunnahSearchHit[] = [];
  for (let offset = 0; ; offset += 20) {
    const batch = corpus.search({ inRow: smaller.spellings, limit: 20, offset });
    walked.push(...batch);
    if (batch.length < 20) break;
  }
  assert.deepEqual(
    walked.map(h => h.hadith.researchId),
    fullSmaller.map(h => h.hadith.researchId),
    'walking all pages to the end must equal the full answer'
  );
  assert.deepEqual(corpus.search({ inRow: smaller.spellings, limit: 20, offset: fullSmaller.length }), []);
});

function makeHit(index: number): SunnahSearchHit {
  return {
    chapter: { collection: 'Bukhari', number: 1, title: { ar: 'بدء الوحي', en: 'Revelation' }, hadithCount: 50 },
    hadith: {
      id: `Bukhari:1:${index}`,
      researchId: index,
      number: String(index),
      section: { number: '1', title: { ar: '', en: '' } },
      text: {
        ar: { full: `قُلْ هُوَ اللَّهُ أَحَدٌ حديث ${index}`, isnad: '', matn: `قُلْ هُوَ اللَّهُ أَحَدٌ حديث ${index}` },
        en: { full: `Hadith ${index}`, isnad: '', matn: `Hadith ${index}` },
      },
      comment: '',
      grade: { ar: '', en: '' },
    },
  };
}

for (const lang of ['en', 'ar'] as const) {
  test(`KEY-925: HadithTab shows 20 at a time with Show more until exhausted in ${lang}`, async () => {
    const allHits = Array.from({ length: 45 }, (_, i) => makeHit(i + 1));
    const calls: Array<{ limit?: number; offset?: number }> = [];
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const globals = { React, window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        quran: {
          read: async () => ({
            ok: true,
            data: { ayahs: [{ number: 1, words: [{ position: 1, text: 'قُلْ' }, { position: 2, text: 'هُوَ' }] }] },
          }),
          inspectAyah: async () => ({ ok: true, data: { imlaey: 'قل هو الله أحد', canonical: 'قُلْ هُوَ اللَّهُ أَحَدٌ' } }),
        },
        sunnah: {
          search: async (query: { limit?: number; offset?: number }) => {
            calls.push({ limit: query.limit, offset: query.offset });
            const offset = query.offset ?? 0;
            const limit = query.limit ?? 20;
            return { ok: true, data: allHits.slice(offset, offset + limit) };
          },
        },
      },
    });
    const t = (key: TranslationKey, params?: Record<string, string | number>) => {
      let value: string = translations[lang][key];
      for (const [name, replacement] of Object.entries(params ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
      return value;
    };
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(QuranVerseWindow, {
              reference: { surah: 112, ayah: 1, word: 1 },
              tab: 'hadith',
              onTab: () => {},
              onReference: () => {},
              onClose: () => {},
              selection: { script: 's1', translation: '', tafsir: '', transliteration: '', meanings: '', ayahTransliteration: '' },
              metadata: { derived: false },
              sources: [],
              profile: 'hafs',
              surahs: [{ number: 112, name: 'Al-Ikhlas', arabic: 'الإخلاص', count: 4 }],
              actions: { isSaved: () => false, lists: () => {}, place: () => {}, note: () => {}, copy: async () => {} },
              onGoTo: () => {},
              t,
              lang,
              dir: lang === 'ar' ? 'rtl' : 'ltr',
            })
          )
        );
      });
      await act(async () => { await Promise.resolve(); });
      await act(async () => { await Promise.resolve(); });

      const doc = window.document;
      assert.equal(doc.querySelectorAll('[data-verse-window-panel="hadith"] ul li').length, 20, 'shows first 20 hadiths');
      const more1 = doc.querySelector<HTMLButtonElement>('[data-ayah-hadith-more]');
      assert.ok(more1, 'shows Show more button when more than 20 exist');
      assert.equal(more1.textContent?.trim(), translations[lang].sunnahMore);

      await act(async () => { more1.click(); });
      await act(async () => { await Promise.resolve(); });
      assert.equal(doc.querySelectorAll('[data-verse-window-panel="hadith"] ul li').length, 40, 'adds next 20 (total 40)');
      const more2 = doc.querySelector<HTMLButtonElement>('[data-ayah-hadith-more]');
      assert.ok(more2, 'Show more remains while 5 are left');

      await act(async () => { more2.click(); });
      await act(async () => { await Promise.resolve(); });
      assert.equal(doc.querySelectorAll('[data-verse-window-panel="hadith"] ul li').length, 45, 'adds final 5 (total 45)');
      assert.equal(doc.querySelector('[data-ayah-hadith-more]'), null, 'Show more disappears when none left');
      assert.deepEqual(calls.map(c => c.offset), [0, 20, 40]);
    } finally {
      await act(async () => root.unmount());
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
}
