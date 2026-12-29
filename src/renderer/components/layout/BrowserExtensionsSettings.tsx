'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  FolderOpen,
  Info,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  type BrowserExtensionErrorCode,
  type BrowserExtensionScope,
  type BrowserExtensionStatus,
  type BrowserExtensionSystemInfo,
} from '../../../shared/browser-extensions';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button, Modal } from '../ui';

const ERROR_KEYS: Record<BrowserExtensionErrorCode, TranslationKey> = {
  'invalid-path': 'browserExtensionsErrInvalidPath',
  'missing-manifest': 'browserExtensionsErrMissingManifest',
  'invalid-manifest': 'browserExtensionsErrInvalidManifest',
  'already-added': 'browserExtensionsErrAlreadyAdded',
  'not-found': 'browserExtensionsErrNotFound',
  'load-failed': 'browserExtensionsErrLoadFailed',
  'archive-failed': 'browserExtensionsErrArchiveFailed',
};

export function BrowserExtensionsSettings() {
  const { t, dir } = useThemeLanguage();
  const [items, setItems] = useState<BrowserExtensionStatus[]>([]);
  const [sysInfo, setSysInfo] = useState<BrowserExtensionSystemInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Whole-App confirmation modal state
  const [pendingWholeAppItem, setPendingWholeAppItem] = useState<BrowserExtensionStatus | null>(null);
  const [wholeAppConfirmed, setWholeAppConfirmed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [list, info] = await Promise.all([
        window.electronAPI.browserExtensions.list(),
        window.electronAPI.browserExtensions.systemInfo?.(),
      ]);
      setItems(Array.isArray(list) ? list : []);
      if (info) setSysInfo(info);
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      window.electronAPI.browserExtensions.list(),
      window.electronAPI.browserExtensions.systemInfo?.(),
    ]).then(
      ([list, info]) => {
        if (!alive) return;
        setItems(Array.isArray(list) ? list : []);
        if (info) setSysInfo(info);
        setLoading(false);
      },
      () => {
        if (!alive) return;
        setError(t('studyActionFailed'));
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [t]);

  const showError = (code: BrowserExtensionErrorCode, detail?: string) => {
    const base = t(ERROR_KEYS[code]);
    setError(detail ? `${base} (${detail})` : base);
  };

  const handleAddUnpacked = async () => {
    setAdding(true);
    setError(null);
    try {
      const result = await window.electronAPI.browserExtensions.pickAndAdd();
      if (!result.ok) {
        showError(result.error, result.detail);
      } else if (result.data) {
        await refresh();
      }
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setAdding(false);
    }
  };

  const handleInstallArchive = async () => {
    setAdding(true);
    setError(null);
    try {
      const result = await window.electronAPI.browserExtensions.pickAndInstallArchive();
      if (!result.ok) {
        showError(result.error, result.detail);
      } else if (result.data) {
        await refresh();
      }
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (item: BrowserExtensionStatus) => {
    setBusyId(item.id);
    setError(null);
    try {
      const result = await window.electronAPI.browserExtensions.setEnabled(item.id, !item.enabled);
      if (!result.ok) {
        showError(result.error, result.detail);
      }
      await refresh();
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const applyScope = async (id: string, scope: BrowserExtensionScope) => {
    setBusyId(id);
    setError(null);
    try {
      const result = await window.electronAPI.browserExtensions.setScope(id, scope);
      if (!result.ok) {
        showError(result.error, result.detail);
      }
      await refresh();
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleScopeSelection = (item: BrowserExtensionStatus, nextScope: BrowserExtensionScope) => {
    if (nextScope === item.scope) return;
    if (nextScope === 'whole_app') {
      setWholeAppConfirmed(false);
      setPendingWholeAppItem(item);
      return;
    }
    void applyScope(item.id, 'feed_browser');
  };

  const handleConfirmWholeApp = async () => {
    if (!pendingWholeAppItem || !wholeAppConfirmed) return;
    const target = pendingWholeAppItem;
    setPendingWholeAppItem(null);
    setWholeAppConfirmed(false);
    await applyScope(target.id, 'whole_app');
  };

  const handleReload = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      const result = await window.electronAPI.browserExtensions.reload(id);
      if (!result.ok) {
        showError(result.error, result.detail);
      }
      await refresh();
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenFolder = async (id: string) => {
    setError(null);
    try {
      const opened = await window.electronAPI.browserExtensions.openFolder(id);
      if (!opened) {
        setError(t('browserExtensionsErrInvalidPath'));
      }
    } catch {
      setError(t('studyActionFailed'));
    }
  };

  const handleOpenOptions = async (id: string) => {
    setError(null);
    try {
      const opened = await window.electronAPI.browserExtensions.openOptions(id);
      if (!opened) {
        setError(t('browserExtensionsErrLoadFailed'));
      }
      await refresh();
    } catch {
      setError(t('studyActionFailed'));
    }
  };

  const handleRemove = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      const result = await window.electronAPI.browserExtensions.remove(id);
      if (!result.ok) {
        showError(result.error, result.detail);
      }
      await refresh();
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissSafeMode = async () => {
    try {
      await window.electronAPI.browserExtensions.dismissSafeMode();
      await refresh();
    } catch {
      // Ignore
    }
  };

  const statusBadge = (item: BrowserExtensionStatus) => {
    if (!item.existsOnDisk) {
      return {
        label: t('browserExtensionsMissing'),
        className: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
      };
    }
    if (!item.enabled) {
      return {
        label: t('browserExtensionsDisabled'),
        className: 'border-subtle bg-canvas text-muted',
      };
    }
    if (item.readyState === 'timeout') {
      return {
        label: t('browserExtensionsReadyTimeout'),
        className: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      };
    }
    if (item.lastError) {
      return {
        label: t('browserExtensionsLoadFailed'),
        className: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
      };
    }
    if (item.loaded || item.readyState === 'ready') {
      return {
        label: t('browserExtensionsLoaded'),
        className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      };
    }
    return {
      label: t('browserExtensionsReadyReady'),
      className: 'border-subtle bg-surface text-muted',
    };
  };

  return (
    <section
      data-browser-extensions-settings
      dir={dir}
      className="w-full max-w-2xl space-y-4 text-start text-main"
    >
      <header className="space-y-2">
        <p className="text-xs leading-loose text-muted">{t('browserExtensionsIntro')}</p>

        <div className="flex items-start gap-2.5 rounded-xl border border-subtle bg-surface px-3.5 py-2.5 text-xs leading-loose text-main">
          <Info size={15} aria-hidden="true" className="mt-1 shrink-0 text-primary-text" />
          <p>{t('browserExtensionsPolicyBanner')}</p>
        </div>

        <p className="rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs leading-loose text-muted">
          {t('browserExtensionsTrustNote')}
        </p>

        {sysInfo && !sysInfo.sessionIsolationPatched && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs leading-loose text-amber-800 dark:text-amber-200"
          >
            <AlertTriangle size={15} aria-hidden="true" className="mt-1 shrink-0" />
            <span>{t('browserExtensionsIsolationWarning', { version: sysInfo.electronVersion })}</span>
          </div>
        )}

        {sysInfo?.safeModeTriggered && (
          <div
            role="alert"
            data-browser-extensions-safe-mode
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 text-xs leading-loose text-amber-900 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert size={15} aria-hidden="true" className="mt-1 shrink-0" />
              <span>{t('browserExtensionsSafeModeNotice')}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleDismissSafeMode()}
              className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-[11px] font-semibold hover:bg-amber-500/20 cursor-pointer"
            >
              {t('browserExtensionsSafeModeDismiss')}
            </button>
          </div>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          data-browser-extension-add
          disabled={adding}
          onClick={() => void handleAddUnpacked()}
        >
          <Plus size={15} aria-hidden="true" />
          <span className="ms-1.5">{t('browserExtensionsAdd')}</span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          data-browser-extension-install-archive
          disabled={adding}
          onClick={() => void handleInstallArchive()}
        >
          <Archive size={15} aria-hidden="true" />
          <span className="ms-1.5">{t('browserExtensionsInstallArchive')}</span>
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs leading-loose text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="text-xs leading-loose text-muted">
          {t('loading')}
        </p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-subtle bg-canvas p-5 text-center text-xs leading-loose text-muted">
          <Puzzle size={20} aria-hidden="true" className="mx-auto mb-2 opacity-60" />
          <p>{t('browserExtensionsEmpty')}</p>
        </div>
      ) : (
        <ul className="space-y-3" data-browser-extension-list>
          {items.map((item) => {
            const badge = statusBadge(item);
            const busy = busyId === item.id;
            const isWholeApp = item.scope === 'whole_app';
            return (
              <li
                key={item.id}
                data-browser-extension-item={item.id}
                className="space-y-2.5 rounded-xl border border-subtle bg-canvas p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold leading-relaxed">{item.name}</span>
                      <span dir="ltr" className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                        v{item.version}
                      </span>
                      {item.manifestVersion && (
                        <span dir="ltr" className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                          MV{item.manifestVersion}
                        </span>
                      )}
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>
                        {badge.label}
                      </span>
                      {isWholeApp && (
                        <span
                          data-browser-extension-whole-app-badge={item.id}
                          className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200"
                        >
                          {t('browserExtensionsWholeAppBadge')}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p dir="auto" className="text-xs leading-loose text-muted">
                        {item.description}
                      </p>
                    )}
                    <p
                      dir="ltr"
                      className="truncate text-[11px] text-muted"
                      title={item.path}
                    >
                      {item.path}
                    </p>
                    {item.lastError && (
                      <p dir="auto" className="text-[11px] text-red-700 dark:text-red-300">
                        {item.lastError}
                      </p>
                    )}
                    {item.unsupportedPermissions && item.unsupportedPermissions.length > 0 && (
                      <p dir="auto" className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                        {t('browserExtensionsUnsupportedPerms', { list: item.unsupportedPermissions.join(', ') })}
                      </p>
                    )}
                  </div>
                </div>

                {/* Scope selector & 1-click revert */}
                <div className="flex flex-wrap items-center gap-2 border-t border-subtle pt-2.5">
                  <label className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-muted">{t('browserExtensionsScopeLabel')}:</span>
                    <select
                      data-browser-extension-scope={item.id}
                      value={item.scope}
                      disabled={busy}
                      onChange={(e) =>
                        handleScopeSelection(item, e.target.value as BrowserExtensionScope)
                      }
                      className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-main"
                    >
                      <option value="feed_browser">{t('browserExtensionsScopeFeedOnly')}</option>
                      <option value="whole_app">{t('browserExtensionsScopeWholeApp')}</option>
                    </select>
                  </label>

                  {isWholeApp && (
                    <button
                      type="button"
                      data-browser-extension-revert={item.id}
                      disabled={busy}
                      onClick={() => void applyScope(item.id, 'feed_browser')}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-200 cursor-pointer"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>{t('browserExtensionsRevertFeedOnly')}</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-browser-extension-toggle={item.id}
                    aria-pressed={item.enabled}
                    disabled={busy}
                    onClick={() => void handleToggle(item)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      item.enabled
                        ? 'border-primary bg-primary text-primary-contrast'
                        : 'border-subtle bg-surface text-main'
                    }`}
                  >
                    {item.enabled ? t('browserExtensionsDisable') : t('browserExtensionsEnable')}
                  </button>

                  {item.optionsPage && (
                    <button
                      type="button"
                      data-browser-extension-options={item.id}
                      disabled={busy || !item.enabled}
                      onClick={() => void handleOpenOptions(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-main hover:bg-canvas disabled:opacity-50 cursor-pointer"
                    >
                      <Settings size={12} aria-hidden="true" />
                      <span>{t('browserExtensionsOptions')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-browser-extension-reload={item.id}
                    disabled={busy}
                    onClick={() => void handleReload(item.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-main hover:bg-canvas cursor-pointer"
                  >
                    <RefreshCw size={12} aria-hidden="true" />
                    <span>{t('browserExtensionsReload')}</span>
                  </button>

                  <button
                    type="button"
                    data-browser-extension-open={item.id}
                    disabled={busy || !item.existsOnDisk}
                    onClick={() => void handleOpenFolder(item.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-main hover:bg-canvas disabled:opacity-50 cursor-pointer"
                  >
                    <FolderOpen size={12} aria-hidden="true" />
                    <span>{t('browserExtensionsOpenFolder')}</span>
                  </button>

                  <button
                    type="button"
                    data-browser-extension-remove={item.id}
                    disabled={busy}
                    onClick={() => void handleRemove(item.id)}
                    className="ms-auto inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-surface px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-500/10 dark:text-red-300 cursor-pointer"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    <span>{t('browserExtensionsRemove')}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Mandatory Confirmation Warning Modal before enabling an extension for Whole App */}
      {pendingWholeAppItem && (
        <Modal
          open
          onClose={() => {
            setPendingWholeAppItem(null);
            setWholeAppConfirmed(false);
          }}
          title={t('browserExtensionsWholeAppTitle')}
        >
          <div dir={dir} data-whole-app-warning-modal className="space-y-4 text-start text-main">
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-amber-900 dark:text-amber-200">
              <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
              <div className="space-y-2 text-xs leading-loose">
                <p className="font-semibold">{pendingWholeAppItem.name}</p>
                <p>{t('browserExtensionsWholeAppIntro')}</p>
                <ul className="list-disc space-y-1 ps-5">
                  <li>{t('browserExtensionsWholeAppPoint1')}</li>
                  <li>{t('browserExtensionsWholeAppPoint2')}</li>
                  <li>{t('browserExtensionsWholeAppPoint3')}</li>
                </ul>
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-lg border border-subtle bg-surface p-3 text-xs leading-relaxed cursor-pointer">
              <input
                type="checkbox"
                data-whole-app-confirm-checkbox
                checked={wholeAppConfirmed}
                onChange={(e) => setWholeAppConfirmed(e.target.checked)}
                className="mt-0.5 shrink-0"
              />
              <span>{t('browserExtensionsWholeAppCheckbox')}</span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                autoFocus
                data-whole-app-keep-safe
                onClick={() => {
                  setPendingWholeAppItem(null);
                  setWholeAppConfirmed(false);
                }}
              >
                {t('browserExtensionsWholeAppKeepSafe')}
              </Button>
              <button
                type="button"
                data-whole-app-confirm-enable
                disabled={!wholeAppConfirmed}
                onClick={() => void handleConfirmWholeApp()}
                className="rounded-xl border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-contrast hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {t('browserExtensionsWholeAppConfirm')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
