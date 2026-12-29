'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle, Info, X } from 'lucide-react';
import { formatAddonDisabledToast } from '../../../shared/addons';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';

export type ToastType = 'default' | 'success' | 'warning' | 'danger';

export interface ToastOptions {
  message: React.ReactNode;
  type?: ToastType;
  duration?: number;
  action?: {
    label: string;
    onClick: () => unknown;
    icon?: React.ReactNode;
  };
  /** The message that ends every way of adding (KEY-843): in the middle, larger, with a second line and what can be done about it. */
  wide?: {
    detail?: React.ReactNode;
    /** Words in the second line that do something. */ link?: { label: string; onClick: () => unknown };
    second?: { label: string; onClick: () => unknown; icon?: React.ReactNode };
    /** A plain button, last: Undo beside something to go on with. */ quiet?: { label: string; onClick: () => unknown };
    /** 0 to 1 while it is still going on. */ progress?: number;
    mark?: string;
  };
}

export interface ToastItem extends ToastOptions {
  id: string;
  createdAt: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => string;
  dismissToast: (id: string) => void;
  updateToast: (id: string, options: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const useToastOptional = (): ToastContextValue | null => useContext(ToastContext) ?? null;

export const useToast = (): ToastContextValue => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

const iconMap: Record<ToastType, React.ReactNode> = {
  default: <Info className="size-4 text-focus" aria-hidden="true" />,
  success: <CheckCircle className="size-4 text-success" aria-hidden="true" />,
  warning: <AlertCircle className="size-4 text-warning" aria-hidden="true" />,
  danger: <AlertCircle className="size-4 text-danger" aria-hidden="true" />,
};

const SingleToast: React.FC<{
  toast: ToastItem;
  onDismiss: (id: string) => void;
}> = ({ toast, onDismiss }) => {
  const { t } = useThemeLanguage();
  const { showToast } = useToast();
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const actionPending = useRef(false);
  const remainingTimeRef = useRef(toast.duration ?? 5000);
  const startTimeRef = useRef<number | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  // A message that turns from "going on" into "done" gets its own time from then on.
  const lastDuration = useRef(toast.duration);
  useEffect(() => {
    if (lastDuration.current === toast.duration) return;
    lastDuration.current = toast.duration;
    remainingTimeRef.current = toast.duration ?? 5000;
    startTimeRef.current = null;
  }, [toast.duration]);

  useEffect(() => {
    if (toast.duration === 0) return; // Persistent toast

    if (paused) {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (startTimeRef.current !== null) {
        const elapsed = Date.now() - startTimeRef.current;
        remainingTimeRef.current = Math.max(0, remainingTimeRef.current - elapsed);
      }
      return;
    }

    startTimeRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      onDismiss(toast.id);
    }, remainingTimeRef.current);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [paused, toast.id, toast.duration, onDismiss]);

  const type = toast.type || 'default';
  const isAssertive = type === 'danger';
  const run = async (act: () => unknown) => {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    try {
      await act();
    } catch (error) {
      const disabledMessage = formatAddonDisabledToast(error, (key, params) => t(key as TranslationKey, params));
      showToast({
        message: disabledMessage ?? t('feedbackActionFailed'),
        type: disabledMessage ? 'warning' : 'danger',
      });
    } finally {
      actionPending.current = false;
      setBusy(false);
      onDismiss(toast.id);
    }
  };

  if (toast.wide) {
    const { detail, link, second, quiet, progress, mark } = toast.wide;
    const button = 'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-border-hover bg-surface-raised px-3.5 text-base font-bold text-text hover:bg-text/5 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50';
    return (
      <div
        role={isAssertive ? 'alert' : 'status'}
        data-feedback-toast data-wide-message={mark ?? ''}
        onFocus={() => setPaused(true)}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="pointer-events-auto flex w-full flex-col gap-3 rounded-[18px] border border-border-hover bg-surface-raised py-[18px] pe-3 ps-5 font-sans text-text shadow-xl animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
      >
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 sm:flex-nowrap">
          <span className="shrink-0 [&>svg]:size-6.5">{type === 'default' ? <CheckCircle className="text-primary-text" aria-hidden="true" /> : iconMap[type]}</span>
          <div className="min-w-0 flex-1">
            <p className="break-words text-[17px] font-bold leading-snug">{toast.message}</p>
            {(detail || link) && <p className="mt-0.5 break-words text-sm leading-normal text-text-muted">{detail}{link && <>{' '}<button type="button" disabled={busy} onClick={() => void run(link.onClick)} className="cursor-pointer font-bold text-primary-text underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-focus">{link.label}</button></>}</p>}
          </div>
          {toast.action && <button type="button" data-message-action disabled={busy} onClick={() => void run(toast.action!.onClick)} className={button}>{toast.action.icon}{toast.action.label}</button>}
          {second && <button type="button" data-message-second disabled={busy} onClick={() => void run(second.onClick)} className={button.replace('border-border-hover bg-surface-raised', 'border-primary bg-primary').replace('text-text hover:bg-text/5', 'text-primary-contrast hover:opacity-95')}>{second.icon}{second.label}</button>}
          {quiet && <button type="button" data-message-quiet disabled={busy} onClick={() => void run(quiet.onClick)} className="min-h-11 shrink-0 cursor-pointer rounded-xl px-3 text-base font-bold text-text hover:bg-text/5 focus-visible:outline-2 focus-visible:outline-focus">{quiet.label}</button>}
          <button type="button" onClick={() => onDismiss(toast.id)} aria-label={t('close')} title={t('close')} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" aria-hidden="true" /></button>
        </div>
        {progress !== undefined && <span role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label={typeof toast.message === 'string' ? toast.message : undefined} className="me-2 block h-1.5 overflow-hidden rounded-full bg-text/12"><span className="block h-full rounded-full bg-primary-text transition-[width] motion-reduce:transition-none" style={{ width: `${Math.max(3, progress * 100)}%` }} /></span>}
      </div>
    );
  }

  return (
    <div
      role={isAssertive ? 'alert' : 'status'}
      aria-live={isAssertive ? 'assertive' : 'polite'}
      data-feedback-toast
      onFocus={() => setPaused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="flex items-center gap-3 p-3.5 bg-surface border border-border rounded-xl shadow-lg text-text font-sans text-xs min-w-0 w-full max-w-md pointer-events-auto transition-all animate-in fade-in slide-in-from-bottom-2"
    >
      <span className="shrink-0">{iconMap[type]}</span>
      <div className="flex-1 min-w-0 font-medium leading-relaxed">
        {toast.message}
      </div>

      {toast.action && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(toast.action!.onClick)}
          className="shrink-0 font-bold text-primary-text hover:underline px-2 py-1 rounded focus-visible:outline-2 focus-visible:outline-focus cursor-pointer"
        >
          {toast.action.label}
        </button>
      )}

      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={t('close')}
        title={t('close')}
        className="shrink-0 p-1 rounded-md text-text-muted hover:text-text hover:bg-canvas transition-colors focus-visible:outline-2 focus-visible:outline-focus cursor-pointer"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { dir, t } = useThemeLanguage();
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const normalizeOptions = useCallback((options: ToastOptions): ToastOptions => {
    if (typeof options.message !== 'string') return options;
    const mapped = formatAddonDisabledToast(options.message, (key, params) => t(key as TranslationKey, params));
    if (!mapped) return options;
    return {
      ...options,
      message: mapped,
      type: options.type === 'danger' ? 'warning' : (options.type ?? 'warning'),
    };
  }, [t]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const updateToast = useCallback((id: string, options: ToastOptions) => {
    const normalized = normalizeOptions(options);
    setToasts(previous => previous.map(toast => toast.id === id ? { ...toast, ...normalized } : toast));
  }, [normalizeOptions]);

  const showToast = useCallback((options: ToastOptions): string => {
    const normalized = normalizeOptions(options);
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newToast: ToastItem = {
      ...normalized,
      id,
      createdAt: Date.now(),
    };
    setToasts((prev) => [...prev.slice(-2), newToast]);
    return id;
  }, [normalizeOptions]);

  return (
    <ToastContext.Provider value={{ showToast, dismissToast, updateToast }}>
      {children}
      {/* Toast live region container */}
      <div
        dir={dir}
        style={{ bottom: 'calc(2.25rem + var(--toast-lift, 0px))' }}
        className="fixed start-4 end-4 z-[10000] flex flex-col gap-2 pointer-events-none sm:end-auto sm:w-96"
      >
        {toasts.filter(toast => !toast.wide).map((toast) => (
          <SingleToast key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
      {toasts.some(toast => toast.wide) && <div dir={dir} className="pointer-events-none fixed inset-x-4 bottom-10 z-[10000] mx-auto flex max-w-[640px] flex-col gap-2">
        {toasts.filter(toast => toast.wide).map(toast => <SingleToast key={toast.id} toast={toast} onDismiss={dismissToast} />)}
      </div>}
    </ToastContext.Provider>
  );
};
