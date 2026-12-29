import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { DictionaryLookupModal, extractDisplayRoot } from '../../src/renderer/components/reader/DictionaryLookupModal';
import { GroupedSearchView } from '../../src/renderer/components/search/GroupedSearchView';
import { StudySourcesSearch } from '../../src/renderer/components/search/StudySourcesSearch';
import { PhraseSearch } from '../../src/renderer/components/search/PhraseSearch';
import {
  cleanSearchResultBody,
  formatQuranPlace,
  formatSearchResultTitle,
  stripTrailingAyahNumber,
} from '../../src/renderer/components/search/search-display';
import { translations } from '../../src/renderer/translations';
import type { GlobalSearchProviders } from '../../src/shared/global-search';
import type { AggregateDictionaryLookupResult } from '../../src/shared/types/dictionary';
import { emptyBookTextStatusCounts, type BookTextStatusSummary } from '../../src/shared/book-text-status';

function installDom() {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const globals = {
    React,
    window,
    document: window.document,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  Object.defineProperty(window.HTMLElement.prototype, 'showModal', { configurable: true, value() {} });
  const restore = () => {
    for (const [k, desc] of previous.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else Reflect.deleteProperty(globalThis, k);
    }
  };
  return { window, restore };
}

describe('KEY-957: Search and dictionary design suggestions (SEA-06, 09, 10, 11, 13)', () => {
  it('SEA-10 helpers format Quran place once in UI digits and strip duplicate trailing ayah numbers', () => {
    assert.equal(formatQuranPlace(18, 68, 68, 'en'), 'Al-Kahf 68');
    assert.equal(formatQuranPlace(2, 45, 45, 'ar'), 'البقرة ٤٥');
    assert.equal(formatQuranPlace(2, 255, 257, 'ar'), 'البقرة ٢٥٥–٢٥٧');

    assert.equal(
      stripTrailingAyahNumber('And how can you have patience? (68)', 68),
      'And how can you have patience?'
    );
    assert.equal(
      stripTrailingAyahNumber('وَٱسْتَعِينُوا۟ بِٱلصَّبْرِ وَٱلصَّلَوٰةِ ٤٥ (45)', 45),
      'وَٱسْتَعِينُوا۟ بِٱلصَّبْرِ وَٱلصَّلَوٰةِ'
    );
    assert.equal(
      cleanSearchResultBody(
        { source: 'quran', citation: { kind: 'quran', surah: 2, from: 45, to: 45 } },
        'وَٱسْتَعِينُوا۟ بِٱلصَّبْرِ ٤٥ (45)'
      ),
      'وَٱسْتَعِينُوا۟ بِٱلصَّبْرِ'
    );
    assert.equal(
      formatSearchResultTitle(
        { source: 'sunnah', title: 'صحيح البخاري 1283', citation: { kind: 'sunnah', collection: 'صحيح البخاري', hadithNumber: 1283 } },
        'ar'
      ),
      'صحيح البخاري ١٢٨٣'
    );
  });

  it('SEA-06 extractDisplayRoot returns spaced Arabic root only when entries matched', () => {
    const matched: AggregateDictionaryLookupResult = {
      query: 'كتاب',
      candidates: [
        { token: 'كتاب', type: 'exact' },
        { token: 'كتب', type: 'arabic_root' },
      ],
      entries: [
        {
          dictId: 'arlex-maqayis',
          dictTitle: 'مقاييس اللغة',
          dictFormat: 'arabic-lexicons',
          headword: 'كتب',
          matchedCandidate: 'كتب',
          definitionHtml: '<p>أصل صحيح</p>',
          definitionText: 'أصل صحيح',
        },
      ],
      durationMs: 12,
    };
    assert.equal(extractDisplayRoot(matched), 'ك ت ب');

    const empty: AggregateDictionaryLookupResult = {
      query: 'zxqvw',
      candidates: [
        { token: 'zxqvw', type: 'exact' },
        { token: 'Zxqvw', type: 'normalized' },
      ],
      entries: [],
      durationMs: 5,
    };
    assert.equal(extractDisplayRoot(empty), null);
    assert.equal(extractDisplayRoot({ ...matched, query: 'light' }), null, 'an English word has no Arabic root');
    assert.equal(extractDisplayRoot({ ...matched, entries: matched.entries.map(entry => ({ ...entry, headword: 'مكتوب', rootFamily: undefined })) }), null, 'a guessed root no dictionary has');
    assert.equal(stripTrailingAyahNumber('in the year 17', 7), 'in the year 17');
  });

  for (const lang of ['ar', 'en'] as const) {
    it(`SEA-06 & SEA-11: DictionaryLookupModal shows clean summary and reuses dictionaryChooseImport (${lang})`, async () => {
      const { window, restore } = installDom();
      window.document.documentElement.lang = lang;
      window.document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

      let chooseImportCalls = 0;
      let dicts: Array<{ id: string; title: string; targetLang?: string }> = [];

      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          dictionaryList: async () => dicts,
          dictionaryChooseImport: async () => {
            chooseImportCalls++;
            dicts = [{ id: 'custom-1', title: 'My Lexicon', targetLang: 'ar' }];
            return dicts[0];
          },
          dictionaryLookup: async (word: string): Promise<AggregateDictionaryLookupResult> => {
            if (word === 'كتاب') {
              return {
                query: 'كتاب',
                candidates: [
                  { token: 'كتاب', type: 'exact' },
                  { token: 'تاب', type: 'stem' },
                  { token: 'كتب', type: 'arabic_root' },
                ],
                entries: [
                  {
                    dictId: 'arlex-maqayis',
                    dictTitle: 'Maqāyīs al-Lugha',
                    dictFormat: 'arabic-lexicons',
                    headword: 'كتب',
                    matchedCandidate: 'كتب',
                    definitionHtml: '<p>أصل صحيح يدل على جمع</p>',
                    definitionText: 'أصل صحيح يدل على جمع',
                  },
                  {
                    dictId: 'arlex-hanswehr',
                    dictTitle: 'Hans Wehr',
                    dictFormat: 'arabic-lexicons',
                    headword: 'كتاب',
                    matchedCandidate: 'كتاب',
                    definitionHtml: '<p>book; record</p>',
                    definitionText: 'book; record',
                  },
                ],
                wikipedia: null,
                durationMs: 97.33,
              };
            }
            return {
              query: word,
              candidates: [
                { token: word, type: 'exact' },
                { token: word.toUpperCase(), type: 'normalized' },
              ],
              entries: [],
              wikipedia: null,
              durationMs: 14.5,
            };
          },
          dictionaryFeatures: {
            history: async () => ({ ok: true, data: [] }),
            addHistory: async () => ({ ok: true, data: [] }),
          },
          knowledgeCards: { deckTree: async () => [] },
        },
      });

      let ws!: ReturnType<typeof useWorkspace>;
      let setWordFn!: (w: string) => void;
      function Harness() {
        ws = useWorkspace();
        const [word, setWord] = useState('');
        setWordFn = setWord;
        return createElement(DictionaryLookupModal, { isOpen: true, onClose: () => {}, word, t: ws.t });
      }

      const root = createRoot(window.document.getElementById('root')!);
      try {
        // 1) SEA-11: empty modal with no dictionaries installed offers both pack and Choose a file
        await act(async () => {
          root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
        });
        if (lang === 'en') {
          await act(async () => { ws.toggleLanguage(); });
        }
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });

        const notice = window.document.querySelector('[data-no-dictionaries]');
        assert.ok(notice, 'no-dictionaries notice should render');
        assert.ok(!notice.textContent?.includes('Saved cards') && !notice.textContent?.includes('البطاقات المحفوظة'));
        const chooseBtn = window.document.querySelector<HTMLButtonElement>('[data-dictionary-choose-file]');
        assert.ok(chooseBtn, 'Choose a file button must be present');

        await act(async () => { chooseBtn.click(); });
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        assert.equal(chooseImportCalls, 1);
        assert.equal(window.document.querySelector('[data-no-dictionaries]'), null);

        // 2) SEA-06: looking up an Arabic word shows word, root, and plural dictionary count without programmer chrome
        await act(async () => { setWordFn('كتاب'); });
        await act(async () => { await new Promise(r => setTimeout(r, 40)); });

        const modalText = window.document.querySelector('[data-dictionary-lookup-modal]')?.textContent ?? '';
        assert.ok(!modalText.includes('97.33'), 'must not display lookup timing ms');
        assert.ok(!modalText.includes('StarDict'), 'must not display format list footer');
        assert.ok(!modalText.includes('Analyzed Morphology'), 'must not display morphology jargon');
        assert.equal(window.document.querySelector('[data-dictionary-word-heading]')?.textContent, 'كتاب');
        const rootText = window.document.querySelector('[data-dictionary-word-root]')?.textContent ?? '';
        assert.ok(rootText.includes('ك ت ب'), `expected spaced root in "${rootText}"`);
        const countText = window.document.querySelector('[data-dictionary-dict-count]')?.textContent ?? '';
        assert.equal(countText, lang === 'ar' ? 'معجمان' : '2 dictionaries');

        // 3) SEA-06: nonexistent word shows no root and no made-up normalized forms
        await act(async () => { setWordFn('zxqvw'); });
        await act(async () => { await new Promise(r => setTimeout(r, 40)); });
        assert.equal(window.document.querySelector('[data-dictionary-word-root]'), null);
        assert.equal(window.document.querySelector('[data-dictionary-dict-count]'), null);
        const missingText = window.document.querySelector('[data-dictionary-lookup-modal]')?.textContent ?? '';
        assert.ok(!missingText.includes('ZXQVW'), 'must not show made-up normalized forms');
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    });

    it(`SEA-09 & SEA-10: GroupedSearchView empty state names searched sources and Quran hit deduplicates ayah number (${lang})`, async () => {
      const { window, restore } = installDom();
      const unsearchedSummary: BookTextStatusSummary = {
        unsearchedCount: 2,
        unsearchedBooks: [
          { workId: 'w1', title: 'Scan 1', author: null, format: 'PDF', status: 'needs_ocr', pagesWithText: 0, pageCount: 10, checkedAt: null },
          { workId: 'w2', title: 'Scan 2', author: null, format: 'PDF', status: 'needs_ocr', pagesWithText: 0, pageCount: 20, checkedAt: null },
        ],
        counts: { ...emptyBookTextStatusCounts(), needs_ocr: 2 },
        running: false,
      };
      let onlineClicked = 0;

      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          studyNotes: { list: async () => [], onChanged: () => () => {} },
          knowledge: { getAll: async () => [] },
          searchIndex: {
            unsearchedSummary: async () => unsearchedSummary,
            onChanged: () => () => {},
          },
        },
      });

      const providers: GlobalSearchProviders = {
        insideBooks: async () => [],
        quran: async (q) =>
          q === 'الصبر'
            ? [
                {
                  id: 'quran:2:45',
                  source: 'quran',
                  title: 'البقرة 2:45',
                  snippet: 'وَٱسْتَعِينُوا۟ بِٱلصَّبْرِ وَٱلصَّلَوٰةِ وَإِنَّهَا لَكَبِيرَةٌ إِلَّا عَلَى ٱلْخَٰشِعِينَ ٤٥ (45)',
                  target: 'quran:hafs:2:45',
                  copyText: 'وَٱسْتَعِينُوا۟ بِٱلصَّبْرِ وَٱلصَّلَوٰةِ ٤٥ (45)',
                  citation: { kind: 'quran', surah: 2, from: 45, to: 45 },
                  score: 100,
                },
              ]
            : [],
      };

      let ws!: ReturnType<typeof useWorkspace>;
      let setQueryFn!: (q: string) => void;
      function Harness() {
        ws = useWorkspace();
        const [q, setQ] = useState('zxqvw');
        setQueryFn = setQ;
        return createElement(GroupedSearchView, {
          query: q,
          onQueryChange: setQ,
          mode: 'modal',
          hasOpenNote: false,
          providersOverride: providers,
          onSearchOnline: () => { onlineClicked++; },
          onExecuteAction: () => {},
          onClose: () => {},
        });
      }

      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
        });
        if (lang === 'en') {
          await act(async () => { ws.toggleLanguage(); });
        }
        await act(async () => { await new Promise(r => setTimeout(r, 220)); });

        // SEA-09: empty state names searched sources, mentions 2 unsearched books, offers Show & Online search
        const emptyEl = window.document.querySelector('[data-global-search-empty]');
        assert.ok(emptyEl, 'empty state must render');
        const emptyText = emptyEl.textContent ?? '';
        assert.ok(!emptyText.includes(translations[lang].noSearchResults), 'must not say No matching books found');
        assert.ok(emptyText.includes('zxqvw'));
        assert.ok(lang === 'ar' ? emptyText.includes('كتابان') : emptyText.includes('2 books'), `expected unsearched count in "${emptyText}"`);

        const showBtn = window.document.querySelector<HTMLButtonElement>('[data-global-search-empty-show-unsearched]');
        assert.ok(showBtn);
        await act(async () => { showBtn.click(); });
        assert.ok(window.document.querySelector('[data-unsearched-books-panel]'), 'clicking Show button expands unsearched books panel');

        const onlineBtn = window.document.querySelector<HTMLButtonElement>('[data-global-search-empty-online]');
        assert.ok(onlineBtn);
        await act(async () => { onlineBtn.click(); });
        assert.equal(onlineClicked, 1);

        // SEA-10: Quran hit renders place once in UI language digits, strips "٤٥ (45)", and highlights Arabic match
        await act(async () => { setQueryFn('الصبر'); });
        await act(async () => { await new Promise(r => setTimeout(r, 220)); });

        const titleEl = window.document.querySelector('[data-global-search-source="quran"] [data-global-search-title]');
        assert.equal(titleEl?.textContent, lang === 'ar' ? 'البقرة ٤٥' : 'Al-Baqarah 45');
        const snippetEl = window.document.querySelector('[data-global-search-source="quran"] [data-global-search-snippet]');
        assert.ok(snippetEl);
        assert.ok(!snippetEl.textContent?.includes('(45)'), 'must strip duplicate (45)');
        assert.ok(!snippetEl.textContent?.includes('٤٥'), 'must strip duplicate ٤٥');
        const markEl = snippetEl.querySelector('mark');
        assert.ok(markEl && markEl.textContent?.includes('صَّبْرِ'), `expected Arabic highlight mark, got ${markEl?.textContent}`);
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    });

    it(`SEA-09, SEA-10 & SEA-13: StudySourcesSearch and PhraseSearch show localized surah names, highlights and source empty text (${lang})`, async () => {
      const { window, restore } = installDom();
      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          quran: {
            readerCatalog: async () => ({
              ok: true,
              data: { sources: [{ id: 's1', title: 'Hafs', kind: 'script', profile: 'hafs' }], presets: [] },
            }),
            searchAyahs: async () => ({
              ok: true,
              data: [
                {
                  surah: 18,
                  ayah: 67,
                  text: 'وَٱسْتَعِينُوا۟ بِٱلصَّبْرِ ٦٧',
                  source: { id: 's1', title: 'Hafs', kind: 'script' },
                },
              ],
            }),
            phrase: async () => ({
              ok: true,
              data: {
                total: 35,
                groups: [
                  {
                    key: 'the',
                    label: 'the',
                    count: 35,
                    examples: [
                      {
                        place: '2',
                        target: 'quran:hafs:2:131',
                        text: 'When his Lord said to him, submit to the Lord of the worlds.',
                        from: 37,
                        to: 52,
                      },
                    ],
                  },
                ],
                places: [
                  { name: '2', count: 10 },
                  { name: '6', count: 5 },
                ],
              },
            }),
          },
          sunnah: {
            search: async () => ({ ok: true, data: [] }),
            phrase: async () => ({ ok: true, data: { total: 0, groups: [], places: [] } }),
          },
          poetry: {
            search: async () => ({ ok: true, data: { items: [] } }),
            phrase: async () => ({ ok: true, data: { total: 0, groups: [], places: [] } }),
          },
        },
      });

      let ws!: ReturnType<typeof useWorkspace>;
      function Harness() {
        ws = useWorkspace();
        return createElement(
          'div',
          null,
          createElement(StudySourcesSearch, { query: 'الصبر', onLeave: () => {} }),
          createElement(PhraseSearch, { query: 'the Lord of ?', onQuery: () => {}, onLeave: () => {} })
        );
      }

      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
        });
        if (lang === 'en') {
          await act(async () => { ws.toggleLanguage(); });
        }
        await act(async () => { await new Promise(r => setTimeout(r, 600)); });

        // SEA-10 in StudySourcesSearch: Surah name + localized ayah number, stripped trailing digit, highlighted Arabic word
        const placeEl = window.document.querySelector('[data-study-quran-place]');
        assert.equal(placeEl?.textContent, lang === 'ar' ? 'الكهف ٦٧' : 'Al-Kahf 67');
        const quranSection = placeEl?.closest('button');
        assert.ok(quranSection?.querySelector('mark'), 'matched Arabic word should be highlighted in StudySourcesSearch');
        assert.ok(!quranSection?.textContent?.includes('بِٱلصَّبْرِ ٦٧'), 'trailing Mushaf ayah number should be stripped');

        // SEA-09 in StudySourcesSearch: empty Sunnah/Poetry must NOT say "No matching books found"
        const bodyText = window.document.body.textContent ?? '';
        assert.ok(!bodyText.includes(translations[lang].noSearchResults), 'StudySourcesSearch must not say No matching books found');

        // SEA-13 in PhraseSearch: Surah names follow UI language in both places list and opened examples
        const placesList = window.document.querySelector('[data-phrase-places]')?.textContent ?? '';
        assert.ok(
          lang === 'ar' ? placesList.includes('البقرة') : placesList.includes('Al-Baqarah'),
          `expected localized surah name in places list: "${placesList}"`
        );
        const groupBtn = window.document.querySelector<HTMLButtonElement>('[data-phrase-group="the"]');
        assert.ok(groupBtn);
        await act(async () => { groupBtn.click(); });
        const exampleEl = window.document.querySelector('[data-phrase-example="quran:hafs:2:131"]');
        assert.ok(exampleEl);
        assert.ok(
          lang === 'ar' ? exampleEl.textContent?.includes('البقرة ١٣١') : exampleEl.textContent?.includes('Al-Baqarah 131'),
          `expected localized surah name and ayah in example: "${exampleEl.textContent}"`
        );
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    });
  }
});
