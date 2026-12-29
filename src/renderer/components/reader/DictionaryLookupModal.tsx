'use client';

import { isWordPattern } from '../../../shared/dictionary-pattern';
import { Layer } from '../ui/Layer';
import React, { useState, useEffect, useRef } from 'react';
import {
  BookA,
  History,
  Trash2,
  Globe,
  X,
  ExternalLink,
  Copy,
  Check,
  ChevronRight,
  Loader2,
  Layers,
  Plus,
  Search,
} from 'lucide-react';
import type {
  AggregateDictionaryLookupResult,
  DictionaryEntryMatch,
} from '../../../shared/types/dictionary';
import { formatCountText } from '../../../shared/count-format';
import type { DeckTreeNode } from '../../../shared/srs';
import type { TranslationKey } from '../../translations';
import { Modal } from '../ui/Modal';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { WordHistory } from './WordHistory';
import { TranslatedExamples } from './TranslatedExamples';
import { definitionDirection, formatLtrBidiText, isolateArabicInLtrHtml } from './WordLookup';
import {
  revisionMeaning,
  splitLookupWords,
  type LookupHistoryEntry,
} from '../../../shared/dictionary-features';

const SUGGEST_DELAY_MS = 150;
const lookupLang = (word: string, bookLang: string) => (bookLang === 'العربية' || bookLang === 'ar' || /[\u0600-\u06FF]/.test(word) ? 'ar' : 'en');
const uiLanguage = (): 'ar' | 'en' => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ar');
const EMPTY_RESULT = (word: string): AggregateDictionaryLookupResult => ({ query: word, candidates: [], entries: [], wikipedia: null, durationMs: 0 });

/**
 * Extracts a real Arabic root for the dictionary summary line (SEA-06).
 * Returns null when no dictionary matched the word so made-up forms are never
 * presented as roots.
 */
export function extractDisplayRoot(result: AggregateDictionaryLookupResult | null): string | null {
  if (!result || result.entries.length === 0 || !/[\u0600-\u06FF]/u.test(result.query)) return null;
  const fromFamily = result.entries
    .find(e => e.rootFamily?.rootWord)
    ?.rootFamily?.rootWord?.trim();
  // An analysed root counts only when a dictionary really has it as a headword.
  const plain = (word: string) => word.replace(/[\u064B-\u0652\u0670\u0640\s]+/gu, '');
  const headwords = new Set(result.entries.map(e => plain(e.headword)));
  const fromCandidate = result.candidates
    .find(c => c.type === 'arabic_root' && headwords.has(plain(c.token)))
    ?.token.trim();
  const root = fromFamily || fromCandidate || '';
  if (!root || !/[\u0600-\u06FF]/u.test(root)) return null;
  const letters = [...root.replace(/\s+/gu, '')];
  return letters.length >= 2 ? letters.join(' ') : null;
}

/** Dictionaries whose explanations are English: for an English word they give the list of Arabic words. */
const ARABIC_ENGLISH_LEXICONS: ReadonlySet<string> = new Set(['arlex-hanswehr', 'arlex-lane']);

/** The word looked for, marked wherever it stands in an explanation. */
function markWord(text: string, word: string): React.ReactNode {
  const parts = text.split(new RegExp(`(?<![a-z])(${word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')})(?![a-z])`, 'iu'));
  return parts.map((part, index) => (index % 2 ? <mark key={index} className="rounded bg-amber-300/50 px-0.5 text-inherit dark:bg-amber-500/30">{part}</mark> : part));
}

const FOLD_LINE_THRESHOLD = 6;
const CHARS_PER_LINE_ESTIMATE = 72;

/**
 * Places dictionaries that explain in the UI language first while keeping each
 * group's existing order intact (SEA-07). Never mutates the input array.
 */
export function orderEntriesForLanguage(
  entries: readonly DictionaryEntryMatch[],
  uiLang: 'ar' | 'en',
  dictTargetLangs?: Record<string, string | undefined>
): DictionaryEntryMatch[] {
  if (entries.length <= 1) return [...entries];
  const preferredDir: 'ltr' | 'rtl' = uiLang === 'en' ? 'ltr' : 'rtl';
  const preferred: DictionaryEntryMatch[] = [];
  const others: DictionaryEntryMatch[] = [];
  for (const entry of entries) {
    const dir = definitionDirection(entry.definitionText, {
      dictId: entry.dictId,
      targetLang: dictTargetLangs?.[entry.dictId],
    });
    if (dir === preferredDir) preferred.push(entry);
    else others.push(entry);
  }
  return [...preferred, ...others];
}

/**
 * Determines whether a dictionary article is longer than about six rendered lines
 * so it starts folded with "Read on" / "Fold" (SEA-07). Does not trim any text.
 */
