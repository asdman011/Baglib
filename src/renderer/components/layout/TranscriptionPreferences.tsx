'use client';

import React, { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { LECTURE_TRANSCRIBING, whisperSettings, type LectureTranscribing, type WhisperModelInfo, type WhisperSettings } from '../../../shared/transcription';
import type { TranslationKey } from '../../translations';

/** KEY-839: the two choices on writing down what is said, each at the end of its line in Settings. */
function useTranscription() {
  const [value, setValue] = useState<WhisperSettings>(() => whisperSettings(null));
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.transcription;
    if (!api) return;
    void api.getSettings().then(saved => { if (alive) { setValue(saved); setBusy(false); } }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);
  const save = async (changes: Partial<WhisperSettings>) => {
    setBusy(true); setFailed(false);
    try { setValue(await window.electronAPI.transcription.saveSettings(changes)); } catch { setFailed(true); } finally { setBusy(false); }
  };
  return { value, busy, failed, save };
}

const Failed = () => { const { t } = useThemeLanguage(); return <p role="alert" className="text-[11px] text-danger">{t('studyActionFailed')}</p>; };

export function TranscribeRecordingsSwitch({ label }: { label: string }) {
  const { value: { recordings }, busy, failed, save } = useTranscription();
  return <div className="flex flex-col items-end gap-1">
    <button type="button" role="switch" aria-checked={recordings} aria-label={label} disabled={busy} data-settings-entry="transcribeRecordings" onClick={() => void save({ recordings: !recordings })}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50 ${recordings ? 'border-primary bg-primary' : 'border-subtle bg-canvas'}`}>
      <span aria-hidden="true" className={`pointer-events-none inline-block size-4 rounded-full bg-white shadow-xs transition-transform ${recordings ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'}`} />
    </button>
    {failed && <Failed />}
  </div>;
}

const CHOICES: Record<LectureTranscribing, TranslationKey> = { ask: 'transcribeLecturesAsk', always: 'transcribeLecturesAlways', never: 'transcribeLecturesNever' };

export function TranscribeLecturesChoice({ label }: { label: string }) {
  const { t } = useThemeLanguage();
  const { value: { lectures, model }, busy, failed, save } = useTranscription();
  const [models, setModels] = useState<WhisperModelInfo[]>([]);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.transcription?.status().then(status => { if (alive) setModels(status.models ?? []); }, () => {});
    return () => { alive = false; };
  }, []);
  return <div className="flex flex-col items-end gap-1">
    <select aria-label={label} value={lectures} disabled={busy} data-settings-entry="transcribeLectures" onChange={event => void save({ lectures: event.target.value as LectureTranscribing })}
      className="rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-sm text-main disabled:opacity-50">
      {LECTURE_TRANSCRIBING.map(choice => <option key={choice} value={choice}>{t(CHOICES[choice])}</option>)}
    </select>
    {/* LEC-02: the one choice for experts left the question; it is only a choice when there is more than one. */}
    {models.length > 1 && <label className="flex items-center gap-2 text-xs text-muted">{t('transcribeModelLabel')}
      <select value={model} disabled={busy} data-settings-transcribe-model onChange={event => void save({ model: event.target.value })}
        className="rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-sm text-main disabled:opacity-50">
        {models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
    {failed && <Failed />}
  </div>;
}
