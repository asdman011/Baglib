'use client';

/**
 * KEY-589 / KEY-594: Lightweight event-driven hosts for app-wide modals, overlays, and
 * add-on surfaces. Each heavy component is dynamically imported only when its trigger
 * event, IPC lock state, or user action actually fires — keeping reader, feed, statistics,
 * knowledge, security, ai, research, and CodeMirror chunks out of initial startup.
 */

import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { EyeOff, Sparkles, X } from 'lucide-react';
import { useTabView, useThemeLanguage, useWorkspaceOverlays } from '../context/WorkspaceContext';
import {
  ASSISTANT_BUTTON_EVENT,
  assistantButtonShown,
  showAssistantButton,
  useAssistant,
} from '../context/AssistantContext';
import { Menu } from '../ui/Menu';
import { useToastOptional } from '../ui/Toast';
import { OPEN_DICTIONARY_EVENT } from '../../../shared/dictionary-features';
import { SEND_TO_MANUSCRIPT_EVENT, type SendToManuscriptPayload } from '../../../shared/manuscript-transfer';
import type { SearchScope } from '../../../shared/types/search';
import { EXPLAIN_BACK_EVENT, type ExplainBackTrigger } from '../../libs/explain-back-event';
import { MEMORISE_EVENT, type MemoriseText } from '../../libs/memorise-plans';
import { BOOK_REVISION_EVENT, type BookRevisionRequest } from '../../libs/revision-intent';
import {
  cardContextFrom,
  cardHoverEnabled,
  hoverCardText,
  KNOWLEDGE_CARD_OPEN,
  selectionCardText,
  type CardRequest,
} from '../../libs/knowledge-card-context';
import { quickNoteFrame } from '../../libs/quick-note-frame';
import { lectureTranscribing } from '../../libs/lecture-transcribing';
import { QUICK_NOTE_OPEN } from '../../utils/study-navigation';
import { GLOBAL_SEARCH_HUB_OPEN_EVENT } from '../search/GlobalSearchActionBridge';

const LazyAppLockGate = React.lazy(() =>
  import('../security/AppLockGate').then(m => ({ default: m.AppLockGate }))
);
const LazyDictionaryLookupModal = React.lazy(() =>
  import('../reader/DictionaryLookupModal').then(m => ({ default: m.DictionaryLookupModal }))
);
const LazyWordLookup = React.lazy(() =>
  import('../reader/WordLookup').then(m => ({ default: m.WordLookup }))
);
const LazyExplainBackModal = React.lazy(() =>
  import('../ai/ExplainBackModal').then(m => ({ default: m.ExplainBackModal }))
);
const LazyGlobalAssistant = React.lazy(() =>
  import('../ai/GlobalAssistant').then(m => ({ default: m.GlobalAssistant }))
);
const LazyLectureTranscribing = React.lazy(() =>
  import('../lectures/LectureTranscribing').then(m => ({ default: m.LectureTranscribing }))
);
const LazyMemoriseHost = React.lazy(() =>
  import('../knowledge/MemoriseModal').then(m => ({ default: m.MemoriseHost }))
);
const LazyBookRevisionHost = React.lazy(() =>
  import('../knowledge/BookRevisionHost').then(m => ({ default: m.BookRevisionHost }))
);
const LazyKnowledgeCardPopover = React.lazy(() =>
  import('../knowledge/KnowledgeCardPopover').then(m => ({ default: m.KnowledgeCardPopover }))
);
const LazySendToNoteDialog = React.lazy(() =>
  import('../notes/SendToNote').then(m => ({ default: m.SendToNoteDialog }))
);
const LazyQuickNoteFrameHost = React.lazy(() =>
  import('../notes/QuickNoteFrameHost').then(m => ({ default: m.QuickNoteFrameHost }))
);
const LazyQuickNoteModal = React.lazy(() =>
  import('../notes/QuickNoteModal').then(m => ({ default: m.QuickNoteModal }))
);
const LazyCommandPalette = React.lazy(() =>
  import('./CommandPalette').then(m => ({ default: m.CommandPalette }))
);
const LazySearchHubModal = React.lazy(() =>
  import('../search/SearchHubModal').then(m => ({ default: m.SearchHubModal }))
);

