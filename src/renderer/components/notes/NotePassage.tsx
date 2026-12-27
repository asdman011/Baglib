'use client';

import React, { useState } from 'react';
import { ArrowUpRight, Copy, Unlink } from 'lucide-react';
import { useThemeLanguage, useWorkspaceLibrary } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import { oneMenu } from '../actions/one-menu';
import { cite, citeSource } from '../../libs/source-facts';
import { markColor, passageColor, usePassageMarks } from '../../libs/passage-marks';
import { lineSide } from '../../../shared/line-side';
import type { NoteSource } from '../../../shared/note-source';
import { aroundWords, type MarkedPassage } from '../../../shared/passage-words';
import { PassageText } from './PassageText';

const LONG = 420;

/**
 * KEY-819: what a note is about, over the reader's words: the passage in the source's own type, then a dash and where it is
 * from, which opens it. KEY-838: it stands in a block of its own with a bar at its side, in the colour it is highlighted in,
 * and the words the note is about are marked in it. `small` is one line, for the canvas and for a note that is scrolled.
 */
export function NotePassage({ source, passage, marked, small = false, onOpen, onDetach }: { source: NoteSource; passage: string; marked: MarkedPassage; small?: boolean; onOpen: () => void; onDetach?: () => void }) {
  const { t, lang, dir } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  const marks = usePassageMarks();
  const [whole, setWhole] = useState(false);
  const from = citeSource(source, marked, { lang, t, books }), full = cite(source.target, source.label, { lang, t, books });
  const color = passageColor(marks, source.target, marked.marked || passage) ?? markColor(source.color) ?? 'plain';
  const quran = source.target.startsWith('quran:'), side = lineSide(passage);
  const long = passage.length > LONG && !whole;
  const items = oneMenu({
    open: [{ id: 'source', label: t('noteGoToSource'), icon: <ArrowUpRight size={15} />, onClick: onOpen }],
    take: [{ id: 'copy', label: t('sunnahCopy'), icon: <Copy size={15} />, onClick: () => navigator.clipboard.writeText([passage, `— ${full}`].filter(Boolean).join('\n')) }],
    remove: onDetach ? [{ id: 'detach', label: t('noteSourceRemove'), icon: <Unlink size={15} />, onClick: onDetach }] : [],
  }, t);
  const link = <button type="button" data-note-source={source.target} onClick={onOpen} title={source.label !== source.target ? source.label : full} className="rounded text-start text-citation hover:underline focus-visible:outline-2 focus-visible:outline-focus"><bdi>{source.pageOnly ? '' : '— '}{from}</bdi></button>;
  if (small) return <ContextMenu items={items} tabIndex={-1} data-note-passage="small" data-note-quote={passage ? color : undefined} className="flex min-w-0 flex-1 items-baseline gap-3 ps-2.5 text-sm">
    {passage && <span dir={side} className="min-w-0 truncate font-reading text-lg leading-loose"><PassageText passage={aroundWords(marked, 160)} line /></span>}
    <span className="shrink-0">{link}</span>
  </ContextMenu>;
  return <ContextMenu items={items} as="section" tabIndex={-1} data-note-passage dir={side === 'auto' ? dir : side} data-note-quote={passage ? color : undefined} className={passage ? 'mt-5 rounded-e-lg py-2.5 pe-4 ps-4' : 'mt-3'}>
    {passage && <blockquote dir={side} className={`whitespace-pre-line text-start font-reading ${quran ? 'text-[1.75rem] leading-[2.1]' : passage.length > 160 ? 'text-xl leading-[1.95]' : 'text-[1.5rem] leading-[1.95]'}`}><PassageText passage={long ? aroundWords(marked, LONG) : marked} />
      {long && <button type="button" data-note-passage-more onClick={() => setWhole(true)} className="ms-2 font-sans text-sm text-muted underline-offset-4 hover:underline">{t('slashShowMore')}</button>}</blockquote>}
    <p className={`text-[15px] ${passage ? 'mt-1' : ''}`}>{link}</p>
  </ContextMenu>;
}
