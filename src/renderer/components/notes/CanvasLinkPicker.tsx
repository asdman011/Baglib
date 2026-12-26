'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../ui';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { studyNoteExcerpt, type StudyNote } from '../../../shared/study-notes';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import type { ResearchSourceKind } from '../../../shared/research-editor-sources';
import { noteSources } from './QuickNoteFrameHost';

export interface CanvasLinkTarget { url: string; title: string; kind: 'note' | 'source'; noteId?: string }
const KINDS: ResearchSourceKind[] = ['ayah', 'hadith', 'verse', 'book-quote'];
const plain = (text: string) => normalizeArabicText(text).toLowerCase();

/** KEY-836: puts another note, live, or a source on the canvas of this note, as the Editor's canvas does (KEY-244). */
export function CanvasLinkPicker({ notes, onPick, onClose }: { notes: StudyNote[]; onPick: (target: CanvasLinkTarget) => void; onClose: () => void }) {
  const { t } = useThemeLanguage();
  const [tab, setTab] = useState<'notes' | 'sources'>('notes');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ url: string; title: string; text: string }[]>([]);
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current, words = query.trim(), search = noteSources();
    if (tab !== 'sources' || words.length < 2 || !search) return;
    const timer = setTimeout(() => {
      void Promise.all(KINDS.map(kind => search.search(kind, words, `k836-${mine}-${kind}`).catch(() => []))).then(lists => {
        if (turn.current === mine) setFound(lists.flatMap(list => list.slice(0, 8)).map(({ props }) => ({ url: props.url, title: props.label || props.url, text: props.verses.length ? props.verses.map(row => `${row.sadr} … ${row.ajuz}`).join('\n') : props.text })));
      });
    }, 200);
    return () => { clearTimeout(timer); for (const kind of KINDS) void search.cancel(`k836-${mine}-${kind}`).catch(() => {}); };
  }, [query, tab]);
  const wanted = plain(query.trim());
  const rows = tab === 'notes'
    ? notes.filter(note => !wanted || plain(`${note.title} ${note.content}`).includes(wanted)).slice(0, 40).map(note => ({ url: `note:${note.id}`, noteId: note.id, title: note.title.trim() || studyNoteExcerpt(note.content, 60), text: studyNoteExcerpt(note.content, 120) }))
    : query.trim().length < 2 ? [] : found;
  return (
    <Modal open onClose={onClose} title={t('researchCanvasLinkTitle')} size="md">
      <div data-canvas-link-picker className="space-y-3">
        <div role="tablist" className="flex gap-1">
          {(['notes', 'sources'] as const).map(id => <button key={id} type="button" role="tab" aria-selected={tab === id} data-canvas-link-tab={id} onClick={() => setTab(id)} className={`rounded-lg px-3 py-1.5 text-sm ${tab === id ? 'bg-text/8 font-bold' : 'hover:bg-text/6'}`}>{t(id === 'notes' ? 'researchCanvasLinkNotes' : 'researchCanvasLinkSources')}</button>)}
        </div>
        <input type="search" autoFocus dir="auto" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('researchCanvasLinkSearch')} aria-label={t('researchCanvasLinkSearch')} className="h-10 w-full rounded-lg border border-subtle bg-surface px-3 text-sm outline-none focus:border-primary/50" />
        {rows.length ? <ul className="max-h-[45vh] overflow-y-auto">
          {rows.map((row, index) => <li key={`${row.url}-${index}`}><button type="button" data-canvas-link={row.url} onClick={() => onPick({ url: row.url, title: row.title, kind: 'noteId' in row ? 'note' : 'source', ...('noteId' in row ? { noteId: row.noteId as string } : {}) })} className="w-full rounded-lg px-3 py-2 text-start hover:bg-text/6">
            <span dir="auto" className="block truncate text-sm font-semibold">{row.title}</span>
            <span dir="auto" className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-muted">{row.text}</span>
          </button></li>)}
        </ul> : <p className="py-6 text-center text-sm text-muted">{t('researchCanvasLinkEmpty')}</p>}
      </div>
    </Modal>
  );
}
