'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, ChevronRight, Link2, Mic, Play, Square, Trash2 } from 'lucide-react';
import type { PoetryDetail, PoetryNarration } from '../../../shared/types/poetry';
import { narrationEmbedUrl, POETRY_NARRATION_MAX_LABEL, POETRY_NARRATION_MAX_RECORDING_SECONDS } from '../../../shared/poetry-narration';
import { useThemeLanguage } from '../context/WorkspaceContext';

type NarrationError = 'failed' | 'unsupported' | 'mic' | null;
type Recorder = { recorder: MediaRecorder; stream: MediaStream; startedAt: number; timer: number };
const RECORDING_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
const PROVIDER_KEYS = { youtube: 'bayanNarrationProviderYoutube', soundcloud: 'bayanNarrationProviderSoundcloud', vimeo: 'bayanNarrationProviderVimeo', url: 'bayanNarrationProviderUrl' } as const;

function clock(seconds: number, lang: string): string {
  const whole = Math.max(0, Math.floor(seconds));
  const format = (value: number) => value.toLocaleString(lang, { minimumIntegerDigits: 2, useGrouping: false });
  return `${format(Math.floor(whole / 60))}:${format(whole % 60)}`;
}

/** Browser MediaRecorder WebM files have no duration header; seek once so the native control shows length and can scrub. */
function repairDuration(event: React.SyntheticEvent<HTMLAudioElement>) {
  const audio = event.currentTarget;
  if (audio.duration !== Infinity) return;
  const reset = () => { audio.removeEventListener('timeupdate', reset); audio.currentTime = 0; };
  audio.addEventListener('timeupdate', reset);
  audio.currentTime = 1e101;
}

