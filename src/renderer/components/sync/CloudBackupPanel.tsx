'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button, Modal } from '../ui';
import type { TranslationKey } from '../../translations';
import { ADVANCED_USER_SETTING } from '../../../shared/catalog-export';
import { BACKUP_PROVIDERS, BACKUP_REDIRECTS, type BackupProvider, type DriveBackupAPI, type DriveBackupError, type DriveBackupItem, type DriveBackupList, type DriveBackupProgress, type DriveBackupResult, type DriveBackupStage, type DriveBackupStatus } from '../../../shared/drive-backup';

const api = (): DriveBackupAPI => window.electronAPI.driveBackup;
const STAGES: Record<DriveBackupStage, TranslationKey> = { preparing: 'driveBackupStagePreparing', uploading: 'driveBackupStageUploading', downloading: 'driveBackupStageDownloading', checking: 'driveBackupStageChecking' };
const NAMES: Record<BackupProvider, TranslationKey> = { google: 'pdfCloudGoogle', microsoft: 'pdfCloudMicrosoft', dropbox: 'cloudNameDropbox', nextcloud: 'cloudNameNextcloud' };

export function useByteSize() {
  const { t, lang } = useThemeLanguage();
  return (bytes: number) => {
    const step = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : bytes >= 1024 ? 1 : 0;
    return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { style: 'unit', unit: (['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const)[step], maximumFractionDigits: step > 1 ? 1 : 0 }).format(bytes / 1024 ** step) || t('loading');
  };
}
/** An error in words, naming the provider it came from. */
export function useBackupError() {
  const { t } = useThemeLanguage();
  return (error: DriveBackupError, provider: BackupProvider = 'google') => t(`driveBackupError_${error}`).replace('{provider}', t(NAMES[provider]));
}

/** A library waits for the next start (restore, put back or reset): restart now, or leave everything as it is. */
export function PendingLibraryNotice({ status, onStatus }: { status: DriveBackupStatus; onStatus: (status: DriveBackupStatus) => void }) {
  const { t, lang } = useThemeLanguage();
  const words = useBackupError();
  const [error, setError] = useState<DriveBackupError | null>(null);
  const { pending, lastSwap, provider } = status;
  const when = (date: string) => new Date(date).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const label = (text: string) => /^\d{4}-\d\d-\d\dT/u.test(text) ? when(text) : text;
  const cancel = async () => {
    const result = await api().cancelPending(provider);
    if (result.ok === false) setError(result.error); else onStatus(result.data);
  };
  if (pending) return <div role="status" data-pending-library={pending.kind} className="space-y-3 rounded-xl border border-primary bg-surface p-4 text-sm leading-loose">
    <p>{pending.kind === 'reset' ? t('driveBackupPendingReset') : t('driveBackupPendingRestore').replace('{name}', `⁨${label(pending.label)}⁩`)}</p>
    <div className="flex flex-wrap gap-3">
      <Button data-pending-restart onClick={() => void api().restart(provider).then(result => { if (result.ok === false) setError(result.error); })}>{t('driveBackupRestart')}</Button>
      <Button data-pending-cancel variant="secondary" onClick={() => void cancel()}>{t('driveBackupCancelPending')}</Button>
    </div>
    {error && <p role="alert">{words(error, provider)}</p>}
  </div>;
  if (!lastSwap) return null;
  return <p data-last-swap={String(lastSwap.ok)} className="text-xs leading-loose text-muted">{t(!lastSwap.ok ? 'driveBackupLastFailed' : lastSwap.kind === 'reset' ? 'driveBackupLastReset' : 'driveBackupLastRestored').replace('{date}', when(lastSwap.at))}</p>;
}

/** Backups in the user's own cloud storage (KEY-64). */
export function CloudBackupPanel({ onBusy, initialProvider }: { onBusy?: (busy: boolean) => void; initialProvider?: BackupProvider }) {
  const { t } = useThemeLanguage();
  const [provider, setProvider] = useState<BackupProvider>(initialProvider ?? 'google');
  const [advanced, setAdvanced] = useState(false);
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.settings.get(ADVANCED_USER_SETTING, false).then(value => { if (alive) setAdvanced(value === true); }, () => {});
    return () => { alive = false; };
  }, []);
  const transfer = useCallback((busy: boolean, waiting: boolean) => { setLocked(busy || waiting); onBusy?.(busy); }, [onBusy]);
  return <div className="min-w-0 space-y-5 text-start text-sm leading-loose">
    <div role="group" aria-label={t('driveBackupProvider')} className="flex flex-wrap gap-2">
      {BACKUP_PROVIDERS.map(name => <button key={name} type="button" data-backup-provider={name} aria-pressed={provider === name} disabled={locked} onClick={() => setProvider(name)} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${provider === name ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'}`}>{t(NAMES[name])}</button>)}
    </div>
    <ProviderPanel key={provider} provider={provider} advanced={advanced} onBusy={transfer} />
    <p className="text-xs leading-loose text-muted">{t('driveBackupOtherServices')}</p>
  </div>;
}

function ProviderPanel({ provider, advanced, onBusy }: { provider: BackupProvider; advanced: boolean; onBusy: (busy: boolean, waiting: boolean) => void }) {
  const { t, lang } = useThemeLanguage();
  const size = useByteSize(), words = useBackupError();
  const [status, setStatus] = useState<DriveBackupStatus | null>(null);
  const [list, setList] = useState<DriveBackupList | null>(null);
  const [busy, setBusy] = useState<'connect' | 'list' | 'backup' | 'restore' | 'other' | null>(null);
  const [progress, setProgress] = useState<DriveBackupProgress | null>(null);
  const [error, setError] = useState<DriveBackupError | null>(null);
  const [saved, setSaved] = useState(false);
  const [chosen, setChosen] = useState<DriveBackupItem | null>(null);
  const [askSecret, setAskSecret] = useState(false);
  const [secret, setSecret] = useState('');
  const [appId, setAppId] = useState('');
  const [server, setServer] = useState('');
  const running = useRef(false);
  const alive = useRef(true);
  const name = t(NAMES[provider]);
  const named = (key: TranslationKey) => t(key).replace('{provider}', name);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => api().onProgress(setProgress), []);
  useEffect(() => { onBusy(busy === 'backup' || busy === 'restore', busy === 'connect'); return () => onBusy(false, false); }, [busy, onBusy]);

  const show = useCallback((value: DriveBackupStatus) => { setStatus(value); setAppId(value.appId); setServer(previous => previous || value.server); }, []);
  const run = useCallback(async <T,>(kind: NonNullable<typeof busy>, call: () => Promise<DriveBackupResult<T>>): Promise<T | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(kind); setError(null); setSaved(false); setProgress(null);
    try {
      const result = await call();
      if (!alive.current) return null;
      if (result.ok !== false) return result.data;
      setError(result.error);
      if (result.error === 'client-secret') setAskSecret(true);
      const latest = await api().status(provider);
      if (alive.current && latest.ok) { show(latest.data); if (!latest.data.connected) setList(null); }
      return null;
    } catch { if (alive.current) setError('network'); return null; }
    finally { running.current = false; if (alive.current) { setBusy(null); setProgress(null); } }
  }, [provider, show]);
  const refresh = useCallback(async () => { const data = await run('list', () => api().list(provider)); if (data) setList(data); }, [run, provider]);
  useEffect(() => {
    void api().status(provider).then(result => {
      if (!alive.current) return;
      if (result.ok === false) { setError(result.error); return; }
      show(result.data);
      if (result.data.connected && !result.data.busy) void refresh();
    }, () => { if (alive.current) setError('network'); });
  }, [refresh, provider, show]);

  const connect = async () => { const data = await run('connect', () => api().connect(provider, lang, provider === 'nextcloud' ? server : undefined)); if (data) { show(data); setAskSecret(false); await refresh(); } };
  const disconnect = async () => { const data = await run('other', () => api().disconnect(provider)); if (data) { show(data); setList(null); } };
  const backup = async () => { const data = await run('backup', () => api().backup(provider)); if (data) { await refresh(); setSaved(true); } };
  const restore = async (item: DriveBackupItem) => { setChosen(null); const data = await run('restore', () => api().restore(provider, item.id)); if (data) show(data); };
  const saveSecret = async (value: string) => { const data = await run('other', () => api().setSecret(provider, value)); if (data) { show(data); setSecret(''); } };
  const saveAppId = async () => { const data = await run('other', () => api().setAppId(provider, appId)); if (data) { show(data); setList(null); } };
  const cancel = () => { void api().cancel(provider); };

  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(value);
  const date = (value: string) => new Date(value).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  if (!status) return error ? <p role="alert">{words(error, provider)}</p> : <p role="status">{t('loading')}</p>;
  const account = list?.account;
  // Ordinary users see only the sign-in button; Google's secret is asked for only after Google refused for lack of it.
  const secretForm = provider === 'google' && (askSecret || advanced);
  const registration = provider !== 'nextcloud' && advanced;
  const redirect = provider === 'nextcloud' ? '' : `http://${BACKUP_REDIRECTS[provider].host}${BACKUP_REDIRECTS[provider].port ? `:${BACKUP_REDIRECTS[provider].port}` : ''}/baglib-oauth`;
  return <div data-drive-backup={provider} data-drive-state={status.connected ? 'connected' : 'disconnected'} className="min-w-0 space-y-5">
    <div className="space-y-1">
      <p>{named('driveBackupIntro')} {t(`driveBackupReach_${provider}`)}</p>
      <p className="text-xs leading-loose text-muted">{t('driveBackupIncluded')}</p>
      <p className="text-xs leading-loose text-muted">{named('driveBackupPrivacy')}</p>
    </div>
    <PendingLibraryNotice status={status} onStatus={show} />
    {!status.secureStorage && <p role="alert">{words('secure-storage-unavailable')}</p>}
    {error && <p role="alert" data-drive-error={error} className="rounded-xl border border-danger p-3">{words(error, provider)}</p>}
    {saved && <p role="status" data-drive-saved className="rounded-xl border border-subtle p-3">{named('driveBackupSaved')}</p>}

    {!status.connected ? (!status.configured && status.secureStorage ? <p data-drive-not-set-up className="rounded-xl border border-subtle p-3">{named('driveBackupNotSetUp')}</p> : <section className="space-y-3">
      <p className="text-muted">{t('driveBackupConnectHint')}</p>
      {provider === 'nextcloud' && <label className="block space-y-1"><span className="text-xs font-semibold">{t('driveBackupServer')}</span><input data-drive-server type="url" dir="ltr" autoComplete="url" spellCheck={false} value={server} maxLength={500} disabled={!!busy} placeholder={t('driveBackupServerHint')} onChange={event => setServer(event.target.value)} className="w-full rounded-lg border border-subtle bg-canvas p-2 text-sm" /></label>}
      <div className="flex flex-wrap items-center gap-3">
        <Button data-drive-connect loading={busy === 'connect'} disabled={!!busy || !status.secureStorage || provider === 'nextcloud' && !server.trim()} onClick={() => void connect()}>{t(`driveBackupConnect_${provider}`)}</Button>
        {busy === 'connect' && <><Button data-drive-reopen variant="secondary" onClick={() => void api().reopen(provider)}>{t('signInOpenAgain')}</Button><Button data-drive-cancel variant="ghost" onClick={cancel}>{t('driveBackupCancel')}</Button></>}
      </div>
      {busy === 'connect' && <p role="status">{t('driveBackupSigningIn')}</p>}
    </section>) : <section className="space-y-4">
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
        <p>{named(STAGES[progress?.stage || (busy === 'backup' ? 'preparing' : 'downloading')])}</p>
        <progress aria-label={named(STAGES[progress?.stage || 'preparing'])} className="w-full" {...(progress?.total ? { max: progress.total, value: progress.done } : {})} />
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

    {(secretForm || registration) && <details data-drive-setup open={askSecret ? true : undefined} className="rounded-xl border border-subtle p-3">
      <summary className="cursor-pointer font-semibold">{t(registration ? 'driveBackupAdvancedSetup' : 'driveBackupSecretTitle')}</summary>
      {registration && <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void saveAppId(); }}>
        <label className="block space-y-1"><span className="text-xs font-semibold">{t('driveBackupAppId')}</span><input data-drive-app-id type="text" dir="ltr" autoComplete="off" spellCheck={false} value={appId} maxLength={256} onChange={event => setAppId(event.target.value)} className="w-full rounded-lg border border-subtle bg-canvas p-2 text-sm" /></label>
        <p className="break-words text-xs leading-loose text-muted">{t('driveBackupAppIdHint').replace('{redirect}', `⁦${redirect}⁩`)}</p>
        <Button type="submit" size="sm" data-drive-app-id-save disabled={!!busy || appId.trim() === status.appId || !status.secureStorage}>{t('driveBackupSecretSave')}</Button>
      </form>}
      {secretForm && <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); if (secret.trim()) void saveSecret(secret); }}>
        <p className="text-xs leading-loose text-muted">{t('driveBackupSecretHint')}</p>
        <label className="block space-y-1"><span className="text-xs font-semibold">{t('driveBackupSecretLabel')}</span><input data-drive-secret type="password" dir="ltr" autoComplete="off" spellCheck={false} value={secret} maxLength={256} onChange={event => setSecret(event.target.value)} className="w-full rounded-lg border border-subtle bg-canvas p-2 text-sm" /></label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" data-drive-secret-save disabled={!!busy || !secret.trim() || !status.secureStorage}>{t('driveBackupSecretSave')}</Button>
          {status.hasSecret && <><span data-drive-secret-stored className="text-xs">{t('driveBackupSecretStored')}</span><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void saveSecret('')}>{t('driveBackupSecretRemove')}</Button></>}
        </div>
      </form>}
    </details>}

    {chosen && <Modal open onClose={() => setChosen(null)} title={t('driveBackupRestoreTitle')}>
      <div className="space-y-4 text-sm leading-loose">
        <p className="font-semibold">{date(chosen.createdAt)}</p><p>{t('driveBackupRestoreBody')}</p>
        <div className="flex flex-wrap justify-end gap-3"><Button variant="secondary" onClick={() => setChosen(null)}>{t('driveBackupCancel')}</Button><Button data-drive-restore-confirm onClick={() => void restore(chosen)}>{t('driveBackupRestore')}</Button></div>
      </div>
    </Modal>}
  </div>;
}
