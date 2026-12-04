'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Plus, Puzzle, RefreshCw, Trash2 } from 'lucide-react';
import {
  type BrowserExtensionErrorCode,
  type BrowserExtensionStatus,
} from '../../../shared/browser-extensions';
import type { TranslationKey } from '../../translations';
import { useWorkspace } from '../context/WorkspaceContext';
import { Button } from '../ui';

const ERROR_KEYS: Record<BrowserExtensionErrorCode, TranslationKey> = {
  'invalid-path': 'browserExtensionsErrInvalidPath',
  'missing-manifest': 'browserExtensionsErrMissingManifest',
  'invalid-manifest': 'browserExtensionsErrInvalidManifest',
  'already-added': 'browserExtensionsErrAlreadyAdded',
  'not-found': 'browserExtensionsErrNotFound',
  'load-failed': 'browserExtensionsErrLoadFailed',
};

export function BrowserExtensionsSettings() {
  const { t, dir } = useWorkspace();
  const [items, setItems] = useState<BrowserExtensionStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await window.electronAPI.browserExtensions.list();
      setItems(Array.isArray(list) ? list : []);
    } catch {
      setError(t('studyActionFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let alive = true;
    void window.electronAPI.browserExtensions
      .list()
      .then(
        (list) => {
          if (alive) {
            setItems(Array.isArray(list) ? list : []);
            setLoading(false);
          }
        },
        () => {
          if (alive) {
            setError(t('studyActionFailed'));
            setLoading(false);
          }
        }
      );
    return () => {
      alive = false;
    };
  }, [t]);

  const showError = (code: BrowserExtensionErrorCode, detail?: string) => {
    const base = t(ERROR_KEYS[code]);
    setError(detail ? `${base} (${detail})` : base);
  };

  const handleAdd = async () => {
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
    if (item.lastError) {
      return {
        label: t('browserExtensionsLoadFailed'),
        className: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
      };
    }
    if (item.loaded) {
      return {
        label: t('browserExtensionsLoaded'),
        className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      };
    }
    return {
      label: t('browserExtensionsDisabled'),
      className: 'border-subtle bg-canvas text-muted',
    };
  };

  return (
    <section
      data-browser-extensions-settings
      dir={dir}
      className="w-full max-w-2xl space-y-4 text-start text-main"
    >
      <header className="space-y-1.5">
        <p className="text-xs leading-loose text-muted">{t('browserExtensionsIntro')}</p>
        <p className="rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs leading-loose text-muted">
          {t('browserExtensionsTrustNote')}
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          data-browser-extension-add
          disabled={adding}
          onClick={() => void handleAdd()}
        >
          <Plus size={15} aria-hidden="true" />
          <span className="ms-1.5">{t('browserExtensionsAdd')}</span>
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

                <div className="flex flex-wrap items-center gap-2 pt-1">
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
    </section>
  );
}
