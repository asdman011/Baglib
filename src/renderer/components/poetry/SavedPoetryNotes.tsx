'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { List, NotebookPen } from 'lucide-react';
import { studyLinks, type StudyNote } from '../../../shared/study-notes';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { openPoetryReference } from '../../utils/poetry-navigation';
import { passageNote } from '../actions/passage-actions';
import type { PoetryDetail, PoetrySavedItem } from '../../../shared/types/poetry';
import {
  displaySavedPoetryItem,
  displayStudyPoetryNote,
  verseRangeNumbers,
  type DisplayedPoetryNote,
} from './poetry-notes-display';

export function SavedPoetryNotes({ poem }: { poem?: PoetryDetail }) {
  const { t, lang } = useThemeLanguage();
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [failed, setFailed] = useState(false);
  const [items, setItems] = useState<PoetrySavedItem[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [legacyLimit, setLegacyLimit] = useState(40);
  const [loading, setLoading] = useState(false);
  const [showAll, setShowAll] = useState(!poem);

  const paired = poem ? poem.language === 'ar' && poem.layout_type === 'bayt' : true;

  const open = (target: string) => {
    const [, , poemId, from, to] = target.split(':');
    openPoetryReference({ poemId: +poemId, from: +from, to: +to });
  };

  const more = async () => {
    if (loading) return;
    setLoading(true);
    try {
      if (next !== null) {
        const result = await window.electronAPI.poetry.saved(next);
        if (!result.ok) throw new Error(result.error);
        setItems(previous => [...previous, ...result.data.items]);
        setNext(result.data.next);
      }
      setLegacyLimit(value => value + 40);
    } catch { setFailed(true); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.electronAPI.studyNotes.list()
        .then(all => {
          if (alive) {
            setNotes(all.filter(note => studyLinks(note.content).some(link => link.target.startsWith('poetry:ashaar:'))));
          }
        })
        .catch(() => { if (alive) setFailed(true); });
      void window.electronAPI.poetry.saved()
        .then(result => {
          if (!alive) return;
          if (result.ok) { setItems(result.data.items); setNext(result.data.next); }
          else setFailed(true);
        })
        .catch(() => { if (alive) setFailed(true); });
    };
    load();
    window.addEventListener('baglib:notes-changed', load);
    return () => { alive = false; window.removeEventListener('baglib:notes-changed', load); };
  }, []);

  const allDisplayed = useMemo<DisplayedPoetryNote[]>(() => {
    const fromSaved = items.map(displaySavedPoetryItem);
    const fromStudy = notes
      .slice(0, legacyLimit)
      .map(note => displayStudyPoetryNote(note, poem?.id))
      .filter((entry): entry is DisplayedPoetryNote => entry !== null);
    return [...fromSaved, ...fromStudy];
  }, [items, notes, legacyLimit, poem?.id]);

  const displayed = useMemo(() => {
    if (!poem || showAll) return allDisplayed;
    return allDisplayed.filter(entry => entry.poemId === poem.id);
  }, [allDisplayed, poem, showAll]);

  const poemTarget = poem ? `poetry:ashaar:${poem.id}:0:0` : '';
  const poemLabel = poem ? [poem.poet_name, poem.title].filter(Boolean).join(' — ') : '';

  const verseBadge = (entry: DisplayedPoetryNote) => {
    const isThisPoemPaired = poem && entry.poemId === poem.id ? paired : true;
    const { start, end } = verseRangeNumbers(entry.from, entry.to, isThisPoemPaired);
    const versePart = start === end
      ? t('bayanVerseLabel', { number: start.toLocaleString(lang) })
      : t('bayanVersesRangeLabel', { from: start.toLocaleString(lang), to: end.toLocaleString(lang) });
    const kindPart = entry.kind === 'note' && entry.userWords ? t('bayanNote') : t('bayanSavedBadge');
    return `${versePart} · ${kindPart}`;
  };

  return (
    <aside aria-label={t('bayanSavedVerses')} data-poetry-saved-notes className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-main">
          {poem && !showAll ? t('bayanNotesInThisPoem') : t('bayanNotesAllPoems')}
        </h2>
        {poem && (
          <button
            type="button"
            data-poetry-write-note
            onClick={() => passageNote(poemTarget, poemLabel)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-main hover:bg-surface-raised"
          >
            <NotebookPen size={13} aria-hidden="true" />
            <span>{t('bayanWriteNote')}</span>
          </button>
        )}
      </div>
      {failed && <p role="alert" className="text-sm text-danger">{t('bayanUnavailable')}</p>}
      {!displayed.length && !failed && (
        <p className="py-4 text-center text-sm text-muted">
          {poem && !showAll ? t('bayanNoNotesInPoem') : t('bayanNoSavedVerses')}
        </p>
      )}
      <div className="space-y-2.5">
        {displayed.map(entry => {
          const isNote = entry.kind === 'note' && Boolean(entry.userWords);
          return (
            <button
              type="button"
              key={`${entry.source}:${entry.id}`}
              data-poetry-note-card
              onClick={() => open(entry.reference)}
              className={`block w-full rounded-xl border border-subtle border-s-2 bg-surface p-3 text-start transition-colors hover:bg-surface-raised ${isNote ? 'border-s-primary' : 'border-s-citation'}`}
            >
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-muted">
                <span>{verseBadge(entry)}</span>
                {showAll && entry.poemLabel && (
                  <span dir="auto" className="truncate font-medium text-citation">{entry.poemLabel}</span>
                )}
              </span>
              {entry.verseLines.length > 0 && (
                <span
                  dir={poem?.language === 'en' && entry.poemId === poem.id ? 'ltr' : 'rtl'}
                  className="block space-y-0.5 font-reading text-base leading-[2] text-main"
                >
                  {entry.verseLines.slice(0, 4).map((line, index) => (
                    <span key={index} className="block">{line}</span>
                  ))}
                </span>
              )}
              {entry.userWords && (
                <span dir="auto" className={`block line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-muted ${entry.verseLines.length > 0 ? 'mt-2 border-t border-subtle/60 pt-1.5' : ''}`}>
                  {entry.userWords}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {(next !== null || notes.length > legacyLimit) && showAll && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={loading}
            onClick={() => void more()}
            className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-main hover:bg-surface-raised"
          >
            {t('bayanMore')}
          </button>
        </div>
      )}
      {poem && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            data-poetry-notes-scope-toggle
            onClick={() => setShowAll(value => !value)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-muted hover:bg-surface hover:text-main"
          >
            <List size={14} aria-hidden="true" />
            <span>{showAll ? t('bayanNotesInThisPoem') : t('bayanNotesAllPoems')}</span>
          </button>
        </div>
      )}
    </aside>
  );
}
