import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { matchesKeyCode } from '../actions/shortcuts';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  ExternalLink,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useTabKeysActive, useThemeLanguage } from '../context/WorkspaceContext';
import { StepCircleOf } from '../steps/StepCircle';
import { AddToPathwayRow } from '../steps/AddToPathway';
import { deckDisplayName } from '../../../shared/deck-display-name';
import { useStepProgress } from '../../hooks/useStepProgress';
import { deckReference } from '../../../shared/step-parts';
import { useRegisterRevisionContext } from '../ai/AssistantContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { AnchoredPopup } from '../ui/Layer';
import { EmptyState } from '../ui/EmptyState';
import { ReviseNextList } from './ReviseNextList';
import { AnkiTopBar } from './AnkiTopBar';
import { DeckOptionsModal } from './DeckOptionsModal';
import { queueAnkiView } from './SavedCardsPanel';
import { NoteEditorModal } from './NoteEditorModal';
import { QuestionCardEditor } from './QuestionCardEditor';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';
import {
  MISTAKE_CATEGORIES,
  kindKey,
  mistakeKey,
  type MistakeCategory,
} from '../../../shared/practice';
import { PracticeAnswer } from './PracticeAnswer';
import { SafeCardRenderer, cardTextForList, isTemplateHtml } from './SafeCardRenderer';
import {
  DEFAULT_CONTEXT_CLOZE_TEMPLATE,
  contextClozeCardFields,
  renderTemplate,
} from '../../../shared/revision/template-engine';
import {
  DEFAULT_ANKI_PRESET_EXTRA,
  DEFAULT_COLLECTION_OPTIONS,
  type AnkiPresetExtra,
} from '../../../shared/srs-options';
import type { CardNote, CardNoteTemplate, CardNoteType } from '../../../shared/types/card-notes';
import type { CardDeck } from '../../../shared/types/knowledge-cards';
import type {
  CardInfoData,
  DeckTreeNode,
  ReviewCard,
  ReviewQueue,
  ReviewRating,
} from '../../../shared/srs';

export interface SrsReviewScreenProps {
  deckId?: string | null;
  onClose: () => void;
  onCompareSimilar?: (term: string) => void;
  onNavigateSource?: (target: string) => void;
}

export function formatInterval(minutes: number | undefined, lang: string): string {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return '';
  const [value, unit] =
    minutes < 60
      ? [Math.round(minutes), 'minute']
      : minutes < 1440
      ? [Math.round(minutes / 60), 'hour']
      : minutes < 43200
      ? [Math.round(minutes / 1440), 'day']
      : minutes < 525600
      ? [Math.round(minutes / 43200), 'month']
      : [Math.round(minutes / 52560) / 10, 'year'];
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    style: 'unit',
    unit,
    unitDisplay: 'short',
  }).format(value);
}

const playCardTts = async (text: string, ttsLang: string) => {
  const pocketLang = ttsLang.startsWith('en')
    ? 'english'
    : ttsLang.startsWith('fr')
    ? 'french'
    : ttsLang.startsWith('de')
    ? 'german'
    : ttsLang.startsWith('es')
    ? 'spanish'
    : ttsLang.startsWith('it')
    ? 'italian'
    : ttsLang.startsWith('pt')
    ? 'portuguese'
    : ttsLang.startsWith('nl')
    ? 'dutch'
    : undefined;

  if (pocketLang) {
    try {
      const ttsApi = window.electronAPI?.audio?.tts;
      if (ttsApi) {
        const status = await ttsApi.getStatus().catch(() => null);
        if (status?.isLoaded) {
          await ttsApi.synthesize({
            text,
            voiceId: status.currentVoice || 'default',
            language: pocketLang,
          });
          return;
        }
      }
    } catch {}
  }

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (ttsLang) u.lang = ttsLang;
      window.speechSynthesis.speak(u);
    }
  } catch {}
};

