'use client';

import React, { useMemo, useState } from 'react';
import type { TranslationKey } from '../../translations';
import { featureEnabled } from '../../../shared/feature-flags';
import { createQuranAyahPayload, requestSendToManuscript } from '../../../shared/manuscript-transfer';
import { compareWords, parseQuranHighlight, quranRangeLocation, type PassageHighlightColor, type WordRef } from '../../../shared/passage-highlights';
import { ayahListRef } from '../../../shared/personal-lists';
import type { ReciteKind } from '../../../shared/quran-recite';
import { usePassageHighlightActions, type PassageHighlight } from '../../hooks/usePassageHighlights';
import { openKnowledgeCard } from '../../libs/knowledge-card-context';
import { useListMembership } from '../../libs/personal-lists';
import { quranCopyText, quranReferenceLabel } from '../../utils/quran-reference-label';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { requestAssistant } from '../ai/AssistantContext';
import { openExplainBack } from '../ai/ExplainBackModal';
import { openAyahMemorise } from '../knowledge/MemoriseModal';
import { linkPassageToNote, openPassageComment, passageNote, sharePassage } from '../actions/passage-actions';
import { useToastOptional } from '../ui/Toast';
import { QuranAyahDeckDialog } from './QuranAyahDeckDialog';
import { QuranListChooser, QuranPlaceChooser, QuranPopover, type ListPick } from './QuranChoosers';
import { quranAyahMenu, type AyahActions, type AyahExtra, type AyahPick, type Point } from './quran-ayah-menu';
import type { VerseTab } from './quran-reading-mode';
import type { QuranNoteMark } from './useQuranNotes';
import type { useQuranPlaces } from './useQuranPlaces';

type Surah = { number: number; count: number; arabic?: string; name?: string };
const middle = (): Point => ({ x: window.innerWidth / 2 - 144, y: window.innerHeight / 3 });
const EXTRA_ORDER: readonly AyahExtra[] = ['word', 'plain', 'share', 'link', 'cards', 'explain', 'assistant', 'manuscript'];

/**
 * KEY-817: what can be done with an ayah, once for the whole Quran screen: the Mushaf, Verse by verse, the word's button, the
 * lists and the window about an ayah all use these, so a thing has one name and does the same everywhere.
 */
