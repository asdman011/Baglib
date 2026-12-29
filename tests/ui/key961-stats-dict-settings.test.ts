import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import {
  SeriesChart,
  buildChartBuckets,
  computeChartScale,
  formatDurationMinutes,
  pickAxisDateIndices,
} from '../../src/renderer/components/statistics/StatisticsCharts';
import {
  DictionaryLookupModal,
  isLongDictionaryArticle,
  orderEntriesForLanguage,
} from '../../src/renderer/components/reader/DictionaryLookupModal';
import {
  SETTINGS_DIRECTORY,
  SETTINGS_SECTIONS,
  searchSettings,
} from '../../src/renderer/components/layout/settings-directory-model';
import { NAV_ITEMS } from '../../src/renderer/components/layout/nav-model';
import { translations } from '../../src/renderer/translations';
import type { TranslationKey } from '../../src/renderer/translations';
import type { AggregateDictionaryLookupResult, DictionaryEntryMatch } from '../../src/shared/types/dictionary';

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

describe('KEY-961: STA-04, SEA-07, SET-09', () => {
  it('STA-04: formatDurationMinutes renders hours and minutes in words with Arabic plural rules', () => {
    const tEn = makeTranslator('en');
    const tAr = makeTranslator('ar');

    assert.equal(formatDurationMinutes(0, 'en', tEn), '0 minutes');
    assert.equal(formatDurationMinutes(0, 'ar', tAr), '٠ دقائق');
    assert.equal(formatDurationMinutes(0.3, 'en', tEn), 'less than a minute');
    assert.equal(formatDurationMinutes(0.3, 'ar', tAr), 'أقل من دقيقة');
    assert.equal(formatDurationMinutes(1, 'en', tEn), '1 minute');
    assert.equal(formatDurationMinutes(1, 'ar', tAr), 'دقيقة واحدة');
    assert.equal(formatDurationMinutes(2, 'en', tEn), '2 minutes');
    assert.equal(formatDurationMinutes(2, 'ar', tAr), 'دقيقتان');
    assert.equal(formatDurationMinutes(32, 'en', tEn), '32 minutes');
    assert.equal(formatDurationMinutes(32, 'ar', tAr), '٣٢ دقيقة');
    assert.equal(formatDurationMinutes(60, 'en', tEn), '1 hour');
    assert.equal(formatDurationMinutes(60, 'ar', tAr), 'ساعة');
    assert.equal(formatDurationMinutes(106, 'en', tEn), '1 hour 46 minutes');
    assert.equal(formatDurationMinutes(106, 'ar', tAr), 'ساعة و٤٦ دقيقة');
    assert.equal(formatDurationMinutes(125, 'en', tEn), '2 hours 5 minutes');
    assert.equal(formatDurationMinutes(125, 'ar', tAr), 'ساعتان و٥ دقائق');
    assert.equal(formatDurationMinutes(132, 'en', tEn), '2 hours 12 minutes');
    assert.equal(formatDurationMinutes(132, 'ar', tAr), 'ساعتان و١٢ دقيقة');
    assert.equal(formatDurationMinutes(362.8, 'en', tEn), '6 hours 3 minutes');
    assert.equal(formatDurationMinutes(362.8, 'ar', tAr), '٦ ساعات و٣ دقائق');
    assert.equal(formatDurationMinutes(2038.1, 'en', tEn), '33 hours 58 minutes');
    assert.equal(formatDurationMinutes(2038.1, 'ar', tAr), '٣٣ ساعة و٥٨ دقيقة');
  });

  it('STA-04: chart scale, daily buckets and axis date picks preserve totals and ranges', () => {
    assert.deepEqual(computeChartScale(38), { max: 40, ticks: [0, 20, 40] });
    assert.deepEqual(computeChartScale(179.8), { max: 200, ticks: [0, 100, 200] });
    assert.deepEqual(computeChartScale(0), { max: 2, ticks: [0, 1, 2] });

    const month = Array.from({ length: 30 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, '0')}`,
      value: i === 24 ? 32 : 10,
    }));
    const daily = buildChartBuckets(month);
    assert.equal(daily.length, 30);
    assert.equal(daily[24].date, '2026-12-25');
    assert.equal(daily[24].endDate, '2026-12-25');
    assert.deepEqual(pickAxisDateIndices(7), [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(pickAxisDateIndices(30)[0], 0);
    assert.equal(pickAxisDateIndices(30).at(-1), 29);

    const year = Array.from({ length: 365 }, (_, i) => ({
      date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      value: 5,
    }));
    const bucketed = buildChartBuckets(year);
    assert.ok(bucketed.length <= 14);
    assert.equal(bucketed.reduce((sum, b) => sum + b.value, 0), 365 * 5);
  });

  for (const lang of ['ar', 'en'] as const) {
    it(`STA-04: SeriesChart renders scale, localized dates, keyboard/pointer tooltip, duration total, and text table (${lang})`, async () => {
      const { window, restore } = installDom();
      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: { getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [] },
      });

      const points = [
        { date: '2026-12-22', value: 30 },
        { date: '2026-12-23', value: 0 },
        { date: '2026-12-24', value: 25 },
        { date: '2026-12-25', value: 32 },
        { date: '2026-12-26', value: 38 },
        { date: '2026-12-27', value: 37.8 },
        { date: '2026-12-28', value: 200 },
      ];

      let ws!: ReturnType<typeof useWorkspace>;
      function Harness() {
        ws = useWorkspace();
        return createElement(SeriesChart, {
          title: ws.t('statisticsMinutes'),
          points,
          unit: ws.t('statisticsMinutesUnit'),
          valueKind: 'minutes',
        });
      }

      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
        if (lang === 'en') await act(async () => ws.toggleLanguage());

        const totalEl = window.document.querySelector('[data-chart-total]');
        assert.equal(totalEl?.textContent, lang === 'ar' ? '٦ ساعات و٣ دقائق' : '6 hours 3 minutes');

        const scaleEl = window.document.querySelector('[data-chart-scale]');
        assert.ok(scaleEl, 'scale must render');
        const scaleText = scaleEl.textContent ?? '';
        assert.ok(lang === 'ar' ? scaleText.includes('٢٠٠') && scaleText.includes('١٠٠') && scaleText.includes('٠') : scaleText.includes('200') && scaleText.includes('100') && scaleText.includes('0'));

        const axisDates = window.document.querySelector('[data-chart-axis-dates]');
        assert.ok(axisDates, 'dates below bars must render');
        assert.equal(axisDates.querySelectorAll('time').length, 7);
        assert.ok(lang === 'ar' ? axisDates.textContent?.includes('٢٥') : axisDates.textContent?.includes('25'));

        const bar25 = window.document.querySelector<SVGGElement>('[data-chart-bar="2026-12-25"]');
        assert.ok(bar25, 'bar for Dec 25 must exist');
        assert.equal(bar25.getAttribute('tabindex'), '0');
        assert.equal(window.document.querySelector('[data-chart-tooltip]'), null);

        await act(async () => {
          bar25.dispatchEvent(new window.Event('focusin', { bubbles: true }));
        });
        const tip = window.document.querySelector('[data-chart-tooltip]');
        assert.ok(tip, 'tooltip must appear when bar is focused with keyboard');
        const tipText = tip.textContent ?? '';
        assert.ok(lang === 'ar' ? tipText.includes('٣٢ دقيقة') : tipText.includes('32 minutes'), `unexpected tooltip: ${tipText}`);

        await act(async () => {
          bar25.dispatchEvent(new window.Event('focusout', { bubbles: true }));
        });
        assert.equal(window.document.querySelector('[data-chart-tooltip]'), null);

        // Pointer hover also shows the day and minutes tooltip
        await act(async () => {
          bar25.dispatchEvent(new window.Event('mouseover', { bubbles: true }));
        });
        const hoverTip = window.document.querySelector('[data-chart-tooltip]');
        assert.ok(hoverTip, 'tooltip must appear when bar is pointed at');
        assert.ok(lang === 'ar' ? hoverTip.textContent?.includes('٣٢ دقيقة') : hoverTip.textContent?.includes('32 minutes'));

        const details = window.document.querySelector('details summary');
        assert.equal(details?.textContent, translations[lang].statisticsChartDetail);
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    });
  }

  it('SEA-07: orderEntriesForLanguage puts UI language dictionaries first without mutating input, and detects long articles', () => {
    const sample: DictionaryEntryMatch[] = [
      { dictId: 'arlex-maqayis', dictTitle: 'Maqayis', dictFormat: 'arabic-lexicons', headword: 'كتب', matchedCandidate: 'كتب', definitionHtml: '<p>أصل صحيح</p>', definitionText: 'أصل صحيح' },
      { dictId: 'arlex-lisan', dictTitle: 'Lisan', dictFormat: 'arabic-lexicons', headword: 'كتب', matchedCandidate: 'كتب', definitionHtml: '<p>الكتاب</p>', definitionText: 'الكتاب' },
      { dictId: 'arlex-hanswehr', dictTitle: 'Hans Wehr', dictFormat: 'arabic-lexicons', headword: 'كتاب', matchedCandidate: 'كتاب', definitionHtml: '<p>book</p>', definitionText: 'book' },
      { dictId: 'arlex-lane', dictTitle: 'Lane', dictFormat: 'arabic-lexicons', headword: 'كتب', matchedCandidate: 'كتب', definitionHtml: '<p>he wrote</p>', definitionText: 'he wrote' },
    ];
    const langs = { 'arlex-maqayis': 'ar', 'arlex-lisan': 'ar', 'arlex-hanswehr': 'en', 'arlex-lane': 'en' };

    const enOrdered = orderEntriesForLanguage(sample, 'en', langs);
    assert.deepEqual(enOrdered.map(e => e.dictId), ['arlex-hanswehr', 'arlex-lane', 'arlex-maqayis', 'arlex-lisan']);
    const arOrdered = orderEntriesForLanguage(sample, 'ar', langs);
    assert.deepEqual(arOrdered.map(e => e.dictId), ['arlex-maqayis', 'arlex-lisan', 'arlex-hanswehr', 'arlex-lane']);
    assert.equal(sample[0].dictId, 'arlex-maqayis', 'input array must not be mutated');

    assert.equal(isLongDictionaryArticle('short definition'), false);
    assert.equal(isLongDictionaryArticle(Array.from({ length: 8 }, (_, i) => `line ${i + 1}`).join('\n')), true);
  });

  for (const lang of ['ar', 'en'] as const) {
    it(`SEA-07: DictionaryLookupModal orders by UI language, folds long articles with Read on/Fold, preserves full Copy & Quick Add, and unfolds single-dict filter (${lang})`, async () => {
      const { window, restore } = installDom();
      window.document.documentElement.lang = lang;
      window.document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

      const longArabic = Array.from({ length: 9 }, (_, i) => `السطر ${i + 1}: معنى مفصّل وشاهد لغوي طويل من المعجم القديم.`).join('\n');
      const shortEnglish = 'kitāb, pl. kutub: piece of writing, book.';
      let copiedText = '';
      let quickAddedMeaning = '';

      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          clipboard: {
            writeText: async (text: string) => {
              copiedText = text;
            },
          },
        },
      });

      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          dictionaryList: async () => [
            { id: 'arlex-maqayis', title: 'Maqāyīs al-Lugha', targetLang: 'ar' },
            { id: 'arlex-hanswehr', title: 'Hans Wehr', targetLang: 'en' },
          ],
          dictionaryLookup: async (): Promise<AggregateDictionaryLookupResult> => ({
            query: 'كتاب',
            candidates: [{ token: 'كتب', type: 'arabic_root', weight: 1 }],
            entries: [
              {
                dictId: 'arlex-maqayis',
                dictTitle: 'Maqāyīs al-Lugha',
                dictFormat: 'arabic-lexicons',
                headword: 'كتب',
                matchedCandidate: 'كتب',
                definitionHtml: longArabic.split('\n').map(l => `<p>${l}</p>`).join(''),
                definitionText: longArabic,
              },
              {
                dictId: 'arlex-hanswehr',
                dictTitle: 'Hans Wehr',
                dictFormat: 'arabic-lexicons',
                headword: 'كتاب',
                matchedCandidate: 'كتاب',
                definitionHtml: `<p>${shortEnglish}</p>`,
                definitionText: shortEnglish,
              },
            ],
            wikipedia: null,
            durationMs: 12,
          }),
          dictionaryFeatures: {
            history: async () => ({ ok: true, data: [] }),
            addHistory: async () => ({ ok: true, data: [] }),
          },
          knowledgeCards: { deckTree: async () => [{ id: 'd1', fullName: 'Vocab', kind: 'normal', children: [] }] },
          lexiconDecks: {
            lastDeck: async () => ({ ok: true, data: 'd1' }),
            quickAdd: async (req: { meaning: string }) => {
              quickAddedMeaning = req.meaning;
              return { ok: true, data: { deckId: 'd1', deckName: 'Vocab', duplicate: false } };
            },
          },
        },
      });

      let ws!: ReturnType<typeof useWorkspace>;
      function Harness() {
        ws = useWorkspace();
        return createElement(DictionaryLookupModal, { isOpen: true, onClose: () => {}, word: 'كتاب', t: ws.t });
      }

      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
        if (lang === 'en') await act(async () => ws.toggleLanguage());
        await act(async () => new Promise(r => setTimeout(r, 40)));

        const entries = [...window.document.querySelectorAll<HTMLElement>('[data-dictionary-entry]')];
        assert.deepEqual(
          entries.map(el => el.getAttribute('data-dictionary-entry')),
          lang === 'en' ? ['arlex-hanswehr', 'arlex-maqayis'] : ['arlex-maqayis', 'arlex-hanswehr']
        );

        const maqayisEl = window.document.querySelector<HTMLElement>('[data-dictionary-entry="arlex-maqayis"]')!;
        const hansEl = window.document.querySelector<HTMLElement>('[data-dictionary-entry="arlex-hanswehr"]')!;
        assert.equal(maqayisEl.getAttribute('data-dictionary-folded'), 'true');
        assert.equal(hansEl.getAttribute('data-dictionary-folded'), 'false');
        assert.equal(window.document.querySelector('[data-dictionary-fold-toggle="arlex-hanswehr"]'), null);

        // Full text is untouched while folded: Copy and Add to revision receive the full article
        const copyBtn = maqayisEl.querySelector<HTMLButtonElement>(`button[aria-label="${translations[lang].dictionaryCopyDefinition}"]`)!;
        await act(async () => copyBtn.click());
        assert.equal(copiedText, longArabic);

        const quickAddBtn = maqayisEl.querySelector<HTMLButtonElement>('[data-dictionary-quick-add]')!;
        await act(async () => quickAddBtn.click());
        await act(async () => new Promise(r => setTimeout(r, 20)));
        assert.ok(quickAddedMeaning.includes('السطر 9'), 'Add to revision must use the full unfolded text');

        // Read on -> Fold toggle
        const toggleBtn = window.document.querySelector<HTMLButtonElement>('[data-dictionary-fold-toggle="arlex-maqayis"]')!;
        assert.equal(toggleBtn.textContent, translations[lang].dictionaryReadOn);
        await act(async () => toggleBtn.click());
        assert.equal(maqayisEl.getAttribute('data-dictionary-folded'), 'false');
        assert.equal(toggleBtn.textContent, translations[lang].dictionaryFold);
        await act(async () => toggleBtn.click());
        assert.equal(maqayisEl.getAttribute('data-dictionary-folded'), 'true');

        // Single-dictionary filter unfolds its article
        const maqayisChip = window.document.querySelector<HTMLButtonElement>('[data-dictionary-chip="arlex-maqayis"]')!;
        await act(async () => maqayisChip.click());
        const filteredMaqayis = window.document.querySelector<HTMLElement>('[data-dictionary-entry="arlex-maqayis"]')!;
        assert.equal(filteredMaqayis.getAttribute('data-dictionary-folded'), 'false');
        assert.equal(window.document.querySelector('[data-dictionary-fold-toggle="arlex-maqayis"]'), null);
      } finally {
        await act(async () => root.unmount());
        restore();
      }
    });
  }

  it('SET-09: settings sections reuse launcher names, group About and crash reports together, and keep old names searchable', () => {
    const byId = new Map(SETTINGS_SECTIONS.map(s => [s.id, s]));
    assert.equal(byId.get('today')?.label, NAV_ITEMS.dashboard.labelKey);
    assert.equal(byId.get('planner')?.label, NAV_ITEMS.planner.labelKey);
    assert.equal(byId.get('courses')?.label, NAV_ITEMS.pathways.labelKey);
    assert.equal(byId.get('feed')?.label, NAV_ITEMS.feed.labelKey);
    assert.equal(byId.get('cards')?.label, NAV_ITEMS['notes-cards'].labelKey);

    assert.equal(translations.en[byId.get('today')!.label], 'Home');
    assert.equal(translations.en[byId.get('planner')!.label], 'Tasks');
    assert.equal(translations.en[byId.get('courses')!.label], 'Pathways');
    assert.equal(translations.en[byId.get('feed')!.label], 'Feed');
    assert.equal(translations.ar[byId.get('feed')!.label], 'الرافد');

    // About and crash reports stand together in General
    const generalIds = SETTINGS_DIRECTORY.filter(e => e.section === 'general').map(e => e.id);
    const aboutIdx = generalIds.indexOf('about');
    const crashIdx = generalIds.indexOf('crashLogs');
    assert.ok(aboutIdx >= 0 && crashIdx >= 0);
    assert.equal(Math.abs(aboutIdx - crashIdx), 1);

    // Search finds settings under both new and old names in EN & AR
    for (const [query, expectedId] of [
      ['Home', 'dashboard'],
      ['Today', 'dashboard'],
      ['اليوم', 'dashboard'],
      ['الرئيسية', 'dashboard'],
      ['Tasks', 'plannerAddNewOnTop'],
      ['Planner', 'plannerAddNewOnTop'],
      ['المهام', 'plannerAddNewOnTop'],
      ['المخطط', 'plannerAddNewOnTop'],
      ['Pathways', 'courses'],
      ['Courses', 'courses'],
      ['المسارات', 'courses'],
      ['الدورات', 'courses'],
      ['Feed', 'feedCleanup'],
      ['الرافد', 'feedCleanup'],
      ['الخلاصات', 'feedCleanup'],
      ['Review', 'srsRollover'],
      ['Cards', 'srsRollover'],
      ['المراجعة', 'srsRollover'],
      ['البطاقات', 'srsRollover'],
      ['Advanced', 'crashLogs'],
      ['متقدم', 'crashLogs'],
    ] as const) {
      assert.ok(
        searchSettings(query).some(e => e.id === expectedId),
        `searchSettings("${query}") should still find "${expectedId}"`
      );
    }
  });
});
