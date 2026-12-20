'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  CornerDownRight,
  History,
  Link as LinkIcon,
  HelpCircle,
  X,
} from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { IconButton } from '../ui/Button';
import { ContextMenu } from '../ui/ContextMenu';
import { useOpenStudyLink, type LinkOpenOptions } from '../../utils/use-study-link';
import { NoteHistory } from './NoteHistory';
import { NoteManuscriptLinks } from './NoteManuscriptLinks';
import { KnowledgeTools } from './KnowledgeTools';
import { studyBacklinks, studyLinks, studyNoteExcerpt, type StudyNote } from '../../../shared/study-notes';

export interface NoteDetailsPaneProps {
  note: StudyNote;
  notes: StudyNote[];
  onOpenTarget: (target: string, options?: LinkOpenOptions) => void;
  onRefresh: () => void;
  onClose: () => void;
}

export const NoteDetailsPane: React.FC<NoteDetailsPaneProps> = ({
  note,
  notes,
  onOpenTarget,
  onRefresh,
  onClose,
}) => {
  const { t, dir } = useThemeLanguage();
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  const [activeTab, setActiveTab] = useState<'links' | 'history' | 'questions'>('links');

  const backlinks = studyBacklinks(notes, `note:${note.id}`);
  const outgoingLinks = [...new Map(studyLinks(note.content).map((link) => [link.target, link])).values()];

  return (
    <aside
      data-note-details-pane
      className="w-full flex-1 bg-surface flex flex-col min-h-0 select-text overflow-hidden"
      dir={dir}
    >
      {/* Pane Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-subtle bg-surface">
        <div className="flex items-center gap-2">
          <LinkIcon className="size-4 text-primary-text" />
          <h3 className="font-display font-bold text-sm text-main">{t('notesPanelDetails')}</h3>
        </div>

        <IconButton
          size="sm"
          label={t('close')}
          onClick={onClose}
        >
          <X className="size-4" />
        </IconButton>
      </div>

      {/* Internal Tabs */}
      <div className="shrink-0 flex border-b border-subtle bg-canvas/60 p-1 gap-1 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('links')}
          className={`flex-1 py-1.5 px-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'links'
              ? 'bg-surface text-main shadow-xs'
              : 'text-muted hover:text-main'
          }`}
        >
          <LinkIcon className="size-3.5" />
          <span>{t('studyLinkedNotes')}</span>
          {(backlinks.length > 0 || outgoingLinks.length > 0) && (
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-canvas text-muted tabular-nums">
              {backlinks.length + outgoingLinks.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex-1 py-1.5 px-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'history'
              ? 'bg-surface text-main shadow-xs'
              : 'text-muted hover:text-main'
          }`}
        >
          <History className="size-3.5" />
          <span>{t('waveHistory')}</span>
        </button>

        <button
          type="button"
          data-tab-questions
          onClick={() => setActiveTab('questions')}
          className={`flex-1 py-1.5 px-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'questions'
              ? 'bg-surface text-main shadow-xs'
              : 'text-muted hover:text-main'
          }`}
        >
          <HelpCircle className="size-3.5" />
          <span>{t('waveQuestions')}</span>
        </button>
      </div>

      {/* Pane Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5 text-xs break-words">
        {activeTab === 'links' && (
          <>
            {/* Incoming Backlinks */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-main flex items-center gap-1.5">
                  <CornerDownRight className="size-3.5 text-primary-text rtl:-scale-x-100" />
                  <span>{t('studyBacklinks')}</span>
                </h4>
                <span className="text-muted tabular-nums text-[11px]">{backlinks.length}</span>
              </div>

              {backlinks.length === 0 ? (
                <p className="text-muted text-[11px] py-1">{t('notesNoLinks')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {backlinks.map((link) => {
                    const target = `note:${link.id}`;
                    const onOpen = (opts: LinkOpenOptions) => onOpenTarget(target, opts);
                    return (
                      <ContextMenu as="li" tabIndex={-1} key={link.id} items={linkMenuItems(target, { onOpen })}>
                        <button
                          type="button"
                          {...linkHandlers(target, { onOpen })}
                          dir="auto"
                          className="w-full text-start p-2 rounded-lg bg-canvas hover:bg-canvas/80 border border-subtle transition-colors group cursor-pointer block"
                        >
                          <span className="block font-medium text-main group-hover:text-primary-text truncate">
                            {link.title || t('dashScratchpadGeneralNote')}
                          </span>
                          <span className="block text-[11px] text-muted truncate mt-0.5 line-clamp-1">
                            {studyNoteExcerpt(link.content, 80)}
                          </span>
                        </button>
                      </ContextMenu>
                    );
                  })}
                </ul>
              )}
            </section>

            <NoteManuscriptLinks note={note} />

            {/* Outgoing References */}
            <section className="space-y-2.5 border-t border-subtle/80 pt-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-main flex items-center gap-1.5">
                  <LinkIcon className="size-3.5 text-amber-500" />
                  <span>{t('studyReferences')}</span>
                </h4>
                <span className="text-muted tabular-nums text-[11px]">{outgoingLinks.length}</span>
              </div>

              {outgoingLinks.length === 0 ? (
                <p className="text-muted text-[11px] py-1">{t('notesNoLinks')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {outgoingLinks.map((link) => {
                    const onOpen = (opts: LinkOpenOptions) => onOpenTarget(link.target, opts);
                    return (
                      <ContextMenu as="li" tabIndex={-1} key={link.target} items={linkMenuItems(link.target, { onOpen })}>
                        <button
                          type="button"
                          {...linkHandlers(link.target, { onOpen })}
                          dir="auto"
                          className="w-full text-start p-2 rounded-lg bg-canvas hover:bg-canvas/80 border border-subtle transition-colors group cursor-pointer block"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium text-primary-text truncate group-hover:underline">
                              {link.label || link.target}
                            </span>
                          </div>
                          {link.relation && (
                            <span className="inline-block mt-1 text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary-text">
                              {link.relation}
                            </span>
                          )}
                        </button>
                      </ContextMenu>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        {activeTab === 'history' && (
          <div className="space-y-4">
            <NoteHistory id={note.id} onChanged={onRefresh} />
          </div>
        )}

        {activeTab === 'questions' && (
          <div className="space-y-4">
            <KnowledgeTools />
          </div>
        )}
      </div>
    </aside>
  );
};

/**
 * A small window over the note, opened from the note's ⋯ menu (2026-12-03): it replaces the side panel.
 * Escape or a click outside closes it.
 */
export function NoteDetailsPopover({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close.current(); };
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      // A menu or dialog opened from inside the window is portalled outside it; leave those alone.
      if (!target || ref.current?.contains(target) || (target instanceof Element && target.closest('[role=menu],[role=dialog]'))) return;
      close.current();
    };
    // Capture, so a handler that stops Escape further down cannot keep the window open.
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown);
    // Focus moves into the window, so Escape reaches it even when the note's editor had the keyboard. The menu that
    // opened it gives focus back to its button as it closes, so this waits for that first.
    // The note's editor can also take focus as it settles, so it is taken again a few times in the first moments,
    // unless the user has already moved it somewhere inside the window.
    const focus = () => { if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true }); };
    focus();
    const timers = [0, 60, 180, 400].map(ms => window.setTimeout(focus, ms));
    return () => { timers.forEach(t => window.clearTimeout(t)); window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', onDown); };
  }, []);
  return (
    <div
      ref={ref}
      data-note-details-popover
      role="dialog"
      aria-modal="false"
      tabIndex={-1}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close.current(); } }}
      className="absolute top-12 end-3 z-40 flex w-[min(22rem,calc(100%-1.5rem))] max-h-[min(34rem,calc(100%-4rem))] flex-col overflow-hidden rounded-xl border border-subtle bg-surface shadow-xl outline-none"
    >
      {children}
    </div>
  );
}