/** Loads `security/AppLockGate` only when the app is actually locked. */
export function DeferredAppLockHost() {
  const { lang } = useThemeLanguage();
  const [everLocked, setEverLocked] = useState(false);

  useEffect(() => {
    const api = window.electronAPI?.appLock;
    if (!api?.getLockState) return;
    let alive = true;
    const apply = (state: { isLocked?: boolean } | null | undefined) => {
      if (alive && state?.isLocked) setEverLocked(true);
    };
    void api.getLockState().then(apply, () => {});
    const off = api.onChanged?.(apply);
    return () => { alive = false; off?.(); };
  }, []);

  if (!everLocked) return null;
  return (
    <Suspense fallback={null}>
      <LazyAppLockGate lang={lang} />
    </Suspense>
  );
}

/** Loads `reader/DictionaryLookupModal` only when requested; Alt + click on a word shows its meaning (KEY-595). */
export function DeferredDictionaryHost() {
  const { t } = useThemeLanguage();
  const [lookup, setLookup] = useState<{ word: string; key: number } | null>(null);

  useEffect(() => {
    const openLookup = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      setLookup({ word: typeof detail === 'string' ? detail.slice(0, 400) : '', key: Date.now() });
    };
    window.addEventListener(OPEN_DICTIONARY_EVENT, openLookup);
    return () => {
      window.removeEventListener(OPEN_DICTIONARY_EVENT, openLookup);
    };
  }, []);

  return (
    <>
      {lookup && createPortal(
        <Suspense fallback={null}>
          <LazyDictionaryLookupModal key={lookup.key} isOpen word={lookup.word} t={t} onClose={() => setLookup(null)} />
        </Suspense>,
        document.body
      )}
      <Suspense fallback={null}>
        <LazyWordLookup />
      </Suspense>
    </>
  );
}

/** Loads `ai/ExplainBackModal` only when an explain-back event is dispatched. */
export function DeferredExplainBackHost() {
  const [trigger, setTrigger] = useState<ExplainBackTrigger | null>(null);

  useEffect(() => {
    const onTrigger = (event: Event) => {
      const detail = (event as CustomEvent<ExplainBackTrigger>).detail;
      if (detail?.target && detail?.kind) {
        setTrigger(detail);
      }
    };
    window.addEventListener(EXPLAIN_BACK_EVENT, onTrigger);
    return () => window.removeEventListener(EXPLAIN_BACK_EVENT, onTrigger);
  }, []);

  if (!trigger) return null;
  return (
    <Suspense fallback={null}>
      <LazyExplainBackModal trigger={trigger} onClose={() => setTrigger(null)} />
    </Suspense>
  );
}

/** Loads `knowledge/MemoriseModal` only when a memorise session is opened. */
export function DeferredMemoriseHost() {
  const [initialText, setInitialText] = useState<MemoriseText | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (mounted) return;
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<MemoriseText>).detail;
      if (!detail) return;
      setInitialText(detail);
      setMounted(true);
    };
    window.addEventListener(MEMORISE_EVENT, onOpen);
    return () => window.removeEventListener(MEMORISE_EVENT, onOpen);
  }, [mounted]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyMemoriseHost initialText={initialText} />
    </Suspense>
  );
}

