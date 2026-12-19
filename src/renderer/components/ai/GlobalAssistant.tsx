'use client';
import { markAiGenerated } from '../../../shared/ai-principles';
/**
 * KEY-384: the app-wide AI assistant: a floating button on every tab and a chat panel that keeps its conversation
 * while the user moves around. It talks naturally, uses what the user attaches (notes, ayahs, hadith, book pages)
 * and the open chapter in the editor, and cites them. Quick actions adapt to the page; flashcards keep the checked
 * study-assistant pipeline with approval, and the full study tools stay one click away.
 */
import React, { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BookA, BookOpenText, Bot, Check, Copy, Feather, FilePlus2, EyeOff, FileText, Headphones, Languages, Loader2, Maximize2, MessageSquare, Minimize2, NotebookPen, Quote, Plus, RotateCcw, Send, Settings, ShieldCheck, Sparkles, UserCheck, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { ASSISTANT_BUTTON_EVENT, assistantButtonShown, showAssistantButton, useAssistant, type AssistantMessage, type AssistantReader } from './AssistantContext';
import { Menu } from '../ui/Menu';
import { useToastOptional } from '../ui/Toast';
import { aiErrorText } from './ai-error-text';
import type { AIResearchResult, AIResearchToolType } from '../../../shared/types/ai';
import { useRemoteConsent } from './useRemoteConsent';
import { useLearningMode } from './useLearningMode';
import { moduleFromWorkspaceView } from '../../../shared/ai-learning-mode';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { answerForInsert } from '../../../shared/research-ai';
import { splitCitedTextParts } from '../../../shared/cited-answer';
import { cardSourceKind, passageKind, type AssistantCard } from '../../../shared/study-assistant';
import type { ChatAction, ChatSourceRef } from '../../../shared/assistant-chat';
import { bookStudyTarget, matchesStudyQuery, parseBookTarget } from '../../../shared/study-notes';
import { isUnableToolReply, looksLikeActionRequest, matchActionFollowUp, type AiActionHistoryEntry } from '../../../shared/ai-actions';
import { searchCorpus, type CorpusOption } from '../../utils/corpus-lookup';
import { collectionKeys } from '../../utils/sunnah-collections';
import { openStudyNote } from '../../utils/study-navigation';
import { requestBookRevision } from '../../libs/revision-intent';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { ContextMenu } from '../ui/ContextMenu';
import type { TranslationKey } from '../../translations';
import { aiActionErrorText, AiActionsPreviewCard, dispatchAiActionEvents, type ActionPlanMessage, type ActionSelections, type ActionUndoneMessage } from './AiActionsPreview';

const AISettingsModal = React.lazy(() => import('./AISettingsModal').then(module => ({ default: module.AISettingsModal })));
const StudyAssistant = React.lazy(() => import('../notes/StudyAssistant').then(module => ({ default: module.StudyAssistant })));
const ExplainBack = React.lazy(() => import('../notes/ExplainBack').then(module => ({ default: module.ExplainBack })));

type QuickAction = ChatAction | 'cards';
const chapterActions: [QuickAction, TranslationKey][] = [['summarize', 'researchAiPromptSummarize'], ['rewrite', 'researchAiPromptRewrite'], ['translate', 'researchAiPromptTranslate'], ['outline', 'researchAiPromptOutline'], ['review', 'researchAiPromptReview']];
const studyActions: [QuickAction, TranslationKey][] = [['summarize', 'assistantActionSummarize'], ['explain', 'assistantActionExplain'], ['guide', 'assistantTaskGuide'], ['questions', 'assistantTaskQuestions'], ['terms', 'assistantTaskTerms'], ['cards', 'assistantTaskCards']];
/** Reading tools, offered while a book is open (they were the reader's own side panel until KEY-516). */
const readerTools: [AIResearchToolType, TranslationKey, typeof BookA][] = [['chat', 'aiToolChat', MessageSquare], ['contextual_dictionary', 'aiToolLexicon', BookA], ['structured_summary', 'aiToolSummary', FileText], ['biographical_tarajim', 'aiToolTarajim', UserCheck], ['inline_translation', 'aiToolTranslation', Languages]];
const subscribeButton = (notify: () => void) => { window.addEventListener(ASSISTANT_BUTTON_EVENT, notify); return () => window.removeEventListener(ASSISTANT_BUTTON_EVENT, notify); };
type CardsMessage = { id: number; role: 'cards'; cards: AssistantCard[]; state: Record<number, 'added' | 'skipped'> };
type Message = AssistantMessage | CardsMessage | ActionPlanMessage | ActionUndoneMessage;

export function GlobalAssistant() {
  const { t, lang, dir, viewMode, setViewMode, books, refreshBooks } = useWorkspace();
  const assistant = useAssistant();
  const { open, setOpen, sources, setSources, page, draft, setDraft } = assistant;
  const messages = assistant.messages as Message[];
  const setMessages = assistant.setMessages as React.Dispatch<React.SetStateAction<Message[]>>;
  const consent = useRemoteConsent();
  const translationConsent = useRemoteConsent('translation');
  const toast = useToastOptional();
  const buttonShown = useSyncExternalStore(subscribeButton, assistantButtonShown, () => true);
  const [buttonMenu, setButtonMenu] = useState<{ x: number; y: number } | null>(null);
  // The window opens small at the bottom; it can be made a panel along the side.
  const [expanded, setExpanded] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  // The assistant is loaded on its first opening (KEY-589), already open: read the book then, not only on a later opening.
  const [book, setBook] = useState<AssistantReader | null>(() => (open ? assistant.reader() : null));
  if (wasOpen !== open) { setWasOpen(open); if (open) { setExpanded(false); setBook(assistant.reader()); } }
  const reading = viewMode === 'reader' ? book : null;
  const [targetLang, setTargetLang] = useState('ar');
  const [readerConsent, setReaderConsent] = useState<AIResearchToolType | null>(null);
  const { modeFor } = useLearningMode();
  const { notes } = useStudyNotes();
  const [busy, setBusy] = useState(false);
  const [usePage, setUsePage] = useState(true);
  const [consentFor, setConsentFor] = useState<{ text: string; action?: QuickAction; label: string; revealFullAnswer?: boolean; attempt?: string; hintMessageId?: number } | null>(null);
  const [attempts, setAttempts] = useState<Record<number, string>>({});
  const [hintMeta, setHintMeta] = useState<Record<number, { question: string; action?: QuickAction; label?: string; revealed?: boolean; readerTool?: AIResearchToolType }>>({});
  const [picker, setPicker] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; items: CorpusOption[] }>({ query: '', items: [] });
  const [lectures, setLectures] = useState<Array<{ id: string; title: string }>>([]);
  const [manuscripts, setManuscripts] = useState<Array<{ id: string; title: string }>>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [studyTools, setStudyTools] = useState(false);
  const [explain, setExplain] = useState<ChatSourceRef | null>(null);
  const [actionsMode, setActionsMode] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);
  const chapter = usePage && page?.chapterId ? page : null;
  const actions = chapter ? chapterActions : studyActions;
  const activeModule = assistant.inRevisionOrTest ? 'revision' : chapter ? 'researchEditor' : moduleFromWorkspaceView(viewMode);
  const learningMode = modeFor(activeModule, assistant.inRevisionOrTest);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages, busy, open]);
  useEffect(() => {
    if (!picker) return;
    let live = true;
    void window.electronAPI?.lectures?.list?.().then(list => { if (live && Array.isArray(list)) setLectures(list); }).catch(() => {});
    void window.electronAPI?.manuscripts?.list?.(false).then(list => { if (live && Array.isArray(list)) setManuscripts(list); }).catch(() => {});
    return () => { live = false; };
  }, [picker]);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    let live = true;
    const timer = setTimeout(() => { void searchCorpus(['quran', 'hadith', 'poem'], term, id => t(collectionKeys[id]), 6).then(items => { if (live) setFound({ query: term, items }); }).catch(() => { if (live) setFound({ query: term, items: [] }); }); }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query, t]);
  const bookHits = useMemo(() => (query.trim().length < 2 ? books.slice(0, 5) : books.filter(book => matchesStudyQuery(`${book.title} ${book.author ?? ''}`, query)).slice(0, 5)), [books, query]);
  const noteHits = useMemo(() => (query.trim().length < 2 ? notes.slice(0, 5) : notes.filter(note => matchesStudyQuery(`${note.title} ${note.content}`, query)).slice(0, 5)), [notes, query]);
  const lectureHits = useMemo(() => (query.trim().length < 2 ? lectures.slice(0, 4) : lectures.filter(lecture => matchesStudyQuery(lecture.title, query)).slice(0, 4)), [lectures, query]);
  const manuscriptHits = useMemo(() => (query.trim().length < 2 ? manuscripts.slice(0, 4) : manuscripts.filter(ms => matchesStudyQuery(ms.title, query)).slice(0, 4)), [manuscripts, query]);
  const corpusHits = query.trim().length >= 2 && found.query === query.trim() ? found.items : [];
  const attach = (ref: ChatSourceRef) => setSources(current => (current.some(item => item.target === ref.target) || current.length >= 20 ? current : [...current, ref]));
  const push = (message: Message) => setMessages(current => [...current, message]);
  const id = () => ++nextId.current;
  const errorText = (code: string, detail?: string) => {
    const keys: Record<string, TranslationKey> = {
      'not-configured': 'researchAiNotConfigured', 'needs-selection': 'researchAiNeedsSelection', 'ai-disabled': 'assistantErrorDisabled', 'learning-mode-off': 'aiLearningModeOffNotice', busy: 'assistantErrorBusy',
      'provider-quota': 'aiErrorQuota', 'provider-busy': 'aiErrorBusy', 'provider-auth': 'aiErrorAuth', 'provider-too-large': 'aiErrorTooLarge', 'provider-model': 'aiErrorModel', 'provider-terms': 'aiErrorTerms', 'no-sources': 'assistantCardsNeedSources', 'invalid-output': 'assistantErrorUnchecked',
    };
    const base = keys[code] ? t(keys[code]) : t('researchAiProviderError').replace('{message}', detail || code);
    return detail && keys[code] && code.startsWith('provider') ? `${base}\n${t('aiErrorDetail').replace('{detail}', detail)}` : base;
  };

  /** Sends a message or a quick action; the provider is checked first and a remote one is asked about once. */
  const send = async (text: string, action?: QuickAction, label?: string, options?: { revealFullAnswer?: boolean; attempt?: string; hintMessageId?: number }) => {
    if (learningMode === 'off') return;
    if (busy || (!action && !text.trim())) return;
    const status = await consent.check().catch(() => ({ local: false, allowed: false, ready: false }));
    if (!status.ready) { push({ id: id(), role: 'error', text: t('researchAiNotConfigured'), settings: true }); return; }
    if (!status.local && !status.allowed) { setConsentFor({ text, action, label: label ?? text, ...options }); return; }
    setConsentFor(null);
    void run(text, action, label ?? text, status.allowed, options);
  };
  const allowAndSend = async () => {
    if (!consentFor) return;
    const pending = consentFor;
    await consent.allow();
    setConsentFor(null);
    void run(pending.text, pending.action, pending.label, true, {
      revealFullAnswer: pending.revealFullAnswer,
      attempt: pending.attempt,
      hintMessageId: pending.hintMessageId,
    });
  };

  const buildActionHistory = (): AiActionHistoryEntry[] => {
    const entries: AiActionHistoryEntry[] = [];
    for (const msg of messages) {
      if (msg.role !== 'action-plan' || !msg.executionId) continue;
      if (msg.status !== 'executed' && msg.status !== 'undone') continue;
      const stepsById = new Map((msg.executedSteps ?? []).map(step => [step.stepId, step]));
      entries.push({
        executionId: msg.executionId,
        status: msg.status,
        steps: msg.plan.steps.map(step => {
          const exec = stepsById.get(step.stepId);
          const importedWorkIds = exec?.outputPaths?.reduce<Record<string, string>>((acc, p) => {
            const wid = msg.importedWorkIds?.[p];
            if (wid) acc[p] = wid;
            return acc;
          }, {});
          return {
            tool: step.tool,
            summary: step.summary,
            ...(exec?.sourceLabel || step.details.sourceLabel ? { sourceLabel: exec?.sourceLabel || step.details.sourceLabel } : {}),
            ...(exec?.sourceWorkId ? { sourceWorkId: exec.sourceWorkId } : {}),
            ...(exec?.outputPaths?.length ? { outputPaths: exec.outputPaths } : {}),
            ...(exec?.openTarget ? { openTarget: exec.openTarget } : {}),
            ...(importedWorkIds && Object.keys(importedWorkIds).length > 0 ? { importedWorkIds } : {}),
          };
        }),
      });
    }
    return entries;
  };

  const run = async (text: string, action: QuickAction | undefined, label: string, allowRemote: boolean, options?: { revealFullAnswer?: boolean; attempt?: string; hintMessageId?: number }) => {
    const selection = chapter?.selectedText?.() || undefined;
    if (!options?.revealFullAnswer) {
      push({ id: id(), role: 'user', text: action ? (text.trim() ? `${label}\n${text.trim()}` : label) + (selection && action !== 'outline' ? `\n«${selection.length > 140 ? selection.slice(0, 140) + '…' : selection}»` : '') : text.trim() });
    }
    if (!action && !options?.revealFullAnswer) setDraft('');
    setBusy(true);
    try {
      await chapter?.flush?.();
      const actionHistory = buildActionHistory();
      const followUp = !action && !options?.revealFullAnswer ? matchActionFollowUp(text) : null;
      if (followUp) {
        const latestExecuted = [...messages].reverse().find(
          (item): item is ActionPlanMessage => item.role === 'action-plan' && item.status === 'executed' && Boolean(item.executionId)
        );
        if (followUp === 'undo' && latestExecuted) {
          await undoActionPlan(latestExecuted);
          return;
        }
        const firstOutput = latestExecuted?.executedSteps?.flatMap(s => s.outputPaths ?? [])[0];
        if (followUp === 'open' && latestExecuted) {
          if (firstOutput) {
            await openActionOutput(latestExecuted, firstOutput);
            const name = firstOutput.split(/[\\/]/u).pop() || firstOutput;
            push({ id: id(), role: 'assistant', text: t('aiActionOutputOpenedConfirm', { name }), citations: [], sourceCount: 0 });
            return;
          }
          if (latestExecuted.openTargets?.[0]) {
            openSource(latestExecuted.openTargets[0]);
            push({ id: id(), role: 'assistant', text: t('aiActionOutputOpenedConfirm', { name: latestExecuted.openTargets[0] }), citations: [], sourceCount: 0 });
            return;
          }
        }
        if (followUp === 'add-to-library' && latestExecuted) {
          const firstPdf = latestExecuted.executedSteps?.flatMap(s => s.outputPaths ?? []).find(p => p.toLowerCase().endsWith('.pdf'));
          if (firstPdf) {
            const added = await addActionOutputToLibrary(latestExecuted, firstPdf);
            if (added) {
              const name = firstPdf.split(/[\\/]/u).pop() || firstPdf;
              push({ id: id(), role: 'assistant', text: t('aiActionOutputAddedConfirm', { name }), citations: [], sourceCount: 0 });
            }
            return;
          }
        }
        if (followUp !== 'undo') {
          push({ id: id(), role: 'assistant', text: t('aiActionNoRecentOutput'), citations: [], sourceCount: 0 });
          return;
        }
      }

      const actionIntent = looksLikeActionRequest(text);
      if (!action && !options?.revealFullAnswer && (actionsMode || actionIntent)) {
        const res = await window.electronAPI.aiActions.plan({
          instruction: text.trim(),
          language: lang === 'ar' ? 'ar' : 'en',
          allowRemote,
          context: {
            selectedText: selection,
            activeTarget: sources[0]?.target,
            activeLabel: sources[0]?.label,
            sources: sources.map(s => ({ target: s.target, label: s.label })),
            ...(actionHistory.length > 0 ? { actionHistory } : {}),
          },
        });
        if (res.ok && res.kind === 'plan') push({ id: id(), role: 'action-plan', plan: res.plan, status: 'pending' });
        else if (res.ok && res.kind === 'unsupported') push({ id: id(), role: 'error', text: t('aiActionUnsupported'), settings: true });
        else if (res.ok && res.kind === 'message') {
          if (actionIntent && (!res.text.trim() || isUnableToolReply(res.text))) {
            push({ id: id(), role: 'error', text: t('aiActionUnsupported'), settings: true });
          } else {
            push({ id: id(), role: 'assistant', text: res.text, citations: [], sourceCount: 0 });
          }
        }
        else if (!res.ok) push({ id: id(), role: 'error', text: aiActionErrorText(res.error, res.detail, t), settings: ['not-configured', 'ai-disabled', 'learning-mode-off', 'provider-error'].includes(res.error) });
        return;
      }
      if (action === 'cards') {
        const passages = sources.filter(ref => !ref.target.startsWith('note:') && passageKind(ref.target)).map(ref => ({ target: ref.target, label: ref.label }));
        const noteIds = sources.filter(ref => ref.target.startsWith('note:')).map(ref => ref.target.slice(5).split('#')[0]);
        if (!noteIds.length && !passages.length) { push({ id: id(), role: 'error', text: t('assistantCardsNeedSources') }); return; }
        const result = await window.electronAPI.studyAssistant.ask({
          task: 'cards', question: text.trim(), language: lang === 'ar' ? 'ar' : 'en', allowRemote, notes: noteIds, books: [], passages,
          module: activeModule, inRevisionOrTest: assistant.inRevisionOrTest,
        });
        if (result.ok && result.data.cards.length) push({ id: id(), role: 'cards', cards: result.data.cards, state: {} });
        else push({ id: id(), role: 'error', text: result.ok ? t('assistantErrorUnchecked') : errorText(result.error, result.detail) });
        return;
      }
      const history = messages.filter((message): message is Extract<Message, { role: 'user' | 'assistant' }> => message.role === 'user' || message.role === 'assistant').map(message => ({ role: message.role, text: message.text }));
      const result = await window.electronAPI.studyAssistant.chat({
        messages: [...history, ...(text.trim() ? [{ role: 'user' as const, text: text.trim() }] : [])],
        sources, chapterId: chapter?.chapterId, selection, action, lang: lang === 'ar' ? 'ar' : 'en', allowRemote,
        module: activeModule, inRevisionOrTest: assistant.inRevisionOrTest, revealFullAnswer: options?.revealFullAnswer, attempt: options?.attempt,
        ...(actionHistory.length > 0 ? { actionHistory } : {}),
      });
      if (result.ok) {
        const msgId = id();
        push({ id: msgId, role: 'assistant', text: result.text, citations: result.citations, sourceCount: result.sourceCount, isTranslation: result.isTranslation });
        if (options?.hintMessageId) {
          setHintMeta(current => ({ ...current, [options.hintMessageId!]: { ...current[options.hintMessageId!], revealed: true } }));
        } else if (learningMode === 'hints' && !options?.revealFullAnswer) {
          setHintMeta(current => ({ ...current, [msgId]: { question: text, action, label } }));
        }
      } else {
        push({ id: id(), role: 'error', text: errorText(result.error, result.detail), settings: ['not-configured', 'provider-quota', 'provider-busy', 'provider-auth', 'provider-too-large', 'provider-model', 'provider-terms', 'ai-disabled', 'learning-mode-off'].includes(result.error) });
      }
    } catch (error) {
      push({ id: id(), role: 'error', text: errorText('engine-failed', error instanceof Error ? error.message : String(error)) });
    } finally {
      setBusy(false);
    }
  };

  /** A reading tool on the open book: on the words that were chosen, or on what is written in the box. */
  const runReaderTool = async (tool: AIResearchToolType, options?: { revealFullAnswer?: boolean; attempt?: string; hintMessageId?: number; query?: string }) => {
    const now = assistant.reader() ?? book;
    const label = t(readerTools.find(entry => entry[0] === tool)![1]);
    if (!now || busy || (tool !== 'inline_translation' && learningMode === 'off')) return;
    const query = options?.query ?? draft.trim();
    const words = (assistant.readerText || now.selectedText || '').trim();
    const asked = tool === 'inline_translation' ? translationConsent : consent;
    const status = await asked.check().catch(() => ({ local: false, allowed: false, ready: false }));
    if (!status.ready) { push({ id: id(), role: 'error', text: t('researchAiNotConfigured'), settings: true }); return; }
    if (!status.local && !status.allowed) { setReaderConsent(tool); return; }
    setReaderConsent(null);
    if (!options?.revealFullAnswer) { push({ id: id(), role: 'user', text: [label, query, words && `«${words.length > 300 ? `${words.slice(0, 300)}…` : words}»`].filter(Boolean).join('\n') }); setDraft(''); }
    setBusy(true);
    try {
      const result: AIResearchResult = await window.electronAPI.ai.executeTool({
        bookId: now.bookId, bookTitle: now.bookTitle, authorName: now.authorName, currentPage: now.page, selectedText: words || query || undefined,
        surroundingContext: now.surroundingContext || words || undefined, tool, userQuery: query || (tool === 'contextual_dictionary' || tool === 'biographical_tarajim' ? words : '') || undefined,
        targetLang: tool === 'inline_translation' ? targetLang : undefined, saveAsNote: false, module: 'reader', inRevisionOrTest: assistant.inRevisionOrTest, revealFullAnswer: options?.revealFullAnswer, attempt: options?.attempt,
      });
      if (result.error || result.providerUsed === 'error') { push({ id: id(), role: 'error', text: result.error ? aiErrorText(result.error, t) : result.content, settings: true }); return; }
      const msgId = id();
      push({ id: msgId, role: 'assistant', text: result.content, citations: result.citations ?? [], sourceCount: result.citations?.length ?? 0, isTranslation: result.isTranslation || tool === 'inline_translation' });
      if (options?.hintMessageId) setHintMeta(current => ({ ...current, [options.hintMessageId!]: { ...current[options.hintMessageId!], revealed: true } }));
      else if (learningMode === 'hints' && tool !== 'inline_translation') setHintMeta(current => ({ ...current, [msgId]: { question: query || words, readerTool: tool } }));
    } catch { push({ id: id(), role: 'error', text: t('assistantErrorEngine') }); }
    finally { setBusy(false); }
  };

  const { openLink, linkHandlers, linkMenuItems } = useOpenStudyLink();
  const openSource = (target: string) => void openLink(target).catch(() => {});
  const asNote = (message: Extract<Message, { role: 'assistant' }>) => [t('aiGeneratedMarker'), '', message.text, ...(message.citations.length ? ['', `## ${t('assistantSources')}`, ...message.citations.map(citation => `- [${citation.n}] [[${citation.ref}|${citation.label.replace(/[[\]|\r\n]/gu, ' ')}]]`)] : [])].join('\n') + '\n';
  const insert = async (message: Extract<Message, { role: 'assistant' }>) => {
    if (!chapter?.insert) return;
    await chapter.insert(markAiGenerated(answerForInsert(message.text, message.citations), t('aiGeneratedMarker')));
    setMessages(current => current.map(item => (item.id === message.id && item.role === 'assistant' ? { ...item, inserted: true } : item)));
  };
  const addCard = async (message: CardsMessage, index: number) => {
    const card = message.cards[index];
    await window.electronAPI.knowledgeCards.save({ front: card.front, back: markAiGenerated(card.back, t('aiGeneratedMarker')), sourceKind: cardSourceKind(card.target), sourceRef: card.target, sourceLabel: card.label, workId: parseBookTarget(card.target)?.id, tags: ['ai-generated'] });
    window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
    setMessages(current => current.map(item => (item.id === message.id && item.role === 'cards' ? { ...item, state: { ...item.state, [index]: 'added' } } : item)));
  };
  const explainable = sources.filter(ref => passageKind(ref.target));
  const attachedBooks = useMemo(
    () =>
      sources
        .map(ref => {
          const parsed = parseBookTarget(ref.target);
          return parsed ? { id: parsed.id, label: ref.label } : null;
        })
        .filter((item): item is { id: string; label: string } => item !== null),
    [sources],
  );
  const attachedBook = attachedBooks.length > 0 ? attachedBooks[attachedBooks.length - 1] : null;
  const confirmActionPlan = async (message: ActionPlanMessage, selections?: ActionSelections) => {
    const prevView = viewMode;
    setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, status: 'running', error: undefined } : item)));
    const res = await window.electronAPI.aiActions.confirm({
      planId: message.plan.planId,
      language: lang === 'ar' ? 'ar' : 'en',
      ...(selections ? { selections } : {}),
    });
    if (!res.ok) {
      setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, status: 'pending', error: aiActionErrorText(res.error, res.detail, t) } : item)));
      return;
    }
    dispatchAiActionEvents(message.plan.steps.map(step => step.tool));
    for (const target of res.openTargets) openSource(target);
    setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, status: 'executed', executionId: res.executionId, executedSteps: res.executed, openTargets: res.openTargets, previousView: prevView } : item)));
  };
  const openActionOutput = async (message: ActionPlanMessage, outputPath: string) => {
    if (!message.executionId) return;
    const res = await window.electronAPI.aiActions.openOutput({ executionId: message.executionId, outputPath });
    if (!res.ok) {
      setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, error: aiActionErrorText(res.error, res.detail, t) } : item)));
      return;
    }
    if (res.mode === 'reader') openSource(res.openTarget);
  };
  const showActionOutputInFolder = async (message: ActionPlanMessage, outputPath: string) => {
    if (!message.executionId) return;
    const res = await window.electronAPI.aiActions.showOutputInFolder({ executionId: message.executionId, outputPath });
    if (!res.ok) {
      setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, error: aiActionErrorText(res.error, res.detail, t) } : item)));
    }
  };
  const addActionOutputToLibrary = async (message: ActionPlanMessage, outputPath: string): Promise<boolean> => {
    if (!message.executionId) return false;
    const res = await window.electronAPI.aiActions.addOutputToLibrary({ executionId: message.executionId, outputPath });
    if (!res.ok) {
      setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, error: aiActionErrorText(res.error, res.detail, t) } : item)));
      return false;
    }
    setMessages(current =>
      current.map(item =>
        item.id === message.id && item.role === 'action-plan'
          ? { ...item, importedWorkIds: { ...(item.importedWorkIds ?? {}), [outputPath]: res.workId } }
          : item
      )
    );
    await refreshBooks();
    return true;
  };
  const cancelActionPlan = (message: ActionPlanMessage) => {
    setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, status: 'cancelled' } : item)));
  };
  const undoActionPlan = async (message: ActionPlanMessage) => {
    if (!message.executionId) return;
    const res = await window.electronAPI.aiActions.undo({ executionId: message.executionId });
    if (!res.ok) {
      setMessages(current => current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, error: t('aiActionError', { detail: res.detail || res.error }) } : item)));
      return;
    }
    dispatchAiActionEvents(message.plan.steps.map(step => step.tool));
    if (res.revertOpenSource && message.previousView) setViewMode(message.previousView as typeof viewMode);
    setMessages(current => [
      ...current.map(item => (item.id === message.id && item.role === 'action-plan' ? { ...item, status: 'undone' as const } : item)),
      { id: id(), role: 'action-undone', text: t('aiActionUndoneEntry') },
    ]);
  };

  const hideButton = () => { showAssistantButton(false); toast?.showToast({ message: t('assistantButtonHidden') }); };

  return <>
    {buttonShown && <button type="button" onClick={() => setOpen(!open)} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setButtonMenu({ x: event.clientX, y: event.clientY }); }} data-assistant-fab data-in-reader={viewMode === 'reader' || undefined} data-research-ai-fab aria-expanded={open} aria-label={t('researchAiButton')} title={t('researchAiButton')}
      style={{ insetInlineEnd: 'calc(1.25rem + var(--companion-width, 0px))' }}
      className="fixed bottom-12 z-[58] flex size-12 items-center justify-center rounded-full border border-white/20 bg-gradient-to-br from-blue-500 to-violet-500 text-white shadow-lg shadow-blue-500/30 transition-transform hover:scale-105 active:scale-95">
      {open ? <X className="size-5" /> : <Sparkles className="size-5" />}
    </button>}
    <Menu portal anchor={buttonMenu} onClose={() => setButtonMenu(null)} items={[{ id: 'assistant-hide-button', label: t('assistantHideButton'), icon: <EyeOff className="size-4" />, onClick: hideButton }]} />

    {open && <aside role="dialog" aria-label={t('researchAiTitle')} data-assistant-panel={expanded ? 'expanded' : 'compact'} data-research-ai-panel dir={dir}
      onPointerEnter={() => setBook(assistant.reader())}
      style={{ insetInlineEnd: expanded ? 'var(--companion-width, 0px)' : 'calc(1.25rem + var(--companion-width, 0px))' }}
      className={`fixed z-[70] flex flex-col overflow-hidden border border-subtle bg-surface text-main shadow-2xl ${expanded ? 'bottom-0 top-[var(--workspace-reader-top,3rem)] w-[min(34rem,100vw)] border-y-0 border-e-0' : `${buttonShown ? 'bottom-28' : 'bottom-12'} h-[min(74vh,660px)] w-[min(27rem,calc(100vw-2rem))] rounded-2xl`}`}>
      <header className="flex items-center gap-2.5 border-b border-subtle px-4 py-3">
        <span className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-violet-500 text-white"><Sparkles className="size-4" /></span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold leading-tight">{t('researchAiTitle')}</h3>
            <span data-assistant-learning-mode={learningMode} className="rounded-full border border-subtle bg-canvas px-1.5 py-0.5 text-[10px] font-medium text-muted">
              {t(learningMode === 'off' ? 'aiLearningModeOff' : learningMode === 'hints' ? 'aiLearningModeHintsBadge' : 'aiLearningModeFullBadge')}
            </span>
          </div>
          <p className="truncate text-[10px] text-muted">{t('researchAiSubtitle')}</p>
        </div>
        <div className="ms-auto flex items-center gap-0.5">
          <button type="button" data-assistant-new-chat onClick={() => { setMessages([]); setConsentFor(null); }} disabled={busy || !messages.length} aria-label={t('assistantNewChat')} title={t('assistantNewChat')} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-main disabled:opacity-30"><RotateCcw className="size-4" /></button>
          <button type="button" data-assistant-expand aria-pressed={expanded} onClick={() => setExpanded(!expanded)} aria-label={t(expanded ? 'assistantCollapse' : 'assistantExpand')} title={t(expanded ? 'assistantCollapse' : 'assistantExpand')} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-main">{expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</button>
          <button type="button" onClick={() => setSettingsOpen(true)} aria-label={t('researchAiOpenSettings')} title={t('researchAiOpenSettings')} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-main"><Settings className="size-4" /></button>
          <button type="button" onClick={() => setOpen(false)} aria-label={t('researchAiClose')} title={t('researchAiClose')} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-main"><X className="size-4" /></button>
        </div>
      </header>

      {/* What the assistant can see: the page's context */}
      {page && <div className="flex flex-wrap items-center gap-1.5 border-b border-subtle bg-canvas/50 px-3 py-2">
        <button type="button" data-assistant-page-context onClick={() => setUsePage(!usePage)} aria-pressed={usePage} title={page.label}
          className={`inline-flex max-w-[14rem] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${usePage ? 'border-primary/50 bg-primary/10 text-primary-text' : 'border-subtle text-muted line-through'}`}>
          <FileText className="size-3 shrink-0" /><span className="truncate" dir="auto">{t('assistantPageContext', { label: page.label })}</span>
        </button>
      </div>}

      {/* KEY-516: the open book and the words chosen in it */}
      {reading && <div data-assistant-reader className="flex flex-wrap items-center gap-1.5 border-b border-subtle bg-canvas/50 px-3 py-2 text-[11px]">
        <span dir="auto" className="inline-flex max-w-[14rem] items-center gap-1 truncate"><BookOpenText className="size-3 shrink-0 text-muted" /><span className="truncate">{reading.bookTitle}</span></span>
        <span className="inline-flex items-center gap-1 text-muted"><ShieldCheck className="size-3 shrink-0" />{t('aiAntiSpoilerBadge', { page: reading.page })}</span>
        {assistant.readerText && <span data-assistant-reader-text className="flex w-full min-w-0 items-center gap-1 rounded-lg border border-subtle bg-surface px-2 py-1"><Quote className="size-3 shrink-0 text-muted" /><span dir="auto" className="min-w-0 flex-1 truncate">{assistant.readerText}</span><button type="button" aria-label={t('close')} onClick={() => assistant.setReaderText('')} className="rounded hover:text-main"><X className="size-3" /></button></span>}
      </div>}

      {/* Conversation */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {messages.length === 0 && !busy && <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-muted">
          <Bot className="size-8 text-primary opacity-70" />
          <p className="max-w-[260px] leading-relaxed">{chapter ? t('researchAiSelectionHint') : t('assistantChatEmpty')}</p>
        </div>}
        {messages.map(message => {
          if (message.role === 'action-plan') return <AiActionsPreviewCard key={message.id} message={message} t={t} onConfirm={(item, selections) => void confirmActionPlan(item, selections)} onCancel={cancelActionPlan} onUndo={item => void undoActionPlan(item)} onOpenOutput={(item, outPath) => void openActionOutput(item, outPath)} onShowOutputInFolder={(item, outPath) => void showActionOutputInFolder(item, outPath)} onAddOutputToLibrary={(item, outPath) => void addActionOutputToLibrary(item, outPath)} />;
          if (message.role === 'action-undone') return <div key={message.id} data-ai-action-undone-entry className="me-4 rounded-xl border border-subtle bg-surface px-3 py-2 text-[11px] text-muted">{message.text}</div>;
          if (message.role === 'cards') return <div key={message.id} data-research-ai-message="cards" className="me-4 space-y-2 rounded-xl border border-subtle bg-canvas p-3 text-xs">
            <span className="text-[10px] font-semibold text-muted">{t('assistantCardsTitle')}</span>
            {message.cards.map((card, index) => <div key={index} className="rounded-lg border border-subtle bg-surface p-2">
              <p dir="auto" className="font-semibold">{card.front}</p>
              <p dir="auto" className="text-muted">{card.back}</p>
              <p dir="auto" className="mt-1 text-[10px] text-muted">{card.label}: «{card.quote}»</p>
              <div className="mt-1.5 flex gap-1.5">
                {message.state[index] ? <span className="font-semibold">{t(message.state[index] === 'added' ? 'assistantCardAdded' : 'assistantCardSkipped')}</span> : <>
                  <button type="button" onClick={() => void addCard(message, index)} className="inline-flex items-center gap-1 rounded-md border border-emerald-500 px-2 py-0.5 text-emerald-700 dark:text-emerald-300"><Check className="size-3" />{t('assistantCardAdd')}</button>
                  <button type="button" onClick={() => setMessages(current => current.map(item => (item.id === message.id && item.role === 'cards' ? { ...item, state: { ...item.state, [index]: 'skipped' } } : item)))} className="rounded-md border border-subtle px-2 py-0.5">{t('assistantCardSkip')}</button>
                </>}
              </div>
            </div>)}
          </div>;
          return <div key={message.id} data-research-ai-message={message.role}
            className={`flex flex-col rounded-2xl px-3 py-2.5 text-xs ${message.role === 'user' ? 'ms-8 rounded-ee-md bg-primary text-white' : message.role === 'error' ? 'me-4 border border-red-500/40 bg-red-500/10' : 'me-4 rounded-es-md border border-subtle bg-canvas'}`}>
            {message.role !== 'user' && <span className="mb-1 text-[10px] font-semibold opacity-70">{t('researchAiAssistant')}</span>}
            {message.role === 'assistant' && message.isTranslation && (
              <span data-ai-translation-badge className="mb-1.5 inline-flex self-start rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                {t('aiTranslationNotQuotation')}
              </span>
            )}
            <p dir="auto" className="whitespace-pre-wrap leading-relaxed">
              {message.role === 'assistant'
                ? splitCitedTextParts(message.text).map((part, idx) => {
                    if (part.type === 'citation' && part.n !== undefined) {
                      const cite = message.citations.find(c => c.n === part.n);
                      if (cite) {
                        return (
                          <button
                            key={idx}
                            type="button"
                            {...linkHandlers(cite.ref, { title: cite.label })}
                            data-research-ai-inline-citation={cite.ref}
                            className="mx-0.5 inline font-semibold text-primary-text underline-offset-2 hover:underline"
                          >
                            {part.value}
                          </button>
                        );
                      }
                    }
                    if (part.type === 'unsourced') {
                      return (
                        <span key={idx} data-ai-unsourced-badge className="mx-1 inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                          {t('aiUnsourcedBadge')}
                        </span>
                      );
                    }
                    return <React.Fragment key={idx}>{part.value}</React.Fragment>;
                  })
                : message.text}
            </p>
            {message.role === 'error' && message.settings && <button type="button" onClick={() => setSettingsOpen(true)} className="mt-2 self-start rounded-md border border-subtle px-2 py-1">{t('researchAiOpenSettings')}</button>}
            {message.role === 'assistant' && <>
              {message.citations.length > 0 && <ol className="mt-2 space-y-1 border-t border-subtle pt-2" aria-label={t('researchAiSources')} data-research-ai-citations>
                {message.citations.map(citation => <ContextMenu as="li" tabIndex={-1} key={citation.n} items={linkMenuItems(citation.ref, { title: citation.label })} className="flex gap-1.5">
                  <span className="tabular-nums text-muted">[{citation.n}]</span>
                  <button type="button" dir="auto" {...linkHandlers(citation.ref, { title: citation.label })} data-research-ai-citation={citation.ref} className="text-start font-medium text-primary-text underline-offset-2 hover:underline">{citation.label}</button>
                </ContextMenu>)}
              </ol>}
              <p data-ai-principles-notice className="mt-2 text-[11px] leading-loose text-muted">{t('aiGeneratedMarker')} · {t('aiPrinciplesNotice')}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {chapter?.insert && <button type="button" disabled={message.inserted} onClick={() => void insert(message)} data-research-ai-insert className="inline-flex items-center gap-1 rounded-md border border-subtle px-2 py-1 hover:border-primary/40 disabled:opacity-60"><FilePlus2 className="size-3" />{message.inserted ? t('researchAiInserted') : t('researchAiInsert')}</button>}
                <button type="button" onClick={() => openStudyNote({ content: asNote(message) })} data-assistant-save-note className="inline-flex items-center gap-1 rounded-md border border-subtle px-2 py-1 hover:border-primary/40"><NotebookPen className="size-3" />{t('assistantSaveNote')}</button>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(answerForInsert(message.text, message.citations))} className="inline-flex items-center gap-1 rounded-md border border-subtle px-2 py-1 hover:border-primary/40"><Copy className="size-3" />{t('researchAiCopy')}</button>
              </div>
              {learningMode === 'hints' && hintMeta[message.id] && !hintMeta[message.id].revealed && (
                <div className="mt-2 space-y-1.5 border-t border-subtle pt-2" data-assistant-attempt-box>
                  <input
                    type="text"
                    dir="auto"
                    data-assistant-attempt-input={message.id}
                    value={attempts[message.id] ?? ''}
                    onChange={e => setAttempts(current => ({ ...current, [message.id]: e.target.value }))}
                    placeholder={t('aiAttemptPlaceholder')}
                    aria-label={t('aiAttemptPlaceholder')}
                    className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1 text-[11px] focus:border-primary focus:outline-none"
                  />
                  {(attempts[message.id] ?? '').trim().length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      data-assistant-show-full-answer={message.id}
                      onClick={() => {
                        const meta = hintMeta[message.id];
                        const attempt = (attempts[message.id] ?? '').trim();
                        if (!meta || !attempt) return;
                        if (meta.readerTool) { void runReaderTool(meta.readerTool, { revealFullAnswer: true, attempt, hintMessageId: message.id, query: meta.question }); return; }
                        void send(meta.question, meta.action, meta.label, {
                          revealFullAnswer: true,
                          attempt,
                          hintMessageId: message.id,
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary-text hover:bg-primary/20 disabled:opacity-50"
                    >
                      {t('aiShowFullAnswer')}
                    </button>
                  )}
                </div>
              )}
            </>}
          </div>;
        })}
        {busy && <div data-research-ai-busy className="flex items-center gap-2 text-xs text-muted"><Loader2 className="size-3.5 animate-spin" />{t('researchAiThinking')}</div>}
        <div ref={end} />
      </div>

      <p data-ai-recall-nudge className="px-3 py-2 text-[11px] leading-loose text-muted">{t('aiRecallNudge')}</p>
      {/* Composer */}
      <div className="relative border-t border-subtle bg-surface p-2.5">
        {/* Attached source chips + Add source button above the composer */}
        <div className="mb-2 flex flex-wrap items-center gap-1.5" data-assistant-sources-bar>
          {sources.map(ref => <span key={ref.target} data-assistant-source={ref.target} className="inline-flex max-w-[12rem] items-center gap-1 rounded-full border border-subtle bg-canvas px-2 py-0.5 text-[11px]">
            {ref.target.startsWith('note:') ? <NotebookPen className="size-3 shrink-0" /> : ref.target.startsWith('media:') ? <Headphones className="size-3 shrink-0" /> : ref.target.startsWith('poetry:') ? <Feather className="size-3 shrink-0" /> : ref.target.startsWith('manuscript:') ? <FileText className="size-3 shrink-0" /> : <BookOpenText className="size-3 shrink-0" />}
            <span className="truncate" dir="auto">{ref.label}</span>
            <button type="button" onClick={() => setSources(current => current.filter(item => item.target !== ref.target))} aria-label={t('assistantRemoveSource', { label: ref.label })} className="rounded-full hover:text-main"><X className="size-3" /></button>
          </span>)}
          <button type="button" data-assistant-add-source onClick={() => setPicker(!picker)} aria-expanded={picker} className="inline-flex items-center gap-1 rounded-full border border-dashed border-subtle px-2 py-0.5 text-[11px] text-muted hover:border-primary/50 hover:text-main">
            <Plus className="size-3" />{t('assistantAddSource')}
          </button>
        </div>
        {picker && <div className="absolute inset-x-2.5 bottom-full z-20 mb-1 max-h-72 overflow-y-auto rounded-xl border border-subtle bg-surface p-2 shadow-xl" data-assistant-source-picker>
          <input type="search" autoFocus dir="auto" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('assistantSourceSearch')} aria-label={t('assistantSourceSearch')} data-assistant-source-search
            className="mb-1.5 w-full rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-xs focus:border-primary focus:outline-none" />
          <ul className="space-y-0.5 text-xs">
            {bookHits.map(book => {
              const target = bookStudyTarget({ id: book.id, sourceId: book.sourceId });
              return <li key={target}><button type="button" data-assistant-pick={target} onClick={() => { attach({ target, label: book.title }); setPicker(false); setQuery(''); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-canvas">
                <BookOpenText className="size-3.5 shrink-0 text-muted" /><span className="min-w-0"><b dir="auto" className="block truncate">{t('assistantSourceKindBook')} · {book.title}</b>{book.author && <span dir="auto" className="block truncate text-muted">{book.author}</span>}</span>
              </button></li>;
            })}
            {noteHits.map(note => <li key={note.id}><button type="button" data-assistant-pick={`note:${note.id}`} onClick={() => { attach({ target: `note:${note.id}`, label: note.title || note.content.slice(0, 60) }); setPicker(false); setQuery(''); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-canvas">
              <NotebookPen className="size-3.5 shrink-0 text-muted" /><span dir="auto" className="truncate">{t('assistantSourceKindNote')} · {note.title || note.content.slice(0, 60)}</span>
            </button></li>)}
            {manuscriptHits.map(ms => <li key={ms.id}><button type="button" data-assistant-pick={`manuscript:${ms.id}`} onClick={() => { attach({ target: `manuscript:${ms.id}`, label: ms.title }); setPicker(false); setQuery(''); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-canvas">
              <FileText className="size-3.5 shrink-0 text-muted" /><span dir="auto" className="truncate">{t('assistantSourceKindManuscript')} · {ms.title}</span>
            </button></li>)}
            {lectureHits.map(lecture => <li key={lecture.id}><button type="button" data-assistant-pick={`media:${lecture.id}`} onClick={() => { attach({ target: `media:${lecture.id}`, label: lecture.title }); setPicker(false); setQuery(''); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-canvas">
              <Headphones className="size-3.5 shrink-0 text-muted" /><span dir="auto" className="truncate">{t('assistantSourceKindLecture')} · {lecture.title}</span>
            </button></li>)}
            {corpusHits.map(option => <li key={option.target}><button type="button" data-assistant-pick={option.target} onClick={() => { attach({ target: option.target, label: option.label }); setPicker(false); setQuery(''); }} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-canvas">
              {option.kind === 'poem' ? <Feather className="mt-0.5 size-3.5 shrink-0 text-muted" /> : <BookOpenText className="mt-0.5 size-3.5 shrink-0 text-muted" />}
              <span className="min-w-0"><b dir="auto" className="block">{t(option.kind === 'quran' ? 'studyLinkKindAyah' : option.kind === 'poem' ? 'assistantSourceKindPoem' : 'studyLinkKindHadith')} · {option.label}</b><span dir="auto" className="block truncate text-muted">{option.snippet}</span></span>
            </button></li>)}
            {query.trim().length >= 2 && !bookHits.length && !noteHits.length && !manuscriptHits.length && !lectureHits.length && !corpusHits.length && (
              <li className="px-2 py-2 text-center text-muted">{t('assistantNoSourcesMatch')}</li>
            )}
          </ul>
        </div>}
        {learningMode === 'off' && (
          <div data-assistant-learning-mode-off className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed">
            <span>{t('aiLearningModeOffNotice')}</span>
            <button type="button" onClick={() => setSettingsOpen(true)} className="shrink-0 rounded-md border border-subtle bg-surface px-2 py-1 font-medium hover:border-primary/40">
              {t('researchAiOpenSettings')}
            </button>
          </div>
        )}
        {consentFor && <div data-assistant-consent role="alertdialog" className="mb-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-2 text-[11px] leading-relaxed">
          <p dir="auto">{t('assistantConsentAsk', { provider: (consent.customName ?? t(consent.providerLabel)) })}</p>
          <div className="mt-1.5 flex gap-1.5">
            <button type="button" data-assistant-consent-allow onClick={() => void allowAndSend()} className="rounded-full bg-primary px-3 py-1 font-semibold text-white">{t('assistantConsentAllow')}</button>
            <button type="button" data-assistant-consent-cancel onClick={() => setConsentFor(null)} className="rounded-full border border-subtle px-3 py-1">{t('assistantConsentCancel')}</button>
          </div>
        </div>}
        {readerConsent && <div data-assistant-consent role="alertdialog" className="mb-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-2 text-[11px] leading-relaxed">
          <p dir="auto">{(() => { const asked = readerConsent === 'inline_translation' ? translationConsent : consent; return t('assistantConsentAsk', { provider: asked.customName ?? t(asked.providerLabel) }); })()}</p>
          <div className="mt-1.5 flex gap-1.5">
            <button type="button" data-assistant-consent-allow onClick={() => { const tool = readerConsent; void (tool === 'inline_translation' ? translationConsent : consent).allow().then(() => { setReaderConsent(null); return runReaderTool(tool); }); }} className="rounded-full bg-primary px-3 py-1 font-semibold text-white">{t('assistantConsentAllow')}</button>
            <button type="button" data-assistant-consent-cancel onClick={() => setReaderConsent(null)} className="rounded-full border border-subtle px-3 py-1">{t('assistantConsentCancel')}</button>
          </div>
        </div>}
        {reading && <div className="mb-1.5 flex flex-wrap items-center gap-1" role="group" aria-label={t('aiAssistantTitle')}>
          {readerTools.map(([tool, labelKey, Icon]) => <button key={tool} type="button" data-assistant-reader-tool={tool} aria-pressed={assistant.readerTool === tool} disabled={busy || (tool !== 'inline_translation' && learningMode === 'off')} onMouseDown={event => event.preventDefault()} onClick={() => void runReaderTool(tool)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors hover:border-primary/50 hover:text-primary-text disabled:opacity-40 ${assistant.readerTool === tool ? 'border-primary/50 bg-primary/10' : 'border-subtle bg-canvas'}`}><Icon className="size-3" />{t(labelKey)}</button>)}
          <select data-assistant-target-language aria-label={t('aiTargetLangLabel')} value={targetLang} onChange={event => setTargetLang(event.target.value)} className="rounded-full border border-subtle bg-canvas px-1.5 py-0.5 text-[11px]">
            {([['ar', 'aiTargetLangAr'], ['en', 'aiTargetLangEn'], ['fr', 'aiTargetLangFr'], ['de', 'aiTargetLangDe'], ['tr', 'aiTargetLangTr']] as const).map(([code, name]) => <option key={code} value={code}>{t(name)}</option>)}
          </select>
        </div>}
        <div className="mb-1.5 flex flex-wrap gap-1" role="group" aria-label={t('researchAiQuickActions')}>
          <button type="button" disabled={learningMode === 'off'} data-assistant-actions-mode aria-pressed={actionsMode} onClick={() => setActionsMode(v => !v)} title={t('aiActionsModeHint')}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors disabled:opacity-40 ${actionsMode ? 'border-primary bg-primary/15 font-semibold text-primary-text' : 'border-subtle bg-canvas hover:border-primary/50 hover:text-primary-text'}`}>{t('aiActionsMode')}</button>
          {actions.map(([key, labelKey]) => <button key={key} type="button" disabled={busy || learningMode === 'off'} onMouseDown={event => event.preventDefault()} onClick={() => void send(draft, key, t(labelKey))} data-research-ai-action={key}
            className="rounded-full border border-subtle bg-canvas px-2.5 py-0.5 text-[11px] transition-colors hover:border-primary/50 hover:text-primary-text disabled:opacity-40">{t(labelKey)}</button>)}
          {attachedBook && (
            <button
              type="button"
              data-assistant-book-revision-questions={attachedBook.id}
              disabled={busy || learningMode === 'off'}
              onMouseDown={event => event.preventDefault()}
              onClick={() => requestBookRevision({ mode: 'questions', workId: attachedBook.id, title: attachedBook.label })}
              className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary-text transition-colors hover:bg-primary/20 disabled:opacity-40"
            >
              <Sparkles className="size-3" aria-hidden="true" />
              {t('bookReviseQuestions')}
            </button>
          )}
        </div>
        <form onSubmit={event => { event.preventDefault(); void send(draft); }} className="flex items-end gap-2 rounded-xl border border-subtle bg-canvas p-1.5 focus-within:border-primary">
          <textarea rows={1} dir="auto" disabled={learningMode === 'off'} value={draft} onChange={event => setDraft(event.target.value)} data-research-ai-input
            onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(draft); } }}
            placeholder={learningMode === 'off' ? t('aiLearningModeOffNotice') : t('researchAiPlaceholder')} aria-label={t('researchAiPlaceholder')}
            className="max-h-32 min-h-8 flex-1 resize-none bg-transparent px-1.5 py-1 text-xs leading-relaxed placeholder:text-muted focus:outline-none disabled:opacity-50" />
          <button type="submit" disabled={!draft.trim() || busy || learningMode === 'off'} aria-label={t('researchAiSend')} className="shrink-0 rounded-lg bg-primary p-2 text-white disabled:opacity-40"><Send className="size-3.5 rtl:-scale-x-100" /></button>
        </form>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[10px] text-muted">
          {consent.ready && <span data-assistant-provider className="inline-flex min-w-0 items-center gap-1">
            <span className={`size-1.5 shrink-0 rounded-full ${consent.local || consent.allowed ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
            <span className="truncate" dir="auto">{consent.local ? t('assistantRunsLocally') : t(consent.allowed ? 'assistantSendingTo' : 'assistantAsksFirst', { provider: (consent.customName ?? t(consent.providerLabel)) })}</span>
            {!consent.local && consent.allowed && <button type="button" onClick={() => void consent.revoke()} className="underline-offset-2 hover:text-main hover:underline">{t('assistantConsentRevoke')}</button>}
          </span>}
          {explainable.length === 1 && <button type="button" onClick={() => setExplain(explainable[0])} className="hover:text-main hover:underline">{t('explainBackTitle')}</button>}
          <button type="button" data-assistant-button-toggle onClick={() => buttonShown ? hideButton() : showAssistantButton(true)} className="hover:text-main hover:underline">{t(buttonShown ? 'assistantHideButton' : 'assistantShowButton')}</button>
          <button type="button" data-assistant-study-tools onClick={() => setStudyTools(true)} className="ms-auto hover:text-main hover:underline">{t('assistantStudyTools')}</button>
        </div>
      </div>
    </aside>}

    <Suspense fallback={null}>
      {settingsOpen && <AISettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} t={t} />}
      {studyTools && <StudyAssistant notes={notes} initialNotes={sources.filter(ref => ref.target.startsWith('note:')).map(ref => ref.target.slice(5).split('#')[0])} onClose={() => setStudyTools(false)} />}
      {explain && <ExplainBack target={explain.target} label={explain.label} onClose={() => setExplain(null)} onOpen={target => { setExplain(null); openSource(target); }} />}
    </Suspense>
  </>;
}
