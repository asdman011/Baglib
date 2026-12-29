'use client';

import React, { memo, useEffect, useRef, useState } from 'react';
import { Focus, GripVertical, BookOpen, Copy, EyeOff, FileText, Layers, Link2, MessageSquare, MessageSquareQuote, NotebookPen, Share2, Sparkles } from 'lucide-react';
import { highlightItem, listsItem, oneMenu } from '../actions/one-menu';
import { citation } from '../../../shared/note-source';
import type { SunnahChapter, SunnahHadith, SunnahLanguage, SunnahPassage, SunnahText } from '../../../shared/types/sunnah';
import type { TranslationKey } from '../../translations';
import { hadithLines } from '../../libs/memorise-plans';
import { isnadTokens, splitSunnahPassage } from '../../libs/sunnah/text';
import { ContextMenu } from '../ui/ContextMenu';
import { contextActions } from '../actions/context-actions';
import { chosenHadithWords, pressedHadithWord, type HadithWords } from '../../utils/hadith-words';
import { addPassageToSrs, openPassageComment, passageNote, linkPassageToNote, sharePassage } from '../actions/passage-actions';
import type { ReaderTab } from '../islamic/reader-chrome';
import { MoreHorizontal } from 'lucide-react';
import { collectionKeys } from '../../utils/sunnah-collections';
import { HadithActions, formatHadith } from './HadithActions';
import { openExplainBack } from '../ai/ExplainBackModal';
import { openMemorise } from '../knowledge/MemoriseModal';
import { requestAssistant } from '../ai/AssistantContext';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { SunnahResearchPanel } from './SunnahResearchPanel';
import { NarratorHover } from './NarratorHover';
import { featureEnabled } from '../../../shared/feature-flags';
import { NoteMarker } from '../notes/NoteMarker';
import { usePassageHighlightActions, usePassageHighlights } from '../../hooks/usePassageHighlights';
import { PASSAGE_HIGHLIGHT_COLORS } from '../../../shared/passage-highlights';
import { findTextRange, paintTextHighlights } from '../../libs/reader/text-highlights';
import { colorKeys } from '../reader/ReaderMarkupBar';
import { createHadithPayload, requestSendToManuscript, writeSourceDrag } from '../../../shared/manuscript-transfer';
import { getSunnahIsnadScope } from '../../utils/corpus-lookup';
import { SunnahDeckDialog, type SunnahDeckSource } from '../knowledge/SunnahDeckDialog';
import { useListMembership, type PersonalList } from '../../libs/personal-lists';
import { ListItemControls, listMenuItems } from '../lists/PersonalListControls';

export type SunnahTranslate = (key: TranslationKey, params?: Record<string, string | number>) => string;

function ParallelRow({ showEnglish, arabic, english, className = '' }: {
  showEnglish: boolean; arabic: React.ReactNode; english: React.ReactNode; className?: string;
}) {
  return <div className={`sunnah-parallel ${showEnglish ? 'sunnah-bilingual' : ''} ${className}`} dir="ltr">
    <div className="sunnah-arabic" dir="rtl" lang="ar">{arabic}</div>
    {showEnglish && <div className="sunnah-english" dir="ltr" lang="en">{english}</div>}
  </div>;
}

const Passage = memo(function Passage({ passage, language, t, researchId }: { passage: SunnahPassage; language: SunnahLanguage; t: SunnahTranslate; researchId?: number }) {
  const { isnad, matn, segmented } = splitSunnahPassage(passage);
  if (!isnad && !matn) return <p className="text-muted text-sm italic leading-relaxed">{t(language === 'ar' ? 'sunnahMissingArabic' : 'sunnahMissingEnglish')}</p>;
  // A name in the Arabic isnad opens its narrator's card (NarratorHover), not the word's dictionary card.
  return <p className="sunnah-passage" data-hadith-words={language} data-hadith-research={researchId}>
    {isnad && <span className="text-muted" data-isnad="true">{language === 'ar'
      ? isnadTokens(isnad).map((token, index) => <span key={index} data-narrator-name={token.narrator || undefined} className={token.narrator ? 'sunnah-narrator' : undefined}>{token.text}</span>)
      : <span className="sunnah-narrator">{isnad}</span>}</span>}
    {!passage.full && isnad && matn && ' '}
    <span className="font-semibold text-main" data-matn="true">{matn}</span>
    {!segmented && passage.isnad && <span data-hadith-notice className="block mt-3 text-sm font-sans text-muted">{t('sunnahUnaligned')}</span>}
  </p>;
});

