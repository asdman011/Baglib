import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import { extractSunnahExcerpt, pickSunnahHitSnippet } from '../../src/renderer/components/sunnah/sunnah-search-excerpt';
import { SunnahChapterView, type SunnahTranslate } from '../../src/renderer/components/sunnah/SunnahChapterView';
import { SunnahSearch } from '../../src/renderer/components/sunnah/SunnahSearch';
import { formatSunnahSourcesDetails, SunnahGradingList, SunnahSourcesList } from '../../src/renderer/components/sunnah/SunnahGradingPanel';
import { displaySavedPoetryItem, displayStudyPoetryNote, stripStudyLinkMarkup, verseRangeNumbers } from '../../src/renderer/components/poetry/poetry-notes-display';
import { PoetryReader } from '../../src/renderer/components/poetry/PoetryReader';
import { PoetryNarrations } from '../../src/renderer/components/poetry/PoetryNarrations';
import { PoetBrowser } from '../../src/renderer/components/poetry/PoetBrowser';
import { BayanView } from '../../src/renderer/components/poetry/BayanView';
import type { SunnahChapter, SunnahGradingJudgment, SunnahMergedResearch, SunnahSearchHit } from '../../src/shared/types/sunnah';
import type { PoetryDetail, PoetrySavedItem } from '../../src/shared/types/poetry';
import type { StudyNote } from '../../src/shared/study-notes';

const translator = (language: 'ar' | 'en'): SunnahTranslate => (key: TranslationKey, params) =>
  Object.entries(params ?? {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), translations[language][key]);

function withDom(electronAPI: Record<string, unknown>, run: (ctx: { window: Window & typeof globalThis; document: Document; mount: (el: React.ReactElement) => Promise<void> }) => Promise<void>) {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const win = window as unknown as Window & typeof globalThis & { electronAPI: unknown };
  win.electronAPI = electronAPI;
  const globals: Record<string, unknown> = {
    window: win,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    Node: window.Node,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  };
  const previous = new Map(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const root = createRoot(window.document.getElementById('root')!);
  return (async () => {
    try {
      await run({
        window: win,
        document: window.document,
        mount: async (el: React.ReactElement) => {
          await act(async () => {
            root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, el)));
          });
        },
      });
    } finally {
      await act(async () => { root.unmount(); });
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete (globalThis as Record<string, unknown>)[name];
      }
    }
  })();
}

function renderWithProvider(element: React.ReactElement): string {
  return renderToStaticMarkup(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, element)));
}

