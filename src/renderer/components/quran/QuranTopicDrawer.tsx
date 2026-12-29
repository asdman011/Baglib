'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Layers, Search, X, BookOpen, ExternalLink } from 'lucide-react';
import type { QuranTopic, QuranTopicList } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { quranHtmlText } from './QuranRichText';
import { quranWikiUrl } from '../../../shared/quran-structure';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
const LIST_STEP = 60;

export function QuranTopicDrawer({
  topics,
  activeTopic,
  onSelectTopic,
  onClearTopic,
  onSelectAyah,
  onClose,
  t,
  lang,
  dir,
  onSearch,
  onLoadTopics,
  onListTopics,
}: {
  topics: QuranTopic[];
  activeTopic: QuranTopic | null;
  onSelectTopic: (topic: QuranTopic) => void;
  onClearTopic?: () => void;
  onSelectAyah: (surah: number, ayah: number) => void;
  onClose: () => void;
  t: Translate;
  lang: 'ar' | 'en';
  dir: 'rtl' | 'ltr';
  onSearch?: (query: string) => Promise<QuranTopic[]>;
  onLoadTopics?: (ids: number[]) => Promise<QuranTopic[]>;
  onListTopics?: (query: { text: string; limit: number }) => Promise<QuranTopicList>;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<QuranTopic[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [most, setMost] = useState(LIST_STEP);
  const [browseList, setBrowseList] = useState<{ query: string; data: QuranTopicList | null; failed?: boolean } | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const number = (value: number) => new Intl.NumberFormat(lang).format(value);

  const [previousTopicQuery, setPreviousTopicQuery] = useState<readonly unknown[] | null>(null);
  const inputsTopicQuery = [searchQuery, onSearch, onListTopics];
  if (previousTopicQuery === null || inputsTopicQuery.some((value, index) => !Object.is(value, previousTopicQuery[index]))) {
    setPreviousTopicQuery(inputsTopicQuery);
    setMost(LIST_STEP);
    if (!searchQuery.trim() || !onSearch || onListTopics) { setSearchResults([]); setIsSearching(false); } else setIsSearching(true);
  }
  useEffect(() => {
    if (onListTopics || !searchQuery.trim() || !onSearch) {
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      void onSearch(searchQuery.trim()).then(results => {
        if (alive) {
          setSearchResults(results);
          setIsSearching(false);
        }
      }).catch(() => {
        if (alive) setIsSearching(false);
      });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [searchQuery, onSearch, onListTopics]);

  const trimmedQuery = searchQuery.trim();
  const browseKey = `${trimmedQuery}|${most}`;
  useEffect(() => {
    if (!onListTopics) return;
    let alive = true;
    const timer = setTimeout(() => {
      void onListTopics({ text: trimmedQuery, limit: Math.min(200, most) })
        .then(data => { if (alive) setBrowseList({ query: browseKey, data }); })
        .catch(() => { if (alive) setBrowseList({ query: browseKey, data: null, failed: true }); });
    }, trimmedQuery ? 200 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [onListTopics, trimmedQuery, most, browseKey]);

  const displayTopic = activeTopic || (topics.length > 0 ? topics[0] : null);
  const topicName = (topic: { name: string; arabicName: string | null }) => lang === 'ar' && topic.arabicName ? topic.arabicName : topic.name;
  const openListedTopic = async (item: QuranTopicList['topics'][number]) => {
    if (!onLoadTopics) return;
    setOpeningId(item.topicId);
    try {
      const loaded = await onLoadTopics([item.topicId]);
      if (loaded[0]) {
        onSelectTopic(loaded[0]);
        setSearchQuery('');
      }
    } catch { /* keep list open on load error */ }
    finally { setOpeningId(null); }
  };
  const parentId = displayTopic ? displayTopic.parentId ?? displayTopic.thematicParentId ?? displayTopic.ontologyParentId : null;
  const linkedKey = displayTopic ? JSON.stringify([parentId, displayTopic.relatedTopics]) : '';
  const [linked, setLinked] = useState<{ key: string; topics: QuranTopic[] }>({ key: '', topics: [] });
  useEffect(() => {
    if (!linkedKey || !onLoadTopics) return;
    const [parent, related] = JSON.parse(linkedKey) as [number | null, number[]];
    const ids = [...(parent ? [parent] : []), ...related];
    if (!ids.length) return;
    let alive = true;
    void onLoadTopics(ids.slice(0, 100)).then(result => { if (alive) setLinked({ key: linkedKey, topics: result }); }).catch(() => {});
    return () => { alive = false; };
  }, [linkedKey, onLoadTopics]);
  const linkedTopics = linked.key === linkedKey ? linked.topics : [];
  const parentTopic = linkedTopics.find(topic => topic.topicId === parentId);
  const relatedTopics = linkedTopics.filter(topic => displayTopic?.relatedTopics.includes(topic.topicId));
  const wikiUrl = displayTopic ? quranWikiUrl(displayTopic.wikiLink) : null;

  return (
    <aside
      aria-label={t('quranTopics')}
      data-quran-topic-drawer
      dir={dir}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}
      className="absolute inset-y-0 end-0 z-50 w-full sm:w-96 md:w-[440px] bg-surface/95 backdrop-blur-md border-s border-subtle shadow-2xl flex flex-col transition-transform duration-300"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 p-4 border-b border-subtle">
        <div className="flex min-w-0 items-center gap-2.5">
          {displayTopic && onListTopics && onClearTopic ? (
            <button
              type="button"
              data-quran-topics-back
              onClick={onClearTopic}
              className="cursor-pointer rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"
              title={t('quranAllSubjects')}
              aria-label={t('quranAllSubjects')}
            >
              <ArrowLeft className="size-4 rtl:rotate-180" />
            </button>
          ) : (
            <div className="flex items-center justify-center size-8 shrink-0 rounded-lg bg-primary/10 text-primary-text">
              <Layers className="size-4" />
            </div>
          )}
          <h2 dir="auto" className="truncate text-sm font-semibold text-text">
            {displayTopic ? topicName(displayTopic) : t('quranAllSubjects')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main transition-colors focus-visible:outline-2 focus-visible:outline-focus"
          title={t('quranClosePanel')}
          aria-label={t('quranClosePanel')}
        >
          <X className="size-5" />
        </button>
      </div>

      {/* Search Bar */}
      {(onListTopics || onSearch) && (
        <div className="p-3 border-b border-subtle bg-canvas/50">
          <div className="relative">
            <Search className="absolute start-3 top-2.5 size-4 text-muted pointer-events-none" />
            <input
              type="search"
              data-quran-topic-search
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t('quranFindSubject')}
              aria-label={t('quranFindSubject')}
              dir="auto"
              className="w-full rounded-xl border border-subtle bg-surface pe-3 ps-9 py-2 text-xs text-text placeholder:text-muted focus:outline-none focus-visible:outline-2 focus-visible:outline-focus"
            />
          </div>
        </div>
      )}

      {/* Main Content Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* QRN-05: show all subjects with their counts before typing, and filter live when typing */}
        {onListTopics && (!displayTopic || trimmedQuery) ? (
          <div data-quran-all-subjects>
            {!browseList ? (
              <p role="status" className="py-4 text-center text-xs text-muted">{t('quranLoading')}</p>
            ) : browseList.failed || !browseList.data ? (
              <p role="alert" className="py-4 text-center text-xs text-muted">{t('quranReaderError')}</p>
            ) : browseList.data.topics.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">{t(trimmedQuery ? 'quranNothingFound' : 'quranNoTopics')}</p>
            ) : (
              <div className="space-y-0.5">
                {browseList.data.topics.map(item => (
                  <button
                    key={item.topicId}
                    type="button"
                    data-quran-all-subject={item.topicId}
                    disabled={openingId === item.topicId}
                    onClick={() => void openListedTopic(item)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-start text-sm leading-relaxed text-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
                  >
                    <span dir="auto" className="min-w-0 flex-1 truncate">{topicName(item)}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted">{number(item.count)}</span>
                  </button>
                ))}
                {browseList.data.total > browseList.data.topics.length && (
                  most < 200 ? (
                    <button
                      type="button"
                      data-quran-all-subjects-more
                      onClick={() => setMost(before => before + LIST_STEP)}
                      className="mt-2 w-full cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-primary-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      {t('quranSubjectsMore', { count: number(browseList.data.total - browseList.data.topics.length) })}
                    </button>
                  ) : (
                    <p className="px-3 py-2 text-xs text-muted">
                      {t('quranSubjectsSearch', { count: number(browseList.data.total - browseList.data.topics.length) })}
                    </p>
                  )
                )}
              </div>
            )}
          </div>
        ) : searchQuery.trim() ? (
          <div>
            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
              {t('quranSearchCount', { count: searchResults.length })}
            </h3>
            {searchResults.length === 0 && !isSearching && (
              <p className="text-xs text-muted py-4 text-center">{t('quranNoAyahs')}</p>
            )}
            <div className="space-y-2">
              {searchResults.map(topic => (
                <button
                  key={topic.topicId}
                  type="button"
                  onClick={() => {
                    onSelectTopic(topic);
                    setSearchQuery('');
                  }}
                  className="w-full text-start p-3 rounded-xl border border-subtle bg-surface hover:border-emerald-500/50 hover:bg-emerald-500/5 transition-all"
                >
                  <div className="flex justify-between items-center gap-2">
                    <span dir="auto" className="text-sm font-medium text-text">{topic.name}</span>
                    {topic.arabicName && (
                      <span dir="rtl" className="font-reading text-base text-emerald-600 dark:text-emerald-400">
                        {topic.arabicName}
                      </span>
                    )}
                  </div>
                  {topic.description && (
                    <p dir="auto" className="text-xs text-muted line-clamp-2 mt-1">{quranHtmlText(topic.description)}</p>
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Multiple topics selector pills if more than 1 topic */}
            {topics.length > 1 && (
              <div className="flex flex-wrap gap-1.5 pb-2 border-b border-subtle">
                {topics.map(topic => {
                  const isActive = displayTopic?.topicId === topic.topicId;
                  return (
                    <button
                      key={topic.topicId}
                      type="button"
                      onClick={() => onSelectTopic(topic)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                        isActive
                          ? 'bg-primary text-primary-contrast border-primary shadow-xs'
                          : 'bg-surface border-subtle text-text hover:bg-pale-sky-500/10'
                      }`}
                    >
                      {topicName(topic)}
                    </button>
                  );
                })}
              </div>
            )}

            {displayTopic ? (
              <div className="space-y-4">
                {/* Topic Header Card */}
                <div className="rounded-xl border border-subtle bg-surface p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 dir="auto" className="text-base font-bold text-text">{displayTopic.name}</h3>
                    {displayTopic.arabicName && (
                      <span dir="rtl" className="font-reading text-xl text-emerald-600 dark:text-emerald-400">
                        {displayTopic.arabicName}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {displayTopic.thematic && (
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 font-medium border border-amber-500/20">
                        {t('quranTopicThematic')}
                      </span>
                    )}
                    {displayTopic.ontology && (
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300 font-medium border border-blue-500/20">
                        {t('quranTopicOntology')}
                      </span>
                    )}
                  </div>
                  {displayTopic.description && (
                    <p dir="auto" className="text-xs text-text/85 leading-relaxed pt-2 border-t border-subtle">
                      {quranHtmlText(displayTopic.description)}
                    </p>
                  )}
                  {wikiUrl && (
                    <button type="button" onClick={() => void window.electronAPI?.openExternal?.(wikiUrl)} className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 hover:underline">
                      <ExternalLink className="size-3.5" />
                      <span>{t('quranTopicWiki')}</span>
                    </button>
                  )}
                </div>

                {parentTopic && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">{t('quranTopicParent')}</h4>
                    <button type="button" dir="auto" onClick={() => onSelectTopic(parentTopic)} className="text-xs px-2.5 py-1 rounded-lg border border-subtle bg-surface hover:bg-pale-sky-500/10">{topicName(parentTopic)}</button>
                  </div>
                )}

                {relatedTopics.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">{t('quranTopicRelated')}</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {relatedTopics.map(topic => <button key={topic.topicId} type="button" dir="auto" onClick={() => onSelectTopic(topic)} className="text-xs px-2.5 py-1 rounded-lg border border-subtle bg-surface hover:bg-pale-sky-500/10">{topicName(topic)}</button>)}
                    </div>
                  </div>
                )}

                {/* Related Ayahs List */}
                {displayTopic.ayahs.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                      {t('quranRelatedAyahs', { count: displayTopic.ayahs.length })}
                    </h4>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {displayTopic.ayahs.map(loc => (
                        <button
                          key={`${loc.surah}:${loc.ayah}`}
                          type="button"
                          onClick={() => onSelectAyah(loc.surah, loc.ayah)}
                          className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-subtle bg-surface hover:bg-emerald-500/10 hover:border-emerald-500/40 text-xs text-text transition-all"
                          title={t('quranJumpToAyah')}
                         aria-label={t('quranJumpToAyah')}>
                          <BookOpen className="size-3 text-muted" />
                          <span dir="ltr">{loc.surah}:{loc.ayah}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted py-6 text-center">{t('quranNoTopics')}</p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
