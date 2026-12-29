'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { SunnahCollectionId, SunnahSearchHit } from '../../../shared/types/sunnah';
import { collectionKeys } from '../../utils/sunnah-collections';
import type { SunnahTranslate } from './SunnahChapterView';
import { normalizeSunnahSearch } from '../../libs/sunnah/text';
import { pickSunnahHitSnippet } from './sunnah-search-excerpt';
import type { TranslationKey } from '../../translations';
import { selectPluralCategory } from '../../../shared/count-format';

export type SunnahSearchScope = 'all' | 'collection' | 'chapter';
export interface SunnahSearchTarget { collection: SunnahCollectionId; chapter: number; hadith: string }

function countKey(base: 'sunnahSearchCountInBook' | 'sunnahSearchCountInCollection' | 'sunnahSearchCountInAll' | 'sunnahFoundInCollection' | 'sunnahFoundInAll', count: number, lang: string): TranslationKey {
  const form = selectPluralCategory(count, lang === 'ar' ? 'ar' : 'en');
  return `${base}${form === 'zero' ? 'Other' : form[0].toUpperCase() + form.slice(1)}` as TranslationKey;
}

interface SearchState {
  key: string;
  loading: boolean;
  failed: boolean;
  limited: boolean;
  hits: SunnahSearchHit[];
  elsewhereCollection: number | null;
  elsewhereAll: number | null;
}