export function isLongDictionaryArticle(definitionText: string, definitionHtml?: string): boolean {
  const text = (definitionText || '').trim();
  if (!text) return false;
  let estimatedLines = 0;
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    estimatedLines += Math.max(1, Math.ceil(trimmed.length / CHARS_PER_LINE_ESTIMATE));
    if (estimatedLines > FOLD_LINE_THRESHOLD) return true;
  }
  if (definitionHtml) {
    const breaks = definitionHtml.match(/<(?:br\s*\/?|\/p|\/div|\/li)>/giu);
    if (breaks && breaks.length > FOLD_LINE_THRESHOLD) return true;
  }
  return false;
}

interface DictionaryLookupModalProps {
  isOpen: boolean;
  onClose: () => void;
  word: string;
  bookLang?: string;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

export const DictionaryLookupModal: React.FC<DictionaryLookupModalProps> = ({
  isOpen,
  onClose,
  word,
  bookLang = 'ar',
  t,
}) => {
  const { lang: workspaceLang } = useThemeLanguage();
  const activeUiLang: 'ar' | 'en' = workspaceLang === 'en' ? 'en' : 'ar';
  // KEY-414: several words at once (one tab each), suggestions while typing, dictionary chips,
  // and the lookup history when the search is empty.
  const [query, setQuery] = useState<string>(word);
  const [tabs, setTabs] = useState<string[]>(() => splitLookupWords(word));
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<Record<string, AggregateDictionaryLookupResult>>({});
  const [dictFilter, setDictFilter] = useState<string | null>(null);
  const [expandedEntries, setExpandedEntries] = useState<Record<string, boolean>>({});
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestActive, setSuggestActive] = useState(-1);
  const [suggestedFor, setSuggestedFor] = useState('');
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [history, setHistory] = useState<LookupHistoryEntry[]>([]);
  const pending = useRef(new Set<string>());
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const currentWord = tabs[active] ?? '';
  const result = currentWord ? results[currentWord] ?? null : null;
  const isLoading = Boolean(currentWord) && !result;
  // KEY-401: make a revision card from the Wikipedia summary.
  const [wikiCard, setWikiCard] = useState<{ busy: boolean; message: string | null; failed: boolean }>({ busy: false, message: null, failed: false });
  const makeWikipediaCard = async (title: string, lang: string) => {
    setWikiCard({ busy: true, message: null, failed: false });
    const uiLang = typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'ar' : 'en';
    try {
      const r = await window.electronAPI.personDecks.wikipediaCard({ title, lang, language: uiLang });
      if (!r.ok) throw new Error(r.error);
      setWikiCard({ busy: false, message: t(r.data.created ? 'wikipediaCardCreated' : 'wikipediaCardExists', { title: r.data.title }), failed: false });
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
    } catch {
      setWikiCard({ busy: false, message: t('wikipediaCardFailed'), failed: true });
    }
  };
  // KEY-400: quick-add word ↔ meaning from dictionary or lookup to a chosen revision deck (remembers last deck).
  const [decks, setDecks] = useState<Array<{ id: string; fullName: string }>>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [quickAddStatus, setQuickAddStatus] = useState<Record<string, { busy: boolean; message: string | null; duplicate?: boolean; failed?: boolean }>>({});

  useEffect(() => {
    if (!isOpen || !window.electronAPI?.knowledgeCards?.deckTree) return;
    let alive = true;
    void Promise.all([
      window.electronAPI.knowledgeCards.deckTree().catch(() => []),
      window.electronAPI.lexiconDecks?.lastDeck().catch(() => null),
    ]).then(([tree, lastRes]) => {
      if (!alive) return;
      const flat: Array<{ id: string; fullName: string }> = [];
      const walk = (list: DeckTreeNode[]) => {
        for (const n of list) {
          if (n.kind === 'normal') {
            flat.push({ id: n.id, fullName: n.fullName });
            walk(n.children);
          }
        }
      };
      if (Array.isArray(tree)) walk(tree);
      setDecks(flat);
      const lastId = lastRes && lastRes.ok ? lastRes.data : null;
      if (lastId && flat.some(d => d.id === lastId)) {
        setSelectedDeckId(lastId);
      } else if (flat[0]) {
        setSelectedDeckId(prev => (prev && flat.some(d => d.id === prev) ? prev : flat[0].id));
      }
    });
    return () => {
      alive = false;
    };
  }, [isOpen]);

