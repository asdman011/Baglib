'use client';

import { Layer } from '../ui/Layer';
import { FeatureNotice } from '../features/FeatureNotice';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clockTime } from '../../../shared/lectures';
import { isRtlCue, type SubtitleCue } from '../../../shared/subtitles';
import {
  DEFAULT_WHISPER_MODEL,
  type TranscriptionProgress,
  type TranscriptionResult,
  type WhisperAvailability,
  type WhisperLanguage,
} from '../../../shared/transcription';
import { decodeAndTranscribeMedia } from '../../utils/audio-transcribe-decoder';
import { useThemeLanguage } from '../context/WorkspaceContext';

export interface AutoTranscribeDialogProps {
  lectureId: string;
  title: string;
  filePath: string;
  onClose: () => void;
  onCompleted: (cues: SubtitleCue[], result: TranscriptionResult) => void;
  onOpenTranscript: (cues: SubtitleCue[]) => void;
}

export function AutoTranscribeDialog({
  lectureId,
  title,
  filePath,
  onClose,
  onCompleted,
  onOpenTranscript,
}: AutoTranscribeDialogProps) {
  const { t, dir } = useThemeLanguage();
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [availability, setAvailability] = useState<WhisperAvailability | null>(null);
  const [language, setLanguage] = useState<WhisperLanguage>('auto');
  const [model, setModel] = useState<string>(DEFAULT_WHISPER_MODEL);
  const [stage, setStage] = useState<'idle' | 'decoding' | 'transcribing' | 'completed' | 'cancelled' | 'failed'>('idle');
  const [percentage, setPercentage] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorKind, setErrorKind] = useState<'decode' | 'general' | null>(null);
  const [result, setResult] = useState<TranscriptionResult | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.transcription;
    if (!api) {
      setAvailability({
        available: false,
        binaryFound: false,
        modelFound: false,
        root: '',
        binaryPath: '',
        selectedModel: DEFAULT_WHISPER_MODEL,
        modelPath: null,
        models: [],
        reason: 'missing-both',
      });
      setLoadingStatus(false);
      return;
    }
    void Promise.all([api.status(), api.getSettings()])
      .then(([status, settings]) => {
        if (!alive) return;
        setAvailability(status);
        setLanguage(settings.language || 'auto');
        setModel(status.selectedModel || settings.model || DEFAULT_WHISPER_MODEL);
        setLoadingStatus(false);
      })
      .catch(() => {
        if (!alive) return;
        setAvailability({
          available: false,
          binaryFound: false,
          modelFound: false,
          root: '',
          binaryPath: '',
          selectedModel: DEFAULT_WHISPER_MODEL,
          modelPath: null,
          models: [],
          reason: 'missing-both',
        });
        setLoadingStatus(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (stage !== 'decoding' && stage !== 'transcribing') return;
    const timer = setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsedMs(Date.now() - startedAtRef.current);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [stage]);

  const handleLanguageChange = (nextLang: WhisperLanguage) => {
    setLanguage(nextLang);
    void window.electronAPI?.transcription?.saveSettings({ language: nextLang }).catch(() => {});
  };

  const handleModelChange = (nextModel: string) => {
    setModel(nextModel);
    void window.electronAPI?.transcription?.saveSettings({ model: nextModel }).catch(() => {});
  };

  const startTranscription = useCallback(async () => {
    if (stage === 'decoding' || stage === 'transcribing') return;
    const controller = new AbortController();
    abortRef.current = controller;
    const jobId = crypto.randomUUID();
    activeJobIdRef.current = jobId;
    startedAtRef.current = Date.now();
    setStage('decoding');
    setPercentage(0);
    setElapsedMs(0);
    setErrorKind(null);
    setResult(null);

    const onProgress = (prog: TranscriptionProgress) => {
      if (prog.stage === 'decoding' || prog.stage === 'transcribing') {
        setStage(prog.stage);
        setPercentage(prog.percentage);
      }
      if (startedAtRef.current !== null) {
        setElapsedMs(Date.now() - startedAtRef.current);
      }
    };

    try {
      const res = await decodeAndTranscribeMedia({
        jobId,
        lectureId,
        filePath,
        language,
        model,
        signal: controller.signal,
        onProgress,
      });
      setResult(res);
      setStage('completed');
      setPercentage(100);
      if (startedAtRef.current !== null) {
        setElapsedMs(Date.now() - startedAtRef.current);
      }
      onCompleted(res.cues, res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (controller.signal.aborted || msg.includes('transcription-cancelled')) {
        setStage('cancelled');
      } else if (msg.includes('decode-failed')) {
        setErrorKind('decode');
        setStage('failed');
      } else {
        setErrorKind('general');
        setStage('failed');
      }
    } finally {
      abortRef.current = null;
      activeJobIdRef.current = null;
    }
  }, [filePath, language, lectureId, model, onCompleted, stage]);

  const handleCancel = useCallback(async () => {
    abortRef.current?.abort();
    if (activeJobIdRef.current) {
      await window.electronAPI?.transcription?.cancel(activeJobIdRef.current).catch(() => {});
    }
    setStage('cancelled');
  }, []);

  const handleClose = useCallback(() => {
    if (stage === 'decoding' || stage === 'transcribing') {
      void handleCancel();
    }
    onClose();
  }, [handleCancel, onClose, stage]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  const isRunning = stage === 'decoding' || stage === 'transcribing';
  const elapsedFormatted = clockTime(Math.floor(elapsedMs / 1000));

  return (
    <Layer><div
      data-auto-transcribe-dialog=""
      role="presentation"
      dir={dir}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={e => {
        if (e.target === e.currentTarget && !isRunning) handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('slashAutoTranscribeTitle')}
        className="w-full max-w-md rounded-xl border border-subtle bg-surface p-5 text-main shadow-xl space-y-4"
      >
        <div className="space-y-1">
          <h3 className="text-base font-bold">{t('slashAutoTranscribeTitle')}</h3>
          <p dir="auto" className="text-xs text-muted truncate">{title}</p>
        </div>

        {loadingStatus ? (
          <p role="status" className="text-sm text-muted">{t('quranLoading')}</p>
        ) : !availability?.available ? (
          <div data-transcribe-unavailable="" className="space-y-2 rounded-lg border border-subtle bg-canvas p-3">
            <p className="text-sm font-semibold">{t('transcribeUnavailableTitle')}</p>
            <p className="text-xs leading-relaxed text-muted">{t('transcribeUnavailableDesc')}</p>
            <FeatureNotice id="transcription" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium">
                <span>{t('transcribeLanguageLabel')}</span>
                <select
                  data-transcribe-language=""
                  disabled={isRunning}
                  value={language}
                  onChange={e => handleLanguageChange(e.target.value as WhisperLanguage)}
                  className="w-full rounded-lg border border-subtle bg-canvas px-2.5 py-2 text-sm text-main disabled:opacity-50"
                >
                  <option value="auto">{t('transcribeLangAuto')}</option>
                  <option value="ar">{t('transcribeLangAr')}</option>
                  <option value="en">{t('transcribeLangEn')}</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium">
                <span>{t('transcribeModelLabel')}</span>
                <select
                  data-transcribe-model=""
                  disabled={isRunning}
                  value={model}
                  onChange={e => handleModelChange(e.target.value)}
                  className="w-full rounded-lg border border-subtle bg-canvas px-2.5 py-2 text-sm text-main disabled:opacity-50"
                >
                  {availability.models.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {isRunning && (
              <div data-transcribe-progress="" role="status" className="space-y-2 rounded-lg border border-subtle bg-canvas p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium">
                    {(stage === 'decoding' ? t('transcribeDecoding') : t('transcribeRunning')).replace(
                      '{percent}',
                      String(percentage)
                    )}
                  </span>
                  <bdi data-transcribe-elapsed="" className="text-muted">
                    {t('transcribeElapsed').replace('{time}', elapsedFormatted)}
                  </bdi>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-200"
                    style={{ width: `${Math.max(2, Math.min(100, percentage))}%` }}
                  />
                </div>
              </div>
            )}

            {stage === 'cancelled' && (
              <p data-transcribe-cancelled="" role="status" className="text-xs text-muted">
                {t('transcribeCancelled')}
              </p>
            )}

            {stage === 'failed' && (
              <p data-transcribe-error="" role="alert" className="text-xs leading-relaxed text-red-600 dark:text-red-400">
                {t(errorKind === 'decode' ? 'transcribeDecodeError' : 'transcribeFailed')}
              </p>
            )}

            {stage === 'completed' && result && (
              <div data-transcribe-done="" className="space-y-2 rounded-lg border border-subtle bg-canvas p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">
                    {t('transcribeCompleted').replace('{count}', String(result.cues.length))}
                  </span>
                  <bdi className="text-muted">
                    {t('transcribeElapsed').replace('{time}', clockTime(Math.floor(result.elapsedMs / 1000)))}
                  </bdi>
                </div>
                {result.cues.length > 0 && (
                  <ul data-transcribe-preview="" className="max-h-32 overflow-y-auto space-y-1 text-xs">
                    {result.cues.slice(0, 5).map((cue, idx) => (
                      <li key={`${cue.start}-${idx}`} className="flex items-baseline gap-2">
                        <bdi className="shrink-0 text-muted">{clockTime(cue.start)}</bdi>
                        <span dir={isRtlCue(cue.text) ? 'rtl' : 'ltr'} className="min-w-0 break-words">
                          {cue.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {isRunning ? (
            <button
              type="button"
              data-transcribe-cancel=""
              onClick={() => void handleCancel()}
              className="rounded-lg border border-subtle px-3 py-1.5 text-sm font-medium"
            >
              {t('transcribeCancel')}
            </button>
          ) : (
            <>
              {availability?.available && stage === 'completed' && result && (
                <>
                  <button
                    type="button"
                    data-transcribe-rerun=""
                    onClick={() => void startTranscription()}
                    className="rounded-lg border border-subtle px-3 py-1.5 text-sm font-medium"
                  >
                    {t('transcribeRerun')}
                  </button>
                  <button
                    type="button"
                    data-transcribe-open=""
                    onClick={() => onOpenTranscript(result.cues)}
                    className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast"
                  >
                    {t('transcribeOpenTranscript')}
                  </button>
                </>
              )}
              {availability?.available && stage !== 'completed' && (
                <button
                  type="button"
                  data-transcribe-start=""
                  onClick={() => void startTranscription()}
                  className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast"
                >
                  {t('transcribeStart')}
                </button>
              )}
              <button
                type="button"
                data-transcribe-close=""
                onClick={handleClose}
                className="cm-dialog-button rounded-lg border border-subtle px-3 py-1.5 text-sm font-medium"
              >
                {t('slashModalClose')}
              </button>
            </>
          )}
        </div>
      </div>
    </div></Layer>
  );
}