export function SunnahSearch({ query, scope, collection, chapter, chapterTitle, lang = 'en', t, onOpen, onScopeChange, onClearQuery }: {
  query: string;
  scope: SunnahSearchScope;
  collection?: SunnahCollectionId;
  chapter?: number;
  chapterTitle?: string;
  lang?: 'ar' | 'en';
  t: SunnahTranslate;
  onOpen: (target: SunnahSearchTarget) => void;
  onScopeChange?: (scope: SunnahSearchScope) => void;
  onClearQuery?: () => void;
}) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<SearchState>({
    key: '',
    loading: false,
    failed: false,
    limited: false,
    hits: [],
    elsewhereCollection: null,
    elsewhereAll: null,
  });
  const key = JSON.stringify([query, scope, collection, chapter, retry]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const search = async () => {
        const terms = normalizeSunnahSearch(query).split(' ').filter(Boolean);
        if (!terms.length) {
          setState({ key, loading: false, failed: false, limited: false, hits: [], elsewhereCollection: null, elsewhereAll: null });
          return;
        }
        setState({ key, loading: true, failed: false, limited: false, hits: [], elsewhereCollection: null, elsewhereAll: null });
        const catalog = await window.electronAPI.sunnah.catalog();
        if (!catalog.ok || !catalog.data) throw new Error('Corpus unavailable');
        if (catalog.data.research && window.electronAPI.sunnah.search) {
          const result = await window.electronAPI.sunnah.search({
            text: query,
            collection: scope === 'all' ? undefined : collection,
            chapter: scope === 'chapter' ? chapter : undefined,
          });
          if (!result.ok) throw new Error('Search unavailable');
          let elsewhereCollection: number | null = null;
          let elsewhereAll: number | null = null;
          if (result.data.length === 0 && scope === 'chapter' && collection) {
            const colResult = await window.electronAPI.sunnah.search({ text: query, collection });
            if (colResult.ok) elsewhereCollection = colResult.data.length;
            if (elsewhereCollection === 0) {
              const allResult = await window.electronAPI.sunnah.search({ text: query });
              if (allResult.ok) elsewhereAll = allResult.data.length;
            }
          } else if (result.data.length === 0 && scope === 'collection') {
            const allResult = await window.electronAPI.sunnah.search({ text: query });
            if (allResult.ok) elsewhereAll = allResult.data.length;
          }
          if (!cancelled) {
            setState({
              key,
              loading: false,
              failed: false,
              limited: result.data.length > 200,
              hits: result.data.slice(0, 200),
              elsewhereCollection,
              elsewhereAll,
            });
          }
          return;
        }
        const hits: SunnahSearchHit[] = [];
        for (const selected of catalog.data.collections) {
          if (scope !== 'all' && selected.id !== collection) continue;
          for (const summary of selected.chapters) {
            if (cancelled) return;
            if (scope === 'chapter' && summary.number !== chapter) continue;
            const response = await window.electronAPI.sunnah.chapter(selected.id, summary.number);
            if (!response.ok) throw new Error('Chapter unavailable');
            for (const hadith of response.data.hadiths) {
              const text = normalizeSunnahSearch([
                hadith.number, hadith.text.ar.full, hadith.text.ar.isnad, hadith.text.ar.matn,
                hadith.text.en.full, hadith.text.en.isnad, hadith.text.en.matn,
                hadith.section.title.ar, hadith.section.title.en,
              ].join(' '));
              if (terms.every(term => text.includes(term))) hits.push({ chapter: response.data, hadith });
              if (hits.length > 200) break;
            }
            if (hits.length > 200) break;
          }
          if (hits.length > 200) break;
        }
        if (!cancelled) {
          setState({
            key,
            loading: false,
            failed: false,
            limited: hits.length > 200,
            hits: hits.slice(0, 200),
            elsewhereCollection: null,
            elsewhereAll: null,
          });
        }
      };
      void search().catch(() => {
        if (!cancelled) {
          setState({ key, loading: false, failed: true, limited: false, hits: [], elsewhereCollection: null, elsewhereAll: null });
        }
      });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key, query, scope, collection, chapter]);

  if (!query.trim()) return null;
  if (state.key !== key || state.loading) return <p role="status" className="p-6 text-center text-sm text-muted">{t('sunnahLoading')}</p>;

  if (state.failed) {
    return (
      <div role="alert" data-sunnah-search-error className="mx-auto my-10 flex max-w-md flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm leading-relaxed text-muted">{t('sunnahSearchFailedSubtitle')}</p>
        <button type="button" data-sunnah-search-retry onClick={() => setRetry(n => n + 1)} className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast">
          <RefreshCw size={15} aria-hidden="true" />
          {t('sunnahRetry')}
        </button>
      </div>
    );
  }

  const collectionLabel = collection && collectionKeys[collection] ? t(collectionKeys[collection]) : '';
  const bookLabel = chapterTitle || t('sunnahScopeChapter');

  if (state.hits.length === 0) {
    const trimmedQuery = query.trim();
    const title = scope === 'chapter'
      ? t('sunnahNotInBookTitle', { query: trimmedQuery, book: bookLabel })
      : scope === 'collection' && collectionLabel
        ? t('sunnahNotInCollectionTitle', { query: trimmedQuery, collection: collectionLabel })
        : t('sunnahNotInAllTitle', { query: trimmedQuery });

    const colCount = state.elsewhereCollection;
    const allCount = state.elsewhereAll;
    const shownColCount = colCount !== null && colCount > 200 ? '200+' : colCount?.toLocaleString(lang);
    const shownAllCount = allCount !== null && allCount > 200 ? '200+' : allCount?.toLocaleString(lang);

    return (
      <div role="status" data-sunnah-search-empty className="mx-auto my-12 flex max-w-lg flex-col items-center gap-3 p-6 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-surface text-muted border border-subtle">
          <Search size={22} aria-hidden="true" />
        </span>
        <h2 className="font-display text-lg font-bold text-main">{title}</h2>
        {scope === 'chapter' && colCount !== null && colCount > 0 && collectionLabel && (
          <p className="text-sm text-muted">
            {t(countKey('sunnahFoundInCollection', colCount, lang), { count: shownColCount ?? colCount, collection: collectionLabel })}
          </p>
        )}
        {scope !== 'all' && (colCount === 0 || scope === 'collection') && allCount !== null && allCount > 0 && (
          <p className="text-sm text-muted">
            {t(countKey('sunnahFoundInAll', allCount, lang), { count: shownAllCount ?? allCount })}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {scope === 'chapter' && onScopeChange && (colCount === null || colCount > 0) && (
            <button
              type="button"
              data-sunnah-search-expand="collection"
              onClick={() => onScopeChange('collection')}
              className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast"
            >
              {colCount !== null && colCount > 0
                ? t('sunnahShowMatchesCount', { count: shownColCount ?? colCount })
                : t('sunnahShowCollectionMatches')}
            </button>
          )}
          {scope !== 'all' && onScopeChange && (allCount === null || allCount > 0 || (scope === 'chapter' && colCount !== null && colCount > 0)) && (
            <button
              type="button"
              data-sunnah-search-expand="all"
              onClick={() => onScopeChange('all')}
              className={
                (scope === 'collection' || colCount === 0) && allCount !== null && allCount > 0
                  ? 'inline-flex min-h-9 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast'
                  : 'inline-flex min-h-9 items-center gap-2 rounded-xl border border-subtle bg-surface px-4 text-sm font-medium text-main hover:bg-surface-raised'
              }
            >
              {(scope === 'collection' || colCount === 0) && allCount !== null && allCount > 0
                ? t('sunnahShowMatchesCount', { count: shownAllCount ?? allCount })
                : t('sunnahSearchAllCollections')}
            </button>
          )}
          {onClearQuery && (
            <button
              type="button"
              data-sunnah-search-clear
              onClick={onClearQuery}
              className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-subtle bg-surface px-4 text-sm font-medium text-main hover:bg-surface-raised"
            >
              {t('bayanClearSearch')}
            </button>
          )}
        </div>
      </div>
    );
  }

  const formattedCount = state.hits.length.toLocaleString(lang);
  const statusLine = state.limited
    ? (scope === 'collection' && collectionLabel
      ? t('sunnahSearchLimitInCollection', { collection: collectionLabel })
      : scope === 'all'
        ? t('sunnahSearchLimitInAll')
        : t('sunnahSearchLimit'))
    : (scope === 'chapter'
      ? t(countKey('sunnahSearchCountInBook', state.hits.length, lang), { count: formattedCount, book: bookLabel })
      : scope === 'collection' && collectionLabel
        ? t(countKey('sunnahSearchCountInCollection', state.hits.length, lang), { count: formattedCount, collection: collectionLabel })
        : t(countKey('sunnahSearchCountInAll', state.hits.length, lang), { count: formattedCount }));

  return (
    <div className="mx-auto max-w-5xl p-4 sm:px-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <p role="status" data-sunnah-search-status className="text-sm font-semibold text-main">{statusLine}</p>
        {scope !== 'all' && onScopeChange && (
          <button
            type="button"
            data-sunnah-search-all
            onClick={() => onScopeChange('all')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-muted hover:bg-surface hover:text-main"
          >
            <Search size={14} aria-hidden="true" />
            {t('sunnahSearchAllCollections')}
          </button>
        )}
      </div>
      {state.hits.map(hit => {
        const snippet = pickSunnahHitSnippet(hit, query, lang);
        const hitCollection = collectionKeys[hit.chapter.collection] ? t(collectionKeys[hit.chapter.collection]) : hit.chapter.collection;
        const hitBook = hit.chapter.title[lang] || hit.chapter.title.ar || hit.chapter.title.en;
        return (
          <button
            key={hit.hadith.id}
            type="button"
            data-sunnah-hit
            className="block w-full rounded-xl border border-subtle bg-surface p-4 text-start transition-colors hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-focus"
            onClick={() => onOpen({ collection: hit.chapter.collection, chapter: hit.chapter.number, hadith: hit.hadith.id })}
          >
            <span className="mb-2 flex flex-wrap items-baseline gap-x-1.5 text-xs leading-relaxed">
              <span className="font-semibold text-citation">{hitCollection} {hit.hadith.number}</span>
              {hitBook && <span className="text-muted">· {hitBook}</span>}
              {snippet.inCommentary && <span className="text-muted">· {t('sunnahSearchInCommentaryNote')}</span>}
            </span>
            <span
              data-sunnah-hit-excerpt
              dir={snippet.dir}
              lang={snippet.lang}
              className={snippet.lang === 'ar' ? 'block font-reading text-xl leading-[2.1] text-main' : 'block text-sm leading-relaxed text-main'}
            >
              {snippet.parts.map((part, idx) =>
                part.matched
                  ? <mark key={idx} className="rounded bg-amber-200/75 px-0.5 text-main dark:bg-amber-500/30">{part.text}</mark>
                  : <React.Fragment key={idx}>{part.text}</React.Fragment>,
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
