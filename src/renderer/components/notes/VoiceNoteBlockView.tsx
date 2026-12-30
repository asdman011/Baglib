'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Captions, Check, Pencil, RefreshCw, RotateCcw, Sparkles, Trash2, Volume2, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useEdition } from '../../hooks/useEdition';
import { clockTime } from '../../../shared/lectures';
import { isRtlCue } from '../../../shared/subtitles';
import type { WhisperAvailability, WhisperLanguage } from '../../../shared/transcription';
import {
  cuesToPlainText,
  type VoiceNoteRecord,
  type VoiceTranscriptCue,
} from '../../../shared/voice-notes';
import {
  computeWordDiff,
  getSavedCleanupLevel,
  saveCleanupLevel,
  type TranscriptCleanupLevel,
  type VoiceCleanupProgress,
  type VoiceCleanupProposal,
  type VoiceCleanupProviderInfo,
} from '../../../shared/voice-transcript-cleanup';
import type { TranslationErrorCode } from '../../../shared/translation-privacy';
import { localAssetUrl } from '../../utils/file-path-helper';
import { retranscribeVoiceNote } from '../../utils/voice-recorder';
import { aiErrorText } from '../ai/ai-error-text';

const AISettingsModal = React.lazy(() =>
  import('../ai/AISettingsModal').then(m => ({ default: m.AISettingsModal }))
);

export interface VoiceNoteBlockViewProps {
  voiceId: string;
  onDeleted?: (voiceId: string) => void;
  onUpdated?: (record: VoiceNoteRecord) => void;
}

type CleanupStep = 'idle' | 'setup' | 'running' | 'review';