/** Loads `knowledge/BookRevisionHost` only when a book finishes or revision dialog is requested. */
export function DeferredBookRevisionHost() {
  const [mounted, setMounted] = useState(false);
  const [initialRequest, setInitialRequest] = useState<BookRevisionRequest | null>(null);
  const [initialFinished, setInitialFinished] = useState<{ workId: string; title: string } | null>(null);

  useEffect(() => {
    if (mounted) return;
    const off = window.electronAPI?.bookRevision?.onBookFinished(event => {
      setInitialFinished(event);
      setMounted(true);
    });
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<BookRevisionRequest>).detail;
      if (!detail) return;
      setInitialRequest(detail);
      setMounted(true);
    };
    window.addEventListener(BOOK_REVISION_EVENT, onRequest);
    return () => {
      off?.();
      window.removeEventListener(BOOK_REVISION_EVENT, onRequest);
    };
  }, [mounted]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyBookRevisionHost initialRequest={initialRequest} initialFinished={initialFinished} />
    </Suspense>
  );
}

/** Loads "Add to a note" only when it is asked for. */
export function DeferredSendToNoteDialog() {
  const [mounted, setMounted] = useState(false);
  const [initialPayload, setInitialPayload] = useState<SendToManuscriptPayload | null>(null);

  useEffect(() => {
    if (mounted) return;
    const onOpen = (event: Event) => {
      setInitialPayload((event as CustomEvent<SendToManuscriptPayload>).detail);
      setMounted(true);
    };
    window.addEventListener(SEND_TO_MANUSCRIPT_EVENT, onOpen);
    return () => window.removeEventListener(SEND_TO_MANUSCRIPT_EVENT, onOpen);
  }, [mounted]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazySendToNoteDialog initialPayload={initialPayload} />
    </Suspense>
  );
}

const HOVER_DELAY_MS = 800;
const HOVER_CLOSE_MS = 300;
const HOVER_TARGETS = '[data-surah][data-aya], [data-card-hover]';

/** Listens for text selection / hover card triggers; loads `knowledge/KnowledgeCardPopover` only when opened. */
export function DeferredKnowledgeCardLayer() {
  const { t, dir } = useThemeLanguage();
  const [chip, setChip] = useState<CardRequest | null>(null);
  const [card, setCard] = useState<(CardRequest & { key: number; fromHover: boolean }) | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTarget = useRef<Element | null>(null);
  const opened = useRef(0);

  const clearTimer = (timer: typeof hoverTimer) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = (request: CardRequest, fromHover: boolean) => {
    setChip(null);
    opened.current += 1;
    setCard({ ...request, key: opened.current, fromHover });
  };

  useEffect(() => {
    const onOpen = (event: Event) => show((event as CustomEvent<CardRequest>).detail, false);
    const onMouseUp = (event: MouseEvent) => {
      if ((event.target as Element).closest?.('[data-knowledge-card], [data-knowledge-chip]')) return;
      const selection = window.getSelection();
      const text = selection && !selection.isCollapsed ? selectionCardText(selection.toString()) : null;
      const anchor = selection?.anchorNode;
      const context = text ? cardContextFrom(anchor instanceof Element ? anchor : anchor?.parentElement ?? null) : null;
      if (!text || !context || !selection) { setChip(null); return; }
      const bounds = selection.getRangeAt(0).getBoundingClientRect();
      setChip({ text, context, x: bounds.left + bounds.width / 2, y: bounds.bottom });
    };
    const onPointerOver = (event: PointerEvent) => {
      const target = (event.target as Element).closest?.(HOVER_TARGETS);
      if (target === hoverTarget.current) return;
      hoverTarget.current = target ?? null;
      clearTimer(hoverTimer);
      if (!target || target.closest('[data-word-actions]') || !cardHoverEnabled() || event.pointerType === 'touch') return;
      hoverTimer.current = setTimeout(() => {
        const context = cardContextFrom(target);
        const text = hoverCardText(target);
        if (!context || !text || !window.getSelection()?.isCollapsed) return;
        const bounds = target.getBoundingClientRect();
        clearTimer(closeTimer);
        show({ text, context, x: bounds.left + bounds.width / 2, y: bounds.bottom }, true);
      }, HOVER_DELAY_MS);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') { setCard(null); setChip(null); } };
    const onPointerDown = (event: PointerEvent) => { if (!(event.target as Element).closest?.('[data-knowledge-card]')) setCard(null); };
    window.addEventListener(KNOWLEDGE_CARD_OPEN, onOpen);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(KNOWLEDGE_CARD_OPEN, onOpen);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      clearTimer(hoverTimer);
      clearTimer(closeTimer);
    };
  }, []);

  useEffect(() => {
    if (!card?.fromHover) return;
    const onMove = (event: PointerEvent) => {
      if ((event.target as Element).closest?.(`[data-knowledge-card], ${HOVER_TARGETS}`)) { clearTimer(closeTimer); return; }
      if (!closeTimer.current) closeTimer.current = setTimeout(() => { closeTimer.current = null; setCard(null); }, HOVER_CLOSE_MS);
    };
    document.addEventListener('pointermove', onMove);
    return () => document.removeEventListener('pointermove', onMove);
  }, [card]);

  return (
    <>
      {chip && (
        <button
          type="button"
          data-knowledge-chip
          dir={dir}
          onClick={() => show(chip, false)}
          style={{ left: Math.max(16, Math.min(chip.x - 60, window.innerWidth - 160)), top: Math.min(chip.y + 8, window.innerHeight - 56) }}
          className="fixed z-[80] inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-surface px-3 py-2 text-xs font-semibold text-main shadow-lg hover:bg-canvas"
        >
          <Sparkles className="size-3.5 text-amber-500" />
          {t('knowledgeCardOpen')}
        </button>
      )}
      {card && (
        <Suspense fallback={null}>
          <LazyKnowledgeCardPopover
            key={card.key}
            request={card}
            onClose={() => setCard(null)}
            onPointerEnter={() => clearTimer(closeTimer)}
            onPointerLeave={() => undefined}
          />
        </Suspense>
      )}
    </>
  );
}

