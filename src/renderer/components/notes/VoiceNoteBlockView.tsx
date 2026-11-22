'use client';

import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Trash2, Volume2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { clockTime } from '../../../shared/lectures';
import { isRtlCue } from '../../../shared/subtitles';
import type { WhisperAvailability, WhisperLanguage } from '../../../shared/transcription';
import type { VoiceNoteRecord, VoiceTranscriptCue } from '../../../shared/voice-notes';
import { localAssetUrl } from '../../utils/file-path-helper';
import { retranscribeVoiceNote } from '../../utils/voice-recorder';

export interface VoiceNoteBlockViewProps {
  voiceId: string;
  onDeleted?: (voiceId: string) => void;
  onUpdated?: (record: VoiceNoteRecord) => void;
}

export const VoiceNoteBlockView: React.FC<VoiceNoteBlockViewProps> = ({
  voiceId,
  onDeleted,
  onUpdated,
}) => {
  const { dir, t } = useWorkspace();
  const [record, setRecord] = useState<VoiceNoteRecord | null>(null);
  const [audioPath, setAudioPath] = useState<string | null>(null);
  const [availability, setAvailability] = useState<WhisperAvailability | null>(null);
  const [language, setLanguage] = useState<WhisperLanguage>('auto');
  const [model, setModel] = useState<string>('');
  const [retranscribing, setRetranscribing] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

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
    setRetranscribing(true);
    try {
      const updated = await retranscribeVoiceNote(voiceId, language, model || undefined);
      setRecord(updated);
      onUpdated?.(updated);
    } catch {
      // Errors handled gracefully without crash.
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

  if (!record) return null;

  return (
    <div
      data-voice-block={voiceId}
      dir={dir}
      className="my-2 rounded-xl border border-subtle bg-canvas p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-main">
          <Volume2 className="size-4 text-primary-text shrink-0" />
          <span>{t('voiceBlockTitle')}</span>
          <span className="text-muted font-mono tabular-nums">
            ({clockTime(Math.round(record.durationSeconds))})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label={t('transcribeLanguageLabel')}
            data-voice-block-lang
            value={language}
            onChange={e => setLanguage(e.target.value as WhisperLanguage)}
            className="text-xs rounded border border-subtle bg-surface px-1.5 py-0.5 text-main"
          >
            <option value="auto">{t('transcribeLangAuto')}</option>
            <option value="ar">{t('transcribeLangAr')}</option>
            <option value="en">{t('transcribeLangEn')}</option>
          </select>

          {availability?.models && availability.models.length > 0 && (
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

          {availability?.available && (
            <button
              type="button"
              data-voice-retranscribe
              disabled={retranscribing}
              onClick={() => void handleRetranscribe()}
              className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded border border-subtle bg-surface hover:bg-canvas text-main disabled:opacity-50"
            >
              <RefreshCw className={`size-3 ${retranscribing ? 'animate-spin' : ''}`} />
              <span>{t('voiceRetranscribe')}</span>
            </button>
          )}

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

      {availability && !availability.available && (
        <p data-voice-block-unavailable className="text-xs text-muted">
          {t('transcribeUnavailableTitle')} — {t('transcribeUnavailableDesc')}
        </p>
      )}

      {record.cues.length === 0 ? (
        <p className="text-xs text-muted">{t('voiceCueEmpty')}</p>
      ) : (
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
    </div>
  );
};