  // KEY-492: an empty lookup says when there is no dictionary to look in, and offers the import.
  const [noDictionaries, setNoDictionaries] = useState(false);
  const [dictTargetLangs, setDictTargetLangs] = useState<Record<string, string | undefined>>({});
  const [importing, setImporting] = useState(false);
  const [importFailed, setImportFailed] = useState(false);
  useEffect(() => {
    if (!isOpen || !window.electronAPI?.dictionaryList) return;
    let alive = true;
    void Promise.resolve(window.electronAPI.dictionaryList(uiLanguage())).then(items => {
      if (!alive || !Array.isArray(items)) return;
      setNoDictionaries(items.length === 0);
      const langs: Record<string, string | undefined> = {};
      for (const item of items) langs[item.id] = item.targetLang;
      setDictTargetLangs(langs);
    }).catch(() => {});
    return () => { alive = false; };
  }, [isOpen]);
  // KEY-494: BagLib may be installing the supplied lexicons by itself while this window is open.
  useEffect(() => {
    if (!isOpen || !window.electronAPI?.onArabicLexiconsImportProgress) return;
    return window.electronAPI.onArabicLexiconsImportProgress(progress => {
      setImporting(progress.stage !== 'done');
      if (progress.stage !== 'done') return;
      void Promise.resolve(window.electronAPI.dictionaryList(uiLanguage())).then(items => {
        if (!items?.length) return;
        setNoDictionaries(false);
        const langs: Record<string, string | undefined> = {};
        for (const item of items) langs[item.id] = item.targetLang;
        setDictTargetLangs(langs);
        setResults({});
      }).catch(() => {});
    });
  }, [isOpen]);
  const importPack = async () => {
    setImporting(true); setImportFailed(false);
    try {
      const imported = await window.electronAPI.dictionaryImportArabicLexicons({ lang: uiLanguage() });
      if (imported) { setNoDictionaries(false); setResults({}); }
    } catch { setImportFailed(true); } finally { setImporting(false); }
  };

  // SEA-11: reuse the existing file-picker import from Notes → Saved cards (`dictionary:choose-import`).
  const chooseFile = async () => {
    setImporting(true); setImportFailed(false);
    try {
      const imported = await window.electronAPI?.dictionaryChooseImport?.();
      if (imported) {
        setNoDictionaries(false);
        setDictTargetLangs(prev => ({ ...prev, [imported.id]: imported.targetLang }));
        setResults({});
      }
    } catch { setImportFailed(true); } finally { setImporting(false); }
  };

