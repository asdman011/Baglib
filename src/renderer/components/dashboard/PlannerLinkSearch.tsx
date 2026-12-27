'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FileText, BookMarked, ScrollText } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { parseQuranReference } from '../../../shared/quran-reference';
import { quranReferenceLabel } from '../../utils/quran-reference-label';
import { getQuranReaderCatalog } from '../../utils/quran-catalog';
import { collectionKeys } from '../../utils/sunnah-collections';
import { bookStudyTarget, matchesStudyQuery, type StudyNote } from '../../../shared/study-notes';

export interface PlannerLinkMatch {
  target: string;
  label: string;
  kind: 'book' | 'note' | 'quran' | 'hadith';
}

/**
 * KEY-733: Compact single-line study-link search input for PlannerTaskDetails.
 * Searches books, notes, and direct Quran references as you type and displays matches in a small dropdown.
 */
export function PlannerLinkSearch({
  notes,
  onSelect,
  deep = false,
  autoFocus = false,
}: {
  notes: StudyNote[];
  onSelect: (match: { target: string; label: string }) => void;
  /** Also the words of the Quran and of hadith (KEY-853: this line replaced the "Find a reference" card). */
  deep?: boolean;
  autoFocus?: boolean;
}) {
  const { books, t, lang } = useWorkspace();
  const quranEnabled = useAddonEnabled('quran');
  const sunnahEnabled = useAddonEnabled('sunnah');
  const [texts, setTexts] = useState<{ query: string; found: PlannerLinkMatch[] }>({ query: '', found: [] });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const keyword = query.trim();

  const matches = useMemo<PlannerLinkMatch[]>(() => {
    if (!keyword) return [];
    const results: PlannerLinkMatch[] = [];
    if (quranEnabled) {
      const ref = parseQuranReference(keyword, 'hafs');
      if (ref) {
        const target = `quran:hafs:${ref.surah}:${ref.from}${ref.to === ref.from ? '' : '-' + ref.to}`;
        results.push({
          target,
          label: quranReferenceLabel(ref, lang),
          kind: 'quran',
        });
      }
    }
    for (const book of books) {
      if (matchesStudyQuery(`${book.title} ${book.author}`, keyword)) {
        results.push({ target: bookStudyTarget(book), label: book.title, kind: 'book' });
        if (results.length >= 6) break;
      }
    }
    for (const note of notes) {
      if (matchesStudyQuery(`${note.title} ${note.content} ${note.aliases.join(' ')} ${note.tags.join(' ')}`, keyword)) {
        results.push({ target: `note:${note.id}`, label: note.title || note.content.slice(0, 70), kind: 'note' });
        if (results.length >= 10) break;
      }
    }
    if (deep && texts.query === keyword) results.push(...texts.found.filter(row => !results.some(item => item.target === row.target)));
    return results.slice(0, deep ? 14 : 8);
  }, [keyword, books, notes, quranEnabled, lang, deep, texts]);

  useEffect(() => {
    if (!deep || keyword.length < 2) return;
    let alive = true;
    const timer = setTimeout(() => {
      const quran = async (): Promise<PlannerLinkMatch[]> => {
        const catalog = quranEnabled ? await getQuranReaderCatalog({ quranEnabled }) : null;
        const script = catalog?.ok ? catalog.data.sources.find(source => source.kind === 'script' && source.profile === 'hafs') : null;
        if (!script || !catalog?.ok) return [];
        const response = await window.electronAPI.quran.searchAyahs({ script: script.id, text: keyword, translations: catalog.data.sources.filter(source => source.kind === 'translation' && source.profile === 'hafs').map(source => source.id) });
        const found = new Map<string, PlannerLinkMatch>();
        // A link names the ayah, never the script or translation the text came from.
        if (response.ok) for (const hit of response.data) {
          const target = `quran:hafs:${hit.surah}:${hit.ayah}`;
          if (!found.has(target)) found.set(target, { target, kind: 'quran', label: `${quranReferenceLabel({ surah: hit.surah, from: hit.ayah, to: hit.ayah }, lang)} · ${hit.text}` });
        }
        return [...found.values()].slice(0, 5);
      };
      const hadith = async (): Promise<PlannerLinkMatch[]> => {
        const response = sunnahEnabled ? await window.electronAPI.sunnah?.search?.({ text: keyword }) : null;
        return response?.ok ? response.data.slice(0, 5).map(hit => ({ target: `sunnah:${hit.chapter.collection}:${hit.chapter.number}:${hit.hadith.id}`, kind: 'hadith' as const,
          label: `${t(collectionKeys[hit.chapter.collection])} ${hit.hadith.number} · ${(hit.hadith.text.ar.matn || hit.hadith.text.ar.full).slice(0, 90)}` })) : [];
      };
      void Promise.all([quran().catch(() => []), hadith().catch(() => [])]).then(([ayahs, hadiths]) => { if (alive) setTexts({ query: keyword, found: [...ayahs, ...hadiths] }); });
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [deep, keyword, quranEnabled, sunnahEnabled, lang, t]);

  return (
    <div ref={wrapRef} className="relative" data-planner-link-search>
      <input
        type="search"
        dir="auto"
        maxLength={200}
        data-planner-link-input
        autoFocus={autoFocus}
        aria-label={t(deep ? 'pathwayLinkAdd' : 'plannerLinks')}
        placeholder={t(deep ? 'linkSearchHint' : 'plannerLinkPlaceholder')}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={event => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            setOpen(false);
          } else if (event.key === 'Enter' && open && matches.length > 0) {
            event.preventDefault();
            onSelect({ target: matches[0].target, label: matches[0].label });
            setQuery('');
            setOpen(false);
          }
        }}
        className={`block w-full border bg-surface text-main outline-none focus:border-pale-sky-500 ${deep ? 'h-11 rounded-xl border-border-hover px-3.5 text-[15px]' : 'rounded-lg border-subtle px-2.5 py-1.5 text-sm'}`}
      />
      {open && keyword.length > 0 && (
        <div
          role="listbox"
          data-planner-link-results
          className="absolute start-0 end-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-lg border border-subtle bg-surface p-1 shadow-xl space-y-0.5"
        >
          {matches.length > 0 ? matches.map(item => (
            <button
              key={item.target}
              type="button"
              role="option"
              aria-selected={false}
              data-planner-link-option={item.target}
              dir="auto"
              onClick={() => {
                onSelect({ target: item.target, label: item.label });
                setQuery('');
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start leading-relaxed hover:bg-surface-hover ${deep ? 'min-h-10 text-sm' : 'text-xs'}`}
            >
              {item.kind === 'book' && <BookOpen size={13} aria-hidden="true" className="shrink-0 text-muted" />}
              {item.kind === 'note' && <FileText size={13} aria-hidden="true" className="shrink-0 text-muted" />}
              {item.kind === 'hadith' && <ScrollText size={13} aria-hidden="true" className="shrink-0 text-muted" />}
              {item.kind === 'quran' && <BookMarked size={13} aria-hidden="true" className="shrink-0 text-muted" />}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </button>
          )) : (
            <p className="px-2 py-1.5 text-xs text-muted">{t('studyNoResults')}</p>
          )}
        </div>
      )}
    </div>
  );
}