const subscribeButton = (notify: () => void) => {
  window.addEventListener(ASSISTANT_BUTTON_EVENT, notify);
  return () => window.removeEventListener(ASSISTANT_BUTTON_EVENT, notify);
};

/** Renders the lightweight floating assistant button at launch; loads `ai/GlobalAssistant` on first open. */
export function DeferredGlobalAssistant() {
  const { t } = useThemeLanguage();
  const { viewMode } = useTabView();
  const assistant = useAssistant();
  const toast = useToastOptional();
  const buttonShown = useSyncExternalStore(subscribeButton, assistantButtonShown, () => true);
  const [buttonMenu, setButtonMenu] = useState<{ x: number; y: number } | null>(null);
  const [everOpened, setEverOpened] = useState(false);

  if (assistant.open && !everOpened) {
    setEverOpened(true);
  }

  if (everOpened || assistant.open) {
    return (
      <Suspense fallback={null}>
        <LazyGlobalAssistant />
      </Suspense>
    );
  }

  const hideButton = () => {
    showAssistantButton(false);
    toast?.showToast({ message: t('assistantButtonHidden') });
  };

  return (
    <>
      {buttonShown && (
        <button
          type="button"
          onClick={() => { setEverOpened(true); assistant.setOpen(true); }}
          onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setButtonMenu({ x: event.clientX, y: event.clientY }); }}
          data-assistant-fab
          data-in-reader={viewMode === 'reader' || undefined}
          data-research-ai-fab
          aria-expanded={false}
          aria-label={t('researchAiButton')}
          title={t('researchAiButton')}
          style={{ insetInlineEnd: '1.25rem' }}
          className="fixed bottom-[var(--assistant-bottom,3rem)] z-[58] flex size-12 items-center justify-center rounded-full border border-primary-contrast/20 bg-primary text-primary-contrast shadow-lg transition-transform hover:scale-105 active:scale-95"
        >
          {assistant.open ? <X className="size-5" /> : <Sparkles className="size-5" />}
        </button>
      )}
      <Menu
        portal
        anchor={buttonMenu}
        onClose={() => setButtonMenu(null)}
        items={[{ id: 'assistant-hide-button', label: t('assistantHideButton'), icon: <EyeOff className="size-4" />, onClick: hideButton }]}
      />
    </>
  );
}