  const noDictionariesNotice = (
    <div data-no-dictionaries className="flex flex-col items-center justify-center gap-3 py-6 px-4 text-center">
      <div className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary-text">
        <BookA className="size-5" aria-hidden="true" />
      </div>
      <div className="space-y-1.5 max-w-sm">
        <h3 className="text-sm font-bold text-main leading-snug">{t('dictionaryNoDictsTitle')}</h3>
        <p className="text-xs leading-relaxed text-muted">{t('dictionaryNoneHere')}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <button
          type="button"
          data-dictionary-import-pack
          disabled={importing}
          onClick={() => void importPack()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>{importing ? t('arlexImportingStageReading') : t('dictionaryAddPackShort')}</span>
        </button>
        <button
          type="button"
          data-dictionary-choose-file
          disabled={importing}
          onClick={() => void chooseFile()}
          className="rounded-xl border border-subtle bg-surface px-3.5 py-2 text-xs font-semibold text-main hover:bg-canvas disabled:opacity-50 cursor-pointer"
        >
          {t('dictionaryChooseFile')}
        </button>
      </div>
      {importFailed && <p role="alert" className="text-xs text-danger">{t('dictionaryImportFailed')}</p>}
    </div>
  );

  const handleQuickAdd = async (
    key: string,
    targetWord: string,
    meaningText: string,
    sourceTitle: string,
    meaningDir?: 'ltr' | 'rtl'
  ) => {
    setQuickAddStatus(prev => ({ ...prev, [key]: { busy: true, message: null } }));
    const uiLang = typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'ar' : 'en';
    try {
      const rawMeaning = revisionMeaning(meaningText);
      const meaning = meaningDir === 'ltr' ? formatLtrBidiText(rawMeaning) : rawMeaning;
      const r = await window.electronAPI.lexiconDecks.quickAdd({
        word: targetWord,
        meaning,
        source: sourceTitle,
        kind: 'dictionary',
        deckId: selectedDeckId || null,
        reversed: true,
        language: uiLang,
      });
      if (!r.ok) throw new Error(r.error);
      setSelectedDeckId(r.data.deckId);
      setQuickAddStatus(prev => ({
        ...prev,
        [key]: {
          busy: false,
          duplicate: r.data.duplicate,
          message: t(r.data.duplicate ? 'quickAddAlreadyInDeck' : 'quickAddSavedToDeck', { deck: r.data.deckName }),
        },
      }));
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
    } catch {
      setQuickAddStatus(prev => ({
        ...prev,
        [key]: { busy: false, failed: true, message: t('lexiconDeckFailed') },
      }));
    }
  };
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const [previousLookupWord, setPreviousLookupWord] = useState<readonly unknown[] | null>(null);
  const inputsLookupWord = [isOpen, word];
  if (previousLookupWord === null || inputsLookupWord.some((value, index) => !Object.is(value, previousLookupWord[index]))) {
    setPreviousLookupWord(inputsLookupWord);
    if (isOpen) {
      setQuery(word);
      setTabs(splitLookupWords(word));
      setActive(0);
      setDictFilter(null);
      setExpandedEntries({});
    }
  }

  /** Looks up the active tab's word once; the result is kept while the window is open. */
  useEffect(() => {
    if (!isOpen || !currentWord || results[currentWord] || pending.current.has(currentWord)) return;
    const target = currentWord;
    pending.current.add(target);
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    const lookup = api?.dictionaryLookup
      ? api.dictionaryLookup(target, { lang: lookupLang(target, bookLang), uiLang: uiLanguage(), includeWikipedia: true })
      : Promise.resolve(EMPTY_RESULT(target));
    void lookup
      .then(data => {
        setResults(previous => ({ ...previous, [target]: data ?? EMPTY_RESULT(target) }));
        const first = data?.entries?.[0]?.dictTitle;
        return api?.dictionaryFeatures?.addHistory({ word: target, ...(first ? { dictionary: first } : {}) });
      })
      .then(saved => { if (saved && saved.ok) setHistory(saved.data); })
      .catch(error => {
        console.warn('[DictionaryLookupModal] Lookup failed:', error);
        setResults(previous => ({ ...previous, [target]: EMPTY_RESULT(target) }));
      })
      .finally(() => pending.current.delete(target));
  }, [isOpen, currentWord, results, bookLang]);

  useEffect(() => {
    if (!isOpen || !window.electronAPI?.dictionaryFeatures) return;
    let alive = true;
    void window.electronAPI.dictionaryFeatures.history().then(r => { if (alive && r.ok) setHistory(r.data); }).catch(() => undefined);
    return () => { alive = false; };
  }, [isOpen]);

  /** Suggestions for the word being typed (the last one), about 150 ms after typing stops. */
  useEffect(() => {
    if (!isOpen || !suggestOpen) return;
    const last = query.split(/[\s,،;؛]+/u).pop()?.trim() ?? '';
    const timer = setTimeout(() => {
      if (!last || !window.electronAPI?.dictionaryFeatures) { setSuggestions([]); return; }
      void window.electronAPI.dictionaryFeatures.suggest(last).then(r => {
        setSuggestions(r.ok ? r.data : []);
        setSuggestedFor(r.ok ? last : '');
        setSuggestActive(-1);
      }).catch(() => setSuggestions([]));
    }, SUGGEST_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isOpen, query, suggestOpen]);

  /** Starts a new search: each word gets a tab. */
  function search(text: string) {
    // A shape is not a word: its words are offered to choose from (KEY-518).
    const last = text.split(/[\s,،;]+/u).pop()?.trim() ?? '';
    if (isWordPattern(last)) { setQuery(text); setSuggestOpen(true); return; }
    setQuery(text);
    setTabs(splitLookupWords(text));
    setActive(0);
    setDictFilter(null);
    setExpandedEntries({});
    setSuggestOpen(false);
    setSuggestions([]);
  }

  /** Opens a word in a tab of its own (root family, candidates), or switches to it if it is open. */
  function openTab(target: string) {
    const clean = splitLookupWords(target)[0];
    if (!clean) return;
    const at = tabs.indexOf(clean);
    setDictFilter(null);
    if (at >= 0) { setActive(at); return; }
    const next = [...tabs, clean].slice(-12);
    setTabs(next);
    setActive(next.length - 1);
  }

  const pickSuggestion = (picked: string) => {
    const parts = query.split(/([\s,،;؛]+)/u);
    parts[parts.length - 1] = picked;
    search(parts.join(''));
  };

  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    // The tab bar's direction (the UI's), not the tab's: an Arabic word makes its own tab dir=rtl.
    const rtl = getComputedStyle(event.currentTarget.parentElement ?? event.currentTarget).direction === 'rtl';
    const forward = (event.key === 'ArrowRight') !== rtl;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (forward ? 1 : -1) + tabs.length) % tabs.length;
    setActive(next);
    setDictFilter(null);
    tabRefs.current[next]?.focus();
  };

  const removeHistory = (target: string) => {
    void window.electronAPI?.dictionaryFeatures?.removeHistory(target).then(r => { if (r.ok) setHistory(r.data); });
  };
  const clearHistory = () => {
    void window.electronAPI?.dictionaryFeatures?.clearHistory().then(r => { if (r.ok) setHistory(r.data); });
  };

  if (!isOpen) return null;