function formatTimerClock(secs: number): string {
  const safe = Math.max(0, Math.floor(secs));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const SrsReviewScreen: React.FC<SrsReviewScreenProps> = ({
  deckId,
  onClose,
  onNavigateSource,
}) => {
  const { t, dir, lang } = useThemeLanguage();
  useRegisterRevisionContext(true);
  const keysActive = useTabKeysActive();
  const ioStrings = useMemo(
    () => ({ toggleMasks: t('ioToggleMasks'), noImage: t('ioNoImage') }),
    [t],
  );

  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [practiceDone, setPracticeDone] = useState(false);
  const [typedAnswers, setTypedAnswers] = useState<Record<string, string>>({});
  const [note, setNote] = useState<CardNote | null>(null);
  const [noteType, setNoteType] = useState<CardNoteType | null>(null);

  // Opt-in BagLib pre-reveal confidence & mistake tag
  const [trackSelfAssessment, setTrackSelfAssessment] = useState(false);
  const [preConfidence, setPreConfidence] = useState<1 | 2 | 3 | 4 | null>(null);
  const [mistakeTag, setMistakeTag] = useState<MistakeCategory | null>(null);

  // Timers, Auto Advance, More Menu & Submodals
  const startedAtRef = useRef<number>(0);
  useEffect(() => {
    startedAtRef.current = Date.now();
  }, []);
  const [elapsedSecs, setElapsedSecs] = useState(0);
  const [autoAdvanceOn, setAutoAdvanceOn] = useState(false);
  const [autoAdvanceNotice, setAutoAdvanceNotice] = useState<string | null>(null);

  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const cardStageRef = useRef<HTMLDivElement>(null);
  const ignoreNextSaveEventRef = useRef(false);

  const [cardInfoData, setCardInfoData] = useState<CardInfoData | null>(null);
  const [cardInfoOpen, setCardInfoOpen] = useState(false);
  const [optionsDeck, setOptionsDeck] = useState<DeckTreeNode | null>(null);
  const [dueModalOpen, setDueModalOpen] = useState(false);
  const [dueDaysInput, setDueDaysInput] = useState('0');
  const [editModalOpen, setEditModalOpen] = useState(false);

  const card: ReviewCard | null = queue?.cards[0] ?? null;
  const typedAnswer = card ? (typedAnswers[card.id] ?? '') : '';

  const presetExtra: AnkiPresetExtra =
    queue?.activePresetExtra ?? DEFAULT_ANKI_PRESET_EXTRA;

  const resetCardSessionState = useCallback(() => {
    setRevealed(false);
    setPracticeDone(false);
    setTypedAnswers({});
    setPreConfidence(null);
    setMistakeTag(null);
    setAutoAdvanceNotice(null);
    startedAtRef.current = Date.now();
    setElapsedSecs(0);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const api = window.electronAPI?.knowledgeCards;
      if (!api?.reviewQueue) {
        setQueue(null);
        return;
      }
      const nextQueue = await api.reviewQueue(deckId);
      setQueue(nextQueue);
      if (nextQueue.collectionOptions?.trackSelfAssessment !== undefined) {
        setTrackSelfAssessment(nextQueue.collectionOptions.trackSelfAssessment);
      } else if (api.getCollectionOptions) {
        const opts = await api.getCollectionOptions().catch(() => DEFAULT_COLLECTION_OPTIONS);
        setTrackSelfAssessment(Boolean(opts?.trackSelfAssessment));
      }
      resetCardSessionState();
    } catch {
      setError(t('srsFailed'));
    } finally {
      setLoading(false);
    }
  }, [deckId, t, resetCardSessionState]);

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      if (alive) void load();
    }, 0);
    const onExternalSaved = () => {
      if (ignoreNextSaveEventRef.current) {
        ignoreNextSaveEventRef.current = false;
        return;
      }
      if (alive) void load();
    };
    window.addEventListener(KNOWLEDGE_CARD_SAVED, onExternalSaved);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener(KNOWLEDGE_CARD_SAVED, onExternalSaved);
    };
  }, [load]);

  useEffect(() => {
    if (!queue || queue.cards.length > 0 || !queue.nextDue) return;
    const delay = Math.min(2_147_483_647, Math.max(1000, Date.parse(queue.nextDue) - Date.now() + 250));
    const timer = window.setTimeout(() => void load(), delay);
    if (typeof timer === 'object' && timer && 'unref' in timer) {
      (timer as { unref?: () => void }).unref?.();
    }
    return () => window.clearTimeout(timer);
  }, [queue, load]);

  // Load backing note + note type for rich/cloze templates
  useEffect(() => {
    let alive = true;
    const noteId = card?.noteId;
    if (!noteId || !window.electronAPI?.cardNotes?.getNote || !window.electronAPI?.cardNotes?.listTypes) {
      const timer = window.setTimeout(() => {
        if (!alive) return;
        setNote(null);
        setNoteType(null);
      }, 0);
      return () => {
        alive = false;
        window.clearTimeout(timer);
      };
    }
    void (async () => {
      try {
        const [n, types] = await Promise.all([
          window.electronAPI.cardNotes.getNote(noteId),
          window.electronAPI.cardNotes.listTypes(),
        ]);
        if (!alive) return;
        setNote(n ?? null);
        setNoteType(types.find((nt: CardNoteType) => nt.id === n?.noteTypeId) ?? null);
      } catch {
        if (alive) {
          setNote(null);
          setNoteType(null);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [card?.id, card?.noteId]);

  const renderedContent = useMemo(() => {
    if (!card) return { front: '', back: '', css: '' };
    const currentNote = note && note.id === card.noteId ? note : null;
    const currentNoteType =
      currentNote && noteType && noteType.id === currentNote.noteTypeId ? noteType : null;

    if (currentNote && currentNoteType) {
      try {
        const cardOrd = card.ord ?? 0;
        let template: Pick<CardNoteTemplate, 'ord' | 'name' | 'front' | 'back'> | undefined =
          currentNoteType.templates[cardOrd];
        let clozeNum = cardOrd + 1;

        if (currentNoteType.kind === 'cloze') {
          template = currentNoteType.templates[0] || {
            ord: 0,
            name: 'Cloze',
            front: '{{cloze:Text}}',
            back: '{{cloze:Text}}<br>{{Back Extra}}',
          };
        } else if (currentNoteType.kind === 'context_cloze') {
          template = currentNoteType.templates[0] || DEFAULT_CONTEXT_CLOZE_TEMPLATE;
        }

        if (template) {
          let fields = { ...currentNote.fields };
          if (currentNoteType.kind === 'context_cloze') {
            const cardFields = contextClozeCardFields(fields, cardOrd);
            if (cardFields) {
              fields = cardFields;
              clozeNum = 1;
            }
          }
          const frontHtml = renderTemplate(template.front, { fields, cardOrd, clozeNum }, 'front');
          const backHtml = renderTemplate(
            template.back,
            { fields, cardOrd, clozeNum, frontRendered: frontHtml, typedAnswer },
            'back',
          );
          return { front: frontHtml, back: backHtml, css: currentNoteType.css };
        }
      } catch {
        // Fallback to card front/back
      }
    }

    return {
      front: card.front,
      back: card.back || card.front,
      css: '',
    };
  }, [card, note, noteType, typedAnswer]);

  // Live timer ticking per second
  useEffect(() => {
    if (!card || !presetExtra.showTimer) return;
    if (revealed && presetExtra.stopTimerOnAnswer) return;
    const id = window.setInterval(() => {
      setElapsedSecs(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [card, presetExtra.showTimer, presetExtra.stopTimerOnAnswer, revealed]);

  // Audio playback helper for <audio> tags inside card DOM
  const replayAudio = useCallback(
    (forceQuestionToo = false) => {
      const root = cardStageRef.current;
      if (!root) return;
      const audios = Array.from(root.querySelectorAll('audio'));
      const candidates =
        revealed && presetExtra.skipQuestionWhenReplayingAnswer && !forceQuestionToo
          ? audios.slice(-1)
          : audios;
      for (const el of candidates) {
        try {
          el.currentTime = 0;
          void el.play();
        } catch {}
      }
    },
    [revealed, presetExtra.skipQuestionWhenReplayingAnswer],
  );

  // Autoplay audio on question display / answer reveal when enabled
  useEffect(() => {
    if (!card || presetExtra.disableAutoplay) return;
    const timer = window.setTimeout(() => {
      const root = cardStageRef.current;
      if (!root) return;
      const audios = Array.from(root.querySelectorAll('audio'));
      const target = audios[audios.length - 1];
      if (target) {
        try {
          target.currentTime = 0;
          void target.play();
        } catch {}
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [card?.id, revealed, presetExtra.disableAutoplay]);

  /** KEY-857: how many cards were answered here; the step's circle asks for its count again after each. */
  const [graded, setGraded] = useState(0);
  const [deckName, setDeckName] = useState('');
  useEffect(() => {
    let alive = true;
    setDeckName('');
    if (deckId) void window.electronAPI?.knowledgeCards?.decks?.().then((rows: CardDeck[]) => { const deck = rows.find(row => row.id === deckId); if (alive && deck) setDeckName(deckDisplayName(deck, t('highlightCardDefaultDeck'))); }, () => {});
    return () => { alive = false; };
  }, [deckId, t]);
  const stepCircle = <StepCircleOf progress={useStepProgress({ reference: deckId ? deckReference(deckId) : null, place: graded })} />;

  const submitGrade = useCallback(
    async (rating: ReviewRating) => {
      if (!card || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        const api = window.electronAPI?.knowledgeCards;
        if (!api?.gradeReview) return;

        const rawMs = Math.max(0, Date.now() - startedAtRef.current);
        const maxTakenMs = (presetExtra.maxTaken || 60) * 1000;
        const durationMs = Math.min(rawMs, maxTakenMs);

        if ((card.questionKind ?? 'recall') === 'recall' && !practiceDone && (preConfidence || mistakeTag)) {
          await api
            .recordAttempt?.({
              knowledgeId: card.id,
              cardRevision: card.cardRevision,
              answerText: typedAnswer,
              confidence: preConfidence ?? 3,
              checkMethod: 'self',
              result: rating === 1 ? 'incorrect' : rating === 2 ? 'partial' : 'correct',
              durationMs,
              ...(rating <= 2 && mistakeTag ? { mistakeCategory: mistakeTag } : {}),
            })
            .catch(() => {});
        }

        const nextQueue = await api.gradeReview({
          id: card.id,
          revision: card.revision,
          rating,
          durationMs,
          deckId: card.deckId ?? deckId ?? null,
        });
        setQueue(nextQueue);
        setGraded(value => value + 1);
        resetCardSessionState();
        window.dispatchEvent(new Event('baglib:srs-reviewed'));
        ignoreNextSaveEventRef.current = true;
        window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
      } catch {
        setError(t('srsFailed'));
      } finally {
        setSubmitting(false);
      }
    },
    [
      card,
      submitting,
      practiceDone,
      typedAnswer,
      preConfidence,
      mistakeTag,
      presetExtra.maxTaken,
      deckId,
      t,
      resetCardSessionState,
    ],
  );

  const handleBuryCard = useCallback(async () => {
    if (!card) return;
    const api = window.electronAPI?.knowledgeCards;
    if (!api?.buryCard) return;
    const next = await api.buryCard(card.id, deckId ?? card.deckId ?? null);
    setQueue(next);
    resetCardSessionState();
    setMoreOpen(false);
  }, [card, deckId, resetCardSessionState]);

  const handleBuryNote = useCallback(async () => {
    if (!card) return;
    const api = window.electronAPI?.knowledgeCards;
    if (!api?.buryNoteSiblings) return;
    const next = await api.buryNoteSiblings(card.id, deckId ?? card.deckId ?? null);
    setQueue(next);
    resetCardSessionState();
    setMoreOpen(false);
  }, [card, deckId, resetCardSessionState]);

  const handleSuspendCard = useCallback(async () => {
    if (!card) return;
    const api = window.electronAPI?.knowledgeCards;
    if (!api?.suspendCard) return;
    const next = await api.suspendCard(card.id, true, deckId ?? card.deckId ?? null);
    setQueue(next);
    resetCardSessionState();
    setMoreOpen(false);
  }, [card, deckId, resetCardSessionState]);

  const handleForgetCard = useCallback(async () => {
    if (!card) return;
    const api = window.electronAPI?.knowledgeCards;
    if (!api?.forgetCard) return;
    const next = await api.forgetCard(card.id, deckId ?? card.deckId ?? null);
    setQueue(next);
    resetCardSessionState();
    setMoreOpen(false);
  }, [card, deckId, resetCardSessionState]);

  const handleSetDueDateSubmit = async () => {
    if (!card) return;
    const api = window.electronAPI?.knowledgeCards;
    if (!api?.setDueDate) return;
    const days = Math.max(0, Math.floor(Number(dueDaysInput) || 0));
    const next = await api.setDueDate(card.id, days, deckId ?? card.deckId ?? null);
    setQueue(next);
    resetCardSessionState();
    setDueModalOpen(false);
  };

  const handleOpenCardInfo = useCallback(async () => {
    if (!card) return;
    setMoreOpen(false);
    const info = await window.electronAPI?.knowledgeCards?.cardInfo?.(card.id).catch(() => null);
    setCardInfoData(info ?? null);
    setCardInfoOpen(true);
  }, [card]);

  const handleOpenDeckOptions = useCallback(async () => {
    setMoreOpen(false);
    const targetId = card?.deckId ?? deckId ?? queue?.deckId;
    const tree = await window.electronAPI?.knowledgeCards?.deckTree?.().catch(() => []);
    const find = (nodes: DeckTreeNode[]): DeckTreeNode | null => {
      for (const n of nodes) {
        if (n.id === targetId) return n;
        const c = find(n.children);
        if (c) return c;
      }
      return nodes[0] ?? null;
    };
    const found = find(tree);
    if (found) setOptionsDeck(found);
  }, [card?.deckId, deckId, queue?.deckId]);

  // Auto Advance timer
  useEffect(() => {
    if (!autoAdvanceOn || !card) return;
    const secs = revealed
      ? presetExtra.secondsToShowAnswer
      : presetExtra.secondsToShowQuestion;
    if (!secs || secs <= 0) return;

    const timer = window.setTimeout(() => {
      if (presetExtra.waitForAudio && cardStageRef.current) {
        const audios = Array.from(cardStageRef.current.querySelectorAll('audio'));
        if (audios.some((a) => !a.paused && !a.ended)) {
          return;
        }
      }
      if (!revealed) {
        if (presetExtra.questionAction === 1) {
          setAutoAdvanceNotice(t('ankiAutoAdvanceReminderQuestion'));
        } else {
          setRevealed(true);
        }
      } else {
        switch (presetExtra.answerAction) {
          case 0:
            void handleBuryCard();
            break;
          case 1:
            void submitGrade(1);
            break;
          case 2:
            void submitGrade(3);
            break;
          case 3:
            void submitGrade(2);
            break;
          case 4:
            setAutoAdvanceNotice(t('ankiAutoAdvanceReminderAnswer'));
            break;
        }
      }
    }, secs * 1000);

    return () => window.clearTimeout(timer);
  }, [
    autoAdvanceOn,
    card,
    revealed,
    presetExtra.secondsToShowQuestion,
    presetExtra.secondsToShowAnswer,
    presetExtra.questionAction,
    presetExtra.answerAction,
    presetExtra.waitForAudio,
    handleBuryCard,
    submitGrade,
    t,
  ]);

  const canRevealNow =
    Boolean(card) &&
    ((card?.questionKind ?? 'recall') !== 'recall'
      ? practiceDone
      : !trackSelfAssessment || preConfidence !== null);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!keysActive.current) return;
      const hasVisibleDialog =
        editModalOpen ||
        optionsDeck !== null ||
        cardInfoOpen ||
        dueModalOpen ||
        Array.from(document.querySelectorAll('[role="dialog"], dialog[open]')).some(
          (el) =>
            !el.hasAttribute('hidden') &&
            !el.closest('[hidden]') &&
            el.getAttribute('aria-hidden') !== 'true',
        );
      if (hasVisibleDialog) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (!card) return;

      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!revealed) {
          if (canRevealNow) setRevealed(true);
        } else {
          void submitGrade(3);
        }
        return;
      }

      if (!revealed && trackSelfAssessment && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        setPreConfidence(Number(e.key) as 1 | 2 | 3 | 4);
        return;
      }

      if (revealed && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        void submitGrade(Number(e.key) as ReviewRating);
        return;
      }

      if (e.shiftKey && matchesKeyCode(e, 'a')) {
        e.preventDefault();
        setAutoAdvanceOn((prev) => !prev);
        return;
      }

      if (matchesKeyCode(e, 'r')) {
        e.preventDefault();
        replayAudio();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && matchesKeyCode(e, 'm')) {
        // Image occlusion: M shows or hides the masks, as in Anki (KEY-391). The card's own frame only hears keys
        // pressed inside it, so the screen passes M on to it.
        e.preventDefault();
        document
          .querySelectorAll<HTMLIFrameElement>('[data-srs-review-screen] iframe[data-card-frame]')
          .forEach((frame) => frame.contentWindow?.postMessage({ type: 'baglib-io-toggle' }, '*'));
      } else if (matchesKeyCode(e, 'i')) {
        e.preventDefault();
        void handleOpenCardInfo();
      } else if (matchesKeyCode(e, 'o')) {
        e.preventDefault();
        void handleOpenDeckOptions();
      } else if (matchesKeyCode(e, 'e')) {
        e.preventDefault();
        setEditModalOpen(true);
      } else if (e.key === '-') {
        e.preventDefault();
        void handleBuryCard();
      } else if (e.key === '@') {
        e.preventDefault();
        void handleSuspendCard();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    keysActive,
    card,
    revealed,
    canRevealNow,
    onClose,
    submitGrade,
    replayAudio,
    handleOpenCardInfo,
    handleOpenDeckOptions,
    handleBuryCard,
    handleSuspendCard,
    editModalOpen,
    optionsDeck,
    cardInfoOpen,
    dueModalOpen,
  ]);

  const useTemplate = Boolean(
    renderedContent.css ||
      isTemplateHtml(renderedContent.front) ||
      isTemplateHtml(renderedContent.back),
  );

  const isNew = (card?.state ?? 'new') === 'new';
  const isLearn = card?.state === 'learning' || card?.state === 'relearning';
  const isDue = Boolean(card && !isNew && !isLearn);

  const newCount = queue?.newCount ?? 0;
  const learnCount = queue?.learningCount ?? 0;
  const dueCount = queue?.dueCount ?? 0;

  return (
    <section
      dir={dir}
      data-srs-review-screen
      data-srs-review
      className="flex flex-col flex-1 min-h-0 h-full bg-canvas text-text"
    >
      {/* Top Anki Navigation */}
      <div className="shrink-0 border-b border-border/50 bg-surface/60 px-4">
        <AnkiTopBar
          activeView="review"
          onDecks={() => {
            queueAnkiView({ view: 'decks' });
            onClose();
          }}
          onAdd={() => {
            queueAnkiView({ view: 'add' });
            onClose();
          }}
          onBrowse={() => {
            queueAnkiView({ view: 'browse' });
            onClose();
          }}
          onStats={() => {
            queueAnkiView({ view: 'stats' });
            onClose();
          }}
        />
      </div>

      {/* Main Card Stage */}
      <div
        ref={cardStageRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 flex flex-col items-center"
      >
        {loading && !queue ? (
          <div className="w-full max-w-[740px] my-auto space-y-4">
            <div className="h-8 w-40 mx-auto rounded-lg bg-surface animate-pulse" />
            <div className="h-44 rounded-2xl bg-surface animate-pulse" />
          </div>
        ) : error && !queue ? (
          <div role="alert" className="w-full max-w-[560px] my-auto rounded-2xl border border-danger/30 bg-surface p-8 text-center space-y-4">
            <div className="inline-flex items-center justify-center size-11 rounded-full bg-danger/10 text-danger">
              <AlertTriangle className="size-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-danger leading-relaxed">{error}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="primary"
                size="sm"
                data-srs-retry-btn
                icon={<RotateCcw className="size-3.5" />}
                onClick={() => void load()}
              >
                {t('lookupRetry')}
              </Button>
              <Button variant="secondary" size="sm" data-srs-return-button onClick={onClose}>
                {t('ankiNavDecks')}
              </Button>
            </div>
          </div>
        ) : !card ? (
          <div className="w-full max-w-[600px] my-auto space-y-6 text-center">
            <div className="flex justify-center empty:hidden">{stepCircle}</div>
            {!queue?.nextDue && (queue?.reviewedToday ?? 0) === 0 ? (
              <div data-srs-empty-state>
                <EmptyState
                  icon={<Sparkles className="size-10 text-primary-text" />}
                  title={t('cardsEmptyTitle')}
                  description={t('cardsEmptyHowTo')}
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        data-srs-add-card-btn
                        icon={<Plus className="size-3.5" />}
                        onClick={() => {
                          queueAnkiView({ view: 'add' });
                          onClose();
                        }}
                      >
                        {t('cardsEmptyAddButton')}
                      </Button>
                      <Button variant="secondary" size="sm" data-srs-return-button onClick={onClose}>
                        {t('ankiNavDecks')}
                      </Button>
                    </div>
                  }
                />
              </div>
            ) : (
              <EmptyState
                icon={<CheckCircle className="size-10 text-emerald-500" />}
                title={t('ankiCongratsTitle')}
                description={queue?.nextDue ? `${t('srsNext')} ${new Date(queue.nextDue).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}` : t('srsEmpty')}
                action={
                  <Button variant="primary" size="sm" data-srs-return-button onClick={onClose}>
                    {t('ankiNavDecks')}
                  </Button>
                }
              />
            )}
            <ReviseNextList />
          </div>
        ) : (
          <div data-srs-card={card.id} className="w-full max-w-[760px] mx-auto my-auto space-y-6">
            {/* Hidden or subtle kind indicator for accessibility and practice cards */}
            {(card.questionKind ?? 'recall') === 'recall' ? (
              <span className="sr-only">{t(kindKey(card.questionKind ?? 'recall'))}</span>
            ) : (
              <div className="flex justify-center">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary-text">
                  {t(kindKey(card.questionKind ?? 'recall'))}
                </span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-center justify-center gap-2 rounded-xl border border-danger/40 bg-danger/10 px-4 py-2 text-sm text-danger"
              >
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {autoAdvanceNotice && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-xs text-amber-700 dark:text-amber-300">
                {autoAdvanceNotice}
              </div>
            )}

            {queue?.leechAlert && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-xs text-amber-700 dark:text-amber-300">
                {queue.leechAlert.front}
              </div>
            )}

            {/* Open Stage Card Content */}
            <div className="rounded-2xl border border-border/60 bg-surface px-6 py-8 sm:px-10 sm:py-10 shadow-xs text-center space-y-6">
              {useTemplate ? (
                <div data-srs-answer={revealed ? 'true' : undefined}>
                  <SafeCardRenderer
                    html={revealed ? renderedContent.back : renderedContent.front}
                    css={renderedContent.css}
                    side={revealed ? 'back' : 'front'}
                    rtl={dir === 'rtl'}
                    onTypedAnswerChange={(val) => {
                      setTypedAnswers((prev) => ({ ...prev, [card.id]: val }));
                    }}
                    onPlayTts={playCardTts}
                    ioStrings={ioStrings}
                  />
                  <span className="sr-only">
                    {cardTextForList(renderedContent.front || card.front, 'front', t('noteHasPicture'))}
                  </span>
                  {revealed && (
                    <span className="sr-only">
                      {cardTextForList(renderedContent.back || card.back, 'back', t('noteHasPicture'))}
                    </span>
                  )}
                </div>
              ) : (
                <>
                  <div
                    dir="auto"
                    className="text-xl sm:text-2xl font-medium leading-[2.2] text-text whitespace-pre-wrap break-words"
                  >
                    {renderedContent.front}
                  </div>

                  {revealed && (
                    <div
                      data-srs-answer
                      dir="auto"
                      className="pt-6 border-t border-border/70 text-lg sm:text-xl leading-[2.2] text-text whitespace-pre-wrap break-words"
                    >
                      {renderedContent.back}
                    </div>
                  )}
                </>
              )}

              {/* Non-recall interactive practice controls */}
              {(card.questionKind ?? 'recall') !== 'recall' && !revealed && (
                <div className="pt-2">
                  <PracticeAnswer
                    key={`${card.id}-${card.cardRevision}`}
                    card={card}
                    onRecorded={() => {
                      setPracticeDone(true);
                      setRevealed(true);
                    }}
                  />
                </div>
              )}

              {/* Opt-in Pre-reveal Self-assessment mode */}
              {trackSelfAssessment && (card.questionKind ?? 'recall') === 'recall' && !revealed && (
                <div
                  data-srs-confidence-group
                  className="pt-4 border-t border-border/50 flex flex-wrap items-center justify-center gap-2"
                >
                  <span className="text-xs text-text-muted me-1">{t('practiceConfidence')}</span>
                  {([1, 2, 3, 4] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      data-srs-confidence={lvl}
                      onClick={() => setPreConfidence(lvl)}
                      className={`px-3 py-1 rounded-xl text-xs font-medium border cursor-pointer transition-colors tabular-nums ${
                        preConfidence === lvl
                          ? 'bg-primary text-primary-contrast border-primary'
                          : 'bg-canvas border-border text-text hover:bg-surface'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              )}

              {/* Optional Mistake Category after reveal when self-assessment enabled */}
              {trackSelfAssessment && revealed && (
                <div className="pt-3 flex flex-wrap items-center justify-center gap-1.5">
                  {MISTAKE_CATEGORIES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMistakeTag((prev) => (prev === m ? null : m))}
                      className={`px-2.5 py-0.5 rounded-lg text-[11px] border cursor-pointer ${
                        mistakeTag === m
                          ? 'border-primary bg-primary/12 text-primary-text font-medium'
                          : 'border-border/60 text-text-muted hover:text-text'
                      }`}
                    >
                      {t(mistakeKey(m))}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Anki Controls Bar */}
      {card && (
        <footer className="shrink-0 border-t border-border bg-surface/95 ps-4 pe-16 sm:px-6 py-3">
          <div className="max-w-[740px] mx-auto flex items-center justify-between gap-3">
            {/* Start: Edit */}
            <div className="w-24 flex justify-start shrink-0">
              <Button
                variant="secondary"
                size="sm"
                data-srs-edit
                onClick={() => setEditModalOpen(true)}
              >
                {t('ankiReviewerEdit')}
              </Button>
            </div>

            {/* Center: Queues + Show Answer OR 4 Rating Buttons with Intervals */}
            <div className="flex-1 flex flex-col items-center justify-center gap-2 min-w-0">
              {!revealed ? (
                <>
                  <div
                    data-srs-queue-counts
                    className="flex items-center justify-center gap-3 text-xs font-semibold tabular-nums"
                  >
                    <span
                      data-srs-new-count
                      className={`text-blue-600 dark:text-blue-400 ${
                        isNew ? 'underline underline-offset-4 decoration-2' : 'opacity-80'
                      }`}
                    >
                      {newCount}
                    </span>
                    <span className="text-text-muted/50">+</span>
                    <span
                      data-srs-learning-count
                      className={`text-rose-600 dark:text-rose-400 ${
                        isLearn ? 'underline underline-offset-4 decoration-2' : 'opacity-80'
                      }`}
                    >
                      {learnCount}
                    </span>
                    <span className="text-text-muted/50">+</span>
                    <span
                      data-srs-due-count
                      className={`text-emerald-600 dark:text-emerald-400 ${
                        isDue ? 'underline underline-offset-4 decoration-2' : 'opacity-80'
                      }`}
                    >
                      {dueCount}
                    </span>
                  </div>
                  <Button
                    variant="primary"
                    data-srs-reveal
                    disabled={!canRevealNow}
                    onClick={() => setRevealed(true)}
                    className="min-w-[176px] h-9.5 px-6 rounded-xl font-semibold"
                  >
                    {t('ankiReviewerShowAnswer')}
                  </Button>
                </>
              ) : (
                <div className="flex flex-wrap items-end justify-center gap-2.5 sm:gap-4">
                  {(
                    [
                      {
                        r: 1 as ReviewRating,
                        label: t('srsAgain'),
                        cls: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20',
                      },
                      {
                        r: 2 as ReviewRating,
                        label: t('srsHard'),
                        cls: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20',
                      },
                      {
                        r: 3 as ReviewRating,
                        label: t('srsGood'),
                        cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20',
                      },
                      {
                        r: 4 as ReviewRating,
                        label: t('srsEasy'),
                        cls: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20',
                      },
                    ] as const
                  ).map(({ r, label, cls }) => {
                    const ivl = formatInterval(card.intervals?.[r], lang);
                    return (
                      <div key={r} className="flex flex-col items-center gap-1">
                        <span className="text-[11px] font-medium text-text-muted tabular-nums min-h-[16px]">
                          {ivl}
                        </span>
                        <button
                          type="button"
                          disabled={submitting}
                          data-srs-rating={r}
                          onClick={() => void submitGrade(r)}
                          className={`min-w-[74px] sm:min-w-[84px] h-9 px-3 rounded-xl border text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 ${cls}`}
                        >
                          {label}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* End: Timer + More Menu */}
            <div className="min-w-28 flex items-center justify-end gap-2 shrink-0">
              {presetExtra.showTimer && (
                <span
                  data-srs-timer
                  className="text-xs font-mono text-text-muted tabular-nums"
                >
                  {formatTimerClock(elapsedSecs)}
                </span>
              )}

              <div className="relative">
                <Button
                  ref={moreBtnRef}
                  variant="secondary"
                  size="sm"
                  data-srs-more
                  data-srs-card-menu-trigger
                  icon={<MoreHorizontal className="size-3.5" />}
                  onClick={() => setMoreOpen((v) => !v)}
                >
                  {t('ankiReviewerMore')}
                </Button>

                {moreOpen && (
                  <AnchoredPopup
                    anchor={moreBtnRef}
                    align="end"
                    onClose={() => setMoreOpen(false)}
                    className="w-60 rounded-xl border border-border bg-surface p-1.5 shadow-lg z-50"
                  >
                    <div role="menu" className="flex flex-col gap-0.5 text-sm">
                      <button
                        type="button"
                        role="menuitem"
                        data-srs-more-info
                        onClick={() => void handleOpenCardInfo()}
                        className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span>{t('ankiMoreCardInfo')}</span>
                        <span className="text-xs text-text-muted">I</span>
                      </button>

                      {deckId && deckName && <AddToPathwayRow icon material={{ reference: deckReference(deckId), title: deckName }} onDone={() => setMoreOpen(false)}
                        className="flex w-full items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-start text-text cursor-pointer" />}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleOpenDeckOptions()}
                        className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span>{t('ankiOverviewOptions')}</span>
                        <span className="text-xs text-text-muted">O</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          replayAudio();
                        }}
                        className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Volume2 className="size-3.5 text-text-muted" aria-hidden="true" />
                          <span>{t('ankiMoreReplayAudio')}</span>
                        </span>
                        <span className="text-xs text-text-muted">R</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAutoAdvanceOn((prev) => !prev);
                          setMoreOpen(false);
                        }}
                        className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          {autoAdvanceOn ? (
                            <Pause className="size-3.5 text-primary-text" aria-hidden="true" />
                          ) : (
                            <Play className="size-3.5 text-text-muted" aria-hidden="true" />
                          )}
                          <span>{t('ankiMoreAutoAdvance')}</span>
                        </span>
                        <span className="text-xs text-text-muted">Shift+A</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          const nextVal = !trackSelfAssessment;
                          setTrackSelfAssessment(nextVal);
                          setMoreOpen(false);
                          await window.electronAPI?.knowledgeCards
                            ?.setCollectionOptions?.({ trackSelfAssessment: nextVal })
                            ?.catch(() => {});
                        }}
                        className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span>{t('ankiMoreSelfAssessmentMode')}</span>
                        <span className="text-xs text-primary-text">
                          {trackSelfAssessment ? '✓' : ''}
                        </span>
                      </button>

                      <div className="my-1 border-t border-border/60" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleBuryCard()}
                        className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span>{t('ankiMoreBuryCard')}</span>
                        <span className="text-xs text-text-muted">-</span>
                      </button>

                      {card.noteId && (
                        <button
                          type="button"
                          role="menuitem"
                          data-srs-bury-siblings
                          onClick={() => void handleBuryNote()}
                          className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                        >
                          {t('ankiMoreBuryNote')}
                        </button>
                      )}

                      {(queue?.buriedCount ?? 0) > 0 && (
                        <button
                          type="button"
                          role="menuitem"
                          data-srs-unbury
                          onClick={async () => {
                            setMoreOpen(false);
                            await window.electronAPI?.knowledgeCards?.unbury?.(
                              deckId ?? card.deckId ?? null,
                            );
                            await load();
                          }}
                          className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                        >
                          {t('ankiOverviewUnbury')}
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleSuspendCard()}
                        className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span>{t('ankiMoreSuspendCard')}</span>
                        <span className="text-xs text-text-muted">@</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          setDueDaysInput('0');
                          setDueModalOpen(true);
                        }}
                        className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        {t('ankiMoreSetDueDate')}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        data-srs-forget-card
                        onClick={() => void handleForgetCard()}
                        className="text-start px-3 py-2 rounded-lg hover:bg-danger/10 text-danger cursor-pointer"
                      >
                        {t('ankiMoreForgetCard')}
                      </button>

                      {card.sourceRef && onNavigateSource && (
                        <>
                          <div className="my-1 border-t border-border/60" />
                          <button
                            type="button"
                            role="menuitem"
                            data-card-source={card.id}
                            onClick={() => {
                              setMoreOpen(false);
                              onNavigateSource(card.sourceRef!);
                            }}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-canvas text-primary-text cursor-pointer"
                          >
                            <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                            <span dir="auto" className="truncate">
                              {card.sourceLabel || card.sourceKind}
                            </span>
                            {dir === 'rtl' ? (
                              <ArrowLeft className="size-3 ms-auto shrink-0" aria-hidden="true" />
                            ) : (
                              <ArrowRight className="size-3 ms-auto shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </AnchoredPopup>
                )}
              </div>
              {stepCircle}
            </div>
          </div>
        </footer>
      )}

      {/* Card Info Modal */}
      <Modal
        open={cardInfoOpen}
        onClose={() => setCardInfoOpen(false)}
        title={t('ankiCardInfoTitle')}
        size="lg"
      >
        <div dir={dir} data-card-info-modal className="space-y-4 max-h-[75vh] overflow-y-auto">
          {cardInfoData ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm rounded-xl border border-border bg-canvas/50 p-3.5">
                <div>
                  <div className="text-xs text-text-muted">{t('ankiColDeck')}</div>
                  <div dir="auto" className="font-medium truncate">
                    {cardInfoData.deckName}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-text-muted">{t('ankiCardInfoAdded')}</div>
                  <div className="font-medium tabular-nums">
                    {new Date(cardInfoData.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-text-muted">{t('ankiCardInfoFirstReview')}</div>
                  <div className="font-medium tabular-nums">
                    {cardInfoData.firstReviewAt
                      ? new Date(cardInfoData.firstReviewAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-text-muted">{t('ankiCardInfoLatestReview')}</div>
                  <div className="font-medium tabular-nums">
                    {cardInfoData.lastReviewAt
                      ? new Date(cardInfoData.lastReviewAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-text-muted">{t('ankiCardInfoDue')}</div>
                  <div className="font-medium tabular-nums">
                    {new Date(cardInfoData.dueAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-text-muted">{t('ankiCardInfoInterval')}</div>
                  <div className="font-medium tabular-nums">{cardInfoData.scheduledDays}d</div>
                </div>
                <div>
                  <div className="text-xs text-text-muted">{t('ankiCardInfoStability')}</div>
                  <div className="font-medium tabular-nums">{cardInfoData.stability.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-xs text-text-muted">{t('ankiCardInfoEaseDiff')}</div>
                  <div className="font-medium tabular-nums">{cardInfoData.difficulty.toFixed(2)}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs text-text-muted">
                <span>{t('ankiCardInfoReviewsCount', { count: cardInfoData.reviews.length })}</span>
                <span>{t('ankiCardInfoLapsesCount', { count: cardInfoData.lapses })}</span>
              </div>

              {cardInfoData.reviews.length > 0 && (
                <div className="rounded-xl border border-border overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-canvas text-text-muted">
                      <tr>
                        <th className="px-3 py-2 text-start">{t('ankiCardInfoLogDate')}</th>
                        <th className="px-3 py-2 text-start">{t('ankiCardInfoLogType')}</th>
                        <th className="px-3 py-2 text-end">{t('ankiCardInfoLogRating')}</th>
                        <th className="px-3 py-2 text-end">{t('ankiCardInfoLogInterval')}</th>
                        <th className="px-3 py-2 text-end">{t('ankiCardInfoLogTime')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {cardInfoData.reviews.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-1.5 tabular-nums">
                            {new Date(r.reviewedAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                          </td>
                          <td className="px-3 py-1.5">{r.stateBefore}</td>
                          <td className="px-3 py-1.5 text-end tabular-nums">{r.rating}</td>
                          <td className="px-3 py-1.5 text-end tabular-nums">
                            {r.scheduledDays < 0 ? `${Math.abs(r.scheduledDays)}s` : `${r.scheduledDays}d`}
                          </td>
                          <td className="px-3 py-1.5 text-end tabular-nums">
                            {(r.durationMs / 1000).toFixed(1)}s
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-text-muted py-4 text-center">{t('savedCardsEmpty')}</p>
          )}
        </div>
      </Modal>

      {/* Set Due Date Modal */}
      <Modal
        open={dueModalOpen}
        onClose={() => setDueModalOpen(false)}
        title={t('ankiMoreSetDueDate')}
        size="sm"
      >
        <div dir={dir} className="space-y-4">
          <input
            type="number"
            min={0}
            max={36500}
            value={dueDaysInput}
            onChange={(e) => setDueDaysInput(e.target.value)}
            className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm tabular-nums"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDueModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleSetDueDateSubmit()}>
              {t('ankiOptSave')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Current Card / Note Modal */}
      {card?.noteId && note ? (
        <NoteEditorModal
          isOpen={editModalOpen}
          note={note}
          onClose={() => setEditModalOpen(false)}
          onSaved={() => {
            setEditModalOpen(false);
            void load();
          }}
        />
      ) : (
        <Modal
          open={editModalOpen}
          onClose={() => setEditModalOpen(false)}
          title={t('ankiReviewerEdit')}
          size="md"
        >
          {card && (
            <QuestionCardEditor
              card={card}
              onSaved={() => {
                setEditModalOpen(false);
                void load();
              }}
              onCancel={() => setEditModalOpen(false)}
            />
          )}
        </Modal>
      )}

      {/* Deck Options Modal from Reviewer More Menu */}
      <DeckOptionsModal
        open={optionsDeck !== null}
        deck={optionsDeck}
        onClose={() => setOptionsDeck(null)}
        onSaved={() => void load()}
      />
    </section>
  );
};
