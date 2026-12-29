'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { matchesKeyCode } from '../actions/shortcuts';
import {
  BookMarked,
  Clock,
  Highlighter,
  Info,
  Link2,
  Loader2,
  MessageSquarePlus,
  Quote,
  Trash2,
  User,
  Layers,
} from 'lucide-react';
import type { FeedItem, FeedKnowledgeAnchor } from '../../../shared/feed';
import { bookStudyTarget, matchesStudyQuery, studyLinkText } from '../../../shared/study-notes';
import { useWorkspace } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { StudyNoteContent } from '../notes/StudyNoteContent';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { searchCorpus } from '../../utils/corpus-lookup';
import { collectionKeys } from '../../utils/sunnah-collections';

interface AuthorBioCacheEntry {
  title: string;
  summary: string;
  url?: string;
}

const authorBioCache = new Map<string, AuthorBioCacheEntry | null>();

export function formatFeedTimestamp(totalSeconds: number | null | undefined): string {
  if (typeof totalSeconds !== 'number' || !Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00';
  const secs = Math.floor(totalSeconds);
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
}

interface FeedKnowledgeDrawerProps {
  item: FeedItem;
  author: string;
  isVideo: boolean;
  entries: FeedKnowledgeAnchor[];
  quoteDraft: string;
  noteDraft: string;
  saving: boolean;
  onChangeQuoteDraft: (val: string) => void;
  onChangeNoteDraft: (val: string) => void;
  onSaveKnowledge: (payload: {
    knowledgeType: 'highlight' | 'quote' | 'note';
    quotedText?: string;
    noteContent?: string;
    color?: string;
    anchorKind?: 'selection' | 'overview' | 'timestamp';
    timestampSeconds?: number | null;
  }) => Promise<void>;
  onDeleteKnowledge: (id: string) => Promise<void>;
  onReadVideoTimestamp: () => Promise<number | null>;
  onSeekVideoTimestamp: (seconds: number) => void;
  onOpenInBrowser: (url: string) => void;
}

type CorpusScope = 'quran' | 'sunnah' | 'albayan' | 'books' | 'notes';

export const FeedKnowledgeDrawer: React.FC<FeedKnowledgeDrawerProps> = ({
  item,
  author,
  isVideo,
  entries,
  quoteDraft,
  noteDraft,
  saving,
  onChangeQuoteDraft,
  onChangeNoteDraft,
  onSaveKnowledge,
  onDeleteKnowledge,
  onReadVideoTimestamp,
  onSeekVideoTimestamp,
  onOpenInBrowser,
}) => {
  const { t, lang, books } = useWorkspace();
  const [makingCards, setMakingCards] = useState(false);
  const [cardsMessage, setCardsMessage] = useState<string | null>(null);
  const handleMakeFlashcards = async () => {
    const api = window.electronAPI?.feed;
    if (!api) return;
    setMakingCards(true);
    setCardsMessage(null);
    try {
      const res = await api.makeFlashcards({ feedItemId: item.id, deckName: t('feedFlashcardsDeckName') });
      setCardsMessage(
        res.added > 0
          ? `${t('feedFlashcardsAdded', { count: res.added })} (${res.deckName})`
          : t('feedFlashcardsNone'),
      );
    } catch {
      setCardsMessage(t('studyActionFailed'));
    } finally {
      setMakingCards(false);
    }
  };
  const { notes: studyNotes } = useStudyNotes();
  const { openLink } = useOpenStudyLink();

  const overviewEntry = useMemo(
    // The newest one: older BagLib versions saved a new row on every edit.
    () => [...entries].reverse().find((e) => e.anchorKind === 'overview') ?? null,
    [entries],
  );
  const anchoredEntries = useMemo(
    () => entries.filter((e) => e.anchorKind !== 'overview'),
    [entries],
  );

  const [overviewDraft, setOverviewDraft] = useState(overviewEntry?.noteContent || '');
  const [overviewEdited, setOverviewEdited] = useState(false);

  // Author bio popover state
  const [bioOpen, setBioOpen] = useState(false);
  const [bioLoading, setBioLoading] = useState(false);
  const [bioData, setBioData] = useState<AuthorBioCacheEntry | null | undefined>(undefined);

  // Corpus search / slash linker state
  const [linkerOpen, setLinkerOpen] = useState(false);
  const [linkerTarget, setLinkerTarget] = useState<'note' | 'overview'>('note');
  const [linkerQuery, setLinkerQuery] = useState('');
  const [corpusBusy, setCorpusBusy] = useState(false);
  const [remoteCorpusResults, setRemoteCorpusResults] = useState<{ target: string; label: string; quote?: string }[]>([]);

  const activeOverviewText = overviewEdited ? overviewDraft : overviewEntry?.noteContent || '';

  const loadAuthorBio = useCallback(async () => {
    const cleanAuthor = author.trim();
    if (!cleanAuthor || typeof window === 'undefined') return;
    const cacheKey = `${lang}:${cleanAuthor.toLowerCase()}`;
    if (authorBioCache.has(cacheKey)) {
      setBioData(authorBioCache.get(cacheKey) ?? null);
      return;
    }
    setBioLoading(true);
    try {
      const api = window.electronAPI;
      if (api?.dictionaryWikipedia) {
        const card = await api.dictionaryWikipedia(cleanAuthor, lang);
        if (card && card.extract) {
          const entry: AuthorBioCacheEntry = {
            title: card.displayTitle || card.title || cleanAuthor,
            summary: card.extract,
            url: card.articleUrl,
          };
          authorBioCache.set(cacheKey, entry);
          setBioData(entry);
          return;
        }
      }
      if (api?.wikipediaSearch) {
        const searchRes = await api.wikipediaSearch(cleanAuthor, lang, 3);
        const first = searchRes.ok ? searchRes.items[0] : undefined;
        if (first) {
          const entry: AuthorBioCacheEntry = {
            title: first.title,
            summary: first.summary,
            url: first.url,
          };
          authorBioCache.set(cacheKey, entry);
          setBioData(entry);
          return;
        }
      }
      authorBioCache.set(cacheKey, null);
      setBioData(null);
    } catch {
      authorBioCache.set(cacheKey, null);
      setBioData(null);
    } finally {
      setBioLoading(false);
    }
  }, [author, lang]);

  // Slash parser for /quran /sunnah /albayan /books /notes
  const slashMatch = /^\/(quran|sunnah|albayan|books|notes)\b\s*/iu.exec(linkerQuery);
  const corpusScope: CorpusScope = (slashMatch?.[1]?.toLowerCase() as CorpusScope) || 'quran';
  const corpusKeyword = linkerQuery.replace(/^\/(quran|sunnah|albayan|books|notes)\b\s*/iu, '').trim();

  const localLinkerHits = useMemo(() => {
    if (corpusScope === 'books') {
      return books
        .filter((b) => matchesStudyQuery(`${b.title} ${b.author}`, corpusKeyword))
        .slice(0, 10)
        .map((b) => ({ target: bookStudyTarget(b), label: b.title }));
    }
    if (corpusScope === 'notes') {
      return studyNotes
        .filter((n) => matchesStudyQuery(`${n.title} ${n.content} ${n.aliases.join(' ')}`, corpusKeyword))
        .slice(0, 10)
        .map((n) => ({ target: `note:${n.id}`, label: n.title || n.content.slice(0, 64) }));
    }
    return [];
  }, [corpusScope, corpusKeyword, books, studyNotes]);

  useEffect(() => {
    if (!linkerOpen || (corpusScope !== 'quran' && corpusScope !== 'sunnah' && corpusScope !== 'albayan')) {
      return;
    }
    if (corpusKeyword.trim().length < 2) return;
    let alive = true;
    const timer = setTimeout(() => {
      setCorpusBusy(true);
      const kind = corpusScope === 'sunnah' ? 'hadith' : corpusScope === 'albayan' ? 'poem' : 'quran';
      void searchCorpus([kind], corpusKeyword, (id) => t(collectionKeys[id]), 8, 'hafs')
        .then((opts) => {
          if (!alive) return;
          setRemoteCorpusResults(
            opts.map((opt) => ({
              target: opt.target,
              label: opt.label,
              quote: opt.quote,
            })),
          );
        })
        .catch(() => {
          if (alive) setRemoteCorpusResults([]);
        })
        .finally(() => {
          if (alive) setCorpusBusy(false);
        });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [linkerOpen, corpusScope, corpusKeyword, t]);

  const displayedHits: { target: string; label: string; quote?: string }[] =
    corpusScope === 'books' || corpusScope === 'notes' ? localLinkerHits : corpusKeyword.trim().length >= 2 ? remoteCorpusResults : [];

  const insertCorpusLink = (snippet: string) => {
    if (linkerTarget === 'overview') {
      const next = activeOverviewText ? `${activeOverviewText}\n${snippet}` : snippet;
      setOverviewDraft(next);
      setOverviewEdited(true);
    } else {
      const next = noteDraft ? `${noteDraft}\n${snippet}` : snippet;
      onChangeNoteDraft(next);
    }
    setLinkerOpen(false);
  };

  const handleTimestampNote = useCallback(async () => {
    const secs = await onReadVideoTimestamp();
    const stamp = secs ?? 0;
    const text = noteDraft.trim() || `[${formatFeedTimestamp(stamp)}]`;
    await onSaveKnowledge({
      knowledgeType: 'note',
      quotedText: quoteDraft.trim() || undefined,
      noteContent: text,
      anchorKind: 'timestamp',
      timestampSeconds: stamp,
    });
  }, [onReadVideoTimestamp, noteDraft, quoteDraft, onSaveKnowledge]);

  // Support Alt+T shortcut for instant timestamp note when drawer is open on a YouTube video
  useEffect(() => {
    if (!isVideo) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.altKey && matchesKeyCode(ev, 't')) {
        ev.preventDefault();
        void handleTimestampNote();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVideo, handleTimestampNote]);

  return (
    <aside
      aria-label={t('feedKnowledgeTitle')}
      className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-is border-border bg-surface/75 p-3 flex flex-col gap-3 min-h-0 overflow-y-auto"
    >
      {/* Header + Author Bio Trigger */}
      <div className="space-y-2 border-b border-border pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
            {t('feedKnowledgeTitle')}
          </span>
          <button
            type="button"
            onClick={() => {
              setLinkerTarget('note');
              setLinkerOpen((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2 py-1 text-[11px] font-semibold text-primary-text hover:border-primary cursor-pointer"
          >
            <Link2 className="w-3 h-3" />
            <span>{t('feedLinkResourceBtn')}</span>
          </button>
        </div>

        {author && (
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                const next = !bioOpen;
                setBioOpen(next);
                if (next && bioData === undefined) void loadAuthorBio();
              }}
              onMouseEnter={() => {
                if (bioData === undefined && !bioLoading) void loadAuthorBio();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-canvas/70 border border-border px-2.5 py-1 text-xs font-semibold text-text hover:border-primary cursor-pointer max-w-full"
            >
              <User className="w-3.5 h-3.5 text-primary-text shrink-0" />
              <span className="truncate" dir="auto">{author}</span>
              <Info className="w-3 h-3 text-text-muted shrink-0" />
            </button>

            {bioOpen && (
              <div
                role="region"
                aria-label={author}
                className="mt-1.5 rounded-xl border border-border bg-canvas p-2.5 shadow-md text-xs space-y-1.5 text-start"
              >
                {bioLoading ? (
                  <div className="flex items-center gap-1.5 text-text-muted">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('feedAuthorBioLoading')}</span>
                  </div>
                ) : bioData ? (
                  <>
                    <div className="font-bold text-text" dir="auto">{bioData.title}</div>
                    <p className="text-text-muted leading-relaxed" dir="auto">{bioData.summary}</p>
                    {bioData.url && (
                      <button
                        type="button"
                        onClick={() => onOpenInBrowser(bioData.url!)}
                        className="text-[11px] font-semibold text-primary-text hover:underline cursor-pointer"
                      >
                        {t('feedOpenInInternalBrowser')}
                      </button>
                    )}
                  </>
                ) : (
                  <p className="text-text-muted">{t('feedAuthorBioUnavailable')}</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inline Connected Corpus Linker */}
      {linkerOpen && (
        <div className="rounded-xl border border-primary/30 bg-canvas p-2.5 space-y-2 text-start">
          <div className="flex flex-wrap gap-1">
            {(['quran', 'sunnah', 'albayan', 'books', 'notes'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setLinkerQuery(`/${s} ${corpusKeyword}`)}
                dir="ltr"
                className={`rounded px-2 py-0.5 text-[11px] font-bold cursor-pointer ${
                  corpusScope === s
                    ? 'bg-primary text-white'
                    : 'bg-surface-raised text-text-muted hover:text-text'
                }`}
              >
                /{s}
              </button>
            ))}
          </div>

          <input
            type="text"
            dir="auto"
            value={linkerQuery}
            onChange={(e) => setLinkerQuery(e.target.value)}
            placeholder={t('feedLinkSearchPlaceholder')}
            className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
          />

          <div className="max-h-36 overflow-y-auto space-y-1">
            {corpusBusy ? (
              <div className="flex items-center gap-1.5 text-xs text-text-muted p-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t('feedExtractRefreshing')}</span>
              </div>
            ) : displayedHits.length === 0 ? (
              <p className="text-[11px] text-text-muted p-1">{t('feedKnowledgeEmpty')}</p>
            ) : (
              displayedHits.map((hit) => (
                <button
                  key={hit.target}
                  type="button"
                  onClick={() => insertCorpusLink(hit.quote || studyLinkText(hit.target, hit.label))}
                  dir="auto"
                  className="w-full text-start rounded-lg px-2 py-1 text-xs text-text hover:bg-surface-raised cursor-pointer truncate"
                >
                  {hit.label}
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Whole-Source Overview Card */}
      <div className="rounded-xl border border-border bg-canvas/60 p-2.5 space-y-2 text-start">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-text">
            <BookMarked className="w-3.5 h-3.5 text-primary-text shrink-0" />
            <span>{t('feedOverviewTitle')}</span>
          </span>
          <button
            type="button"
            disabled={saving || !activeOverviewText.trim()}
            onClick={() =>
              void onSaveKnowledge({
                knowledgeType: 'note',
                noteContent: activeOverviewText.trim(),
                anchorKind: 'overview',
              }).then(() => setOverviewEdited(false))
            }
            className="rounded-lg bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary-text hover:bg-primary/25 disabled:opacity-40 cursor-pointer"
          >
            {t('feedOverviewSave')}
          </button>
        </div>

        <textarea
          rows={2}
          dir="auto"
          value={activeOverviewText}
          onChange={(e) => {
            setOverviewDraft(e.target.value);
            setOverviewEdited(true);
          }}
          placeholder={t('feedOverviewPlaceholder')}
          className="w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-text focus:outline-none focus:border-primary resize-none"
        />
      </div>

      {/* Anchored Selection / Note / YouTube Timestamp Composer */}
      <div className="space-y-2">
        <textarea
          rows={2}
          dir="auto"
          data-feed-knowledge-quote
          value={quoteDraft}
          onChange={(e) => onChangeQuoteDraft(e.target.value)}
          placeholder={t('feedKnowledgeQuotePlaceholder')}
          className="w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-xs text-text focus:outline-none focus:border-primary resize-none"
        />

        <textarea
          rows={2}
          dir="auto"
          value={noteDraft}
          onChange={(e) => {
            const v = e.target.value;
            onChangeNoteDraft(v);
            if (/^\/(quran|sunnah|albayan|books|notes)/i.test(v)) {
              setLinkerTarget('note');
              setLinkerQuery(v);
              setLinkerOpen(true);
            }
          }}
          placeholder={t('feedKnowledgeNotePlaceholder')}
          className="w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-xs text-text focus:outline-none focus:border-primary resize-none"
        />

        {isVideo && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleTimestampNote()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{t('feedNoteAtTimestamp')}</span>
          </button>
        )}

        <div className="grid grid-cols-3 gap-1">
          <button
            data-feed-knowledge-save-highlight
            type="button"
            disabled={saving}
            onClick={() =>
              void onSaveKnowledge({
                knowledgeType: 'highlight',
                quotedText: quoteDraft.trim(),
                noteContent: noteDraft.trim() || undefined,
                color: 'amber',
              })
            }
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 cursor-pointer"
          >
            <Highlighter className="w-3 h-3" />
            <span>{t('feedKnowledgeSaveHighlight')}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void onSaveKnowledge({
                knowledgeType: 'quote',
                quotedText: quoteDraft.trim(),
                noteContent: noteDraft.trim() || undefined,
              })
            }
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-surface-raised py-1.5 text-[11px] font-bold text-text cursor-pointer"
          >
            <Quote className="w-3 h-3" />
            <span>{t('feedKnowledgeSaveQuote')}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void onSaveKnowledge({
                knowledgeType: 'note',
                quotedText: quoteDraft.trim() || undefined,
                noteContent: noteDraft.trim(),
              })
            }
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-primary py-1.5 text-[11px] font-bold text-white cursor-pointer"
          >
            <MessageSquarePlus className="w-3 h-3" />
            <span>{t('feedKnowledgeSaveNote')}</span>
          </button>
        </div>
      </div>

      {/* KEY-618: turn this article's highlights and notes into review cards */}
      {entries.length > 0 && (
        <div className="space-y-1 pt-2 border-t border-border">
          <button
            type="button"
            data-feed-make-flashcards
            disabled={makingCards}
            onClick={() => void handleMakeFlashcards()}
            title={t('feedMakeFlashcardsHint')}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-text hover:bg-primary/20 disabled:opacity-50 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{t('feedMakeFlashcards')}</span>
          </button>
          {cardsMessage && (
            <p role="status" data-feed-flashcards-result className="text-[11px] text-text-muted text-start">{cardsMessage}</p>
          )}
        </div>
      )}

      {/* Saved Highlights, Quotes & Timestamped Notes */}
      <div className="flex-1 space-y-2 pt-2 border-t border-border">
        {anchoredEntries.length === 0 ? (
          <p className="text-xs text-text-muted leading-relaxed">{t('feedKnowledgeEmpty')}</p>
        ) : (
          anchoredEntries.map((entry) => (
            <div
              key={entry.id}
              data-feed-item-id={item.id}
              className="rounded-xl border border-border bg-canvas/70 p-2.5 space-y-1.5 text-start"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-primary-text">
                    {t(entry.knowledgeType === 'highlight' ? 'feedSelHighlight' : entry.knowledgeType === 'quote' ? 'feedSelQuote' : 'feedSelNote')}
                  </span>
                  {typeof entry.timestampSeconds === 'number' && (
                    <button
                      type="button"
                      onClick={() => onSeekVideoTimestamp(entry.timestampSeconds!)}
                      title={t('feedSeekTimestamp')}
                      className="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300 hover:bg-red-500/25 cursor-pointer"
                    >
                      <Clock className="w-2.5 h-2.5" />
                      <span>[{formatFeedTimestamp(entry.timestampSeconds)}]</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  aria-label={t('feedDeleteKnowledgeAria')}
                  onClick={() => void onDeleteKnowledge(entry.id)}
                  className="rounded p-0.5 text-text-muted hover:text-danger cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>

              {entry.quotedText && (
                <blockquote dir="auto" className="text-xs italic text-text border-is-2 border-amber-500 ps-2">
                  {entry.quotedText}
                </blockquote>
              )}

              {entry.noteContent && (
                <div className="text-xs text-text-muted leading-relaxed">
                  <StudyNoteContent
                    content={entry.noteContent}
                    notes={studyNotes}
                    onOpen={openLink}
                    t={t}
                  />
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </aside>
  );
};
