'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoonStar, Settings2, VolumeX, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import { PRAYER_LABELS, formatPrayerTimeLocalized } from '../../../shared/athan-calculator';
import { NOTIFICATION_PREFERENCES_EVENT } from '../../../shared/notification-preferences';
import { ATHAN_STOP_EVENT, type LockStatus } from '../../../shared/quiet-times';
import { formatLibraryNumber } from '../../utils/book-count';

const openNotificationSettings = () => window.dispatchEvent(new CustomEvent('baglib:open-settings-panel', { detail: 'notifications' }));

/**
 * KEY-606: covers BagLib during a prayer-time lock or a quiet time with "lock the app", in every window. What lies
 * behind cannot be clicked, focused or driven by shortcuts. "Bypass now" is offered only when the user allows it.
 */
export function QuietLockGate() {
  const { t, lang, dir } = useThemeLanguage();
  const uiLang: 'ar' | 'en' = lang === 'ar' ? 'ar' : 'en';
  const [status, setStatus] = useState<LockStatus | null>(null);
  const [timeFormat, setTimeFormat] = useState<'12h' | '24h'>('12h');
  const [failed, setFailed] = useState(false);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const cover = useRef<HTMLDivElement>(null);
  const locked = !!status?.lock && !status.bypassed;

  const refresh = useCallback(() => { void window.electronAPI?.notifications?.lockState().then(setStatus).catch(() => {}); }, []);
  useEffect(() => {
    const api = window.electronAPI?.notifications;
    if (!api?.lockState) return;
    refresh();
    const off = api.onLockChanged(setStatus);
    window.addEventListener(NOTIFICATION_PREFERENCES_EVENT, refresh);
    return () => { off(); window.removeEventListener(NOTIFICATION_PREFERENCES_EVENT, refresh); };
  }, [refresh]);

  // PRA-10: match Home's hour format (12h default or user's 24h choice) without ever triggering audio.
  useEffect(() => {
    let alive = true;
    const readFormat = () => {
      const athanApi = window.electronAPI?.athan;
      if (athanApi?.getState) {
        void athanApi.getState().then((snapshot) => {
          if (alive) setTimeFormat(snapshot?.settings?.localization?.timeFormat === '24h' ? '24h' : '12h');
        }).catch(() => {});
        return;
      }
      const settingsApi = window.electronAPI?.settings;
      if (settingsApi?.get) {
        void settingsApi.get('athan.settings.v1').then((raw) => {
          const fmt = (raw as { localization?: { timeFormat?: string } } | null)?.localization?.timeFormat;
          if (alive) setTimeFormat(fmt === '24h' ? '24h' : '12h');
        }).catch(() => {});
      }
    };
    readFormat();
    const offAthan = window.electronAPI?.athan?.onStateChanged?.((snapshot) => {
      if (alive) setTimeFormat(snapshot?.settings?.localization?.timeFormat === '24h' ? '24h' : '12h');
    });
    return () => {
      alive = false;
      offAthan?.();
    };
  }, []);

  useEffect(() => {
    if (!locked) return;
    const hidden = new Map<HTMLElement, boolean>();
    const close = () => {
      for (const child of document.body.children) {
        // The PIN lock (KEY-500) stays usable above this one.
        if (child instanceof HTMLElement && child !== cover.current && !child.contains(cover.current) && !child.querySelector('[data-app-lock]') && !child.hasAttribute('data-app-lock') && !hidden.has(child)) { hidden.set(child, child.inert); child.inert = true; }
      }
    };
    close();
    const observer = new MutationObserver(close);
    observer.observe(document.body, { childList: true });
    const keys = (event: KeyboardEvent) => {
      if (event.altKey && event.key === 'F4') return;
      const inside = event.target instanceof Node && !!cover.current?.contains(event.target);
      if (inside && (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', keys, true);
    return () => { observer.disconnect(); window.removeEventListener('keydown', keys, true); for (const [element, inert] of hidden) element.inert = inert; };
  }, [locked]);

  if (typeof document === 'undefined' || !status?.lock) return null;
  const lock = status.lock;
  const prayer = lock.prayer ? PRAYER_LABELS[lock.prayer][lang] : '';
  const bypass = async () => {
    setFailed(false);
    try { const next = await window.electronAPI!.notifications.lockBypass(); setStatus(next); setNoteFor(lock.key); }
    catch { setFailed(true); }
  };

  // After a bypass: a gentle note, once, with the way to make the lock unbreakable.
  if (status.bypassed) {
    if (noteFor !== lock.key) return null;
    return createPortal(<div dir={dir} role="status" data-quiet-lock-note className="fixed bottom-12 start-4 z-[9600] flex max-w-sm items-start gap-3 rounded-2xl border border-subtle bg-surface-raised p-3 text-start text-sm leading-relaxed text-main shadow-2xl">
      <p className="min-w-0 flex-1">{t('quietLockBypassedNote')}</p>
      <div className="flex shrink-0 flex-col gap-1">
        <Button type="button" size="sm" variant="secondary" data-quiet-lock-settings onClick={() => { setNoteFor(null); openNotificationSettings(); }}><Settings2 className="size-3.5" aria-hidden="true" />{t('quietLockOpenSettings')}</Button>
        <button type="button" aria-label={t('close')} title={t('close')} onClick={() => setNoteFor(null)} className="self-end rounded-md p-1 text-muted hover:bg-canvas hover:text-main"><X className="size-3.5" aria-hidden="true" /></button>
      </div>
    </div>, document.body);
  }

  const title = lock.reason === 'prayer' ? t('quietLockPrayerTitle', { prayer }) : (lock.label?.trim() || t('quietLockQuietTitle'));
  const formattedUntil = formatPrayerTimeLocalized(lock.until, timeFormat, uiLang);
  const formattedMinutesLeft = formatLibraryNumber(lock.minutesLeft, uiLang);
  return createPortal(
    <div ref={cover} dir={dir} data-quiet-lock={lock.reason} role="dialog" aria-modal="true" aria-labelledby="quiet-lock-title"
      className="fixed inset-0 z-[2147482000] grid place-items-center bg-canvas/95 p-6 text-center text-main backdrop-blur">
      <div className="flex max-w-md flex-col items-center gap-4 leading-loose">
        <span className="grid size-16 place-items-center rounded-full bg-primary/10 text-primary-text"><MoonStar className="size-8" aria-hidden="true" /></span>
        <h2 id="quiet-lock-title" dir="auto" className="text-2xl font-bold">{title}</h2>
        <p className="text-muted">{t(lock.reason === 'prayer' ? 'quietLockPrayerBody' : 'quietLockQuietBody', { time: formattedUntil })}</p>
        <p data-quiet-lock-left className="text-sm text-muted tabular-nums">{t('quietLockMinutesLeft', { count: formattedMinutesLeft })}</p>
        {lock.reason === 'prayer' && <Button type="button" variant="ghost" data-quiet-lock-stop onClick={() => window.dispatchEvent(new Event(ATHAN_STOP_EVENT))}><VolumeX className="size-4" aria-hidden="true" />{t('athanStopAudio')}</Button>}
        {status.allowBypass
          ? <Button type="button" variant="secondary" data-quiet-lock-bypass onClick={() => void bypass()}>{t('quietLockBypass')}</Button>
          : <p data-quiet-lock-strict className="text-xs text-muted">{t('quietLockNoBypass')}</p>}
        {failed && <p role="alert">{t('studyActionFailed')}</p>}
      </div>
    </div>,
    document.body,
  );
}
