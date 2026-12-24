import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { quranCopyText, quranReferenceLabel } from '../../src/renderer/utils/quran-reference-label';
import { quranActions } from '../../src/renderer/components/actions/quran-actions';
import { QuranPassageView } from '../../src/renderer/components/quran/QuranPassageView';
import { QuranSimilarAyahsDrawer } from '../../src/renderer/components/quran/QuranSimilarAyahsDrawer';
import { placesOnPage } from '../../src/renderer/components/quran/useQuranPlaces';
import { quranNoteMarks } from '../../src/renderer/components/quran/useQuranNotes';
import { drawnText } from '../../src/renderer/utils/quran-reference-label';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import { studyLinkText } from '../../src/shared/study-notes';
import type { QuranPassage } from '../../src/shared/types/quran';

const canonical = 'بِسْمِ ٱللَّهِ';
const reference = { surah: 2, ayah: 255 };
const note = (id: string, target: string, tags = ['bookmark']) => ({ id, content: studyLinkText(target, canonical), tags });
const notes = [note('h', 'quran:hafs:2:255'), note('w', 'quran:warsh:2:255'), note('d', 'quran:hafs:2:255'), note('r', 'quran:hafs:1:2-3'), note('ordinary', 'quran:hafs:2:10', []), note('other', 'sunnah:Bukhari:1:row-1')];

test('KEY-817: notes and comments stand on their ayahs, and an old saved ayah is not taken for a note', () => {
  const marks = quranNoteMarks([...notes, { ...note('mine', 'quran:hafs:2:255'), content: '[[quran:hafs:2:255|x]]\n\nmy words' }, { ...note('word', 'quran:hafs:3:52#w4', []), content: '[[quran:hafs:3:52#w4|x]]\n\nhelpers' }, { id: 'c', content: 'a comment', tags: [], sourceRef: 'commentary:quran:2:10:reflection' }].map(item => ({ title: '', updatedAt: '2026-12-24', ...item })));
  assert.deepEqual(marks.map(item => [item.kind, item.surah, item.from, item.word, item.start]), [['note', 2, 10, undefined, marks[0].start], ['comment', 2, 10, undefined, 'a comment'], ['note', 2, 255, undefined, 'my words'], ['note', 3, 52, 4, 'helpers']]);
});

test('KEY-817: a bookmark hangs on the page where its ayah begins, and a khatmah on its own page', () => {
  const page = { pageNumber: 4, words: [{ surah: 2, ayah: 16, wordIndex: 9 }, { surah: 2, ayah: 17, wordIndex: 1 }, { surah: 2, ayah: 17, wordIndex: 2 }] };
  const place = (id: string, more: object) => ({ id, kind: 'own' as const, name: id, color: 'red' as const, surah: 2, ayah: 17, ...more });
  assert.deepEqual(placesOnPage([place('here', {}), place('before', { ayah: 16 }), place('khatmah', { layout: 'a', page: 4, ayah: 99 }), place('other page', { layout: 'a', page: 5 }), place('other layout', { layout: 'b', page: 9 })], page, 'a').map(item => item.id), ['here', 'khatmah', 'other layout']);
});

test('KEY-817: words the drawing parts are written together again when an ayah is copied', () => {
  const words = [['وَ', 1], ['يُكَلِّمُ', 1], ['ٱلنَّاسَ', 2], ['ۖ', 2], ['وَ', 3], ['مِنَ', 3]].map(([text, position], index) => ({ id: String(index), surah: 3, ayah: 46, wordIndex: index + 1, position: Number(position), textHafs: String(text) }));
  assert.equal(drawnText([...words, { id: 'm', surah: 3, ayah: 46, wordIndex: 0, type: 'aya-mark' as const }]), 'وَيُكَلِّمُ ٱلنَّاسَۖ وَمِنَ');
  assert.equal(drawnText(words.map(({ position: _, ...word }) => word)), 'وَ يُكَلِّمُ ٱلنَّاسَ ۖ وَ مِنَ');
});

