'use client';
import { cloudMessage } from '../../utils/cloud-message';
import { Layer } from '../ui/Layer';
import { errorMessage } from '../../../shared/errors';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import type { TranslationKey } from '../../translations';
import { bookCountLabel, formatLibraryNumber } from '../../utils/book-count';
import { formatByteSize } from '../layout/storage-format';


import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Cloud,
  RefreshCw,
  History,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Server,
  UploadCloud,
  DownloadCloud,
  Trash2,
  FolderOpen,
  BookOpen,
  Loader2,
  HardDrive,
} from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { CloudBackupPanel, PendingLibraryNotice, useBackupError } from './CloudBackupPanel';
import type { BackupProvider, DriveBackupError, DriveBackupStatus } from '../../../shared/drive-backup';
import type {
  CloudConfig,
  CloudProviderType,
  LibrarySnapshotMetadata,
  RemoteFileInfo,
} from '../../../shared/types/cloud-sync';

type SyncTab = 'cloud' | 'drive' | 'snapshots';
type PendingConfirm =
  | { kind: 'restore-snapshot'; snapshot: LibrarySnapshotMetadata }
  | { kind: 'delete-snapshot'; snapshot: LibrarySnapshotMetadata }
  | { kind: 'restore-cloud'; file: RemoteFileInfo };

const ANNOTATION_COUNT_KEYS: Record<Intl.LDMLPluralRule, TranslationKey> = {
  zero: 'snapshotAnnotationCountZero',
  one: 'snapshotAnnotationCountOne',
  two: 'snapshotAnnotationCountTwo',
  few: 'snapshotAnnotationCountFew',
  many: 'snapshotAnnotationCountMany',
  other: 'snapshotAnnotationCountOther',
};

const DEFAULT_SNAPSHOT_DESCRIPTION = 'Point-in-time library backup';

interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SyncTab;
}

