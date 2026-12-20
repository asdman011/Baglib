'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, Loader2, Pause, Play, Trash2, X } from 'lucide-react';
import type { AthanRecordingInfo, AthanSettings } from '../../../shared/types/athan';
import { loadedTranslations as translations } from '../../locales/loader';
import { useAddonEnabled } from '../features/useAddons';

/**
 * KEY-465: athan recordings downloaded on demand from praytimes.org (not shipped in the installer).
 * Each one can be downloaded, previewed, used for the athan, and deleted.
 */
export function AthanRecordingsPanel({ lang, settings, onRecordingsChange }: {
  lang: 'ar' | 'en';
  settings: AthanSettings;
  onRecordingsChange?: (recordings: AthanRecordingInfo[]) => void;
}) {
  const tr = translations[lang];
  const athanEnabled = useAddonEnabled('athan');
  const api = typeof window !== 'undefined' ? window.electronAPI?.athan : undefined;
  const [recordings, setRecordings] = useState<AthanRecordingInfo[]>([]);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const update = (list: AthanRecordingInfo[]) => { setRecordings(list); onRecordingsChange?.(list); };

  useEffect(() => {
    if (!athanEnabled || !api?.listRecordings) return;
    void api.listRecordings().then(update).catch(() => undefined);
    const off = api.onRecordingProgress?.(({ id, received, total }) => setProgress(prev => ({ ...prev, [id]: total > 0 ? Math.round(received / total * 100) : 0 })));
    return () => { off?.(); audio.current?.pause(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, athanEnabled]);

  if (!api?.listRecordings) return null;

  const download = async (id: string) => {
    setFailed(null);
    setProgress(prev => ({ ...prev, [id]: 0 }));
    setRecordings(prev => prev.map(item => item.id === id ? { ...item, downloading: true } : item));
    const result = await api.downloadRecording(id).catch(() => ({ ok: false as const, error: 'failed' }));
    setProgress(prev => { const next = { ...prev }; delete next[id]; return next; });
    if (!result.ok && result.error !== 'cancelled') setFailed(id);
    update(await api.listRecordings());
  };

  const preview = (item: AthanRecordingInfo) => {
    audio.current?.pause();
    if (playing === item.id || !item.url) { setPlaying(null); return; }
    const player = new Audio(item.url);
    player.volume = Math.max(0, Math.min(1, settings.audio.volume));
    player.onended = () => setPlaying(null);
    player.onerror = () => setPlaying(null);
    audio.current = player;
    setPlaying(item.id);
    void player.play().catch(() => setPlaying(null));
  };

  const remove = async (id: string) => {
    if (playing === id) { audio.current?.pause(); setPlaying(null); }
    const result = await api.deleteRecording(id);
    update(result.recordings);
  };

  const inUse = (id: string) => settings.audio.soundPreset === 'downloaded' && settings.audio.downloadedRecordingId === id;
  const button = 'inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-[11px] font-bold text-main hover:bg-surface cursor-pointer disabled:opacity-50';

  return (
    <section data-athan-recordings className="space-y-2">
      <div>
        <h4 className="font-bold text-sm text-main">{tr.athanRecordingsTitle}</h4>
        <p className="text-muted leading-relaxed">{tr.athanRecordingsHint}</p>
      </div>
      <ul className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-1.5">
        {recordings.map(item => {
          const percent = progress[item.id];
          return (
            <li key={item.id} data-athan-recording={item.id} data-downloaded={item.downloaded ? 'true' : 'false'}
              className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 ${inUse(item.id) ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-subtle bg-surface'}`}>
              <span className="min-w-0 truncate font-semibold text-main" dir="auto">{lang === 'ar' ? item.ar : item.en}</span>
              <span className="flex items-center gap-1 shrink-0">
                {item.downloading || percent !== undefined ? (
                  <>
                    <span className="text-[11px] text-muted tabular-nums" data-athan-recording-progress>
                      <Loader2 className="inline size-3 animate-spin me-1" />{percent ?? 0}%
                    </span>
                    <button type="button" className={button} onClick={() => void api.cancelRecording(item.id)} aria-label={tr.athanRecordingCancel} title={tr.athanRecordingCancel}><X className="size-3" /></button>
                  </>
                ) : item.downloaded ? (
                  <>
                    <button type="button" className={button} onClick={() => preview(item)} aria-label={playing === item.id ? tr.athanRecordingStop : tr.athanRecordingPreview} title={playing === item.id ? tr.athanRecordingStop : tr.athanRecordingPreview} data-athan-recording-preview>
                      {playing === item.id ? <Pause className="size-3" /> : <Play className="size-3 rtl:-scale-x-100" />}
                    </button>
                    {inUse(item.id)
                      ? <span className="inline-flex items-center gap-1 px-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300"><Check className="size-3" />{tr.athanRecordingInUse}</span>
                      : <button type="button" className={button} onClick={() => void api.useRecording(item.id)} data-athan-recording-use>{tr.athanRecordingUse}</button>}
                    <button type="button" className={button} onClick={() => void remove(item.id)} aria-label={tr.athanRecordingDelete} title={tr.athanRecordingDelete} data-athan-recording-delete><Trash2 className="size-3" /></button>
                  </>
                ) : (
                  <button type="button" className={button} onClick={() => void download(item.id)} data-athan-recording-download>
                    <Download className="size-3" />{tr.athanRecordingDownload}
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {failed && <p role="alert" className="text-red-600 dark:text-red-400">{tr.athanRecordingFailed}</p>}
      <p className="text-[11px] text-muted">{tr.athanRecordingSource}</p>
    </section>
  );
}
