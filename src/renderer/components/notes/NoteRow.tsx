'use client';

import React from 'react';
import { MessageSquare } from 'lucide-react';
import { useThemeLanguage, useWorkspaceLibrary } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import type { MenuItemProps } from '../ui/Menu';
import { cite, useNoteSource } from '../../libs/source-facts';
import { lineSide } from '../../../shared/line-side';
import { readableNote } from '../../../shared/note-source';
import { studyNoteExcerpt, studyNoteLines, type StudyNote } from '../../../shared/study-notes';
import { NOTE_DRAG_TYPE } from './NotesFolderTree';

/**
 * KEY-819: a note in the list: the passage it is about and where that is from, on one line when they fit, then what the note
 * is called and how it begins.
 */
export function NoteRow({ note, selected, comments, when, book, position, total, menu, onSelect, measure }: {
  note: StudyNote; selected: boolean; comments: number; when: string; book?: string; position: number; total: number;
  menu: () => MenuItemProps[]; onSelect: () => void; measure: (id: string, node: HTMLElement | null) => void;
}) {
  const { t, lang, dir } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  const { shown: source, passage } = useNoteSource(note.content, note);
  const from = source ? cite(source.target, source.label, { lang, t, books }) : book ?? '';
  // The signs around an ayah stand on its own sides, also in a line of English.
  const text = readableNote(source ? source.body : note.content, (target, label) => cite(target, label, { lang, t, books })).replace(/﴿[^﴾\n]*﴾/gu, ayah => `\u2067${ayah}\u2069`);
  const first = studyNoteExcerpt(text, 160).replace(/^\s*[|—-]\s*/u, '');
  // A note without a title is called by its first line, not by its first line with all that follows it.
  const title = note.title || studyNoteLines(text).find(line => line && !/^[|—-]/u.test(line)) || first || t('dashScratchpadGeneralNote');
  const words = passage.replace(/\n/gu, ' … '), side = lineSide(words);
  // A note called by its source or by its first words does not say them twice.
  const named = title.trim() !== from && title.trim() !== words, after = first.slice(title.length);
  const rest = first.startsWith(title) && !/^[\p{L}\p{M}\p{N}]/u.test(after) ? after.trim() : first, begins = rest && !title.startsWith(rest) ? rest : '';
  return <ContextMenu
    as="article"
    ref={el => measure(note.id, el)}
    role="option"
    aria-selected={selected}
    // Only some rows are drawn; screen readers still hear "note 40 of 300".
    aria-setsize={total}
    aria-posinset={position}
    draggable
    onDragStart={(event: React.DragEvent<HTMLElement>) => { event.dataTransfer.setData(NOTE_DRAG_TYPE, note.id); event.dataTransfer.effectAllowed = 'copy'; }}
    onOpenMenu={menu}
    data-study-note={note.id}
    onClick={onSelect}
    className="cursor-pointer border-b border-subtle py-[3px] outline-none focus-visible:[&>div]:outline-2 focus-visible:[&>div]:outline-focus"
  >
    <div className={`rounded-[10px] px-3 pb-2.5 pt-2 ${selected ? 'bg-surface-raised' : 'hover:bg-text/5'}`}>
      {from && <div dir={words && side === 'rtl' ? 'rtl' : dir} className="flex flex-wrap items-baseline gap-x-3">
        {words && <span data-note-passage-line lang={side === 'rtl' ? 'ar' : undefined} dir={side} className="line-clamp-2 min-w-0 max-w-full flex-[1_0_auto] text-start font-reading text-[1.2rem] leading-[1.9]" style={words.length > 34 ? { flexBasis: '100%' } : undefined}>{words}</span>}
        <span dir={dir} data-note-reference title={source?.label} className={`max-w-full truncate text-[13px] leading-relaxed ${source ? 'text-citation' : 'text-muted'}`}><bdi>— {from}</bdi></span>
      </div>}
      <div className="flex items-baseline gap-2.5">
        <h4 dir={lineSide(title) === 'auto' ? dir : lineSide(title)} className="min-w-0 flex-1 truncate text-[15px] font-bold leading-relaxed text-main">{named || !from ? title : begins || title}</h4>
        {comments > 0 && <span data-note-open-comments className="inline-flex shrink-0 items-center gap-1 text-xs text-muted"><MessageSquare className="size-3" aria-hidden="true" />{comments}</span>}
        <span data-note-edited className="shrink-0 text-[12.5px] text-muted">{when}</span>
      </div>
      {begins && (named || !from) && <p dir={lineSide(begins) === 'auto' ? dir : lineSide(begins)} className="truncate text-start text-[13.5px] leading-relaxed text-muted">{begins}</p>}
    </div>
  </ContextMenu>;
}

/** When a note was last changed: the time today, "yesterday", the day this week, then the date. */
export function noteWhen(value: string, lang: 'ar' | 'en', now = new Date()): string {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return '';
  const locale = lang === 'ar' ? 'ar-EG' : 'en-GB', day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(at);
  if (days === 1) { const word = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day'); return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1); }
  if (days < 7) return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(at);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }).format(at);
}