const DEFAULT_CLOUD: CloudConfig = { provider: 'webdav', enabled: false, autoBackupOnClose: false, remoteBackupFolder: 'Baglib/Backups', webdav: { url: '', username: '', password: '' }, nextcloud: { url: '', username: '', password: '' }, s3: { endpoint: '', bucket: '', accessKeyId: '', secretAccessKey: '', region: 'us-east-1' }, dropbox: { token: '' }, gdrive: { token: '' }, onedrive: { token: '' } };

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({ isOpen, onClose, initialTab = 'cloud' }) => {
  const { t, dir, lang } = useThemeLanguage();
  const backupWords = useBackupError();
  const [pending, setPending] = useState<DriveBackupStatus | null>(null);
  const [activeTab, setActiveTab] = useState<SyncTab>(initialTab);
  const [driveBusy, setDriveBusy] = useState(false);
  const [backupProvider, setBackupProvider] = useState<BackupProvider | undefined>();

  // --- Cloud Storage State ---
  const [cloudConfig, setCloudConfig] = useState<CloudConfig>(DEFAULT_CLOUD);
  const [isTestingCloud, setIsTestingCloud] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<{ success?: boolean; message?: string; detail?: string } | null>(null);
  const [isBackingUpCloud, setIsBackingUpCloud] = useState(false);
  const [remoteFiles, setRemoteFiles] = useState<RemoteFileInfo[]>([]);
  const [isLoadingRemoteFiles, setIsLoadingRemoteFiles] = useState(false);

  // --- Snapshots State ---
  const [snapshots, setSnapshots] = useState<LibrarySnapshotMetadata[]>([]);
  const [newSnapshotDesc, setNewSnapshotDesc] = useState('');
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [snapshotStatus, setSnapshotStatus] = useState<{ success?: boolean; message?: string } | null>(null);
  const [savedCloud, setSavedCloud] = useState<CloudConfig | null>(null);
  const [loadingConfigs, setLoadingConfigs] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [operationBusy, setOperationBusy] = useState(false);
  const [operationFailed, setOperationFailed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const busyRef = useRef(false);
  const session = useRef(0);
  const expire = useCallback(() => { session.current++; busyRef.current = false; }, []);
  useEffect(() => { expire(); return expire; }, [isOpen, expire]);
  const isCurrent = useCallback((token: number) => session.current === token, []);
  const dirtyCloud = savedCloud !== null && JSON.stringify(cloudConfig) !== JSON.stringify(savedCloud);
  const closeSafely = () => {
    if (busyRef.current || driveBusy) return;
    if (pendingConfirm) { setPendingConfirm(null); return; }
    if (dirtyCloud || newSnapshotDesc.trim()) setConfirmDiscard(true);
    else onClose();
  };
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const discardRef = React.useRef<HTMLDivElement>(null);
  const cancelConfirmRef = React.useRef<HTMLButtonElement>(null);
  const [previousOpen, setPreviousOpen] = useState(isOpen);
  if (previousOpen !== isOpen) {
    setPreviousOpen(isOpen);
    if (isOpen) { setConfirmDiscard(false); setPendingConfirm(null); setOperationBusy(false); setOperationFailed(false); setLoadingConfigs(true); setLoadFailed(false); setIsTestingCloud(false); setIsBackingUpCloud(false); setIsLoadingRemoteFiles(false); setIsCreatingSnapshot(false); setIsRestoring(false); setRemoteFiles([]); }
  }
  const perform = async (action: () => Promise<unknown>) => {
    if (busyRef.current) return;
    const token = session.current;
    busyRef.current = true;
    setOperationBusy(true);
    setOperationFailed(false);
    try { await action(); }
    catch { if (isCurrent(token)) setOperationFailed(true); }
    finally { if (isCurrent(token)) { busyRef.current = false; setOperationBusy(false); } }
  };

  // Load configs on open
  useEffect(() => {
    if (!isOpen) return;

    const windowAPI = (window).electronAPI?.cloudSync;
    let alive = true;
    const token = session.current;
    void Promise.allSettled([
      Promise.resolve().then(() => { if (!windowAPI?.getCloudConfig) throw new Error('unavailable'); return windowAPI.getCloudConfig(); }),
    ]).then(([cloud]) => {
      if (!alive || !isCurrent(token)) return;
      if (cloud.status === 'fulfilled') { const value = cloud.value || DEFAULT_CLOUD; setCloudConfig(value); setSavedCloud(value); } else setSavedCloud(null);
      setLoadFailed(cloud.status === 'rejected');
      setLoadingConfigs(false);
    });
    if (windowAPI?.listSnapshots) void windowAPI.listSnapshots().then(list => { if (alive && isCurrent(token)) setSnapshots(list || []); }).catch(() => {});
    void (window).electronAPI?.driveBackup?.status?.('google').then(result => { if (alive && result.ok) setPending(result.data); }, () => {});
    return () => { alive = false; };
  }, [isOpen, isCurrent]);

  async function loadSnapshots() {
    const token = session.current;
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.listSnapshots) return;
    try {
      const list = await windowAPI.listSnapshots();
      if (isCurrent(token)) setSnapshots(list || []);
    } catch (e) {
      console.error('Failed to load snapshots:', e);
    }
  }

  // --- Cloud Storage Handlers ---
  const handleSaveCloudConfig = async () => {
    const token = session.current;
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.saveCloudConfig || !savedCloud || loadingConfigs) throw new Error('unavailable');
    await windowAPI.saveCloudConfig(cloudConfig);
    if (!isCurrent(token)) return false;
    setSavedCloud(cloudConfig);
    setCloudStatus({ success: true, message: t('syncSettingsSaved') });
    return true;
  };

  const handleTestCloud = async () => {
    const token = session.current;
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.testCloudConnection) return;
    setIsTestingCloud(true);
    setCloudStatus(null);
    try {
      if (!await handleSaveCloudConfig()) return;
      const res = await windowAPI.testCloudConnection(cloudConfig);
      if (!isCurrent(token)) return;
      setCloudStatus({ success: res.success, message: t(res.success ? 'cloudTestOk' : 'cloudTestFailed'), detail: res.success ? undefined : cloudMessage(res.message, t) });
    } catch (e: unknown) {
      if (isCurrent(token)) setCloudStatus({ success: false, message: errorMessage(e) });
    } finally {
      if (isCurrent(token)) setIsTestingCloud(false);
    }
  };

  const handleBackupToCloud = async () => {
    const token = session.current;
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.backupToCloud) return;
    setIsBackingUpCloud(true);
    setCloudStatus(null);
    try {
      if (!await handleSaveCloudConfig()) return;
      const res = await windowAPI.backupToCloud();
      if (!isCurrent(token)) return;
      setCloudStatus({ success: res.success, message: t(res.success ? 'cloudBackupDone' : 'cloudBackupFailed'), detail: res.success ? undefined : res.error ? snapshotError(res.error) : cloudMessage(res.message, t) });
      await loadSnapshots();
    } catch (e: unknown) {
      if (isCurrent(token)) setCloudStatus({ success: false, message: errorMessage(e) });
    } finally {
      if (isCurrent(token)) setIsBackingUpCloud(false);
    }
  };

  const handleListRemoteFiles = async () => {
    const token = session.current;
    if (!savedCloud || dirtyCloud) throw new Error('save-first');
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.listCloudFiles) return;
    setIsLoadingRemoteFiles(true);
    try {
      const files = await windowAPI.listCloudFiles(cloudConfig.remoteBackupFolder);
      if (!isCurrent(token)) return;
      setRemoteFiles(files || []);
    } catch (e) {
      console.error('Failed to list remote files:', e);
    } finally {
      if (isCurrent(token)) setIsLoadingRemoteFiles(false);
    }
  };

  /** A library checked and waiting for the next start. */
  const loadPending = async () => {
    const result = await (window).electronAPI?.driveBackup?.status?.('google').catch(() => null);
    if (result?.ok) setPending(result.data);
  };
  const handleRestoreFromCloud = async (fileName: string) => {
    const token = session.current;
    if (!savedCloud || dirtyCloud) throw new Error('save-first');
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.restoreFromCloud) return;

    setIsRestoring(true);
    setCloudStatus({ success: true, message: t('snapshotRestoring') });
    try {
      const res = await windowAPI.restoreFromCloud(fileName);
      if (!isCurrent(token)) return;
      setCloudStatus({ success: res.success, message: res.success ? t('snapshotReady') : res.error ? snapshotError(res.error) : cloudMessage(res.message, t) });
      if (res.success) {
        await loadPending();
        await loadSnapshots();
      }
    } catch (e: unknown) {
      if (isCurrent(token)) setCloudStatus({ success: false, message: errorMessage(e) });
    } finally {
      if (isCurrent(token)) setIsRestoring(false);
    }
  };

  // --- Snapshot Handlers ---
  const snapshotError = (code?: string) => (code ? backupWords(code as DriveBackupError) : t('driveBackupError_storage'));
  const handleCreateSnapshot = async () => {
    const token = session.current;
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.createSnapshot) return;

    setIsCreatingSnapshot(true);
    setSnapshotStatus(null);
    try {
      const res = await windowAPI.createSnapshot(newSnapshotDesc.trim() || undefined);
      if (!isCurrent(token)) return;
      setSnapshotStatus({ success: res.success, message: res.success ? t('snapshotCreated') : snapshotError(res.error) });
      if (res.success) setNewSnapshotDesc('');
      await loadSnapshots();
    } catch (e: unknown) {
      if (isCurrent(token)) setSnapshotStatus({ success: false, message: errorMessage(e) });
    } finally {
      if (isCurrent(token)) setIsCreatingSnapshot(false);
    }
  };

  const handleRestoreSnapshot = async (fileName: string) => {
    const token = session.current;
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.restoreSnapshot) return;

    setIsRestoring(true);
    setSnapshotStatus({ success: true, message: t('snapshotRestoring') });
    try {
      const res = await windowAPI.restoreSnapshot(fileName);
      if (!isCurrent(token)) return;
      setSnapshotStatus(res.success ? null : { success: false, message: snapshotError(res.error) });
      if (res.success) await loadPending();
    } catch (e: unknown) {
      if (isCurrent(token)) setSnapshotStatus({ success: false, message: errorMessage(e) });
    } finally {
      if (isCurrent(token)) setIsRestoring(false);
    }
  };

  const handleDeleteSnapshot = async (fileName: string) => {
    const windowAPI = (window).electronAPI?.cloudSync;
    if (!windowAPI?.deleteSnapshot) return;
    await windowAPI.deleteSnapshot(fileName);
    await loadSnapshots();
  };

  const confirmPendingAction = async () => {
    const choice = pendingConfirm;
    if (!choice) return;
    setPendingConfirm(null);
    if (choice.kind === 'restore-snapshot') {
      await perform(() => handleRestoreSnapshot(choice.snapshot.fileName));
    } else if (choice.kind === 'delete-snapshot') {
      await perform(() => handleDeleteSnapshot(choice.snapshot.fileName));
    } else if (choice.kind === 'restore-cloud') {
      await perform(() => handleRestoreFromCloud(choice.file.name));
    }
  };

  const formatSnapshotTitle = (snap: LibrarySnapshotMetadata) => {
    const raw = snap.description?.trim();
    if (!raw || raw === DEFAULT_SNAPSHOT_DESCRIPTION) return t('snapshotDefaultDescription');
    return raw;
  };
  const formatSnapshotDate = (timestamp: number) =>
    new Date(timestamp).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const annotationCountLabel = (count: number) =>
    t(ANNOTATION_COUNT_KEYS[new Intl.PluralRules(lang).select(count)], { count: formatLibraryNumber(count, lang) });

  // Services with a browser sign-in are used from the Cloud backup tab; the generic token connector has never been able to store a file.
  const signIn: BackupProvider | null = ({ gdrive: 'google', onedrive: 'microsoft', dropbox: 'dropbox', nextcloud: 'nextcloud' } as Partial<Record<CloudProviderType, BackupProvider>>)[cloudConfig.provider] ?? null;
  const testOnly = ['gdrive', 'onedrive', 'dropbox', 'box', 'smb', 'sftp'].includes(cloudConfig.provider);
  const hasSaved = cloudConfig.provider === 'nextcloud' ? !!savedCloud?.nextcloud?.url : cloudConfig.provider === 'dropbox' ? !!savedCloud?.dropbox?.token : cloudConfig.provider === 'onedrive' ? !!savedCloud?.onedrive?.token : false;

  if (!isOpen) return null;

  return (
    <Layer><div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200" dir={dir}>
      <Modal open={isOpen} onClose={closeSafely} asChild focusRef={dialogRef} label={t('unsavedChangesTitle')}><div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t('cloudSyncModalTitle')} tabIndex={-1} className="relative w-full max-w-4xl max-h-[calc(100dvh-12rem)] bg-surface rounded-2xl shadow-xl border border-border flex flex-col overflow-hidden text-text">
        {confirmDiscard && <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Modal open={isOpen && confirmDiscard} onClose={() => setConfirmDiscard(false)} asChild focusRef={discardRef} label={t('unsavedChangesTitle')}><div ref={discardRef} role="dialog" aria-modal="true" aria-label={t('unsavedChangesTitle')} tabIndex={-1} className="w-full max-w-sm rounded-2xl border border-border bg-surface p-5 space-y-3 text-sm leading-relaxed text-text shadow-xl">
            <h4 className="font-display text-base font-bold">{t('unsavedChangesTitle')}</h4><p className="text-text-muted">{t('settingsDiscardPrompt')}</p>
            <div className="flex flex-wrap justify-end gap-2 pt-1"><button type="button" onClick={() => setConfirmDiscard(false)} className="rounded-lg border border-border bg-surface-raised px-3 py-1.5 text-xs font-medium text-text hover:bg-canvas cursor-pointer">{t('keepEditing')}</button><button type="button" onClick={() => { setConfirmDiscard(false); setNewSnapshotDesc(''); onClose(); }} className="rounded-lg bg-danger-fill px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer">{t('discardAndClose')}</button></div>
          </div></Modal>
        </div>}
        {operationBusy && <p role="status" className="shrink-0 px-4 py-2 text-xs leading-relaxed text-text-muted">{t('syncOperationBusy')}</p>}
        {operationFailed && <p role="alert" className="shrink-0 px-4 py-2 text-xs text-danger leading-relaxed">{t('syncOperationFailed')}</p>}
        {loadFailed && <p role="alert" className="shrink-0 px-4 py-2 text-xs text-danger leading-relaxed">{t('syncSettingsLoadFailed')}</p>}
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border/70 bg-surface">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary-text border border-primary/20">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-text">
                {t('cloudSyncModalTitle')}
              </h2>
              <p className="text-xs text-text-muted">
                {t('syncProtocolSummary')}
              </p>
            </div>
          </div>
          <button
            onClick={closeSafely}
            disabled={operationBusy || driveBusy}
            aria-label={t('close')}
            className="p-2 rounded-lg hover:bg-canvas text-text-muted hover:text-text transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex shrink-0 overflow-x-auto overscroll-x-contain border-b border-border px-3 sm:px-6 bg-canvas/50 [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          <button
            onClick={() => setActiveTab('cloud')}
            disabled={operationBusy || driveBusy}
            className={`flex items-center gap-2 py-3 px-3 font-medium text-sm border-b-2 transition-all cursor-pointer ${
              activeTab === 'cloud'
                ? 'border-primary text-primary-text font-semibold'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <Server className="w-4 h-4" />
            {t('tabCloudStorage')}
          </button>

          <button
            data-sync-tab="drive"
            onClick={() => setActiveTab('drive')}
            disabled={operationBusy || driveBusy}
            className={`flex items-center gap-2 py-3 px-3 font-medium text-sm border-b-2 transition-all cursor-pointer ${
              activeTab === 'drive'
                ? 'border-primary text-primary-text font-semibold'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <Cloud className="w-4 h-4" />
            {t('driveBackupTitle')}
          </button>

          <button
            onClick={() => setActiveTab('snapshots')}
            disabled={operationBusy || driveBusy}
            className={`flex items-center gap-2 py-3 px-3 font-medium text-sm border-b-2 transition-all cursor-pointer ${
              activeTab === 'snapshots'
                ? 'border-primary text-primary-text font-semibold'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <History className="w-4 h-4" />
            {t('tabSnapshots')}
            <span className="text-[11px] bg-surface-raised border border-border text-text-muted px-1.5 py-0.5 rounded-full">
              {formatLibraryNumber(snapshots.length, lang)}
            </span>
          </button>
        </div>

        {/* Tab Content */}
        <div data-sync-scroll className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"><fieldset disabled={operationBusy || (loadingConfigs && activeTab !== 'snapshots' && activeTab !== 'drive')} className="min-w-0 p-3 sm:p-6 space-y-6">
          {loadingConfigs && <p role="status">{t('loading')}</p>}
          {activeTab === 'cloud' && dirtyCloud && <p role="status" className="text-xs leading-relaxed text-text-muted">{t('syncSaveFirst')}</p>}

          {/* Multi-Cloud Storage */}
          {activeTab === 'cloud' && (
            <div className="space-y-5 animate-in fade-in duration-150">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-text">
                    {t('cloudProvider')}
                  </label>
                  <select
                    value={cloudConfig.provider}
                    onChange={(e) => setCloudConfig({ ...cloudConfig, provider: e.target.value as CloudProviderType })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-canvas text-text focus:outline-none"
                  >
                    <option value="webdav">{t('uiCloudWebdav')}</option>
                    <option value="nextcloud">Nextcloud / ownCloud</option>
                    <option value="s3">Amazon S3 / MinIO / Cloudflare R2</option>
                    <option value="dropbox">Dropbox</option>
                    <option value="gdrive">Google Drive</option>
                    <option value="onedrive">Microsoft OneDrive</option>
                    <option value="box">Box</option>
                    <option value="smb">{t('uiCloudSmb')}</option>
                    <option value="sftp">{t('uiCloudSftp')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-text">
                    {t('cloudFolder')}
                  </label>
                  <input
                    type="text"
                    value={cloudConfig.remoteBackupFolder || 'Baglib/Backups'}
                    onChange={(e) => setCloudConfig({ ...cloudConfig, remoteBackupFolder: e.target.value })}
                    placeholder="Baglib/Backups"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-canvas text-text focus:outline-none"
                  />
                </div>
              </div>

              {/* Dynamic Provider Forms */}
              {/* Nextcloud signs in through the browser; a connection typed in earlier keeps working here. */}
              {(cloudConfig.provider === 'webdav' || cloudConfig.provider === 'nextcloud' && !!savedCloud?.nextcloud?.url) && (() => {
                const isNextcloud = cloudConfig.provider === 'nextcloud';
                const currentDav = isNextcloud
                  ? (cloudConfig.nextcloud || { url: '', username: '', password: '' })
                  : (cloudConfig.webdav || { url: '', username: '', password: '' });

                const updateDav = (patch: Partial<typeof currentDav>) => {
                  if (isNextcloud) {
                    setCloudConfig({ ...cloudConfig, nextcloud: { ...currentDav, ...patch } });
                  } else {
                    setCloudConfig({ ...cloudConfig, webdav: { ...currentDav, ...patch } });
                  }
                };

                return (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl bg-canvas/50 border border-border">
                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold mb-1 text-text">
                        {t('cloudUrl')}
                      </label>
                      <input
                        type="text"
                        value={currentDav.url || ''}
                        onChange={(e) => updateDav({ url: e.target.value })}
                        placeholder={isNextcloud ? 'https://cloud.example.com' : 'https://dav.example.com/remote.php/webdav'}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-text">
                        {t('cloudUsername')}
                      </label>
                      <input
                        type="text"
                        value={currentDav.username || ''}
                        onChange={(e) => updateDav({ username: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold mb-1 text-text">
                        {t('cloudPassword')}
                      </label>
                      <input
                        type="password"
                        value={currentDav.password || ''}
                        onChange={(e) => updateDav({ password: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                      />
                    </div>
                  </div>
                );
              })()}

              {cloudConfig.provider === 's3' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-canvas/50 border border-border">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-text">
                      {t('cloudS3Endpoint')}
                    </label>
                    <input
                      type="text"
                      value={cloudConfig.s3?.endpoint || ''}
                      onChange={(e) => setCloudConfig({
                        ...cloudConfig,
                        s3: { ...(cloudConfig.s3 || { bucket: '', accessKeyId: '', secretAccessKey: '' }), endpoint: e.target.value },
                      })}
                      placeholder="https://s3.amazonaws.com or https://minio.local"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-text">
                      {t('cloudS3Bucket')}
                    </label>
                    <input
                      type="text"
                      value={cloudConfig.s3?.bucket || ''}
                      onChange={(e) => setCloudConfig({
                        ...cloudConfig,
                        s3: { ...(cloudConfig.s3 || { endpoint: '', accessKeyId: '', secretAccessKey: '' }), bucket: e.target.value },
                      })}
                      placeholder="my-baglib-backups"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-text">
                      {t('cloudS3AccessKey')}
                    </label>
                    <input
                      type="text"
                      value={cloudConfig.s3?.accessKeyId || ''}
                      onChange={(e) => setCloudConfig({
                        ...cloudConfig,
                        s3: { ...(cloudConfig.s3 || { endpoint: '', bucket: '', secretAccessKey: '' }), accessKeyId: e.target.value },
                      })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-text">
                      {t('cloudS3SecretKey')}
                    </label>
                    <input
                      type="password"
                      value={cloudConfig.s3?.secretAccessKey || ''}
                      onChange={(e) => setCloudConfig({
                        ...cloudConfig,
                        s3: { ...(cloudConfig.s3 || { endpoint: '', bucket: '', accessKeyId: '' }), secretAccessKey: e.target.value },
                      })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                    />
                  </div>
                </div>
              )}

              {/* A token saved earlier stays and can be changed or cleared; nobody is asked for a new one. */}
              {(cloudConfig.provider === 'dropbox' && !!savedCloud?.dropbox?.token || cloudConfig.provider === 'onedrive' && !!savedCloud?.onedrive?.token || cloudConfig.provider === 'box') && (() => {
                const currentToken =
                  cloudConfig.provider === 'dropbox' ? (cloudConfig.dropbox?.token || '') :
                  cloudConfig.provider === 'onedrive' ? (cloudConfig.onedrive?.token || '') :
                  cloudConfig.provider === 'box' ? (cloudConfig.box?.token || '') : '';

                const setToken = (token: string) => {
                  if (cloudConfig.provider === 'dropbox') setCloudConfig({ ...cloudConfig, dropbox: { token } });
                  else if (cloudConfig.provider === 'onedrive') setCloudConfig({ ...cloudConfig, onedrive: { token } });
                  else if (cloudConfig.provider === 'box') setCloudConfig({ ...cloudConfig, box: { token } });
                };

                return (
                  <div className="p-4 rounded-xl bg-canvas/50 border border-border">
                    <label className="block text-xs font-semibold mb-1 text-text">
                      {t(cloudConfig.provider === 'box' ? 'cloudToken' : 'driveBackupSavedToken')} ({cloudConfig.provider.toUpperCase()})
                    </label>
                    <input
                      type="password"
                      value={currentToken}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder={t('cloudTokenPlaceholder')}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-surface text-text"
                    />
                  </div>
                );
              })()}

              {signIn && <p data-sign-in-elsewhere className="flex flex-wrap items-center gap-3 text-xs leading-loose text-text-muted">{t('driveBackupOpenTab')}<button type="button" onClick={() => { setBackupProvider(signIn); setActiveTab('drive'); }} className="rounded-lg border border-border bg-surface-raised px-3 py-1.5 font-semibold text-text hover:bg-canvas cursor-pointer">{t(`driveBackupConnect_${signIn}`)}</button></p>}
              {['webdav', 's3', 'smb', 'sftp'].includes(cloudConfig.provider) && <p className="text-xs leading-loose text-text-muted">{t('driveBackupManualOnly')}</p>}
              {cloudConfig.provider === 'box' && <p className="text-xs leading-loose text-text-muted">{t('driveBackupOtherServices')}</p>}
              {testOnly && cloudConfig.provider !== 'gdrive' && <p className="text-xs leading-loose text-text-muted">{t('driveBackupTestOnly')}</p>}

              {cloudStatus && (
                <div className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
                  cloudStatus.success
                    ? 'bg-success/10 border-success/30 text-success'
                    : 'bg-danger/10 border-danger/30 text-danger'
                }`}>
                  {cloudStatus.success ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                  <span>{cloudStatus.message}{cloudStatus.detail && <bdi dir="auto" className="block opacity-75">{cloudStatus.detail}</bdi>}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-border">
                <button type="button" data-sync-save-cloud disabled={!savedCloud} onClick={() => void perform(handleSaveCloudConfig)} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-contrast hover:bg-primary/90 cursor-pointer disabled:opacity-50">{t('syncSaveSettings')}</button>
                <button
                  onClick={() => void perform(handleTestCloud)}
                  disabled={isTestingCloud || !savedCloud || cloudConfig.provider === 'gdrive' || !!signIn && !hasSaved}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-border bg-surface-raised text-text hover:bg-canvas transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isTestingCloud ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  {t('cloudTestConnection')}
                </button>

                <button
                  onClick={() => void perform(handleBackupToCloud)}
                  disabled={isBackingUpCloud || !savedCloud || testOnly || !!signIn && !hasSaved}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-border bg-surface-raised text-text hover:bg-canvas transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isBackingUpCloud ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                  {t('cloudBackupNow')}
                </button>

                <button
                  onClick={() => void perform(handleListRemoteFiles)}
                  disabled={isLoadingRemoteFiles || !savedCloud || dirtyCloud || testOnly || !!signIn && !hasSaved}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-border bg-surface-raised text-text hover:bg-canvas transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isLoadingRemoteFiles ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
                  {t('cloudBrowseFiles')}
                </button>
              </div>

              {/* Remote Files List */}
              {remoteFiles.length > 0 && (
                <div className="mt-4 border border-border rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-canvas/70 font-semibold text-xs text-text border-b border-border">
                    {t('uiRemoteFiles', { count: formatLibraryNumber(remoteFiles.length, lang) })}
                  </div>
                  <div className="divide-y divide-border/70 max-h-48 overflow-y-auto">
                    {remoteFiles.map((file) => (
                      <div key={file.path} className="px-4 py-2.5 text-xs flex items-center justify-between hover:bg-canvas/50">
                        <div className="flex items-center gap-2 overflow-hidden">
                          {file.name.endsWith('.zip') ? <History className="w-4 h-4 text-primary-text shrink-0" /> : <BookOpen className="w-4 h-4 text-text-muted shrink-0" />}
                          <span className="font-medium truncate">{file.name}</span>
                          <span className="text-[11px] text-text-muted">
                            {formatByteSize(file.size, lang)}
                          </span>
                        </div>
                        {file.name.endsWith('.zip') && (
                          <button
                            data-cloud-restore-btn={file.name}
                            onClick={() => setPendingConfirm({ kind: 'restore-cloud', file })}
                            disabled={isRestoring || !savedCloud || dirtyCloud}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-border bg-surface-raised text-primary-text hover:bg-primary/10 cursor-pointer disabled:opacity-50"
                          >
                            {t('cloudRestoreBackup')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Backups with a browser sign-in (KEY-64) */}
          {activeTab === 'drive' && <CloudBackupPanel key={backupProvider ?? 'last'} onBusy={setDriveBusy} initialProvider={backupProvider} />}

          {/* TAB 3: Snapshots & Safe Rollback */}
          {activeTab === 'snapshots' && (
            <div className="space-y-5 animate-in fade-in duration-150">
              
              {/* Atomic Safe Rollback Guarantee Banner */}
              <div className="p-4 rounded-xl bg-primary/8 border border-primary/20 text-xs text-text flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 shrink-0 text-primary-text mt-0.5" />
                <div className="leading-relaxed">
                  <p>{t('snapshotSafeNotice')}</p>
                </div>
              </div>

              {/* Create Snapshot Bar */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSnapshotDesc}
                  onChange={(e) => setNewSnapshotDesc(e.target.value)}
                  placeholder={t('snapshotDescriptionPlaceholder')}
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-border bg-canvas text-text focus:outline-none"
                />
                <button
                  onClick={() => void perform(handleCreateSnapshot)}
                  disabled={isCreatingSnapshot}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-contrast hover:bg-primary/90 transition-colors flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isCreatingSnapshot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                  {t('snapshotCreateBtn')}
                </button>
              </div>

              {snapshotStatus && (
                <div className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
                  snapshotStatus.success
                    ? 'bg-success/10 border-success/30 text-success'
                    : 'bg-danger/10 border-danger/30 text-danger'
                }`}>
                  {snapshotStatus.success ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                  <span>{snapshotStatus.message}</span>
                </div>
              )}

              {pending && <PendingLibraryNotice status={pending} onStatus={setPending} />}

              {/* Snapshots List */}
              <div className="space-y-3">
                {snapshots.length === 0 ? (
                  <div className="text-center py-10 text-xs text-text-muted border border-dashed border-border rounded-xl">
                    <History className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    {t('snapshotNoSnapshots')}
                  </div>
                ) : (
                  snapshots.map((snap) => (
                    <div
                      key={snap.fileName}
                      data-snapshot-row={snap.fileName}
                      className="p-4 rounded-xl border border-border bg-canvas/50 hover:border-primary/40 transition-all flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-xs text-text">
                            <bdi>{formatSnapshotTitle(snap)}</bdi>
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-surface-raised border border-border text-text-muted">
                            {formatByteSize(snap.sizeBytes, lang)}
                          </span>
                        </div>
                        <p className="text-[11px] text-text-muted mt-0.5">
                          {formatSnapshotDate(snap.timestamp)} · <bdi dir="ltr">{snap.fileName}</bdi>
                        </p>
                        {snap.stats && (
                          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-text-muted">
                            <span className="bg-surface-raised border border-border px-2 py-0.5 rounded">
                              {bookCountLabel(snap.stats.booksCount, lang, t)}
                            </span>
                            <span className="bg-surface-raised border border-border px-2 py-0.5 rounded">
                              {annotationCountLabel(snap.stats.annotationsCount)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 self-end md:self-center">
                        <button
                          data-snapshot-restore={snap.fileName}
                          onClick={() => setPendingConfirm({ kind: 'restore-snapshot', snapshot: snap })}
                          disabled={isRestoring}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-primary text-primary-contrast hover:bg-primary/90 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <DownloadCloud className="w-3.5 h-3.5" />
                          {t('snapshotRestore')}
                        </button>
                        <button
                          data-snapshot-delete={snap.fileName}
                          onClick={() => setPendingConfirm({ kind: 'delete-snapshot', snapshot: snap })}
                          className="p-1.5 text-text-muted hover:text-danger transition-colors rounded-lg hover:bg-danger/10 cursor-pointer"
                          aria-label={t('delete')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

        </fieldset></div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-border bg-surface flex items-center justify-between text-xs text-text-muted">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-text-muted" />
            <span>{t('syncOfflineScope')}</span>
          </div>
          <button
            onClick={closeSafely}
            disabled={operationBusy || driveBusy}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg border border-border bg-surface-raised hover:bg-canvas text-text transition-colors cursor-pointer"
          >
            {t('back')}
          </button>
        </div>

      </div></Modal>

      {pendingConfirm && (
        <Modal
          open={!!pendingConfirm}
          onClose={() => setPendingConfirm(null)}
          title={t(pendingConfirm.kind === 'delete-snapshot' ? 'snapshotDeleteConfirmTitle' : 'snapshotRestoreConfirmTitle')}
          size="sm"
          initialFocus={cancelConfirmRef}
        >
          <div data-snapshot-confirm-dialog={pendingConfirm.kind} className="space-y-4 text-sm leading-relaxed">
            <div data-snapshot-confirm-card className="flex items-center gap-3 rounded-xl border border-border bg-canvas p-3.5">
              <div className={`flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-surface ${pendingConfirm.kind === 'delete-snapshot' ? 'text-danger' : 'text-primary-text'}`}>
                {pendingConfirm.kind === 'delete-snapshot' ? <Trash2 className="size-4" aria-hidden="true" /> : <HardDrive className="size-4" aria-hidden="true" />}
              </div>
              <div className="min-w-0 flex-1">
                {pendingConfirm.kind === 'restore-cloud' ? (
                  <>
                    <div className="truncate font-semibold text-text">
                      <bdi dir="ltr">{pendingConfirm.file.name}</bdi>
                    </div>
                    <div className="text-xs text-text-muted">
                      {formatByteSize(pendingConfirm.file.size, lang)}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-text">
                      {formatSnapshotDate(pendingConfirm.snapshot.timestamp)}
                    </div>
                    <div className="truncate text-xs text-text-muted">
                      <bdi>{formatSnapshotTitle(pendingConfirm.snapshot)}</bdi>
                    </div>
                    <div className="mt-0.5 text-xs text-text-muted">
                      {pendingConfirm.snapshot.stats
                        ? `${bookCountLabel(pendingConfirm.snapshot.stats.booksCount, lang, t)} · ${formatByteSize(pendingConfirm.snapshot.sizeBytes, lang)}`
                        : formatByteSize(pendingConfirm.snapshot.sizeBytes, lang)}
                    </div>
                  </>
                )}
              </div>
            </div>

            <p className="text-xs leading-relaxed text-text-muted">
              {t(pendingConfirm.kind === 'delete-snapshot' ? 'snapshotConfirmDelete' : 'snapshotConfirmRestore')}
            </p>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                ref={cancelConfirmRef}
                variant="secondary"
                size="sm"
                data-snapshot-confirm-cancel
                onClick={() => setPendingConfirm(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                variant={pendingConfirm.kind === 'delete-snapshot' ? 'danger' : 'primary'}
                size="sm"
                data-snapshot-confirm-action
                onClick={() => void confirmPendingAction()}
              >
                {t(pendingConfirm.kind === 'delete-snapshot' ? 'delete' : 'snapshotRestoreConfirmBtn')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div></Layer>
  );
};
