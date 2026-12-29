import React from 'react';
import { BookOpen, Bookmark, Copy, Ellipsis, Eraser, FileText, GraduationCap, Highlighter, Link2, ListPlus, MessageSquare, MessageSquareQuote, NotebookPen, PenLine, Play, Share2, Sparkles } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import type { ReciteKind } from '../../../shared/quran-recite';
import { PASSAGE_HIGHLIGHT_COLORS, type PassageHighlightColor, type WordRef } from '../../../shared/passage-highlights';
import type { MenuItemProps } from '../ui/Menu';
import { colorKeys } from '../reader/ReaderMarkupBar';
import type { VerseTab } from './quran-reading-mode';

const HIGHLIGHT_DOTS: Record<PassageHighlightColor, string> = { amber: '#f6d565', emerald: '#a9d7a0', rose: '#f2b3c4', sky: '#a5cdea', violet: '#cdb5ea' };

/** What a menu or a button acts on: an ayah, one of its words, or words dragged over. */
export interface AyahPick { surah: number; ayah: number; word?: number; wordText?: string; range?: { start: WordRef; end: WordRef }; /** The first and the last word of the range in the text of their ayahs. */ places?: { from: number; to: number }; /** The words chosen, or the whole ayah. */ text?: string }
export interface Point { x: number; y: number }
export type AyahExtra = 'plain' | 'share' | 'link' | 'cards' | 'explain' | 'assistant' | 'manuscript' | 'word' | 'memorise' | 'deck';
export interface AyahActions {
  /** Undefined while no recitation is installed. */
  recite?: (pick: AyahPick, kind?: ReciteKind, fromWord?: boolean) => void;
  more: (pick: AyahPick, tab?: VerseTab) => void;
  lists: (pick: AyahPick, at?: Point) => void;
  place: (pick: AyahPick, at?: Point) => void;
  highlight: (pick: AyahPick, color: PassageHighlightColor | null) => unknown;
  note: (pick: AyahPick, onWord?: boolean) => void;
  comment: (pick: AyahPick) => void;
  copy: (pick: AyahPick) => unknown;
  extra: (pick: AyahPick, id: AyahExtra, at?: Point) => unknown;
  extras: readonly AyahExtra[];
  isSaved: (pick: AyahPick) => boolean;
  marked: (pick: AyahPick) => boolean;
}

const EXTRAS: Record<AyahExtra, [TranslationKey, typeof Copy]> = {
  plain: ['ctxCopyPlain', Copy], share: ['sunnahShare', Share2], link: ['ctxLinkExisting', Link2], cards: ['ctxAddSrs', GraduationCap], explain: ['explainBackAction', MessageSquareQuote],
  assistant: ['ctxAddToAiConversation', Sparkles], manuscript: ['ctxSendToManuscript', FileText], word: ['quranWordCard', Sparkles], memorise: ['memoriseAction', GraduationCap], deck: ['quranMakeDeck', GraduationCap],
};

/**
 * KEY-817: the one menu of an ayah. The Mushaf, Verse by verse and the button beside a word all open it, with the same names in
 * the same order: read and listen, keep, then copy. What is seldom used is under "More actions".
 */
export function quranAyahMenu(pick: AyahPick, actions: AyahActions, t: (key: TranslationKey) => string, at?: Point): MenuItemProps[] {
  const icon = (Icon: typeof Copy) => <Icon size={15} />;
  const silent = actions.recite ? undefined : t('quranAudioRecitationRequired');
  const recite = (id: string, label: TranslationKey, kind: ReciteKind, fromWord = false): MenuItemProps => ({ id, label: t(label), onClick: () => actions.recite?.(pick, kind, fromWord) });
  return [
    { id: 'recite', label: t('quranMenuRecite'), icon: icon(Play), disabled: !!silent, disabledReason: silent, children: silent ? undefined : [
      recite('recite-ayah', 'quranReciteAyah', 'ayah'), ...(pick.word && pick.word > 1 ? [recite('recite-word', 'quranPlayFromWord', 'ayah', true)] : []),
      recite('recite-surah', 'quranReciteSurahFrom', 'surah'), recite('recite-juz', 'quranReciteJuzFrom', 'juz'), recite('recite-range', 'quranReciteChoose', 'range')] },
    { id: 'verse-more', label: t('quranVerseMore'), icon: icon(BookOpen), onClick: () => actions.more(pick) },
    { id: 'lists', label: t(actions.isSaved(pick) ? 'quranMenuSaved' : 'quranMenuSave'), icon: icon(ListPlus), separator: true, onClick: () => actions.lists(pick, at) },
    { id: 'place', label: t('quranMenuBookmark'), icon: icon(Bookmark), onClick: () => actions.place(pick, at) },
    // QRN-17: only the five colours on the line (hover shows each colour's name); no second submenu jumping open.
    {
      id: 'highlight',
      label: t('passageHighlight'),
      icon: icon(Highlighter),
      swatches: PASSAGE_HIGHLIGHT_COLORS.map(color => ({ id: color, label: t(colorKeys[color]), color: HIGHLIGHT_DOTS[color], onPick: () => actions.highlight(pick, color) })),
    },
    ...(actions.marked(pick) ? [{ id: 'highlight-remove', label: t('passageHighlightRemove'), icon: icon(Eraser), onClick: () => actions.highlight(pick, null) }] : []),
    { id: 'note', label: t('quranTakeNote'), icon: icon(NotebookPen), onClick: () => actions.note(pick) },
    ...(pick.word && !pick.range ? [{ id: 'note-word', label: t('quranNoteWord'), icon: icon(PenLine), onClick: () => actions.note(pick, true) }] : []),
    { id: 'comment', label: t('quranMenuComment'), icon: icon(MessageSquare), onClick: () => actions.comment(pick) },
    { id: 'copy', label: t('sunnahCopy'), icon: icon(Copy), separator: true, onClick: () => actions.copy(pick) },
    { id: 'more-actions', label: t('quranMenuOthers'), icon: icon(Ellipsis), children: actions.extras.filter(id => id !== 'word' || pick.word && pick.wordText).map(id => ({ id: `extra-${id}`, label: t(EXTRAS[id][0]), icon: icon(EXTRAS[id][1]), onClick: () => actions.extra(pick, id, at) })) },
  ];
}
