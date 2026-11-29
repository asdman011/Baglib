'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { Button, Modal } from '../ui';
import type { TranslationKey } from '../../translations';
import type { DriveBackupAPI, DriveBackupError, DriveBackupItem, DriveBackupList, DriveBackupProgress, DriveBackupResult, DriveBackupStage, DriveBackupStatus } from '../../../shared/drive-backup';

const api = (): DriveBackupAPI => window.electronAPI.driveBackup;
const STAGES: Record<DriveBackupStage, TranslationKey> = { preparing: 'driveBackupStagePreparing', uploading: 'driveBackupStageUploading', downloading: 'driveBackupStageDownloading', checking: 'driveBackupStageChecking' };
const SETUP_ERRORS: readonly DriveBackupError[] = ['client-secret', 'sign-in-failed'];

export function useByteSize() {
  const { t, lang } = useWorkspace();
  return (bytes: number) => {
    const step = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : bytes >= 1024 ? 1 : 0;
    return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { style: 'unit', unit: (['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const)[step], maximumFractionDigits: step > 1 ? 1 : 0 }).format(bytes / 1024 ** step) || t('loading');
  };
}

/** A library waits for the next start (restore, put back or reset): restart now, or leave everything as it is. */
export function PendingLibraryNotice({ status, onStatus }: { status: DriveBackupStatus; onStatus: (status: DriveBackupStatus) => void }) {
  const { t, lang } = useWorkspace();
  const [error, setError] = useState<DriveBackupError | null>(null);
  const { pending, lastSwap } = status;
  const when = (date: string) => new Date(date).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const cancel = async () => {
    const result = await api().cancelPending();
    if (result.ok === false) setError(result.error); else onStatus(result.data);
  };
  if (pending) return <div role="status" data-pending-library={pending.kind} className="space-y-3 rounded-xl border border-primary bg-surface p-4 text-sm leading-loose">
    <p>{pending.kind === 'reset' ? t('driveBackupPendingReset') : t('driveBackupPendingRestore').replace('{name}', `⁨${pending.label}⁩`)}</p>
    <div className="flex flex-wrap gap-3">
      <Button data-pending-restart onClick={() => void api().restart().then(result => { if (result.ok === false) setError(result.error); })}>{t('driveBackupRestart')}</Button>
      <Button data-pending-cancel variant="secondary" onClick={() => void cancel()}>{t('driveBackupCancelPending')}</Button>
    </div>
    {error && <p role="alert">{t(`driveBackupError_${error}`)}</p>}
  </div>;
  if (!lastSwap) return null;
  return <p data-last-swap={String(lastSwap.ok)} className="text-xs leading-loose text-muted">{t(!lastSwap.ok ? 'driveBackupLastFailed' : lastSwap.kind === 'reset' ? 'driveBackupLastReset' : 'driveBackupLastRestored').replace('{date}', when(lastSwap.at))}</p>;
}

export function DriveBackupPanel({ onBusy }: { onBusy?: (busy: boolean) => void }) {
  const { t, lang } = useWorkspace();
  const size = useByteSize();
  const [status, setStatus] = useState<DriveBackupStatus | null>(null);
  const [list, setList] = useState<DriveBackupList | null>(null);
  const [busy, setBusy] = useState<'connect' | 'list' | 'backup' | 'restore' | 'other' | null>(null);
  const [progress, setProgress] = useState<DriveBackupProgress | null>(null);
  const [error, setError] = useState<DriveBackupError | null>(null);
  const [saved, setSaved] = useState(false);
  const [chosen, setChosen] = useState<DriveBackupItem | null>(null);
  const [secret, setSecret] = useState('');
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => api().onProgress(setProgress), []);
  useEffect(() => { onBusy?.(busy === 'backup' || busy === 'restore'); return () => onBusy?.(false); }, [busy, onBusy]);

  const run = useCallback(async <T,>(kind: NonNullable<typeof busy>, call: () => Promise<DriveBackupResult<T>>): Promise<T | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(kind); setError(null); setSaved(false); setProgress(null);
    try {
      const result = await call();
      if (!alive.current) return null;
      if (result.ok !== false) return result.data;
      setError(result.error);
      const latest = await api().status();
      if (alive.current && latest.ok) { setStatus(latest.data); if (!latest.data.connected) setList(null); }
      return null;
    } catch { if (alive.current) setError('network'); return null; }
    finally { running.current = false; if (alive.current) { setBusy(null); setProgress(null); } }
  }, []);
  const refresh = useCallback(async () => { const data = await run('list', () => api().list()); if (data) setList(data); }, [run]);
  useEffect(() => {
    void api().status().then(result => {
      if (!alive.current) return;
      if (result.ok === false) { setError(result.error); return; }
      setStatus(result.data);
      if (result.data.connected && !result.data.busy) void refresh();
    }, () => { if (alive.current) setError('network'); });
  }, [refresh]);

  const connect = async () => { const data = await run('connect', () => api().connect(lang)); if (data) { setStatus(data); await refresh(); } };
  const disconnect = async () => { const data = await run('other', () => api().disconnect()); if (data) { setStatus(data); setList(null); } };
  const backup = async () => { const data = await run('backup', () => api().backup()); if (data) { await refresh(); setSaved(true); } };
  const restore = async (item: DriveBackupItem) => { setChosen(null); const data = await run('restore', () => api().restore(item.id)); if (data) setStatus(data); };
  const saveSecret = async (value: string) => { const data = await run('other', () => api().setSecret(value)); if (data) { setStatus(data); setSecret(''); } };
  const cancel = () => { void api().cancel(); };

  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(value);
  const date = (value: string) => new Date(value).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  if (!status) return error ? <p role="alert">{t(`driveBackupError_${error}`)}</p> : <p role="status">{t('loading')}</p>;
  const account = list?.account;
  return <div data-drive-backup data-drive-state={status.connected ? 'connected' : 'disconnected'} className="min-w-0 space-y-5 text-start text-sm leading-loose">
    <div className="space-y-1">
      <p>{t('driveBackupIntro')}</p>
      <p className="text-xs leading-loose text-muted">{t('driveBackupIncluded')}</p>
      <p className="text-xs leading-loose text-muted">{t('driveBackupPrivacy')}</p>
    </div>
    <PendingLibraryNotice status={status} onStatus={setStatus} />
    {!status.secureStorage && <p role="alert">{t('driveBackupError_secure-storage-unavailable')}</p>}
    {error && <p role="alert" data-drive-error={error} className="rounded-xl border border-danger p-3">{t(`driveBackupError_${error}`)}</p>}
    {saved && <p role="status" data-drive-saved className="rounded-xl border border-subtle p-3">{t('driveBackupSaved')}</p>}

    {!status.connected ? <section className="space-y-3">
      <p className="text-muted">{t('driveBackupNotConnected')}. {t('driveBackupConnectHint')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button data-drive-connect loading={busy === 'connect'} disabled={!!busy || !status.secureStorage} onClick={() => void connect()}>{t('driveBackupConnect')}</Button>
        {busy === 'connect' && <><span role="status">{t('driveBackupSigningIn')}</span><Button data-drive-cancel variant="secondary" onClick={cancel}>{t('driveBackupCancel')}</Button></>}
      </div>
    </section> : <section className="space-y-4">
      <div className="space-y-1">
        <p data-drive-account>{account?.email ? t('driveBackupConnectedAs').replace('{email}', `⁨${account.email}⁩`) : t('driveBackupConnected')}</p>
        {account && account.limitBytes !== null && <p className="text-xs leading-loose text-muted">{t('driveBackupSpace').replace('{used}', size(account.usedBytes)).replace('{total}', size(account.limitBytes))}</p>}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button data-drive-backup-now loading={busy === 'backup'} disabled={!!busy} onClick={() => void backup()}>{t('driveBackupNow')}</Button>
        <Button data-drive-refresh variant="secondary" loading={busy === 'list'} disabled={!!busy} onClick={() => void refresh()}>{t('driveBackupRefresh')}</Button>
        <Button data-drive-disconnect variant="ghost" title={t('driveBackupDisconnectHint')} disabled={!!busy} onClick={() => void disconnect()}>{t('driveBackupDisconnect')}</Button>
      </div>
      {(busy === 'backup' || busy === 'restore') && <div role="status" data-drive-progress={progress?.stage || ''} className="space-y-2">
        <p>{t(STAGES[progress?.stage || (busy === 'backup' ? 'preparing' : 'downloading')])}</p>
        <progress aria-label={t(STAGES[progress?.stage || 'preparing'])} className="w-full" {...(progress?.total ? { max: progress.total, value: progress.done } : {})} />
        <Button data-drive-cancel variant="secondary" size="sm" onClick={cancel}>{t('driveBackupCancel')}</Button>
      </div>}
      {list && <div className="space-y-2">
        <h3 className="font-semibold leading-loose">{t('driveBackupList')}</h3>
        {!list.items.length && <p className="text-muted">{t('driveBackupEmpty')}</p>}
        <ul className="max-h-72 divide-y divide-subtle overflow-y-auto overscroll-contain">
          {list.items.map(item => <li key={item.id} data-drive-item={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0"><p className="font-semibold">{date(item.createdAt)}</p><p className="text-xs leading-loose text-muted">{t('driveBackupItemDetails').replace('{size}', size(item.bytes)).replace('{books}', number(item.books)).replace('{notes}', number(item.notes))}</p>{item.tooNew && <p className="text-xs leading-loose">{t('driveBackupTooNew')}</p>}</div>
            <Button data-drive-restore size="sm" variant="secondary" disabled={!!busy || item.tooNew} onClick={() => setChosen(item)}>{t('driveBackupRestore')}</Button>
          </li>)}
        </ul>
      </div>}
    </section>}

    <details data-drive-setup open={error && SETUP_ERRORS.includes(error) ? true : undefined} className="rounded-xl border border-subtle p-3">
      <summary className="cursor-pointer font-semibold">{t('driveBackupSecretTitle')}</summary>
      <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); if (secret.trim()) void saveSecret(secret); }}>
        <p className="text-xs leading-loose text-muted">{t('driveBackupSecretHint')}</p>
        <label className="block space-y-1"><span className="text-xs font-semibold">{t('driveBackupSecretLabel')}</span><input data-drive-secret type="password" dir="ltr" autoComplete="off" spellCheck={false} value={secret} maxLength={256} onChange={event => setSecret(event.target.value)} className="w-full rounded-lg border border-subtle bg-canvas p-2 text-sm" /></label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" data-drive-secret-save disabled={!!busy || !secret.trim() || !status.secureStorage}>{t('driveBackupSecretSave')}</Button>
          {status.hasSecret && <><span data-drive-secret-stored className="text-xs">{t('driveBackupSecretStored')}</span><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void saveSecret('')}>{t('driveBackupSecretRemove')}</Button></>}
        </div>
      </form>
    </details>

    {chosen && <Modal open onClose={() => setChosen(null)} title={t('driveBackupRestoreTitle')}>
      <div className="space-y-4 text-sm leading-loose">
        <p className="font-semibold">{date(chosen.createdAt)}</p><p>{t('driveBackupRestoreBody')}</p>
        <div className="flex flex-wrap justify-end gap-3"><Button variant="secondary" onClick={() => setChosen(null)}>{t('driveBackupCancel')}</Button><Button data-drive-restore-confirm onClick={() => void restore(chosen)}>{t('driveBackupRestore')}</Button></div>
      </div>
    </Modal>}
  </div>;
}
