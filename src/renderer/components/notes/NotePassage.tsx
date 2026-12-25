'use client';

import React, { useState } from 'react';
import { ArrowUpRight, Copy, Unlink } from 'lucide-react';
import { useThemeLanguage, useWorkspaceLibrary } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import { oneMenu } from '../actions/one-menu';
import { cite } from '../../libs/source-facts';
import { lineSide } from '../../../shared/line-side';
import type { NoteSource } from '../../../shared/note-source';

const LONG = 420;

/**
 * KEY-819: what a note is about, over the reader's words: the passage in the source's own type, then a dash and where it is
 * from, which opens it. `small` is one line, for the canvas and for a note that is scrolled.
 */
export function NotePassage({ source, passage, small = false, onOpen, onDetach }: { source: NoteSource; passage: string; small?: boolean; onOpen: () => void; onDetach?: () => void }) {
  const { t, lang } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  const [whole, setWhole] = useState(false);
  const from = cite(source.target, source.label, { lang, t, books });
  const quran = source.target.startsWith('quran:'), side = lineSide(passage);
  const long = passage.length > LONG && !whole, shown = long ? `${passage.slice(0, LONG).replace(/\s+\S*$/u, '')} …` : passage;
  const type = 'font-reading';
  const full = source.label !== source.target ? source.label : from;
  const items = oneMenu({
    open: [{ id: 'source', label: t('noteGoToSource'), icon: <ArrowUpRight size={15} />, onClick: onOpen }],
    take: [{ id: 'copy', label: t('sunnahCopy'), icon: <Copy size={15} />, onClick: () => navigator.clipboard.writeText([passage, `— ${from}`].filter(Boolean).join('\n')) }],
    remove: onDetach ? [{ id: 'detach', label: t('noteSourceRemove'), icon: <Unlink size={15} />, onClick: onDetach }] : [],
  }, t);
  const link = <button type="button" data-note-source={source.target} onClick={onOpen} title={full} className="rounded text-citation hover:underline focus-visible:outline-2 focus-visible:outline-focus"><bdi>— {from}</bdi></button>;
  if (small) return <ContextMenu items={items} tabIndex={-1} data-note-passage="small" className="flex min-w-0 flex-1 items-baseline justify-end gap-3 text-sm">
    {passage && <span dir={side} className={`min-w-0 truncate text-lg leading-loose ${type}`}>{passage.replace(/\n/gu, ' … ')}</span>}
    <span className="shrink-0">{link}</span>
  </ContextMenu>;
  return <ContextMenu items={items} as="section" tabIndex={-1} data-note-passage className={`mt-6 ${passage ? 'text-center' : ''}`}>
    {passage && <blockquote dir={side} className={`whitespace-pre-line text-balance ${type} ${quran ? 'text-[2rem] leading-[2.05]' : passage.length > 160 ? 'text-xl leading-[1.9]' : 'text-[1.7rem] leading-[1.9]'} ${passage.length > 160 ? 'text-start' : ''}`}>{shown}
      {long && <button type="button" data-note-passage-more onClick={() => setWhole(true)} className="ms-2 font-sans text-sm text-muted underline-offset-4 hover:underline">{t('slashShowMore')}</button>}</blockquote>}
    <p className="mt-1.5 text-[15px]">{link}</p>
  </ContextMenu>;
}