for (const lang of ['ar', 'en'] as const) {
  const t = (key: TranslationKey) => translations[lang][key];
  test('shared copy formatter preserves canonical text and localizes same/cross-surah ranges / ' + lang, () => {
    const expected = quranReferenceLabel({ surah: 2, from: 255, to: 255 }, lang);
    assert.ok(expected.includes(lang === 'ar' ? 'البقرة' : 'Al-Baqarah'));
    assert.ok(expected.includes(new Intl.NumberFormat(lang).format(255)));
    // Clipboard citations carry no bidi isolate controls (they paste as stray characters elsewhere).
    const plain = (label: string) => label.replace(/[⁦-⁩]/gu, '');
    assert.equal(quranCopyText(canonical, reference, lang), canonical + '\n[' + plain(expected) + ']');
    assert.equal(quranCopyText(canonical, reference, lang, { surah: 2, ayah: 257 }), canonical + '\n[' + plain(quranReferenceLabel({ surah: 2, from: 255, to: 257 }, lang)) + ']');
    const cross = quranCopyText(canonical, reference, lang, { surah: 3, ayah: 2 });
    assert.equal(cross, canonical + '\n[' + plain(expected) + ' – ' + plain(quranReferenceLabel({ surah: 3, from: 2, to: 2 }, lang)) + ']');
    assert.ok(!/[⁦-⁩?]/u.test(cross.split('\n').pop()!));
  });

  test('all Quran copy/share paths execute localized handlers / ' + lang, async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    let copied = '', shared = '';
    const globals = { window, document: window.document, navigator: { clipboard: { writeText: async (text: string) => { copied = text; } } }, React, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, ResizeObserver: class { observe() {} disconnect() {} } };
    const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    Object.defineProperty(window, 'electronAPI', { configurable: true, value: { studyNotes: { list: async () => notes }, sunnah: { share: async (text: string) => { shared = text; return { ok: true }; } } } });
    const root = createRoot(window.document.getElementById('root')!);
    const clickLabel = async (label: string) => { const button = [...window.document.querySelectorAll<HTMLElement>('button')].find(b => b.getAttribute('aria-label') === label || b.textContent === label); assert.ok(button, label); await act(async () => button.click()); };
    const onCopy = (text: string) => { copied = text; };
    try {
      const actions = quranActions({ reference, script: 'script', profile: 'hafs', language: lang, text: canonical, t });
      for (const id of ['copy', 'copyReference', 'share', 'copyPlain']) {
        await actions.find(action => action.id === id)!.onClick!();
        const text = id === 'copyPlain' ? canonical.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '') : canonical;
        assert.equal(id === 'share' ? shared : copied, quranCopyText(text, reference, lang));
      }
      const passage: QuranPassage = { profile: 'hafs', surah: 2, surahs: [], next: null, ayahs: [{ number: 255, words: [{ position: 1, text: canonical, marker: false }] }] };
      await act(async () => root.render(createElement(QuranPassageView, { passage, t, lang, onCopy, commentary: null, selected: null, showWords: false })));
      await clickLabel(t('quranCopyAyah'));
      assert.equal(copied, quranCopyText(canonical, reference, lang));
      await act(async () => root.render(createElement(QuranSimilarAyahsDrawer, { surah: 1, ayah: 1, similarAyahs: [{ verseKey: '1:1', matchedAyahKey: '2:255', surah: 2, ayah: 255, matchedWordsCount: 1, coverage: 1, score: 1, matchWordsRange: [] }], t, lang, dir: lang === 'ar' ? 'rtl' : 'ltr', onClose() {}, onNavigateAyah() {}, onCopy, fetchAyahText: async () => canonical })));
      await clickLabel(t('quranCopyAyah')); assert.equal(copied, quranCopyText(canonical, reference, lang));
    } finally { await act(async () => root.unmount()); for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); } }
  });
}
