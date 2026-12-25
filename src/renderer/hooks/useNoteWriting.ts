'use client';

import { useCallback, useEffect, useState } from 'react';
import { useThemeLanguage, useWorkspaceLibrary } from '../components/context/WorkspaceContext';
import { useToastOptional } from '../components/ui/Toast';
import { useStudyNotes } from './useStudyNotes';
import { relationLabels } from '../utils/relation-labels';
import { searchCorpus } from '../utils/corpus-lookup';
import { collectionKeys } from '../utils/sunnah-collections';
import { cardsFromLine, type NoteCard } from '../../shared/note-cards';
import { calculateHijriDate } from '../../shared/athan-calculator';
import { HONORIFICS_SETTING } from '../../shared/honorifics';
import type { CardSourceKind } from '../../shared/types/knowledge-cards';

/** Everything the light editor (`StudyNoteEditor`) is told besides its text: names, notes, books, and what "/" searches. */
export function useNoteWriting() {
  const { t, lang } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  const { notes, loading } = useStudyNotes();
  const [expandHonorifics, setExpandHonorifics] = useState(true);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get(HONORIFICS_SETTING).then(value => { if (alive && value === false) setExpandHonorifics(false); }, () => {});
    return () => { alive = false; };
  }, []);
  return {
    notes, books, loading,
    editor: {
      notes, books, expandHonorifics,
      kindLabels: { note: t('studyLinkKindNote'), book: t('studyLinkKindBook'), quran: t('studyLinkKindAyah'), hadith: t('studyLinkKindHadith'), poem: t('studyLinkKindPoem'), paragraph: t('studyLinkKindParagraph') },
      relationLabels: relationLabels(t),
      missingPicture: t('notePictureMissing'),
      formatLabels: { bold: t('studyBold'), italic: t('studyItalic'), underline: t('noteUnderline'), strike: t('noteStrike'), link: t('noteWebLink') },
      searchCorpus: (kinds: Parameters<typeof searchCorpus>[0], query: string, options?: Parameters<typeof searchCorpus>[5]) => searchCorpus(kinds, query, id => t(collectionKeys[id]), options?.limit, 'hafs', { ...options, unsplitNotice: t('sunnahUnsplitNotice') }),
      slashLabels: { link: t('slashLink'), card: t('slashCard'), quran: t('slashQuran'), hadith: t('slashHadith'), poem: t('slashPoem'), heading: t('studyHeading'), quote: t('studyQuote'), list: t('studyList'), table: t('slashTable'), calloutNote: t('slashCalloutNote'), calloutTip: t('slashCalloutTip'), calloutWarning: t('slashCalloutWarning'), date: t('slashDate'), salla: t('slashSalla'), azza: t('slashAzza'), subhanahu: t('slashSubhanahu'), radiyaHu: t('slashRadiyaHu'), radiyaHa: t('slashRadiyaHa'), rahimahu: t('slashRahimahu') },
      calloutLabels: { note: t('calloutNote'), tip: t('calloutTip'), warning: t('calloutWarning'), ayah: t('calloutAyah'), hadith: t('calloutHadith'), poem: t('calloutPoem'), question: t('calloutQuestion'), summary: t('calloutSummary') },
      slashSearchLabels: {
        scopes: { quran: t('navQuran'), sunnah: t('navSunnah'), albayan: t('navBayan'), notes: t('notesTabNotes'), books: t('pdfTypeBook'), lectures: t('notesFolderLectures'), dictionary: t('slashScopeDictionary'), people: t('slashScopePeople'), wikipedia: t('slashScopeWikipedia') },
        loading: t('quranLoading'), empty: t('studyNoResults'), noDictionaries: t('dictionaryNoneInstalled'), label: t('studyLinkSearch'), more: t('slashShowMore'), insertLink: t('slashInsertLink'), searchInside: t('slashSearchInside'), noText: t('slashNoText'), typeQuery: t('slashTypeQuery'),
        runOcr: t('slashRunOcr'), ocrProgress: t('slashOcrProgress'), ocrCancel: t('slashOcrCancel'), ocrCancelled: t('slashOcrCancelled'), ocrSuccess: t('slashOcrSuccess'), ocrFailed: t('slashOcrFailed'),
        autoTranscribe: t('slashAutoTranscribe'), autoTranscribeSoon: t('slashAutoTranscribeSoon'), autoTranscribeTitle: t('slashAutoTranscribeTitle'), close: t('slashModalClose'),
        sunnahScopeMatnOnly: t('sunnahScopeMatnOnly'), sunnahScopeIsnadAndMatn: t('sunnahScopeIsnadAndMatn'), sunnahScopeToggleLabel: t('sunnahScopeToggleLabel'), sunnahUnsplitNotice: t('sunnahUnsplitNotice'),
        personScholar: t('slashPersonScholar'), personNarrator: t('slashPersonNarrator'), wikiLangAr: t('slashWikiLangAr'), wikiLangEn: t('slashWikiLangEn'), wikiLangToggle: t('slashWikiLangToggle'), wikiOffline: t('slashWikiOffline'),
      },
      dateText: () => { const today = new Date(), hijri = calculateHijriDate(today); return `${today.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'long' })} — ${lang === 'ar' ? hijri.formattedAr : hijri.formattedEn}`; },
    },
  };
}

export interface CardSource { kind: CardSourceKind; ref?: string; label?: string; workId?: string }

/** Review cards from what is written, each saved and scheduled, with a word to the writer about how many. */
export function useNoteCards(source: () => CardSource) {
  const { t, lang } = useThemeLanguage();
  const toast = useToastOptional();
  const keep = useCallback(async (cards: NoteCard[]): Promise<boolean> => {
    if (!cards.length) { toast?.showToast({ message: t('cardNeedsFormat') }); return false; }
    const { kind, ref, label, workId } = source();
    try {
      for (const card of cards) {
        const saved = await window.electronAPI.knowledgeCards.save({ ...card, sourceKind: kind, sourceRef: ref, sourceLabel: label, workId });
        await window.electronAPI.knowledgeCards.setMemorizing(saved.id, true);
      }
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
      const form = new Intl.PluralRules(lang).select(cards.length);
      toast?.showToast({ message: t(form === 'one' ? 'cardsCreatedOne' : form === 'two' ? 'cardsCreatedTwo' : form === 'few' ? 'cardsCreatedFew' : 'cardsCreatedOther', { count: cards.length }) });
      return true;
    } catch { toast?.showToast({ message: t('studySaveFailed'), type: 'danger' }); return false; }
  }, [source, t, lang, toast]);
  const fromLine = useCallback((line: string, next: string | null) => keep(cardsFromLine(line, next)), [keep]);
  return { keep, fromLine };
}