export function useAyahActions({ profile, script, tafsir, surahs, visible, highlights, places, canPlay, onRecite, onMore, onCopied, onShowCards, onError, lang, dir, t }: {
  profile: 'hafs' | 'warsh'; script: string; tafsir: string; surahs: readonly Surah[];
  /** The ayahs on screen, to know which of them are in a list. */
  visible: readonly { surah: number; ayah: number }[];
  highlights: readonly PassageHighlight[]; places: ReturnType<typeof useQuranPlaces>; canPlay: boolean;
  onRecite: (pick: AyahPick, kind?: ReciteKind, fromWord?: boolean) => void; onMore: (pick: AyahPick, tab?: VerseTab) => void; onCopied: (text: string) => void; onShowCards?: () => void; onError: () => void;
  lang: 'ar' | 'en'; dir: 'rtl' | 'ltr'; t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const highlightActions = usePassageHighlightActions();
  const toast = useToastOptional();
  const [chooser, setChooser] = useState<{ kind: 'lists' | 'place'; pick: AyahPick; at: Point } | null>(null);
  const [reading, setReading] = useState<{ notes: QuranNoteMark[]; at: Point } | null>(null);
  const [deck, setDeck] = useState<{ surah: number; ayah: number } | null>(null);
  const refs = useMemo(() => [...new Set(visible.map(item => ayahListRef(item.surah, item.ayah, item.ayah, profile)))], [visible, profile]);
  const membership = useListMembership('ayah', refs);
  const nameOf = (surah: number) => { const entry = surahs.find(item => item.number === surah); return (lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah }); };
  const digits = new Intl.NumberFormat(lang, { useGrouping: false });
  const label = (pick: AyahPick) => { const end = pick.range?.end; return `${nameOf(pick.surah)} ${digits.format(pick.surah)}:${digits.format(pick.ayah)}${end && (end.surah !== pick.surah || end.ayah !== pick.ayah) ? `–${end.surah !== pick.surah ? `${digits.format(end.surah)}:` : ''}${digits.format(end.ayah)}` : ''}`; };
  const target = (pick: AyahPick) => `quran:${profile}:${pick.surah}:${pick.ayah}`;
  /** The target of what was chosen: the ayah, or the ayahs of one surah that were dragged over. */
  const wide = (pick: AyahPick) => pick.range && pick.range.end.surah === pick.surah && pick.range.end.ayah > pick.ayah ? `${target(pick)}-${pick.range.end.ayah}` : target(pick);
  /** What a note or a comment on the choice is about: the ayahs, or the words of them that were chosen (999 is the end of an ayah). */
  const chosen = (pick: AyahPick) => {
    const end = pick.range?.end, words = pick.range && end?.surah === pick.surah && pick.range.start.word > 0 && end.word > 0 && !(pick.range.start.word === 1 && end.word >= 999);
    if (!words) return { target: wide(pick), label: label(pick) };
    const ayahs = end!.ayah > pick.ayah ? `-${end!.ayah}` : '', from = pick.places?.from ?? pick.range!.start.word, to = pick.places?.to ?? end!.word;
    const said = (pick.text ?? '').replace(/[|[\]]/gu, ' ').replace(/\s+/gu, ' ').trim();
    return { target: `${target(pick)}${ayahs}#w${from}${ayahs || to > from ? `-${to}` : ''}`, label: `${label(pick)}${said ? ` · ${said.length > 60 ? `${said.slice(0, 56).replace(/\s+\S*$/u, '')} …` : said}` : ''}` };
  };
  const spanOf = (pick: AyahPick): { start: WordRef; end: WordRef } => pick.range ?? { start: { surah: pick.surah, ayah: pick.ayah, word: 0 }, end: { surah: pick.surah, ayah: pick.ayah, word: Number.MAX_SAFE_INTEGER } };
  const marksOn = (pick: AyahPick) => { const span = spanOf(pick); return highlights.filter(item => { const other = parseQuranHighlight(item.location); return other && other.profile === profile && compareWords(other.start, span.end) <= 0 && compareWords(span.start, other.end) <= 0; }); };
  const textOf = async (pick: AyahPick) => { if (pick.text) return pick.text; const result = await window.electronAPI.quran.inspectAyah({ script, surah: pick.surah, ayah: pick.ayah }); if (!result.ok) throw new Error(result.error); return result.data.canonical; };
  const formatted = async (pick: AyahPick, plain = false) => {
    const text = await textOf(pick), end = pick.range?.end;
    return formatPassageWithAnnotations(quranCopyText(plain ? text.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '') : text, { surah: pick.surah, ayah: pick.ayah }, lang, end && (end.ayah !== pick.ayah || end.surah !== pick.surah) ? { surah: end.surah, ayah: end.ayah } : undefined), { target: wide(pick) }, lang, t);
  };
  /** Every ayah the choice touches, each to be kept by itself. */
  const picksOf = (pick: AyahPick): ListPick[] => {
    const all: ListPick[] = [], end = pick.range?.end ?? { surah: pick.surah, ayah: pick.ayah };
    for (let surah = pick.surah; surah <= end.surah; surah++) {
      const last = surah === end.surah ? end.ayah : surahs.find(item => item.number === surah)?.count ?? pick.ayah;
      for (let ayah = surah === pick.surah ? pick.ayah : 1; ayah <= last && all.length < 300; ayah++) all.push({ itemRef: ayahListRef(surah, ayah, ayah, profile), label: `${nameOf(surah)} ${surah}:${ayah}${pick.text && !pick.range ? ` — ${pick.text}` : ''}`.slice(0, 300) });
    }
    return all;
  };
  const guard = (work: Promise<unknown>) => work.catch(onError);
  const actions: AyahActions = {
    recite: canPlay ? onRecite : undefined,
    more: onMore,
    lists: (pick, at) => setChooser({ kind: 'lists', pick, at: at ?? middle() }),
    place: (pick, at) => setChooser({ kind: 'place', pick, at: at ?? middle() }),
    highlight: (pick, color: PassageHighlightColor | null) => guard((async () => {
      const before = marksOn(pick);
      if (before.length) await highlightActions.remove(before.map(item => item.id));
      if (color) await highlightActions.save(pick.range ? quranRangeLocation(profile, pick.range.start, pick.range.end) : target(pick), color, await textOf(pick));
    })()),
    note: (pick, onWord = false) => onWord && pick.word ? passageNote(`${target(pick)}#w${pick.word}`, `${label(pick)} · ${pick.wordText ?? ''}`, pick.wordText ?? '') : passageNote(chosen(pick).target, chosen(pick).label, pick.range ? pick.text ?? '' : ''),
    comment: pick => { const about = chosen(pick); openPassageComment(about.target.replace(/^quran:hafs:/u, 'quran:'), about.target, about.label, false, pick.range ? pick.text : undefined); },
    copy: pick => guard(formatted(pick).then(onCopied)),
    extras: [...EXTRA_ORDER, ...(featureEnabled('quranMemorisation') ? ['memorise', ...(profile === 'hafs' ? ['deck'] : [])] as AyahExtra[] : [])],
    extra: (pick, id, at) => {
      const reference = quranReferenceLabel({ surah: pick.surah, from: pick.ayah, to: pick.ayah }, lang);
      switch (id) {
        case 'plain': return guard(formatted(pick, true).then(onCopied));
        case 'share': return (async () => {
          let text = '';
          try {
            text = await formatted(pick);
          } catch {
            onError();
            return;
          }
          try {
            await sharePassage(text);
          } catch {
            // QRN-22: sharing failure is not a broken install; offer to copy and auto-dismiss.
            if (toast) {
              toast.showToast({
                type: 'warning',
                duration: 7000,
                message: t('quranShareFailedTitle'),
                wide: { detail: t('quranShareFailedDetail') },
                action: { label: t('quranShareCopyInstead'), onClick: () => onCopied(text) },
              });
            }
          }
        })();
        case 'link': return linkPassageToNote(target(pick), reference);
        case 'cards': return guard((async () => {
          const text = await textOf(pick);
          const card = await window.electronAPI.knowledgeCards.save({
            front: reference,
            back: text,
            sourceKind: 'quran',
            sourceRef: target(pick),
            sourceLabel: reference,
            language: lang,
          });
          await window.electronAPI.knowledgeCards.setMemorizing(card.id, true);
          try { window.dispatchEvent(new window.CustomEvent('baglib:knowledge-card-saved')); } catch { /* ignore */ }
          // QRN-16: name the ayah card and where it went, with a "Show" action to open Review.
          toast?.showToast({
            type: 'success',
            duration: 6000,
            message: t('quranCardCreated', { ayah: reference }),
            wide: { detail: t('quranCardInReview') },
            action: onShowCards ? { label: t('quranCardShow'), onClick: onShowCards } : undefined,
          });
        })());
        case 'explain': return guard(textOf(pick).then(sourceText => openExplainBack({ kind: 'ayah', target: target(pick), label: reference, sourceText })));
        case 'assistant': return requestAssistant({ sources: [{ target: target(pick), label: reference }] });
        case 'manuscript': return guard(textOf(pick).then(text => requestSendToManuscript(createQuranAyahPayload({ profile, surah: pick.surah, ayah: pick.ayah, surahName: nameOf(pick.surah), text }))));
        case 'word': return pick.wordText && openKnowledgeCard({ text: pick.wordText, ...(at ?? middle()), context: { kind: 'quran', ref: `quran:${pick.surah}:${pick.ayah}`, label: `${pick.surah}:${pick.ayah}`, surah: pick.surah, ayah: pick.ayah, script, tafsir, wordIndex: pick.word } });
        case 'memorise': return openAyahMemorise({ script, surah: pick.surah, ayah: pick.ayah, language: lang });
        case 'deck': return setDeck({ surah: pick.surah, ayah: pick.ayah });
      }
    },
    isSaved: pick => (membership[ayahListRef(pick.surah, pick.ayah, pick.ayah, profile)]?.length ?? 0) > 0,
    marked: pick => marksOn(pick).length > 0,
  };
  const noteTarget = (note: QuranNoteMark) => `quran:${profile}:${note.surah}:${note.from}${note.to > note.from ? `-${note.to}` : ''}${note.word ? `#w${note.word}${note.lastWord ? `-${note.lastWord}` : ''}` : ''}`;
  const noteLabel = (note: QuranNoteMark) => `${nameOf(note.surah)} ${digits.format(note.surah)}:${digits.format(note.from)}${note.to > note.from ? `–${digits.format(note.to)}` : ''}`;
  const openNote = (note: QuranNoteMark) => { if (note.kind === 'comment') openPassageComment(noteTarget(note).replace(/^quran:hafs:/u, 'quran:'), noteTarget(note), noteLabel(note), true); else passageNote(noteTarget(note), noteLabel(note), '', false, true); };
  /** One ayah's notes open at once; a mark shared by several ayahs asks which. */
  const openNotes = (notes: QuranNoteMark[], at: Point) => { if (notes.every(note => note.surah === notes[0].surah && note.from === notes[0].from && note.kind === notes[0].kind)) openNote(notes[0]); else setReading({ notes, at }); };
  const windows = <>
    {chooser?.kind === 'lists' && <QuranListChooser picks={picksOf(chooser.pick)} about={label(chooser.pick)} at={chooser.at} onClose={() => setChooser(null)} dir={dir} t={t} />}
    {chooser?.kind === 'place' && <QuranPlaceChooser reference={{ surah: chooser.pick.surah, ayah: chooser.pick.ayah }} about={label({ surah: chooser.pick.surah, ayah: chooser.pick.ayah })} at={chooser.at} places={places} labelOf={label} onClose={() => setChooser(null)} dir={dir} t={t} />}
    {reading && <QuranPopover at={reading.at} title={t('quranBarNotes')} onClose={() => setReading(null)} dir={dir} t={t} data-quran-notes-chooser=""><div className="min-h-0 overflow-y-auto">{reading.notes.map(note => <button key={note.key} type="button" data-note-choice={note.key} onClick={() => { setReading(null); openNote(note); }} className="block w-full cursor-pointer rounded-xl px-2 py-1.5 text-start hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"><span className="block text-xs text-muted"><bdi>{noteLabel(note)}</bdi></span><span dir="auto" className="line-clamp-2 leading-relaxed">{note.start}</span></button>)}</div></QuranPopover>}
    {deck && featureEnabled('quranMemorisation') && <QuranAyahDeckDialog reference={deck} lang={lang} t={t} onClose={() => setDeck(null)} />}
  </>;
  return { actions, menu: (pick: AyahPick, at: Point) => quranAyahMenu(pick, actions, t, at), windows, label, nameOf, openNote, openNotes, busy: chooser !== null || reading !== null };
}