  const handleCopy = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 2000);
    } catch {
      // ignore
    }
  };

  const displayRoot = extractDisplayRoot(result);
  // SEA-08: an English word gives the Arabic words that mean it, in place of whole articles in which it only stands.
  const arabicWords = result?.arabicWords ?? [];
  const shownEntries = (result?.entries ?? []).filter(entry => arabicWords.length === 0 || !ARABIC_ENGLISH_LEXICONS.has(entry.dictId));
  const orderedEntries = orderEntriesForLanguage(shownEntries, activeUiLang, dictTargetLangs);
  const distinctDictCount = new Set(shownEntries.map(e => e.dictId)).size;
  const dictCountLabel = distinctDictCount > 0
    ? formatCountText(
        distinctDictCount,
        activeUiLang,
        {
          ar: {
            zero: t('dictionaryCountOther'),
            one: t('dictionaryCountOne'),
            two: t('dictionaryCountTwo'),
            few: t('dictionaryCountFew'),
            many: t('dictionaryCountMany'),
            other: t('dictionaryCountOther'),
          },
          en: {
            one: t('dictionaryCountOne'),
            other: t('dictionaryCountOther'),
          },
        },
        { localizeDigits: true }
      )
    : '';

  return (
    <Layer><div



      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <Modal asChild open={true} onClose={onClose} label={t('dictionaryWindowTitle')}><div data-dictionary-lookup-modal className="bg-surface text-main border border-subtle w-full max-w-2xl max-h-[85vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header (SEA-06: single title, no timing or programmer jargon) */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-subtle">
          <h2 className="font-display text-lg font-bold text-main">
            {t('dictionaryWindowTitle')}
          </h2>
          <button
            type="button"
            data-dictionary-close
            onClick={onClose}
            aria-label={t('dictionaryClose')}
            className="p-2 rounded-xl text-muted hover:text-main hover:bg-canvas transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input Bar: several words make several tabs; suggestions while typing (KEY-414) */}
        <form
          onSubmit={e => {
            e.preventDefault();
            if (suggestOpen && suggestActive >= 0 && suggestions[suggestActive]) pickSuggestion(suggestions[suggestActive]);
            else search(query);
          }}
          className="focus-field-bar relative flex items-center gap-2 mx-5 mt-4 px-3.5 py-2 rounded-xl border border-subtle bg-surface-raised transition-colors"
        >
          <Search className="size-4 text-muted shrink-0" />
          <input
            type="text"
            dir="auto"
            data-dictionary-search-input
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={suggestOpen && suggestions.length > 0}
            aria-controls="dictionary-suggestions"
            aria-activedescendant={suggestOpen && suggestActive >= 0 ? `dictionary-suggestion-${suggestActive}` : undefined}
            value={query}
            onChange={e => { setQuery(e.target.value); setSuggestOpen(true); }}
            onBlur={() => setTimeout(() => setSuggestOpen(false), 150)}
            onKeyDown={e => {
              if (!suggestOpen || suggestions.length === 0) return;
              if (e.key === 'ArrowDown') { e.preventDefault(); setSuggestActive(i => (i + 1) % suggestions.length); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSuggestActive(i => (i <= 0 ? suggestions.length - 1 : i - 1)); }
              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSuggestOpen(false); }
            }}
            placeholder={t('dictionaryMultiWordPlaceholder')}
            title={t('dictionaryPatternHint')}
            aria-label={t('dictionaryWindowTitle')}
            className="flex-1 bg-transparent text-sm text-main outline-none"
          />
          {query && (
            <button
              type="button"
              data-dictionary-clear
              aria-label={t('searchClearQuery')}
              onClick={() => {
                setQuery('');
                setTabs([]);
                setActive(0);
                setDictFilter(null);
                setSuggestOpen(false);
                setSuggestions([]);
              }}
              className="p-1 rounded-lg text-muted hover:text-main hover:bg-canvas cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
          {suggestOpen && suggestions.length === 0 && isWordPattern(query) && suggestedFor === (query.split(/[\s,،;]+/u).pop()?.trim() ?? '') && (
            <p role="status" data-dictionary-pattern-none className="absolute inset-x-4 top-full z-20 mt-1 rounded-xl border border-subtle bg-surface p-3 text-xs leading-relaxed text-muted shadow-xl">{t('dictionaryPatternNone')}</p>
          )}
          {suggestOpen && suggestions.length > 0 && (
            <ul id="dictionary-suggestions" role="listbox" aria-label={t('dictionarySuggestions')} data-dictionary-suggestions className="absolute inset-x-4 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-xl border border-subtle bg-surface p-1 shadow-xl">
              {suggestions.map((item, index) => (
                <li
                  key={item}
                  id={`dictionary-suggestion-${index}`}
                  role="option"
                  aria-selected={index === suggestActive}
                  data-dictionary-suggestion={item}
                  dir="auto"
                  onMouseDown={e => { e.preventDefault(); pickSuggestion(item); }}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-reading ${index === suggestActive ? 'bg-pale-sky-500/15 text-main' : 'text-main hover:bg-canvas'}`}
                >
                  {item}
                </li>
              ))}
            </ul>
          )}
        </form>

        {tabs.length > 1 && (
          <div role="tablist" aria-label={t('dictionaryWordTabs')} data-dictionary-tabs className="flex gap-1 overflow-x-auto border-b border-subtle bg-canvas/20 px-4 py-2">
            {tabs.map((tab, index) => (
              <button
                key={tab}
                ref={el => { tabRefs.current[index] = el; }}
                type="button"
                role="tab"
                aria-selected={index === active}
                tabIndex={index === active ? 0 : -1}
                data-dictionary-tab={tab}
                dir="auto"
                onClick={() => { setActive(index); setDictFilter(null); }}
                onKeyDown={e => onTabKey(e, index)}
                className={`shrink-0 rounded-xl border px-3 py-1 text-sm font-reading ${index === active ? 'border-pale-sky-500 bg-pale-sky-500/15 text-main font-bold' : 'border-subtle text-muted hover:text-main'}`}
              >
                {tab}
              </button>
            ))}
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!currentWord ? (
            <section data-dictionary-history className="space-y-3">
              {noDictionaries && noDictionariesNotice}
              {(!noDictionaries || history.length > 0) && (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-muted">
                    <span className="flex items-center gap-1.5"><History className="w-3.5 h-3.5 text-primary-text" />{t('dictionaryHistory')}</span>
                    {history.length > 0 && <button type="button" data-dictionary-history-clear onClick={clearHistory} className="rounded-lg px-2 py-0.5 font-medium text-muted hover:text-main hover:bg-canvas cursor-pointer">{t('dictionaryHistoryClear')}</button>}
                  </div>
                  {history.length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted">{t('dictionaryHistoryEmpty')}</p>
                  ) : (
                    <ul className="space-y-1">
                      {history.map(item => (
                        <li key={item.word} data-dictionary-history-item={item.word} className="group flex items-center gap-2 rounded-xl border border-subtle bg-canvas/50 px-3 py-1.5">
                          <button type="button" data-dictionary-history-open={item.word} onClick={() => search(item.word)} className="min-w-0 flex-1 text-start cursor-pointer">
                            <span dir="auto" className="font-reading text-sm font-bold text-main">{item.word}</span>
                            {item.dictionary && <span dir="auto" className="ms-2 text-[11px] text-muted">{item.dictionary}</span>}
                          </button>
                          <time dateTime={item.at} className="shrink-0 text-[11px] text-muted">{new Date(item.at).toLocaleString(uiLanguage(), { dateStyle: 'short', timeStyle: 'short' })}</time>
                          <button type="button" data-dictionary-history-remove={item.word} onClick={() => removeHistory(item.word)} aria-label={t('dictionaryHistoryRemove', { word: item.word })} title={t('dictionaryHistoryRemove', { word: item.word })} className="shrink-0 rounded-lg p-1 text-muted opacity-0 hover:text-main group-hover:opacity-100 focus:opacity-100 cursor-pointer">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          ) : isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-muted" role="status">
              <Loader2 className="w-8 h-8 animate-spin text-primary-text" />
              <p className="text-xs font-medium">{t('dictionarySearching')}</p>
            </div>
          ) : (
            <>
              {/* Word summary: the word, its root (when known), and how many dictionaries have it (SEA-06) */}
              <div data-dictionary-word-summary className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
                  <h3
                    dir="auto"
                    data-dictionary-word-heading
                    className="text-2xl font-bold text-main font-reading leading-relaxed"
                    style={{ fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)" }}
                  >
                    {currentWord}
                  </h3>
                  {displayRoot && (
                    <span data-dictionary-word-root className="text-xs text-muted">
                      {t('dictionaryFromRoot', { root: displayRoot })}
                    </span>
                  )}
                </div>
                {dictCountLabel && (
                  <span data-dictionary-dict-count className="text-xs text-muted shrink-0">
                    {dictCountLabel}
                  </span>
                )}
              </div>

              {arabicWords.length > 0 && (
                <div data-dictionary-arabic-words className="overflow-hidden rounded-xl border border-subtle bg-canvas/40 text-start">
                  {([[true, 'dictionaryArabicMeans'], [false, 'dictionaryArabicStands']] as const).map(([means, heading]) => {
                    const words = arabicWords.filter(item => item.means === means);
                    return words.length > 0 && (
                      <section key={heading} className="border-t border-subtle first:border-t-0">
                        <h4 className="px-4 pb-1 pt-3 text-xs font-semibold text-muted">{t(heading)}</h4>
                        <ul>{words.map(item => (
                          <li key={item.word}>
                            <button type="button" data-dictionary-arabic-word={item.word} onClick={() => openTab(item.word)} className="flex w-full cursor-pointer items-center gap-4 px-4 py-2 text-start hover:bg-text/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
                              <bdi lang="ar" dir="rtl" className="w-24 shrink-0 text-lg font-bold leading-loose text-main" style={{ fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)" }}>{item.word}</bdi>
                              <span dir="ltr" className="min-w-0 flex-1 text-left text-sm leading-relaxed text-main">{markWord(item.meaning, currentWord)}</span>
                              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted rtl:rotate-180" />
                            </button>
                          </li>
                        ))}</ul>
                      </section>
                    );
                  })}
                </div>
              )}

              {/* Local Dictionary Entries */}
              {decks.length > 0 && orderedEntries.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-canvas/50 px-3 py-2 text-xs">
                  <span className="font-semibold text-muted">{t('quickAddTargetDeck')}:</span>
                  <select
                    value={selectedDeckId}
                    data-quick-add-deck-select
                    aria-label={t('quickAddTargetDeck')}
                    onChange={e => setSelectedDeckId(e.target.value)}
                    className="rounded-lg border border-subtle bg-surface px-2 py-1 text-xs text-main"
                  >
                    {decks.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {orderedEntries.length > 1 && (
                <div role="group" aria-label={t('dictionaryQuickSwitch')} data-dictionary-chips className="flex flex-wrap gap-1.5">
                  <button type="button" data-dictionary-chip="" aria-pressed={dictFilter === null} onClick={() => setDictFilter(null)} className={`rounded-full border px-3 py-1 text-xs font-medium cursor-pointer ${dictFilter === null ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle text-muted hover:text-main'}`}>
                    {t('dictionaryAllDictionaries')}
                  </button>
                  {[...new Map(orderedEntries.map(entry => [entry.dictId, entry.dictTitle])).entries()].map(([id, title]) => (
                    <button key={id} type="button" data-dictionary-chip={id} aria-pressed={dictFilter === id} onClick={() => setDictFilter(id)} dir="auto" className={`rounded-full border px-3 py-1 text-xs font-medium cursor-pointer ${dictFilter === id ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle text-muted hover:text-main'}`}>
                      {title}
                    </button>
                  ))}
                </div>
              )}
              {orderedEntries.length > 0 ? (
                <div className="space-y-3">

                  {orderedEntries.map((entry, idx) => {
                    if (dictFilter && entry.dictId !== dictFilter) return null;
                    const entryKey = `${currentWord}:${entry.dictId}:${entry.entryId ?? idx}`;
                    const qStatus = quickAddStatus[entryKey];
                    const fullSourceTitle = entry.attribution
                      ? `${entry.dictTitle}, ${entry.attribution}`
                      : entry.dictTitle;
                    const defDir = definitionDirection(entry.definitionText, {
                      dictId: entry.dictId,
                      targetLang: dictTargetLangs[entry.dictId],
                    });
                    const defHtml = defDir === 'ltr'
                      ? isolateArabicInLtrHtml(entry.definitionHtml)
                      : entry.definitionHtml;
                    const canFold = dictFilter === null && isLongDictionaryArticle(entry.definitionText, entry.definitionHtml);
                    const isFolded = canFold && !expandedEntries[entryKey];
                    return (
                    <div
                      key={entryKey}
                      data-dictionary-entry={entry.dictId}
                      data-dictionary-folded={isFolded ? 'true' : 'false'}
                      className="p-4 rounded-2xl bg-canvas/60 border border-subtle space-y-2.5 transition-all hover:border-pale-sky-500/30"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              dir="auto"
                              className="font-bold text-main font-reading text-base leading-relaxed"
                              style={{ fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)" }}
                            >
                              {entry.headword}
                            </span>
                            <span
                              dir="auto"
                              data-entry-dict-title={entry.dictId}
                              className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-surface border border-subtle text-muted"
                            >
                              {fullSourceTitle}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            data-dictionary-quick-add={idx}
                            disabled={qStatus?.busy}
                            onClick={() => void handleQuickAdd(entryKey, entry.headword, entry.definitionText || entry.definitionHtml, entry.dictTitle, defDir)}
                            className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2 py-1 text-xs font-semibold text-main hover:bg-canvas disabled:opacity-50 cursor-pointer"
                          >
                            <Layers className="w-3 h-3" />
                            <span>{t('quickAddToRevision')}</span>
                          </button>
                          <button
                            onClick={() => handleCopy(entry.definitionText, idx)}
                            title={t('dictionaryCopyDefinition')}
                            className="p-1 rounded-lg text-muted hover:text-main hover:bg-surface transition-colors cursor-pointer"
                           aria-label={t('dictionaryCopyDefinition')}>
                            {copiedIndex === idx ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {qStatus?.message && (
                        <p
                          role={qStatus.failed ? 'alert' : 'status'}
                          data-dictionary-quick-add-status={idx}
                          className={`text-xs ${qStatus.failed ? 'text-danger' : 'text-emerald-600 dark:text-emerald-400'}`}
                        >
                          {qStatus.message}
                        </p>
                      )}

                      {/* Render formatted definition HTML (full text always preserved; long articles fold visually until "Read on") */}
                      <div
                        data-dictionary-definition={entry.dictId}
                        className={`text-sm text-main leading-[2.1] font-reading prose prose-slate prose-sm dark:prose-invert max-w-none break-words text-start ${isFolded ? 'max-h-[12.8em] overflow-hidden' : ''}`}
                        style={{
                          fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)",
                          ...(isFolded
                            ? {
                                maskImage: 'linear-gradient(to bottom, black 72%, transparent 100%)',
                                WebkitMaskImage: 'linear-gradient(to bottom, black 72%, transparent 100%)',
                              }
                            : {}),
                        }}
                        dir={defDir}
                        dangerouslySetInnerHTML={{ __html: defHtml }}
                      />

                      {canFold && (
                        <button
                          type="button"
                          data-dictionary-fold-toggle={entry.dictId}
                          aria-expanded={!isFolded}
                          onClick={() => setExpandedEntries(prev => ({ ...prev, [entryKey]: !prev[entryKey] }))}
                          className="text-xs font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus rounded cursor-pointer"
                        >
                          {isFolded ? t('dictionaryReadOn') : t('dictionaryFold')}
                        </button>
                      )}

                      {/* Root family ("Other words from this root") for Hans Wehr, Lane, and al-Ghani */}
                      {entry.rootFamily && entry.rootFamily.members.length > 1 && (
                        <details
                          data-entry-root-family={entry.dictId}
                          className="pt-2 border-t border-subtle/70 space-y-1.5"
                        >
                          <summary className="cursor-pointer text-[11px] font-semibold text-muted">
                            {t('arlexOtherWordsFromRoot', {
                              root: entry.rootFamily.rootWord || entry.headword,
                            })}
                          </summary>
                          <div className="flex flex-wrap gap-1.5 pt-1.5">
                            {entry.rootFamily.members.slice(0, 24).map((member) => (
                              <button
                                key={`${member.id}-${member.word}`}
                                type="button"
                                data-root-family-word={member.word}
                                onClick={() => openTab(member.word)}
                                className={`px-2 py-0.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                                  member.isRoot
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-bold'
                                    : 'bg-surface border-subtle text-main hover:bg-canvas'
                                }`}
                                dir="rtl"
                                lang="ar"
                                style={{ fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)" }}
                              >
                                {member.word}
                              </button>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  );
                  })}
                </div>
              ) : arabicWords.length === 0 && (
                <div className="py-4 px-3 rounded-2xl bg-canvas/40 border border-subtle text-center text-xs text-muted">
                  {noDictionaries ? noDictionariesNotice : t('dictionaryNoMatches')}
                </div>
              )}

              <TranslatedExamples word={currentWord} onLeave={onClose} />
              <WordHistory word={currentWord} onWord={openTab} onLeave={onClose} />

              {/* Online Wikipedia Summary Card */}
              {result?.wikipedia && (
                <div className="space-y-2 pt-2 border-t border-subtle">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-muted">
                    <Globe className="w-3.5 h-3.5 text-pale-sky-500" />
                    <span>{t('dictionaryWikipediaCard')}</span>
                  </div>

                  <div
                    className="rounded-2xl border border-subtle bg-canvas/80 p-4 space-y-2 relative overflow-hidden"
                    dir={result.wikipedia.dir}
                  >
                    {result.wikipedia.thumbnailUrl && (
                      <div
                        className="absolute inset-0 opacity-10 bg-cover bg-center pointer-events-none"
                        style={{ backgroundImage: `url("${result.wikipedia.thumbnailUrl}")` }}
                      />
                    )}

                    <div className="flex items-start justify-between gap-3 relative z-10">
                      <div>
                        <h3 className="font-bold text-sm text-main font-serif">
                          {result.wikipedia.displayTitle}
                        </h3>
                        {result.wikipedia.description && (
                          <p className="text-[11px] text-muted font-medium">
                            {result.wikipedia.description}
                          </p>
                        )}
                      </div>
                      {result.wikipedia.thumbnailUrl && (
                        <img
                          src={result.wikipedia.thumbnailUrl}
                          alt={result.wikipedia.title}
                          className="w-14 h-14 object-cover rounded-xl border border-subtle shrink-0 shadow-xs"
                        />
                      )}
                    </div>

                    <p className="text-xs text-main leading-relaxed relative z-10">
                      {result.wikipedia.extract}
                    </p>

                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 relative z-10">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-wikipedia-make-card
                          disabled={wikiCard.busy}
                          onClick={() => void makeWikipediaCard(result.wikipedia!.title, result.wikipedia!.lang)}
                          className="inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-xs font-semibold text-main hover:bg-canvas disabled:opacity-50 cursor-pointer"
                        >
                          <Layers className="w-3 h-3" />
                          <span>{t('wikipediaMakeCard')}</span>
                        </button>
                        <button
                          type="button"
                          data-wikipedia-quick-add
                          disabled={quickAddStatus['wiki']?.busy}
                          onClick={() => void handleQuickAdd('wiki', result.wikipedia!.title, result.wikipedia!.extract, `${t('dictionaryWikipediaCard')} (${result.wikipedia!.lang})`, result.wikipedia!.dir)}
                          className="inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-xs font-semibold text-main hover:bg-canvas disabled:opacity-50 cursor-pointer"
                        >
                          <Layers className="w-3 h-3" />
                          <span>{t('quickAddToRevision')}</span>
                        </button>
                      </div>
                      <a
                        href={result.wikipedia.articleUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-pale-sky-600 dark:text-pale-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>{t('dictionaryReadOnWikipedia')}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    {wikiCard.message && <p role={wikiCard.failed ? 'alert' : 'status'} data-wikipedia-card-message className={`text-xs relative z-10 ${wikiCard.failed ? 'text-danger' : 'text-main'}`}>{wikiCard.message}</p>}
                    {quickAddStatus['wiki']?.message && <p role={quickAddStatus['wiki']?.failed ? 'alert' : 'status'} data-wikipedia-quick-add-message className={`text-xs relative z-10 ${quickAddStatus['wiki']?.failed ? 'text-danger' : 'text-main'}`}>{quickAddStatus['wiki']?.message}</p>}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div></Modal>
    </div></Layer>
  );
};