const subscribeQuickNoteDemand = (listener: () => void) => quickNoteFrame.subscribeDemand(listener);
const getQuickNoteDemand = () => quickNoteFrame.hasDemand();
const getServerQuickNoteDemand = () => false;

/** Loads `notes/QuickNoteFrameHost` (and its research-editor iframe) only once an editor slot is acquired. */
export function DeferredQuickNoteFrameHost() {
  const needed = useSyncExternalStore(subscribeQuickNoteDemand, getQuickNoteDemand, getServerQuickNoteDemand);
  if (!needed) return null;
  return (
    <Suspense fallback={null}>
      <LazyQuickNoteFrameHost />
    </Suspense>
  );
}

/** Loads `notes/QuickNoteModal` only once opened via `QUICK_NOTE_OPEN`. */
export function DeferredQuickNoteModal() {
  const [mounted, setMounted] = useState(false);
  const [first, setFirst] = useState('');

  useEffect(() => {
    if (mounted) return;
    const onOpen = (event: Event) => { setFirst((event as CustomEvent<string | undefined>).detail || ''); setMounted(true); };
    window.addEventListener(QUICK_NOTE_OPEN, onOpen);
    return () => window.removeEventListener(QUICK_NOTE_OPEN, onOpen);
  }, [mounted]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyQuickNoteModal initialOpen initialText={first} />
    </Suspense>
  );
}

/** Loads `CommandPalette` (and `GroupedSearchView`) only when opened. */
export function DeferredCommandPalette() {
  const { isCommandPaletteOpen } = useWorkspaceOverlays();
  if (!isCommandPaletteOpen) return null;
  return (
    <Suspense fallback={null}>
      <LazyCommandPalette />
    </Suspense>
  );
}

/** Loads `search/SearchHubModal` only when opened or triggered via search-hub events. */
export function DeferredSearchHubModal() {
  const { isSearchHubOpen, setSearchHubOpen } = useWorkspaceOverlays();
  const [mounted, setMounted] = useState(false);
  const [initialSearch, setInitialSearch] = useState<{ query: string; scope: SearchScope } | null>(null);

  if (isSearchHubOpen && !mounted) {
    setMounted(true);
  }

  useEffect(() => {
    if (mounted) return;
    const onSelection = (event: Event) => {
      setInitialSearch({ query: (event as CustomEvent<string>).detail ?? '', scope: 'local' });
      setMounted(true);
      setSearchHubOpen(true);
    };
    const onOpenWith = (event: Event) => {
      const detail = (event as CustomEvent<{ query?: string; scope?: SearchScope }>).detail;
      setInitialSearch({ query: detail?.query ?? '', scope: detail?.scope ?? 'all' });
      setMounted(true);
      setSearchHubOpen(true);
    };
    window.addEventListener('baglib:search-selection', onSelection);
    window.addEventListener(GLOBAL_SEARCH_HUB_OPEN_EVENT, onOpenWith);
    return () => {
      window.removeEventListener('baglib:search-selection', onSelection);
      window.removeEventListener(GLOBAL_SEARCH_HUB_OPEN_EVENT, onOpenWith);
    };
  }, [mounted, setSearchHubOpen]);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazySearchHubModal initialSearch={initialSearch} />
    </Suspense>
  );
}

/** KEY-839: asks about lectures that were added, and shows how far writing them down is. */
export function DeferredLectureTranscribing() {
  const { asked, queue } = useSyncExternalStore(lectureTranscribing.subscribe, lectureTranscribing.state, lectureTranscribing.state);
  return asked.length || queue.length ? <Suspense fallback={null}><LazyLectureTranscribing /></Suspense> : null;
}