/** Human-voice narrations for an Al-Bayan poem. Computer-generated speech is never offered here. */
export function PoetryNarrations({ poem, hidden }: { poem: PoetryDetail; hidden: boolean }) {
  const { t, lang } = useThemeLanguage();
  const [items, setItems] = useState<PoetryNarration[]>([]);
  const [error, setError] = useState<NarrationError>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState('');
  const [link, setLink] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState<{ blob: Blob; url: string; seconds: number } | null>(null);
  const [loadedPlayers, setLoadedPlayers] = useState<Set<string>>(() => new Set());
  const recorder = useRef<Recorder | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const previewUrl = useRef<string | null>(null);

  const reload = useCallback(async () => {
    const result = await window.electronAPI.poetry.narrations(poem.id);
    if (result.ok) setItems(result.data); else setError('failed');
  }, [poem.id]);

  useEffect(() => {
    let alive = true;
    void window.electronAPI.poetry.narrations(poem.id).then(result => {
      if (!alive) return;
      if (result.ok) setItems(result.data); else setError('failed');
    }).catch(() => { if (alive) setError('failed'); });
    return () => { alive = false; };
  }, [poem.id]);

  const report = (result: { ok: boolean; error?: string }) => {
    if (result.ok) { setError(null); setSaved(true); return true; }
    setSaved(false);
    setError(result.error === 'unsupported-poetry-narration' ? 'unsupported' : 'failed');
    return false;
  };
  const run = async (action: () => Promise<{ ok: boolean; error?: string; data?: unknown }>, after?: () => void) => {
    setBusy(true); setSaved(false);
    try {
      const result = await action();
      if (result.ok && result.data === null) return;
      if (report(result)) { after?.(); await reload(); }
    } catch { setError('failed'); } finally { setBusy(false); }
  };

  const clearPreview = () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPreview(null);
  };
  const stopRecording = useCallback(() => {
    const active = recorder.current;
    if (!active) return;
    window.clearInterval(active.timer);
    if (active.recorder.state !== 'inactive') active.recorder.stop();
  }, []);
  useEffect(() => () => {
    const active = recorder.current;
    if (active) { window.clearInterval(active.timer); active.recorder.ondataavailable = null; active.recorder.onstop = null; if (active.recorder.state !== 'inactive') active.recorder.stop(); active.stream.getTracks().forEach(track => track.stop()); }
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
  }, []);

  const startRecording = async () => {
    clearPreview(); setSaved(false); setLinkOpen(false);
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { setError('mic'); return; }
    const mimeType = RECORDING_TYPES.find(type => MediaRecorder.isTypeSupported(type));
    const media = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    media.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    media.onstop = () => {
      const active = recorder.current;
      const seconds = active ? (performance.now() - active.startedAt) / 1000 : 0;
      stream.getTracks().forEach(track => track.stop());
      recorder.current = null;
      setRecording(false);
      const blob = new Blob(chunks, { type: media.mimeType || mimeType || 'audio/webm' });
      if (!blob.size || seconds <= 0) return;
      const url = URL.createObjectURL(blob);
      previewUrl.current = url;
      setPreview({ blob, url, seconds });
    };
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      const seconds = (performance.now() - startedAt) / 1000;
      setElapsed(seconds);
      if (seconds >= POETRY_NARRATION_MAX_RECORDING_SECONDS) stopRecording();
    }, 250);
    recorder.current = { recorder: media, stream, startedAt, timer };
    setElapsed(0); setError(null); setRecording(true);
    media.start(1000);
  };

  const saveRecording = async () => {
    if (!preview) return;
    const data = await preview.blob.arrayBuffer();
    await run(() => window.electronAPI.poetry.saveNarrationRecording({ poemId: poem.id, label: label.trim() || undefined, mimeType: preview.blob.type, durationSeconds: preview.seconds, data }), () => { clearPreview(); setLabel(''); });
  };
  const remove = async (item: PoetryNarration) => {
    if (!window.confirm(t('bayanNarrationConfirmDelete'))) return;
    await run(() => window.electronAPI.poetry.deleteNarration(item.id));
    setSaved(false);
  };
  const pauseOthers = (event: React.SyntheticEvent<HTMLAudioElement>) => {
    list.current?.querySelectorAll('audio').forEach(audio => { if (audio !== event.currentTarget) audio.pause(); });
  };

  const actionCardClass = 'flex w-full items-center gap-3 rounded-xl border border-subtle bg-surface p-3 text-start transition-colors hover:bg-surface-raised disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus';

  return (
    <aside hidden={hidden} aria-label={t('bayanNarrations')} data-poetry-narrations className="space-y-4">
      {items.length > 0 && (
        <div ref={list} className="space-y-2.5">
          {items.map(item => {
            const kindLabel = item.kind === 'recording' ? t('bayanNarrationKindRecording') : item.kind === 'file' ? t('bayanNarrationKindFile') : t(PROVIDER_KEYS[item.provider as keyof typeof PROVIDER_KEYS]);
            const embed = item.kind === 'online' ? narrationEmbedUrl(item.provider, item.url ?? '') : null;
            return (
              <article key={item.id} data-narration-id={item.id} data-narration-provider={item.provider} className="space-y-2 rounded-xl border border-subtle bg-surface p-3">
                <header className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 dir="auto" className="text-sm font-semibold leading-snug text-main truncate">{item.label || t('bayanNarrationUntitled')}</h3>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                      <span>{kindLabel}</span>
                      {item.durationSeconds !== null && <bdi dir="ltr">{clock(item.durationSeconds, lang)}</bdi>}
                      <span>{new Date(item.createdAt).toLocaleDateString(lang)}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-danger"
                    disabled={busy}
                    aria-label={t('bayanNarrationDelete')}
                    title={t('bayanNarrationDelete')}
                    onClick={() => void remove(item)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </header>
                {item.mediaUrl && <audio controls preload={item.provider === 'url' ? 'none' : 'metadata'} src={item.mediaUrl} onPlay={pauseOthers} onLoadedMetadata={repairDuration} className="w-full" />}
                {embed && (loadedPlayers.has(item.id)
                  ? <iframe src={embed} title={item.label || t('bayanNarrationUntitled')} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-popups allow-presentation allow-forms" className={`w-full rounded-lg ${item.provider === 'soundcloud' ? 'h-[166px]' : 'aspect-video'}`} />
                  : <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => setLoadedPlayers(current => new Set(current).add(item.id))} className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-main hover:bg-surface-raised">
                        <Play size={13} aria-hidden="true" />
                        {t('bayanNarrationLoadPlayer')}
                      </button>
                      <span className="text-xs text-muted">{t('bayanNarrationOnlineNotice', { provider: kindLabel })}</span>
                    </div>)}
                {item.kind === 'online' && item.url && (
                  <button type="button" className="block max-w-full truncate text-start text-xs text-muted underline hover:text-main" onClick={() => { void window.electronAPI.openExternal(item.url!).catch(() => setError('failed')); }}>
                    {t('bayanNarrationOpenExternal')}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-main">{t('bayanAddRecitation')}</h3>

        {recording ? (
          <div className="space-y-3 rounded-xl border border-subtle bg-surface p-3">
            <p role="status" className="flex items-center gap-2 text-sm font-medium text-main">
              <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-danger-fill animate-pulse" />
              {t('bayanNarrationRecording', { time: clock(elapsed, lang) })}
            </p>
            <button type="button" data-narration-stop onClick={stopRecording} className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-danger-fill px-4 text-sm font-semibold text-white">
              <Square size={14} aria-hidden="true" />
              {t('bayanNarrationStopRecording')}
            </button>
          </div>
        ) : preview ? (
          <div className="space-y-3 rounded-xl border border-subtle bg-surface p-3">
            <p className="text-xs font-medium text-muted">{t('bayanNarrationPreview')}</p>
            <audio controls src={preview.url} onLoadedMetadata={repairDuration} className="w-full" />
            <label className="block space-y-1 text-xs text-muted">
              <span>{t('bayanRecitationOptionalName')}</span>
              <input dir="auto" value={label} maxLength={POETRY_NARRATION_MAX_LABEL} onChange={event => setLabel(event.target.value)} className="block w-full rounded-lg border border-subtle bg-canvas px-3 py-2 text-sm text-main text-start" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void saveRecording()} className="inline-flex min-h-9 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast">{t('bayanNarrationSaveRecording')}</button>
              <button type="button" disabled={busy} onClick={clearPreview} className="inline-flex min-h-9 items-center rounded-xl border border-subtle bg-canvas px-3 text-sm font-medium text-main hover:bg-surface-raised">{t('bayanNarrationDiscard')}</button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <button type="button" data-narration-record disabled={busy} onClick={() => void startRecording()} className={actionCardClass}>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-canvas text-main"><Mic size={17} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-main">{t('bayanNarrationRecord')}</span>
                <span className="block text-xs text-muted">{t('bayanRecordSub')}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted rtl:rotate-180" />
            </button>

            <button type="button" data-narration-upload disabled={busy} onClick={() => void run(() => window.electronAPI.poetry.importNarrationFile({ poemId: poem.id }))} className={actionCardClass}>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-canvas text-main"><AudioLines size={17} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-main">{t('bayanChooseFile')}</span>
                <span className="block text-xs text-muted">{t('bayanChooseFileSub')}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted rtl:rotate-180" />
            </button>

            <button type="button" data-narration-link-toggle disabled={busy} aria-expanded={linkOpen} onClick={() => setLinkOpen(open => !open)} className={actionCardClass}>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-canvas text-main"><Link2 size={17} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-main">{t('bayanPasteLink')}</span>
                <span className="block text-xs text-muted">{t('bayanPasteLinkSub')}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" className={`shrink-0 text-muted transition-transform ${linkOpen ? 'rotate-90' : 'rtl:rotate-180'}`} />
            </button>

            {linkOpen && (
              <form
                data-narration-link-form
                className="space-y-2.5 rounded-xl border border-subtle bg-surface p-3"
                onSubmit={event => {
                  event.preventDefault();
                  if (link.trim()) {
                    void run(
                      () => window.electronAPI.poetry.addNarrationLink({ poemId: poem.id, label: label.trim() || undefined, url: link.trim() }),
                      () => { setLink(''); setLabel(''); setLinkOpen(false); },
                    );
                  }
                }}
              >
                <label className="block space-y-1 text-xs text-muted">
                  <span>{t('bayanPasteLink')}</span>
                  <input dir="ltr" type="url" inputMode="url" placeholder={t('bayanRecitationUrlPlaceholder')} value={link} maxLength={2048} onChange={event => setLink(event.target.value)} className="block w-full rounded-lg border border-subtle bg-canvas px-3 py-2 text-sm text-main text-start" />
                </label>
                <label className="block space-y-1 text-xs text-muted">
                  <span>{t('bayanRecitationOptionalName')}</span>
                  <input dir="auto" value={label} maxLength={POETRY_NARRATION_MAX_LABEL} onChange={event => setLabel(event.target.value)} className="block w-full rounded-lg border border-subtle bg-canvas px-3 py-2 text-sm text-main text-start" />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={busy || !link.trim()} className="inline-flex min-h-9 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast disabled:opacity-50">{t('bayanNarrationAddLink')}</button>
                  <button type="button" onClick={() => setLinkOpen(false)} className="inline-flex min-h-9 items-center rounded-xl border border-subtle bg-canvas px-3 text-sm font-medium text-main hover:bg-surface-raised">{t('cancel')}</button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-xs text-danger">{t(error === 'mic' ? 'bayanNarrationMicDenied' : error === 'unsupported' ? 'bayanNarrationUnsupported' : 'bayanNarrationFailed')}</p>}
      {saved && <p role="status" className="text-xs text-primary-text">{t('bayanNarrationSaved')}</p>}

      <p className="text-xs text-muted">{t('bayanHumanVoicesOnly')}</p>
    </aside>
  );
}