function NumberedTitle({ number, title, language, fallback }: { number: string; title: SunnahText; language: SunnahLanguage; fallback: string }) {
  return <><bdi className="sunnah-number" dir="ltr">{number}</bdi><span>{title[language] || fallback}</span></>;
}

export function SunnahChapterView({ lists = [], onListFilter, calm = false, onStudy, onShowGrading, noteCounts, chapter, hadiths, showEnglish, single, t, onFocus }: {
  calm?: boolean;
  /** KEY-386: every personal list, and the section's "in list" filter (a chip click sets it). */
  lists?: PersonalList[];
  onListFilter?: (listId: string) => void;
  /** KEY-337: notes per passage target; a hadith with notes shows a marker that opens them beside the text. */
  noteCounts?: Map<string, number>;
  onStudy?: (tab: ReaderTab) => void;
  /** Calm mode: show this hadith's individual judgments in the side panel (KEY-334). */
  onShowGrading?: (hadithId: string, researchId: number) => void;
  chapter: SunnahChapter;
  hadiths: SunnahHadith[];
  showEnglish: boolean;
  single: boolean;
  t: SunnahTranslate;
  onFocus: (id: string) => void;
}) {
  const [gradingRequest, setGradingRequest] = useState({ id: 0, count: 0 });
  // KEY-396: "Add as revision deck" for this kitab, its babs, its collection, or their narrators.
  const [deckSource, setDeckSource] = useState<SunnahDeckSource | null>(null);
  const [deckMode, setDeckMode] = useState<'hadith' | 'narrator'>('hadith');
  const collectionName = collectionKeys[chapter.collection] ? t(collectionKeys[chapter.collection]) : chapter.collection;
  const hasAnyEnglish = Boolean(
    chapter.title?.en?.trim() ||
    (chapter.hadiths ?? []).some(h => Boolean(h.text?.en?.full?.trim() || h.text?.en?.matn?.trim() || h.text?.en?.isnad?.trim())) ||
    hadiths.some(h => Boolean(h.text?.en?.full?.trim() || h.text?.en?.matn?.trim() || h.text?.en?.isnad?.trim())),
  );
  const effectiveEnglish = showEnglish && hasAnyEnglish;
  const listRefs = hadiths.map(hadith => `sunnah:${chapter.collection}:${chapter.number}:${hadith.id}`);
  const membership = useListMembership('hadith', listRefs);
  const bookSource = (): SunnahDeckSource => ({ kind: 'sunnah_book', ref: `${chapter.collection}:${chapter.number}`, label: `${collectionName} — ${chapter.title.ar || chapter.title.en}` });
  const openDeck = (source: SunnahDeckSource, mode: 'hadith' | 'narrator' = 'hadith') => {
    setDeckMode(mode);
    setDeckSource(source);
  };
  const deckItems = () => [
    { id: 'deck-book', label: t('sunnahAddBookDeck'), onClick: () => openDeck(bookSource()) },
    { id: 'deck-collection', label: t('sunnahAddCollectionDeck'), onClick: () => openDeck({ kind: 'hadith_collection', ref: chapter.collection, label: collectionName }) },
    ...(featureEnabled('narratorInfo') ? [{ id: 'deck-narrators', label: t('sunnahAddNarratorDeck'), onClick: () => openDeck(bookSource(), 'narrator') }] : []),
  ];
  // KEY-340: highlights on hadith text: the selected words (or the whole matn when nothing is selected).
  const highlights = usePassageHighlights('sunnah:');
  const highlightActions = usePassageHighlightActions();
  const chapterRoot = useRef<HTMLDivElement>(null);
  const pressedAt = useRef({ x: -1, y: -1 });
  useEffect(() => {
    const root = chapterRoot.current;
    if (!root) return;
    const ranges = highlights.flatMap(item => {
      const id = item.location.split(':').slice(3).join(':');
      const article = [...root.querySelectorAll<HTMLElement>('[data-hadith-id]')].find(element => element.dataset.hadithId === id)?.querySelector('article');
      const range = article ? findTextRange(article, item.quotedText) : null;
      return range ? [{ range, color: item.color }] : [];
    });
    paintTextHighlights('sunnah', ranges);
  }, [highlights, hadiths]);
  const selectionIn = (id: string) => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return '';
    const node = selection.getRangeAt(0).commonAncestorContainer;
    const hadith = (node.nodeType === Node.ELEMENT_NODE ? node as HTMLElement : node.parentElement)?.closest<HTMLElement>('[data-hadith-id]');
    return hadith?.dataset.hadithId === id ? selection.toString().trim() : '';
  };
  return <div ref={chapterRoot} className="sunnah-chapter select-text" data-testid="sunnah-chapter">
    <NarratorHover t={t} />
    <ContextMenu items={deckItems()} data-sunnah-chapter-heading>
    <ParallelRow showEnglish={effectiveEnglish} className="sunnah-chapter-heading"
      arabic={<h2><NumberedTitle number={String(chapter.number)} title={chapter.title} language="ar" fallback={t('sunnahUntitledChapter')} /></h2>}
      english={<h2><NumberedTitle number={String(chapter.number)} title={chapter.title} language="en" fallback={chapter.title.ar || t('sunnahUntitledChapter')} /></h2>} />
    </ContextMenu>
    {deckSource && <SunnahDeckDialog open source={deckSource} initialMode={deckMode} onClose={() => setDeckSource(null)} />}
    {hadiths.map((hadith, index) => {
      const previous = hadiths[index - 1]?.section;
      const section = hadith.section;
      const showSection = index === 0 || previous.number !== section.number || previous.title.ar !== section.title.ar || previous.title.en !== section.title.en;
      const hasSection = Boolean(section.title.ar.trim() || section.title.en.trim());
      const target = 'sunnah:' + chapter.collection + ':' + chapter.number + ':' + hadith.id;
      const label = chapter.title.ar + ' · ' + hadith.number;
      const cited = citation(target, label, showEnglish ? 'en' : 'ar', { collection: collectionName, number: String(hadith.number ?? '') });
      const reference = formatHadith(chapter, hadith, showEnglish, false, true);
      const hadithPayload = () => createHadithPayload({ collection: chapter.collection, collectionLabel: collectionKeys[chapter.collection] ? t(collectionKeys[chapter.collection]) : chapter.collection, chapterNumber: chapter.number, hadithId: hadith.id, hadithNumber: hadith.number || '', text: formatHadith(chapter, hadith, false, getSunnahIsnadScope() !== 'matn_only', false) });
      const hadithCtx = { target, hadithId: hadith.id, hadithResearchId: hadith.researchId };
      const hadithLang = showEnglish ? 'en' : 'ar';
      const listItem = { kind: 'hadith' as const, itemRef: target, label: `${collectionName} ${hadith.number || ''} — ${(hadith.text.ar.matn || hadith.text.ar.full || hadith.text.en.matn || '').slice(0, 160)}` };
      const mine = highlights.filter(item => item.location === target);
      const words = () => selectionIn(hadith.id) || hadith.text.ar.matn || hadith.text.ar.full;
      const written = (text: string) => formatPassageWithAnnotations(text, hadithCtx, hadithLang, t);
      const babSource: SunnahDeckSource | null = section.number
        ? { kind: 'sunnah_bab', ref: `${chapter.collection}:${chapter.number}:${section.number}`, label: `${bookSource().label} — ${section.title.ar || section.title.en || section.number}` }
        : null;
      const memorise = () => {
        const language = hadith.text.ar.full || hadith.text.ar.matn ? 'ar' : 'en';
        const lines = hadithLines(hadith.text[language]);
        openMemorise({ source: { kind: 'hadith', target }, title: label, dir: language === 'ar' ? 'rtl' : 'ltr', lang: language, total: 1, from: 1, to: 1, load: () => lines });
      };
      const openCommentary = () => {
        if (calm) { onFocus(hadith.id); onStudy?.('commentary'); return; }
        const root = [...document.querySelectorAll<HTMLElement>('[data-hadith-id]')].find(element => element.dataset.hadithId === hadith.id);
        const details = root?.querySelector<HTMLDetailsElement>('details'); if (details) { details.open = true; details.scrollIntoView({ block: 'nearest' }); }
      };
      // KEY-819: the app's one menu.
      // KEY-838: a note or a comment is on the words that are chosen, in the chain or in the text; without a choice, on the hadith.
      const about = (words: HadithWords | null) => words ? { address: target + words.address, label: `${cited} · ${words.text.length > 60 ? `${words.text.slice(0, 56).replace(/\s+\S*$/u, '')} …` : words.text}`, text: words.text } : { address: target, label: cited, text: '' };
      const items = () => { const chosen = chosenHadithWords(hadith.id), word = chosen ? null : pressedHadithWord(pressedAt.current), on = about(chosen); return oneMenu({
        open: [!!(hadith.comment || hadith.researchId) && { id: 'commentary', label: t('ctxSharh'), icon: <BookOpen size={15} />, onClick: openCommentary }],
        keep: [
          listsItem(listItem, lists, membership[target] ?? [], t),
          highlightItem(t, color => highlightActions.save(target, color, words()), mine.length ? () => highlightActions.remove(mine.map(item => item.id)) : null),
          { id: 'note', label: t('quranTakeNote'), icon: <NotebookPen size={15} />, onClick: () => passageNote(on.address, on.label, on.text) },
          !!word && { id: 'note-word', label: t('noteOnWord'), icon: <NotebookPen size={15} />, onClick: () => { const one = about(word); passageNote(one.address, one.label, one.text); } },
          !!hadith.researchId && { id: 'comment', label: t('quranMenuComment'), icon: <MessageSquare size={15} />, onClick: () => openPassageComment(`hadith:${hadith.researchId}${chosen?.address ?? ''}`, on.address, on.label, false, on.text) },
        ],
        take: [{ id: 'copy', label: t('sunnahCopy'), icon: <Copy size={15} />, onClick: () => { const chosen = selectionIn(hadith.id); return chosen ? navigator.clipboard.writeText(`${chosen}\n— ${cited}`) : written(reference).then(out => navigator.clipboard.writeText(out)); } }],
        more: [
          { id: 'copyFull', label: t('ctxCopyIsnad'), icon: <Copy size={15} />, onClick: () => written(formatHadith(chapter, hadith, showEnglish, true, true)).then(out => navigator.clipboard.writeText(out)) },
          { id: 'share', label: t('sunnahShare'), icon: <Share2 size={15} />, onClick: () => written(reference).then(out => sharePassage(out)) },
          { id: 'link', label: t('ctxLinkExisting'), icon: <Link2 size={15} />, onClick: () => linkPassageToNote(target, cited) },
          { id: 'srs', label: t('ctxAddSrs'), icon: <Layers size={15} />, onClick: () => addPassageToSrs({ text: reference, sourceKind: 'hadith', sourceRef: target, sourceLabel: label, language: showEnglish ? 'en' : 'ar' }) },
          { id: 'memorise', label: t('memoriseAction'), icon: <EyeOff size={15} />, onClick: memorise },
          { id: 'explainBack', label: t('explainBackAction'), icon: <MessageSquareQuote size={15} />, onClick: () => openExplainBack({ kind: 'hadith', target, label, sourceText: hadith.text.ar.full || hadith.text.ar.matn }) },
          { id: 'addToAi', label: t('ctxAddToAiConversation'), icon: <Sparkles size={15} />, onClick: () => requestAssistant({ sources: [{ target, label }] }) },
          { id: 'manuscript', label: t('ctxSendToManuscript'), icon: <FileText size={15} />, onClick: () => requestSendToManuscript(hadithPayload()) },
          !!babSource && { id: 'deck-bab', label: t('sunnahAddBabDeck'), icon: <Layers size={15} />, separator: true, onClick: () => openDeck(babSource) },
        ],
      }, t); };
      return <ContextMenu onOpenMenu={items} onContextMenu={event => { pressedAt.current = { x: event.clientX, y: event.clientY }; }} key={hadith.id} className="sunnah-entry" data-hadith-id={hadith.id} data-card-kind="hadith" data-card-ref={`hadith:${chapter.collection}:${hadith.id}`} data-card-label={`${collectionKeys[chapter.collection] ? t(collectionKeys[chapter.collection]) : chapter.collection} ${hadith.number}`} data-card-research={hadith.researchId}>
        {showSection && hasSection && <ParallelRow showEnglish={effectiveEnglish} className="sunnah-section-heading"
          arabic={section.title.ar.trim() ? <h3><NumberedTitle number={section.number} title={section.title} language="ar" fallback="" /></h3> : null}
          english={section.title.en.trim() ? <h3><NumberedTitle number={section.number} title={section.title} language="en" fallback="" /></h3> : null} />}
        <article className="sunnah-hadith group relative" aria-label={t('sunnahHadithNumber', { number: hadith.number || '—' })}>
          <div className="flex items-center justify-between gap-3 mb-4 text-xs font-sans text-muted">
            <span className="inline-flex items-center gap-2"><span role="button" tabIndex={0} draggable data-source-drag-handle="hadith" onDragStart={event => writeSourceDrag(event.dataTransfer, hadithPayload())} title={t('dragToManuscript')} aria-label={t('dragToManuscript')} className="inline-flex items-center justify-center rounded p-1 text-muted hover:text-main hover:bg-canvas cursor-grab active:cursor-grabbing"><GripVertical size={15} aria-hidden="true" /></span><span className="font-bold">{t('sunnahHadithNumber', { number: hadith.number || '—' })}</span>
              {!!noteCounts?.get(target) && <NoteMarker count={noteCounts.get(target)!} t={t} onOpen={() => passageNote(target, cited, '', false, true)} />}
              {onListFilter && <ListItemControls item={listItem} heldBy={membership[target] ?? []} lists={lists} onFilter={onListFilter} />}</span>
            {!calm && hadith.researchId !== undefined && <button type="button" className="sunnah-button" onClick={event => {
              const panel = event.currentTarget.closest('article')?.querySelector<HTMLDetailsElement>('.sunnah-research');
              if (panel) { panel.open = true; panel.scrollIntoView({ block: 'start' }); }
            }}>{t('sunnahResearch')}</button>}
            {!single && <button type="button" onClick={() => onFocus(hadith.id)} className="sunnah-icon-button" title={t('sunnahOpenHadith')} aria-label={t('sunnahOpenHadith')}><Focus size={17} /></button>}
          </div>
          <ParallelRow showEnglish={effectiveEnglish}
            arabic={<Passage passage={hadith.text.ar} language="ar" t={t} researchId={hadith.researchId} />}
            english={<Passage passage={hadith.text.en} language="en" t={t} />} />
          {!['Bukhari', 'Muslim'].includes(chapter.collection) && (hadith.grade.ar || (effectiveEnglish && hadith.grade.en)) && <ParallelRow showEnglish={effectiveEnglish} className="sunnah-grade"
            arabic={hadith.grade.ar && <p><span className="text-muted">{t('sunnahGrade')}: </span>{hadith.grade.ar}</p>}
            english={hadith.grade.en && <p><span className="text-muted">{t('sunnahGrade')}: </span>{hadith.grade.en}</p>} />}
          {showEnglish && !hasAnyEnglish && index === 0 && <p data-sunnah-no-english-notice className="mt-3 text-end text-xs text-muted">{t('sunnahCollectionNoEnglish', { collection: collectionName })}</p>}
          {hadith.sourceBook && hadith.sourceBook.kind !== 'collection' && <p className={`sunnah-grading-flag ${hadith.sourceBook.kind === 'review' ? 'is-opposed' : ''}`} role="note">{t(hadith.sourceBook.kind === 'review' ? 'sunnahReviewNotice' : 'sunnahSourceOnlyNotice')}</p>}
          {hadith.gradingSummary && <p className="sunnah-grading-line">
            <button type="button" className="sunnah-button" data-sunnah-grading-button onClick={event => {
              if (calm) { if (hadith.researchId !== undefined) onShowGrading?.(hadith.id, hadith.researchId); return; }
              setGradingRequest(current => ({ id: hadith.researchId!, count: current.count + 1 }));
              event.currentTarget.closest('article')?.querySelector('.sunnah-research')?.scrollIntoView({ block: 'start' });
            }}>{t('sunnahGradingLine', { count: hadith.gradingSummary.count })}</button>
            {hadith.gradingSummary.opposed ? <span className="is-opposed">{t('sunnahGradingOpposed')}</span> : hadith.gradingSummary.wordingDiffers && <span>{t('sunnahGradingDiffers')}</span>}
          </p>}
          {hadith.translation && showEnglish && <p className="sunnah-research-caption" dir="ltr" lang="en">{t('sunnahVariantEnglishUsed')}{hadith.translation.partial && <> {t('sunnahVariantEnglishPartial')}</>}</p>}
          {!calm && hadith.comment && <details className="mt-5 border-t border-subtle pt-3 text-sm">
            <summary className="cursor-pointer text-muted font-sans">{t('sunnahComment')}</summary>
            <p className="font-reading text-lg leading-loose mt-2 whitespace-pre-wrap" dir="rtl" lang="ar">{hadith.comment}</p>
          </details>}
          {!calm && hadith.researchId !== undefined && <SunnahResearchPanel key={hadith.researchId} id={hadith.researchId} matn={hadith.text.ar.matn || hadith.text.ar.full} initialOpen={single} showGrading={gradingRequest.id === hadith.researchId ? gradingRequest.count : undefined} sourceBook={Boolean(hadith.sourceBook)} t={t} />}
          {calm ? <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100"><button type="button" aria-label={t('ribbonMoreActions')} onClick={event => { const surface = event.currentTarget.closest('[data-context-surface]'); const r = event.currentTarget.getBoundingClientRect(); surface?.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, clientX:r.x, clientY:r.bottom })); }} className="rounded-lg p-2"><MoreHorizontal size={18} /></button><button type="button" onClick={() => { onFocus(hadith.id); onStudy?.('notes'); }} className="rounded-lg p-2 text-xs">{t('sunnahReflection')}</button></div> : <HadithActions chapter={chapter} hadith={hadith} showEnglish={showEnglish} t={t} />}
        </article>
      </ContextMenu>;
    })}
  </div>;
}