export const VoiceNoteBlockView: React.FC<VoiceNoteBlockViewProps> = ({
  voiceId,
  onDeleted,
  onUpdated,
}) => {
  const { dir, t } = useThemeLanguage();
  const soon = useEdition().featuresSoon.includes('transcription');
  const [record, setRecord] = useState<VoiceNoteRecord | null>(null);
  const [audioPath, setAudioPath] = useState<string | null>(null);
  const [availability, setAvailability] = useState<WhisperAvailability | null>(null);
  const [language, setLanguage] = useState<WhisperLanguage>('auto');
  const [model, setModel] = useState<string>('');
  const [retranscribing, setRetranscribing] = useState(false);
  // KEY-839: how far the writing down is, how it ended, and the way to stop it.
  const [percent, setPercent] = useState(0);
  const [transcribeNote, setTranscribeNote] = useState<'unavailable' | 'failed' | 'silent' | null>(null);
  const stopper = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  // KEY-452: AI transcript cleanup state
  const [cleanupStep, setCleanupStep] = useState<CleanupStep>('idle');
  const [suggestionDismissed, setSuggestionDismissed] = useState(false);
  const [cleanupLevel, setCleanupLevel] = useState<TranscriptCleanupLevel>(() => getSavedCleanupLevel());
  const [providerInfo, setProviderInfo] = useState<VoiceCleanupProviderInfo | null>(null);
  const [cleanupProgress, setCleanupProgress] = useState<VoiceCleanupProgress | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<VoiceCleanupProposal | null>(null);
  const [editedCues, setEditedCues] = useState<VoiceTranscriptCue[]>([]);
  const [reviewEditMode, setReviewEditMode] = useState(false);
  const [reviewDiffMode, setReviewDiffMode] = useState<'diff' | 'side-by-side'>('diff');
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const activeJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      window.electronAPI?.voiceNotes?.get(voiceId),
      window.electronAPI?.voiceNotes?.getAudioPath(voiceId),
      window.electronAPI?.transcription?.status?.(),
    ]).then(([rec, p, avail]) => {
      if (!alive) return;
      if (rec) {
        setRecord(rec);
        setLanguage(rec.language);
        setModel(rec.model);
      }
      if (p) setAudioPath(p);
      if (avail) setAvailability(avail);
    }).catch(() => {});
    return () => { alive = false; };
  }, [voiceId]);

  const refreshProviderInfo = useCallback(async () => {
    try {
      const info = await window.electronAPI?.voiceNotes?.getCleanupProviderInfo?.();
      if (info) setProviderInfo(info);
      return info ?? null;
    } catch {
      return null;
    }
  }, []);

  const handleSeek = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, seconds);
    void audio.play().catch(() => {});
  };

  const handleCueEdit = async (cueIndex: number, nextText: string) => {
    if (!record) return;
    const nextCues: VoiceTranscriptCue[] = record.cues.map((c, idx) =>
      idx === cueIndex ? { ...c, text: nextText, provisional: false } : c
    );
    setRecord({ ...record, cues: nextCues });
    try {
      const saved = await window.electronAPI.voiceNotes.updateTranscript(voiceId, nextCues);
      if (saved) {
        setRecord(saved);
        onUpdated?.(saved);
      }
    } catch {}
  };

  const handleRetranscribe = async () => {
    if (!record || retranscribing) return;
    if (!availability?.available) { setTranscribeNote('unavailable'); return; }
    const stop = stopper.current = new AbortController();
    setTranscribeNote(null); setPercent(0); setRetranscribing(true);
    try {
      const updated = await retranscribeVoiceNote(voiceId, language, model || undefined, { signal: stop.signal, onProgress: progress => { if (progress.stage === 'transcribing') setPercent(progress.percentage); } });
      setRecord(updated);
      onUpdated?.(updated);
      if (!updated.cues.length) setTranscribeNote('silent');
    } catch {
      if (!stop.signal.aborted) setTranscribeNote('failed');
    } finally {
      setRetranscribing(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(t('voiceDeleteConfirm'))) return;
    try {
      await window.electronAPI?.voiceNotes?.remove(voiceId);
      onDeleted?.(voiceId);
    } catch {}
  };

  const openCleanupSetup = async () => {
    setCleanupError(null);
    setProposal(null);
    setReviewEditMode(false);
    setCleanupStep('setup');
    await refreshProviderInfo();
  };

  const handleLevelChange = (next: TranscriptCleanupLevel) => {
    setCleanupLevel(next);
    saveCleanupLevel(next);
  };

  const handleRunCleanup = async () => {
    if (!record || record.cues.length === 0) return;
    const jobId = `cleanup-${voiceId}-${Date.now()}`;
    activeJobIdRef.current = jobId;
    setCleanupError(null);
    setCleanupProgress({ jobId, voiceId, chunkIndex: 0, totalChunks: 1, percent: 0 });
    setCleanupStep('running');

    const offProgress = window.electronAPI?.voiceNotes?.onCleanupProgress?.(prog => {
      if (prog.jobId === jobId) {
        setCleanupProgress(prog);
      }
    });

    try {
      const res = await window.electronAPI.voiceNotes.runCleanup({
        voiceId,
        level: cleanupLevel,
        cues: record.cues,
        language: record.language,
        allowRemoteConsent: providerInfo?.needsConsent ? true : undefined,
        jobId,
      });

      if (!res.ok) {
        if (res.error === 'cancelled') {
          setCleanupStep('idle');
        } else if (res.error === 'bad-ai-output' || res.error === 'empty-transcript') {
          setCleanupError(t('voiceImproveBadOutput'));
          setCleanupStep('setup');
        } else {
          setCleanupError(aiErrorText(res.error as TranslationErrorCode, t));
          setCleanupStep('setup');
        }
        return;
      }

      setProposal(res.proposal);
      setEditedCues(res.proposal.cues.map((c: VoiceTranscriptCue) => ({ ...c })));
      setReviewEditMode(false);
      setCleanupStep('review');
    } catch {
      setCleanupError(t('voiceImproveBadOutput'));
      setCleanupStep('setup');
    } finally {
      offProgress?.();
      activeJobIdRef.current = null;
      setCleanupProgress(null);
    }
  };

  const handleCancelCleanup = async () => {
    const jobId = activeJobIdRef.current;
    if (jobId) {
      await window.electronAPI?.voiceNotes?.cancelCleanup?.(jobId).catch(() => {});
    }
    activeJobIdRef.current = null;
    setCleanupProgress(null);
    setCleanupStep('idle');
  };

  const handleAcceptCleanup = async () => {
    if (!record || !proposal) return;
    const finalText =
      proposal.level === 'essay'
        ? editedCues.map(c => c.text.trim()).filter(Boolean).join('\n\n')
        : cuesToPlainText(editedCues);
    try {
      const saved = await window.electronAPI.voiceNotes.applyCleaned(voiceId, {
        cues: editedCues,
        text: finalText,
        level: proposal.level,
        provider: proposal.provider,
        model: proposal.model,
      });
      if (saved) {
        setRecord(saved);
        onUpdated?.(saved);
        window.dispatchEvent(new CustomEvent('baglib:voice-transcript-finalized', { detail: { voiceId } }));
      }
      setProposal(null);
      setCleanupStep('idle');
    } catch {
      setCleanupError(t('voiceImproveBadOutput'));
    }
  };

  const handleRejectCleanup = () => {
    setProposal(null);
    setEditedCues([]);
    setCleanupError(null);
    setCleanupStep('idle');
  };

  const handleRestoreOriginal = async () => {
    if (!record) return;
    try {
      const restored = await window.electronAPI.voiceNotes.restoreOriginal(voiceId);
      if (restored) {
        setRecord(restored);
        onUpdated?.(restored);
        window.dispatchEvent(new CustomEvent('baglib:voice-transcript-finalized', { detail: { voiceId } }));
      }
    } catch {}
  };

  const originalText = useMemo(() => {
    if (!record) return '';
    return record.text || cuesToPlainText(record.cues);
  }, [record]);

  const proposedText = useMemo(() => {
    if (!proposal) return '';
    if (proposal.level === 'essay') {
      return editedCues.map(c => c.text.trim()).filter(Boolean).join('\n\n');
    }
    return cuesToPlainText(editedCues);
  }, [proposal, editedCues]);

  const diffTokens = useMemo(() => {
    if (cleanupStep !== 'review' || reviewDiffMode !== 'diff') return [];
    return computeWordDiff(originalText, proposedText);
  }, [cleanupStep, reviewDiffMode, originalText, proposedText]);

  if (!record) return null;

  const isCleaned = Boolean(record.cleanedState?.isCleaned);
  const hasCues = record.cues.length > 0;

  return (
    <div
      data-voice-block={voiceId}
      dir={dir}
      className="my-2 rounded-xl border border-subtle bg-canvas p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-main">
          <Volume2 className="size-4 text-primary-text shrink-0" />
          <span>{t('voiceBlockTitle')}</span>
          <span className="text-muted font-mono tabular-nums">
            ({clockTime(Math.round(record.durationSeconds))})
          </span>
          {isCleaned && (
            <span
              data-voice-ai-improved
              className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 text-[11px] font-medium"
            >
              <Sparkles className="size-3" />
              <span>{t('voiceImproveAiMarker')}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasCues && (
            <button
              type="button"
              data-voice-improve-btn
              onClick={() => void openCleanupSetup()}
              className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded border border-subtle bg-surface hover:bg-canvas text-main"
            >
              <Sparkles className="size-3 text-primary-text" />
              <span>{t('voiceImproveButton')}</span>
            </button>
          )}

          {isCleaned && (
            <button
              type="button"
              data-voice-restore-original
              onClick={() => void handleRestoreOriginal()}
              className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded border border-subtle bg-surface hover:bg-canvas text-main"
            >
              <RotateCcw className="size-3" />
              <span>{t('voiceImproveRestore')}</span>
            </button>
          )}

          {!soon && <select
            aria-label={t('transcribeLanguageLabel')}
            data-voice-block-lang
            value={language}
            onChange={e => setLanguage(e.target.value as WhisperLanguage)}
            className="text-xs rounded border border-subtle bg-surface px-1.5 py-0.5 text-main"
          >
            <option value="auto">{t('transcribeLangAuto')}</option>
            <option value="ar">{t('transcribeLangAr')}</option>
            <option value="en">{t('transcribeLangEn')}</option>
          </select>}

          {!soon && hasCues && availability?.models && availability.models.length > 0 && (
            <select
              aria-label={t('transcribeModelLabel')}
              data-voice-block-model
              value={model}
              onChange={e => setModel(e.target.value)}
              className="text-xs rounded border border-subtle bg-surface px-1.5 py-0.5 text-main max-w-[140px] truncate"
            >
              {availability.models.map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          )}

          <button
            type="button"
            data-voice-retranscribe
            disabled={soon}
            aria-busy={retranscribing}
            title={retranscribing ? t('transcribeCancel') : undefined}
            onClick={() => { if (retranscribing) stopper.current?.abort(); else void handleRetranscribe(); }}
            className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded border border-subtle bg-surface hover:bg-canvas text-main disabled:cursor-not-allowed disabled:opacity-50"
          >
            {retranscribing ? <X className="size-3" /> : hasCues ? <RefreshCw className="size-3" /> : <Captions className="size-3" />}
            <span>{t(retranscribing ? 'transcribeCancel' : hasCues ? 'voiceRetranscribe' : 'transcribeStart')}{soon && ` · ${t('comingSoon')}`}</span>
          </button>

          <button
            type="button"
            data-voice-delete
            onClick={() => void handleDelete()}
            title={t('voiceDelete')}
            aria-label={t('voiceDelete')}
            className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded border border-subtle text-danger hover:bg-surface"
          >
            <Trash2 className="size-3" />
          </button>
        </div>
      </div>

      {audioPath && (
        <audio
          ref={audioRef}
          controls
          preload="metadata"
          src={localAssetUrl(audioPath)}
          data-voice-audio
          dir="ltr"
          className="w-full h-9"
        />
      )}

      {/* Non-blocking suggestion bar after final transcript is ready */}
      {hasCues && !isCleaned && !suggestionDismissed && cleanupStep === 'idle' && (
        <div
          data-voice-improve-suggestion
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-subtle bg-surface/80 px-2.5 py-1.5 text-xs"
        >
          <span className="text-main">{t('voiceImproveSuggest')}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-voice-improve-suggest-btn
              onClick={() => void openCleanupSetup()}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-primary text-primary-contrast hover:opacity-90 font-medium"
            >
              <Sparkles className="size-3" />
              <span>{t('voiceImproveButton')}</span>
            </button>
            <button
              type="button"
              data-voice-improve-dismiss
              aria-label={t('voiceImproveDismiss')}
              onClick={() => setSuggestionDismissed(true)}
              className="rounded p-0.5 text-muted hover:text-main"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Cleanup Setup Panel */}
      {cleanupStep === 'setup' && (
        <div
          data-voice-improve-setup
          className="rounded-lg border border-subtle bg-surface p-2.5 space-y-2 text-xs"
        >
          {providerInfo && (!providerInfo.configured || !providerInfo.enabled) ? (
            <div data-voice-improve-no-provider className="space-y-2">
              <p className="text-main">{t('voiceImproveNoProvider')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-voice-improve-open-settings
                  onClick={() => setAiSettingsOpen(true)}
                  className="rounded px-2.5 py-1 bg-primary text-primary-contrast font-medium"
                >
                  {t('voiceImproveOpenSettings')}
                </button>
                <button
                  type="button"
                  onClick={() => setCleanupStep('idle')}
                  className="rounded px-2 py-1 border border-subtle text-muted hover:text-main"
                >
                  {t('voiceImproveCancel')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <label className="font-medium text-main" htmlFor={`cleanup-level-${voiceId}`}>
                  {t('voiceImproveLevelLabel')}:
                </label>
                <select
                  id={`cleanup-level-${voiceId}`}
                  data-voice-improve-level
                  value={cleanupLevel}
                  onChange={e => handleLevelChange(e.target.value as TranscriptCleanupLevel)}
                  className="rounded border border-subtle bg-canvas px-2 py-1 text-main"
                >
                  <option value="punctuation">{t('voiceImproveLevelPunctuation')}</option>
                  <option value="sentences">{t('voiceImproveLevelSentences')}</option>
                  <option value="essay">{t('voiceImproveLevelEssay')}</option>
                </select>
              </div>

              {providerInfo && (
                <div
                  data-voice-improve-provider-notice
                  className="text-muted leading-relaxed"
                >
                  <span>{t('voiceImproveProviderNotice')} </span>
                  <span className="font-medium text-main" dir="ltr">
                    {providerInfo.provider} · {providerInfo.model}
                  </span>
                  {providerInfo.isLocal && (
                    <span> ({t('voiceImproveLocalTag')})</span>
                  )}
                  {providerInfo.needsConsent && (
                    <span> — {t('voiceImproveConsentNote')}</span>
                  )}
                </div>
              )}

              {cleanupError && (
                <p role="alert" data-voice-improve-error className="text-danger">
                  {cleanupError}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-voice-improve-run
                  onClick={() => void handleRunCleanup()}
                  className="inline-flex items-center gap-1 rounded px-2.5 py-1 bg-primary text-primary-contrast font-medium"
                >
                  <Sparkles className="size-3" />
                  <span>{t('voiceImproveRun')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCleanupStep('idle')}
                  className="rounded px-2 py-1 border border-subtle text-muted hover:text-main"
                >
                  {t('voiceImproveCancel')}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Running / Progress state */}
      {cleanupStep === 'running' && (
        <div
          data-voice-improve-running
          className="rounded-lg border border-subtle bg-surface p-2.5 space-y-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-main font-medium">
              {t('voiceImproveProgress')}
              {cleanupProgress && cleanupProgress.totalChunks > 1
                ? ` (${cleanupProgress.chunkIndex}/${cleanupProgress.totalChunks} — ${cleanupProgress.percent}%)`
                : ''}
            </span>
            <button
              type="button"
              data-voice-improve-cancel
              onClick={() => void handleCancelCleanup()}
              className="rounded px-2 py-0.5 border border-subtle text-muted hover:text-main"
            >
              {t('voiceImproveCancel')}
            </button>
          </div>
          <div className="w-full h-1.5 rounded-full bg-canvas overflow-hidden">
            <div
              className="h-full bg-primary transition-[width] duration-150"
              style={{ width: `${cleanupProgress?.percent ?? 15}%` }}
            />
          </div>
        </div>
      )}

      {/* Before/After Review Step */}
      {cleanupStep === 'review' && proposal && (
        <div
          data-voice-improve-review
          className="rounded-lg border border-primary/40 bg-surface p-3 space-y-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-voice-improve-view-diff
                onClick={() => setReviewDiffMode('diff')}
                className={`rounded px-2 py-0.5 border ${reviewDiffMode === 'diff' ? 'border-primary bg-primary/10 text-main font-medium' : 'border-subtle text-muted'}`}
              >
                {t('voiceImproveDiffMode')}
              </button>
              <button
                type="button"
                data-voice-improve-view-side
                onClick={() => setReviewDiffMode('side-by-side')}
                className={`rounded px-2 py-0.5 border ${reviewDiffMode === 'side-by-side' ? 'border-primary bg-primary/10 text-main font-medium' : 'border-subtle text-muted'}`}
              >
                {t('voiceImproveSideBySide')}
              </button>
              <button
                type="button"
                data-voice-improve-edit-toggle
                onClick={() => setReviewEditMode(v => !v)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 border ${reviewEditMode ? 'border-primary bg-primary/10 text-main font-medium' : 'border-subtle text-muted'}`}
              >
                <Pencil className="size-3" />
                <span>{t('voiceImproveEditThenAccept')}</span>
              </button>
            </div>
            <span className="text-muted" dir="ltr">
              {proposal.provider} · {proposal.model}
            </span>
          </div>

          {reviewEditMode ? (
            <div data-voice-improve-edit-list className="space-y-1.5 max-h-60 overflow-y-auto">
              {editedCues.map((cue, idx) => (
                <div key={cue.id} className="flex items-start gap-2">
                  <span className="font-mono tabular-nums text-muted pt-1 shrink-0">
                    {clockTime(cue.start)}
                  </span>
                  <textarea
                    rows={proposal.level === 'essay' ? 3 : 2}
                    dir={isRtlCue(cue.text) ? 'rtl' : 'ltr'}
                    data-voice-improve-edit-input={idx}
                    value={cue.text}
                    onChange={e => {
                      const val = e.target.value;
                      setEditedCues(prev => prev.map((c, i) => (i === idx ? { ...c, text: val } : c)));
                    }}
                    className="flex-1 min-w-0 rounded border border-subtle bg-canvas p-1.5 text-sm leading-relaxed text-main"
                  />
                </div>
              ))}
            </div>
          ) : reviewDiffMode === 'diff' ? (
            <div
              data-voice-improve-diff
              dir={isRtlCue(proposedText || originalText) ? 'rtl' : 'ltr'}
              className="rounded border border-subtle bg-canvas p-2.5 text-sm leading-relaxed whitespace-pre-wrap text-start max-h-60 overflow-y-auto"
            >
              {diffTokens.map((tok, idx) =>
                tok.type === 'same' ? (
                  <span key={idx}>{tok.text} </span>
                ) : tok.type === 'add' ? (
                  <ins
                    key={idx}
                    className="bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 no-underline rounded px-0.5 mx-0.5"
                  >
                    {tok.text}{' '}
                  </ins>
                ) : (
                  <del
                    key={idx}
                    className="bg-rose-500/20 text-rose-800 dark:text-rose-200 rounded px-0.5 mx-0.5"
                  >
                    {tok.text}{' '}
                  </del>
                )
              )}
            </div>
          ) : (
            <div data-voice-improve-side-by-side className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <div className="rounded border border-subtle bg-canvas p-2 space-y-1">
                <div className="font-medium text-muted">{t('voiceImproveBefore')}</div>
                <p
                  dir={isRtlCue(originalText) ? 'rtl' : 'ltr'}
                  className="text-sm leading-relaxed whitespace-pre-wrap text-start text-main"
                >
                  {originalText}
                </p>
              </div>
              <div className="rounded border border-subtle bg-canvas p-2 space-y-1">
                <div className="font-medium text-muted">{t('voiceImproveAfter')}</div>
                <p
                  dir={isRtlCue(proposedText) ? 'rtl' : 'ltr'}
                  className="text-sm leading-relaxed whitespace-pre-wrap text-start text-main"
                >
                  {proposedText}
                </p>
              </div>
            </div>
          )}

          {cleanupError && (
            <p role="alert" data-voice-improve-error className="text-danger">
              {cleanupError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-voice-improve-accept
              onClick={() => void handleAcceptCleanup()}
              className="inline-flex items-center gap-1 rounded px-2.5 py-1 bg-primary text-primary-contrast font-medium"
            >
              <Check className="size-3.5" />
              <span>{t('voiceImproveAccept')}</span>
            </button>
            <button
              type="button"
              data-voice-improve-reject
              onClick={handleRejectCleanup}
              className="inline-flex items-center gap-1 rounded px-2.5 py-1 border border-subtle text-main hover:bg-canvas"
            >
              <X className="size-3.5" />
              <span>{t('voiceImproveReject')}</span>
            </button>
          </div>
        </div>
      )}

      {transcribeNote === 'unavailable' && (
        <p role="status" data-voice-block-unavailable className="text-xs text-muted">
          {t('transcribeUnavailableTitle')} — {t('transcribeUnavailableDesc')}
        </p>
      )}

      {retranscribing && <p role="status" data-voice-transcribing className="text-xs text-muted">{t('transcribeRunning', { percent })}</p>}
      {(transcribeNote === 'failed' || transcribeNote === 'silent') && <p role={transcribeNote === 'failed' ? 'alert' : 'status'} data-voice-transcribe-note className={`text-xs ${transcribeNote === 'failed' ? 'text-danger' : 'text-muted'}`}>{t(transcribeNote === 'failed' ? 'transcribeFailed' : 'voiceNothingSaid')}</p>}
      {hasCues && (
        <div data-voice-cue-list className="space-y-1.5 max-h-60 overflow-y-auto">
          {record.cues.map((cue, idx) => (
            <div
              key={cue.id}
              data-voice-cue={idx}
              className="flex items-start gap-2 rounded-lg bg-surface/70 px-2 py-1"
            >
              <button
                type="button"
                data-voice-cue-seek={cue.start}
                onClick={() => handleSeek(cue.start)}
                className="text-xs font-mono tabular-nums text-primary-text hover:underline shrink-0 pt-1"
              >
                {clockTime(cue.start)}
              </button>
              <input
                type="text"
                dir={isRtlCue(cue.text) ? 'rtl' : 'ltr'}
                value={cue.text}
                aria-label={`${clockTime(cue.start)}`}
                data-voice-cue-input={idx}
                onChange={e => void handleCueEdit(idx, e.target.value)}
                className="flex-1 min-w-0 bg-transparent text-sm leading-relaxed text-main outline-none border-b border-transparent focus:border-subtle"
              />
            </div>
          ))}
        </div>
      )}

      {aiSettingsOpen && (
        <React.Suspense fallback={null}>
          <AISettingsModal
            isOpen={aiSettingsOpen}
            onClose={() => {
              setAiSettingsOpen(false);
              void refreshProviderInfo();
            }}
            t={t}
          />
        </React.Suspense>
      )}
    </div>
  );
};
