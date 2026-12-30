'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Captions, Mic, Pause, Play, Settings2, Square } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useEdition } from '../../hooks/useEdition';
import { Button } from '../ui/Button';
import { clockTime } from '../../../shared/lectures';
import { isRtlCue } from '../../../shared/subtitles';
import type { WhisperLanguage } from '../../../shared/transcription';
import type { VoiceNoteRecord, VoiceTranscriptCue } from '../../../shared/voice-notes';
import {
  listAudioInputDevices,
  VoiceRecorderSession,
  type MicDeviceOption,
} from '../../utils/voice-recorder';

export interface VoiceNoteRecorderProps {
  ownerRef?: string;
  onRecorded: (record: VoiceNoteRecord) => void;
  compact?: boolean;
  /** KEY-821: records at once, and a recording that is left (its box is closed) ends there and is handed over. */
  direct?: boolean;
}

export const VoiceNoteRecorder: React.FC<VoiceNoteRecorderProps> = ({
  ownerRef,
  onRecorded,
  compact = false,
  direct = false,
}) => {
  const { dir, t } = useThemeLanguage();
  const soon = useEdition().featuresSoon.includes('transcription');
  const [state, setState] = useState<'idle' | 'recording' | 'paused' | 'finalizing'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [liveCues, setLiveCues] = useState<VoiceTranscriptCue[]>([]);
  const [devices, setDevices] = useState<MicDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [language, setLanguage] = useState<WhisperLanguage>('auto');
  // KEY-839: nothing is written down unless the reader asks, here for this recording or in the settings for all.
  const [transcribing, setTranscribing] = useState(false);
  const wish = useRef({ transcribe: false, language: 'auto' as WhisperLanguage });
  const [transcribeUnavailable, setTranscribeUnavailable] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showOptions, setShowOptions] = useState(false);
  const sessionRef = useRef<VoiceRecorderSession | null>(null);
  const running = useRef(false);
  const left = useRef(false);

  /** Also for a recording that already runs. */
  const want = (on: boolean) => { wish.current.transcribe = on; setTranscribing(on); sessionRef.current?.setTranscribing(on); };
  const speak = (next: WhisperLanguage) => { wish.current.language = next; setLanguage(next); sessionRef.current?.setLanguage(next); };

  useEffect(() => {
    let alive = true;
    void window.electronAPI?.transcription?.getSettings?.().then(s => {
      if (!alive || !s) return;
      if (s.language) speak(s.language);
      if (s.recordings) want(true);
    }).catch(() => {});
    void window.electronAPI?.transcription?.status?.().then(st => {
      if (alive && st && !st.available) setTranscribeUnavailable(true);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const handleLanguageChange = (next: WhisperLanguage) => {
    speak(next);
    void window.electronAPI?.transcription?.saveSettings?.({ language: next }).catch(() => {});
  };

  const handleStart = async () => {
    if (state !== 'idle') return;
    setErrorMsg(null);
    setLiveCues([]);
    setElapsedMs(0);
    setLevel(0);

    const session = new VoiceRecorderSession();
    sessionRef.current = session;

    try {
      await session.start({
        deviceId: selectedDeviceId || undefined,
        language: wish.current.language,
        transcribe: wish.current.transcribe,
        ownerRef,
        callbacks: {
          onLevel: setLevel,
          onElapsedMs: setElapsedMs,
          onLiveCues: setLiveCues,
          onStatus: s => setState(s),
          onTranscriptionUnavailable: () => setTranscribeUnavailable(true),
        },
      });
      if (direct && left.current) { sessionRef.current = null; void session.stop().catch(() => {}); return; }
      running.current = true;
      session.setTranscribing(wish.current.transcribe); session.setLanguage(wish.current.language); // Chosen while the microphone was opening.
      // Refresh device labels after permission has been granted on first Record.
      void listAudioInputDevices().then(list => {
        setDevices(list);
      }).catch(() => {});
    } catch (err) {
      sessionRef.current = null;
      setState('idle');
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Permission') || msg.includes('NotAllowedError')) {
        setErrorMsg(t('voiceRecordPermissionDenied'));
      } else {
        setErrorMsg(t('voiceRecordUnavailable'));
      }
    }
  };

  const handlePauseResume = () => {
    const session = sessionRef.current;
    if (!session) return;
    if (state === 'recording') session.pause();
    else if (state === 'paused') session.resume();
  };

  const handleStop = async () => {
    const session = sessionRef.current;
    if (!session || state === 'idle' || state === 'finalizing') return;
    running.current = false;
    setState('finalizing');
    try {
      const record = await session.stop();
      sessionRef.current = null;
      setState('idle');
      setElapsedMs(0);
      setLevel(0);
      setLiveCues([]);
      onRecorded(record);
    } catch {
      sessionRef.current = null;
      setState('idle');
      setErrorMsg(t('voiceRecordUnavailable'));
    }
  };

  const begin = useRef(handleStart);
  const handOver = useRef(onRecorded);
  useEffect(() => { begin.current = handleStart; handOver.current = onRecorded; });
  useEffect(() => {
    if (!direct) return;
    left.current = false;
    const timer = setTimeout(() => void begin.current(), 0);
    return () => {
      clearTimeout(timer);
      left.current = true;
      if (running.current && sessionRef.current) { running.current = false; void sessionRef.current.stop().then(record => handOver.current(record)).catch(() => {}); }
    };
  }, [direct]);

  // In the notes editor (compact), an idle recorder is one small button; the rest shows while recording or on request (2026-12-03).
  const quiet = compact && state === 'idle';
  const options = direct ? showOptions : !quiet || showOptions;
  return (
    <div
      data-voice-recorder
      data-voice-state={state}
      dir={dir}
      className={quiet ? 'inline-flex flex-col gap-2' : `rounded-xl border border-subtle bg-canvas/80 ${compact ? 'p-2.5' : 'p-3'} space-y-2`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {state === 'idle' ? (
          <Button
            type="button"
            variant={quiet ? 'ghost' : 'secondary'}
            size="sm"
            data-voice-record-btn
            onClick={() => void handleStart()}
            icon={<Mic className="size-3.5 text-rose-500" />}
          >
            {t('voiceRecord')}
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={state === 'finalizing'}
              data-voice-pause-btn
              onClick={handlePauseResume}
              icon={state === 'paused' ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
            >
              {state === 'paused' ? t('voiceRecordResume') : t('voiceRecordPause')}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={state === 'finalizing'}
              loading={state === 'finalizing'}
              data-voice-stop-btn
              onClick={() => void handleStop()}
              icon={<Square className="size-3.5" />}
            >
              {t('voiceRecordStop')}
            </Button>
          </>
        )}

        {(quiet || direct) && (
          <button type="button" data-voice-options aria-expanded={showOptions} aria-label={t('voiceRecordMicLabel')} title={t('voiceRecordMicLabel')} onClick={() => setShowOptions(v => !v)}
            className="rounded-lg p-1 text-muted hover:bg-canvas hover:text-main"><Settings2 className="size-3.5" aria-hidden="true" /></button>
        )}
        {/* Elapsed timer */}
        {!quiet && <span
          data-voice-elapsed
          className="text-xs font-mono tabular-nums px-2 py-0.5 rounded bg-surface border border-subtle text-main"
        >
          {clockTime(Math.floor(elapsedMs / 1000))}
        </span>}

        {/* KEY-839: write down what is said. A choice for this recording; the settings have the one for all. */}
        {!quiet && <button type="button" data-voice-transcribe aria-pressed={transcribing} disabled={soon || state === 'finalizing'} title={t(soon ? 'comingSoon' : transcribing ? 'voiceTranscribeOnHint' : 'voiceTranscribeOffHint')} onClick={() => want(!transcribing)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs disabled:opacity-50 ${transcribing ? 'border-primary-text/40 bg-primary/10 font-semibold text-primary-text' : 'border-subtle text-muted hover:bg-surface hover:text-main'}`}>
          <Captions className="size-3.5" aria-hidden="true" />{t('transcribeStart')}{soon && ` · ${t('comingSoon')}`}
        </button>}

        {/* Input level meter */}
        {!quiet && <div
          role="meter"
          aria-label={t('voiceRecordLevel')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
          data-voice-level-meter
          className="w-20 h-2 rounded-full bg-surface border border-subtle overflow-hidden"
        >
          <div
            className="h-full bg-emerald-500 transition-[width] duration-75"
            style={{ width: `${Math.round(level * 100)}%` }}
          />
        </div>}

        {/* Language choice: only what is written down needs it. */}
        {!quiet && transcribing && <select
          aria-label={t('transcribeLanguageLabel')}
          data-voice-lang-select
          disabled={state === 'finalizing'}
          value={language}
          onChange={e => handleLanguageChange(e.target.value as WhisperLanguage)}
          className="text-xs rounded-lg border border-subtle bg-surface px-2 py-1 text-main outline-none"
        >
          <option value="auto">{t('transcribeLangAuto')}</option>
          <option value="ar">{t('transcribeLangAr')}</option>
          <option value="en">{t('transcribeLangEn')}</option>
        </select>}

        {/* Microphone picker */}
        {options && <select
          aria-label={t('voiceRecordMicLabel')}
          data-voice-mic-select
          disabled={state !== 'idle'}
          value={selectedDeviceId}
          onChange={e => setSelectedDeviceId(e.target.value)}
          className="text-xs rounded-lg border border-subtle bg-surface px-2 py-1 text-main outline-none max-w-[180px] truncate"
        >
          <option value="">{t('voiceRecordMicDefault')}</option>
          {devices.map(d => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label}
            </option>
          ))}
        </select>}

        {state !== 'idle' && (
          <span className="text-xs text-muted ms-auto" role="status">
            {state === 'finalizing'
              ? t(transcribing ? 'voiceFinalizing' : 'voiceSaving')
              : state === 'paused'
                ? t('voicePausedStatus')
                : t('voiceRecordingStatus')}
          </span>
        )}
      </div>

      {errorMsg && (
        <p role="alert" data-voice-error className="text-xs text-danger">
          {errorMsg}
        </p>
      )}

      {transcribeUnavailable && transcribing && !quiet && (
        <p data-voice-transcribe-unavailable className="text-xs text-muted">
          {t('transcribeUnavailableTitle')} — {t('transcribeUnavailableDesc')}
        </p>
      )}

      {state !== 'idle' && liveCues.length > 0 && (
        <div
          data-voice-live-transcript
          className="rounded-lg border border-dashed border-amber-500/50 bg-surface p-2.5 space-y-1 max-h-40 overflow-y-auto"
        >
          <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
            {t('voiceLiveProvisional')}
          </div>
          {liveCues.map(cue => (
            <div
              key={cue.id}
              data-voice-live-cue
              dir={isRtlCue(cue.text) ? 'rtl' : 'ltr'}
              className="text-sm leading-relaxed flex items-baseline gap-2"
            >
              <span className="text-[11px] font-mono tabular-nums text-muted shrink-0">
                [{clockTime(cue.start)}]
              </span>
              <span className="italic opacity-90">{cue.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