describe('KEY-954: Sunnah and Poetry design suggestions', () => {
  it('SUN-04: centers excerpts around matches in Arabic (with diacritics) and English and marks them', () => {
    const longEn = `${'word '.repeat(55)}The reward of deeds depends upon the intentions and every person gets what he intended.${' tail'.repeat(30)}`;
    const enExcerpt = extractSunnahExcerpt(longEn, 'intentions', 140);
    assert.equal(enExcerpt.matched, true);
    assert.ok(enExcerpt.parts.some(p => p.matched && p.text.toLowerCase() === 'intentions'));
    assert.ok(enExcerpt.parts[0].text.startsWith('… '));
    assert.ok(enExcerpt.parts.at(-1)!.text.endsWith(' …'));

    const arHadith = 'سَمِعْتُ رَسُولَ اللَّهِ صلى الله عليه وسلم يَقُولُ إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى';
    const arExcerpt = extractSunnahExcerpt(arHadith, 'الأعمال بالنيات', 120);
    assert.equal(arExcerpt.matched, true);
    assert.ok(arExcerpt.parts.some(p => p.matched && p.text.includes('الأَعْمَالُ')));

    const hit: SunnahSearchHit = {
      chapter: { collection: 'Bukhari', number: 1, title: { ar: 'بدء الوحي', en: 'Revelation' }, hadithCount: 7 },
      hadith: {
        id: 'Bukhari:1:1',
        number: '1',
        section: { number: '1', title: { ar: '', en: '' } },
        text: {
          ar: { full: arHadith, isnad: '', matn: arHadith },
          en: { full: longEn, isnad: '', matn: longEn },
        },
        comment: '',
        grade: { ar: '', en: '' },
      },
    };
    const pickedEn = pickSunnahHitSnippet(hit, 'intentions', 'en');
    assert.equal(pickedEn.lang, 'en');
    assert.equal(pickedEn.dir, 'ltr');
    assert.ok(pickedEn.parts.some(p => p.matched && p.text === 'intentions'));

    const pickedAr = pickSunnahHitSnippet(hit, 'بالنيات', 'ar');
    assert.equal(pickedAr.lang, 'ar');
    assert.equal(pickedAr.dir, 'rtl');
    assert.ok(pickedAr.parts.some(p => p.matched && p.text.includes('بِالنِّيَّاتِ')));
  });

  it('SUN-05: when search finds 0 in current book, reports matches in the collection and lets user switch scope', async () => {
    const sampleHit: SunnahSearchHit = {
      chapter: { collection: 'Bukhari', number: 1, title: { ar: 'بدء الوحي', en: 'Revelation' }, hadithCount: 7 },
      hadith: {
        id: 'Bukhari:1:1', number: '1', section: { number: '1', title: { ar: '', en: '' } },
        text: { ar: { full: 'الأعمال بالنيات', isnad: '', matn: 'الأعمال بالنيات' }, en: { full: 'Actions are by intentions', isnad: '', matn: 'Actions are by intentions' } },
        comment: '', grade: { ar: '', en: '' },
      },
    };
    let expandedScope: string | null = null;
    await withDom({
      sunnah: {
        catalog: async () => ({ ok: true, data: { version: 1, sha256: 'a'.repeat(64), importedAt: '', hadithCount: 10, research: true, collections: [] } }),
        search: async (q: { chapter?: number; collection?: string }) => ({
          ok: true,
          data: q.chapter !== undefined ? [] : [sampleHit, { ...sampleHit, hadith: { ...sampleHit.hadith, id: 'Bukhari:1:2', number: '2' } }],
        }),
      },
    }, async ({ document, mount }) => {
      await mount(createElement(SunnahSearch, {
        query: 'intentions',
        scope: 'chapter',
        collection: 'Bukhari',
        chapter: 2,
        chapterTitle: 'Belief',
        lang: 'en',
        t: translator('en'),
        onOpen: () => {},
        onScopeChange: next => { expandedScope = next; },
      }));
      await act(async () => { await new Promise(r => setTimeout(r, 360)); });
      const empty = document.querySelector('[data-sunnah-search-empty]');
      assert.ok(empty, 'shows empty state with collection count');
      assert.ok(empty.textContent?.includes('Belief'));
      const expandBtn = document.querySelector<HTMLButtonElement>('[data-sunnah-search-expand="collection"]');
      assert.ok(expandBtn, 'offers button to show matches in collection');
      assert.ok(expandBtn.textContent?.includes('2'));
      await act(async () => { expandBtn.click(); });
      assert.equal(expandedScope, 'collection');
    });
  });

  it('SUN-13: Arabic-only collection uses full width, never uses missing-English notice as book title, and shows one quiet notice', () => {
    const ahmadChapter: SunnahChapter = {
      collection: 'MusnadAhmad',
      number: 14,
      title: { ar: 'حَدِيثُ الْحَسَنِ بْنِ عَلِيٍّ', en: '' },
      hadithCount: 1,
      hadiths: [{
        id: 'MusnadAhmad:14:1718',
        number: '1718',
        section: { number: '', title: { ar: '', en: '' } },
        text: {
          ar: { full: 'حَدَّثَنَا وَكِيعٌ قَالَ عَلَّمَنِي رَسُولُ اللَّهِ', isnad: 'حَدَّثَنَا وَكِيعٌ', matn: 'قَالَ عَلَّمَنِي رَسُولُ اللَّهِ' },
          en: { full: '', isnad: '', matn: '' },
        },
        comment: '',
        grade: { ar: 'صحيح', en: '' },
      }],
    };
    const html = renderToStaticMarkup(createElement(SunnahChapterView, {
      chapter: ahmadChapter,
      hadiths: ahmadChapter.hadiths,
      showEnglish: true,
      single: true,
      t: translator('en'),
      onFocus: () => {},
    }));
    const { document } = parseHTML(html);
    assert.equal(document.querySelectorAll('.sunnah-bilingual').length, 0);
    assert.equal(document.querySelectorAll('.sunnah-english').length, 0);
    assert.ok(!html.includes(translations.en.sunnahMissingEnglish));
    const notice = document.querySelector('[data-sunnah-no-english-notice]');
    assert.ok(notice);
    assert.ok(notice.textContent?.includes('Musnad Ahmad'));
  });

  it('SUN-09 & SUN-19: shows compact one-line scholar rulings with one origin disclosure, and plain readable sources with copyable details', () => {
    const j1: SunnahGradingJudgment = {
      id: '1', origin: 'quranlab', graderRaw: 'Al-Albani', graderAr: 'الألباني', graderRole: 'scholar', graderStatus: 'verified',
      gradeRaw: 'Hasan Sahih', gradeAlt: '', gradeAr: 'حسن صحيح', gradeArStatus: 'glossary',
      scope: 'hadith', reviewStatus: 'glossary_reviewed', assessedPart: 'whole_record', note: '',
      dataset: 'quranlab/hadith', config: 'tirmidhi-ar', fieldPath: 'grades[0]', lineage: ['fawazahmed0/hadith-api'],
      sameLabelAs: [], wordingSimilarity: 1,
    };
    const data: SunnahMergedResearch = {
      judgments: [j1],
      opposed: false,
      wordingDiffers: false,
      variants: [],
      explanations: [],
      fieldSources: [{ source: 'tools/hadith-alignment/src/master_registry.py', dataset: 'tools/hadith-alignment/src/master_registry.py', revision: '1', record: 'row:3', transformation: 'verbatim', fields: ['Arabic_Comment', 'Arabic_Grade'], unresolved: false }],
      missingFields: [],
      datasets: ['quranlab/hadith'],
    };

    const gradingDoc = parseHTML(renderToStaticMarkup(createElement(SunnahGradingList, { data, t: translator('en') }))).document;
    assert.equal(gradingDoc.querySelectorAll('.sunnah-judgment').length, 1);
    assert.equal(gradingDoc.querySelectorAll('.sunnah-judgment details').length, 0, 'no per-row details');
    assert.equal(gradingDoc.querySelectorAll('.sunnah-rulings-origin').length, 1, 'one shared origin disclosure at the end');
    const rowText = gradingDoc.querySelector('.sunnah-judgment')!.textContent!;
    assert.ok(!rowText.includes(translations.en.sunnahScopeHadith));
    assert.ok(!rowText.includes(translations.en.sunnahGradeGlossary));

    const sourcesHtml = renderToStaticMarkup(createElement(SunnahSourcesList, { data, hasCommentary: false, t: translator('en') }));
    assert.ok(!sourcesHtml.includes('master_registry.py'));
    assert.ok(!sourcesHtml.includes('Arabic_Comment'));
    assert.ok(sourcesHtml.includes(translations.en.sunnahSourceTextHeading));
    assert.ok(sourcesHtml.includes(translations.en.sunnahCopyAllDetails));
    const copied = formatSunnahSourcesDetails(data, translator('en'));
    assert.ok(copied.includes('master_registry.py'));
    assert.ok(copied.includes('Arabic_Comment'));
  });

  it('BYN-07: strips internal [[poetry:...]] link syntax and separates verse lines from user words', () => {
    const savedItem: PoetrySavedItem = {
      id: 'k1',
      type: 'note',
      reference: 'poetry:ashaar:12271:10:11',
      label: 'قفا نبك',
      text: null,
      note: '[[poetry:ashaar:12271:10:11|قفا نبك]]\nكَأَنِّي غَداةَ البَينِ يَومَ تَحَمَّلوا *** لَدى سَمُراتِ الحَيِّ ناقِفُ حَنظَلِ\nامرؤ القيس — قفا نبك — بحر الطويل\n\nالوقوف على الأطلال',
      createdAt: '2026-12-29T00:00:00Z',
    };
    const displayed = displaySavedPoetryItem(savedItem);
    assert.equal(displayed.poemId, 12271);
    assert.deepEqual(displayed.verseLines, ['كَأَنِّي غَداةَ البَينِ يَومَ تَحَمَّلوا', 'لَدى سَمُراتِ الحَيِّ ناقِفُ حَنظَلِ']);
    assert.equal(displayed.userWords, 'الوقوف على الأطلال');
    assert.ok(!displayed.verseLines.join(' ').includes('[[poetry:'));
    assert.ok(!displayed.userWords.includes('[[poetry:'));
    assert.equal(stripStudyLinkMarkup('[[poetry:ashaar:1:0:1|عنوان]] نص'), 'عنوان نص');
    assert.deepEqual(verseRangeNumbers(10, 11, true), { start: 6, end: 6 });

    const studyNote: StudyNote = {
      id: 'n1',
      title: 'ملاحظة',
      content: '[[poetry:ashaar:12271:6:7|قفا نبك]]\n> وَإِنَّ شِفائي عَبرَةٌ مُهراقَةٌ\nتعليق جميل',
      createdAt: '2026-12-29T00:00:00Z',
      updatedAt: '2026-12-29T00:00:00Z',
    } as StudyNote;
    const displayedStudy = displayStudyPoetryNote(studyNote, 12271);
    assert.ok(displayedStudy);
    assert.equal(displayedStudy.poemId, 12271);
    assert.deepEqual(displayedStudy.verseLines, ['وَإِنَّ شِفائي عَبرَةٌ مُهراقَةٌ']);
    assert.equal(displayedStudy.userWords, 'تعليق جميل');
  });

  it('BYN-03, BYN-09, BYN-10, BYN-15: PoetryReader shows title in bar, quiet metadata with bayt count, 3 margin actions, clean typography popover and overflow menu', () => {
    const poem: PoetryDetail = {
      id: 1,
      title: 'قفا نبك من ذكرى حبيب ومنزل',
      language: 'ar',
      layout_type: 'bayt',
      meter: 'بحر الطويل',
      verses_json: JSON.stringify(['قِفا نَبكِ مِن ذِكرى حَبيبٍ وَمَنزِلِ', 'بِسِقطِ اللِوى بَينَ الدَخولِ فَحَومَلِ', 'فَتوضِحَ فَالمِقراةِ لَم يَعفُ رَسمُها', 'لِما نَسَجَتها مِن جَنوبٍ وَشَمأَلِ']),
      poet_name: 'امرؤ القيس',
      poet_bio: null,
      poet_id: 10,
      poet_era: 'العصر الجاهلي',
      poet_location: null,
      theme: 'المعلقات',
      language_variant: 'فصيح',
      source_url: 'https://example.org/poem/1',
      poet_url: 'https://example.org/poet/10',
      description_json: null,
      verse_count: 4,
    };
    const html = renderWithProvider(createElement(PoetryReader, { poem, onBack: () => {} }));
    const { document } = parseHTML(html);

    assert.ok(document.querySelector('[data-poetry-bar-title]')?.textContent?.includes(poem.title));
    const metaLine = document.querySelector('[data-poetry-meta-line]')?.textContent ?? '';
    assert.ok(metaLine.includes('2 verses') || metaLine.includes('بيتان'));
    assert.ok(!html.includes('https://example.org/poem/1'), 'raw URL stays behind info button');
    assert.ok(document.querySelector('[data-poetry-info-button]'));

    const actionGroups = document.querySelectorAll('[data-poetry-line-actions]');
    assert.equal(actionGroups.length, 2);
    assert.equal(actionGroups[0].querySelectorAll('button').length, 3);

    assert.equal(document.querySelector('[data-poetry-verses-pager]'), null);

    const options = document.querySelector('[data-poetry-reading-options]')!;
    assert.ok(options);
    assert.ok(!options.textContent?.includes(translations.en.bayanCopyPoem));
    assert.ok(!options.textContent?.includes(translations.en.bayanShare));
    assert.ok(document.querySelector('[data-poetry-more-menu]'));
  });

  it('BYN-11: PoetBrowser shows empty state with Look in the poems and Clear the search actions', async () => {
    let lookedInPoems = false;
    let cleared = false;
    await withDom({
      poetry: {
        poets: async () => ({ ok: true, data: { items: [], total: 0, offset: 0 } }),
      },
    }, async ({ document, mount }) => {
      await mount(createElement(PoetBrowser, {
        language: 'ar',
        era: '',
        location: '',
        query: 'ققققق',
        onPoet: () => {},
        onLookInPoems: () => { lookedInPoems = true; },
        onClearSearch: () => { cleared = true; },
      }));
      await act(async () => { await new Promise(r => setTimeout(r, 150)); });
      assert.ok(document.querySelector('[data-bayan-poets-empty]'));
      const lookBtn = document.querySelector<HTMLButtonElement>('[data-bayan-poets-look-in-poems]')!;
      const clearBtn = document.querySelector<HTMLButtonElement>('[data-bayan-poets-clear]')!;
      assert.ok(lookBtn);
      assert.ok(clearBtn);
      await act(async () => { lookBtn.click(); clearBtn.click(); });
      assert.equal(lookedInPoems, true);
      assert.equal(cleared, true);
    });
  });

  it('BYN-13: PoetryNarrations renders 3 clear action buttons and asks for name after', () => {
    const poem: PoetryDetail = {
      id: 1, title: 'قفا نبك', language: 'ar', layout_type: 'bayt', meter: null,
      verses_json: '[]', poet_name: 'امرؤ القيس', poet_bio: null, poet_id: 1,
      poet_era: null, poet_location: null, theme: null, language_variant: null,
      source_url: null, poet_url: null, description_json: null, verse_count: 0,
    };
    const html = renderWithProvider(createElement(PoetryNarrations, { poem, hidden: false }));
    const { document } = parseHTML(html);
    assert.ok(document.querySelector('[data-narration-record]'));
    assert.ok(document.querySelector('[data-narration-upload]'));
    assert.ok(document.querySelector('[data-narration-link-toggle]'));
    assert.equal(document.querySelector('[data-narration-link-form]'), null, 'link form stays closed until chosen');
  });

  it('BYN-17: BayanView omits the misleading Settings-for-this-screen menu item pointing to Storage', () => {
    const html = renderWithProvider(createElement(BayanView));
    const { document } = parseHTML(html);
    assert.equal(document.querySelector('[data-screen-settings-entry="bayan"]'), null);
    assert.equal(document.querySelector('[data-screen-more-menu="bayan"]'), null);
  });

  it('all Sunnah and Poetry locale keys exist in both en and ar with matching placeholders', () => {
    const prefixes = ['sunnah', 'bayan'];
    for (const key of Object.keys(translations.en) as TranslationKey[]) {
      if (!prefixes.some(p => key.startsWith(p))) continue;
      assert.ok(translations.ar[key], `Missing ar translation for ${key}`);
      const enVars = [...(translations.en[key].match(/\{\w+\}/g) ?? [])].sort();
      const arVars = [...(translations.ar[key].match(/\{\w+\}/g) ?? [])].sort();
      assert.deepEqual(arVars, enVars, `Placeholder mismatch for ${key}`);
    }
  });
});
