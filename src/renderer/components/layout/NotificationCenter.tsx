'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellOff, BookOpenText, CalendarCheck, Layers, MoonStar, Puzzle, Rss, Settings2, VolumeX, X, type LucideIcon } from 'lucide-react';
import { useTabView, useThemeLanguage, useWorkspaceOverlayActions, useWorkspaceShellFlags } from '../context/WorkspaceContext';
import { WIRD_RING_EVENT, khatmahStats } from '../../../shared/khatmah';
import { PRAYER_LABELS, formatPrayerTimeLocalized } from '../../../shared/athan-calculator';
import type { PrayerName } from '../../../shared/types/athan';
import { openQuranPage } from '../../utils/quran-navigation';
import { Button, Sheet } from '../ui';
import { useAddons } from '../features/useAddons';
import type { NotificationRecord } from '../../../shared/notifications';
import { groupNotifications, isUnread, notificationPast, notificationSource, notificationSourceEnabled, type NotificationSource, type NotificationsAPI } from '../../../shared/notification-sources';
import type { TranslationKey } from '../../translations';
import { NOTIFICATION_PREFERENCES_EVENT, NOTIFICATION_PREFERENCES_SETTING, defaultNotificationPreferences, normalizeNotificationPreferences, playsSound, showsPopup, type NotificationPreferences } from '../../../shared/notification-preferences';

/** The first page still to read of the plan a notice is about. */
async function openWirdPage(id: string): Promise<void> {
  const result = await window.electronAPI.quran.khatmahList();
  const plan = result.ok ? result.data.plans.find(item => item.id === id) : undefined;
  const page = plan && khatmahStats(plan).todayPages[0];
  if (page) openQuranPage({ script: plan.script, layout: plan.layout, page, khatmah: plan.id });
}

export const NOTIFICATION_SNOOZE_EVENT = 'baglib:notification-snooze';
/** KEY-599: a new notification's pop-up hides itself after this long by default (KEY-603: 5, 8 or 12 s in Settings). */
export const NOTIFICATION_POPUP_MS = 5000;
/** KEY-603: fired each time a pop-up plays its sound (the tone itself, or the system sound). */
export const NOTIFICATION_SOUND_EVENT = 'baglib:notification-sound';
const POPUP_LIMIT = 3;
const GROUP_PREVIEW = 3;

export const SOURCE_ICON: Record<NotificationSource, LucideIcon> = {
  tasks: CalendarCheck, athan: MoonStar, quran: BookOpenText, feed: Rss, extensions: Puzzle, cards: Layers, other: Bell,
};
export const SOURCE_LABEL: Record<NotificationSource, TranslationKey> = {
  tasks: 'notificationSourceTasks', athan: 'notificationSourceAthan', quran: 'notificationSourceQuran', feed: 'notificationSourceFeed',
  extensions: 'notificationSourceExtensions', cards: 'notificationSourceCards', other: 'notificationSourceOther',
};

interface Popup { id: string; record: NotificationRecord | null; missed?: number }
interface StoreState { records: NotificationRecord[]; seenAt: string | null; open: boolean; popups: Popup[]; openedSeenAt: string | null; prefs: NotificationPreferences }

/** One store for the bell, the launcher badge, the center and the pop-ups, wherever they are mounted. */
let state: StoreState = { records: [], seenAt: null, open: false, popups: [], openedSeenAt: null, prefs: defaultNotificationPreferences() };
const listeners = new Set<() => void>();
function setState(next: Partial<StoreState>): void { state = { ...state, ...next }; for (const listener of listeners) listener(); }
function subscribe(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
const api = (): NotificationsAPI | undefined => (typeof window === 'undefined' ? undefined : window.electronAPI?.notifications);

/** KEY-603: Settings > Notifications, with the older Prayer times focus choice as the fallback for prayer times. */
export async function loadNotificationPreferences(): Promise<NotificationPreferences> {
  const settings = typeof window === 'undefined' ? undefined : window.electronAPI?.settings;
  if (!settings) return defaultNotificationPreferences();
  const [raw, athan] = await Promise.all([settings.get(NOTIFICATION_PREFERENCES_SETTING), settings.get('athan.settings.v1')]);
  return normalizeNotificationPreferences(raw, athan as Parameters<typeof normalizeNotificationPreferences>[1]);
}
/** A short, plain alert tone (one soft note, no melody) or the operating system's own alert sound. */
export function playNotificationSound(prefs: Pick<NotificationPreferences, 'tone' | 'volume'>): void {
  if (prefs.tone === 'none' || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(NOTIFICATION_SOUND_EVENT, { detail: prefs.tone }));
  if (prefs.tone === 'system') { void api()?.systemSound().catch(() => {}); return; }
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    oscillator.type = 'sine';
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.35 * prefs.volume), now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => { void context.close(); };
    oscillator.start(now);
    oscillator.stop(now + 0.45);
  } catch { /* no audio device: the pop-up still shows */ }
}
const focusPopup = (popup: Popup, prefs: NotificationPreferences) => !!popup.record && showsPopup(prefs, notificationSource(popup.record), true);

/** Opening keeps the seen time from before, so this visit still shows what was new. */
export function openNotificationCenter(): void { if (!state.open) setState({ open: true, popups: [], openedSeenAt: state.seenAt }); }
function useNotificationStore(): StoreState { return useSyncExternalStore(subscribe, () => state, () => state); }

/** Visible, unread notifications for the bell and the launcher badge. */
export function useUnreadNotificationCount(): number {
  const { records, seenAt } = useNotificationStore();
  const { isEnabled } = useAddons();
  return useMemo(() => records.filter(record => isUnread(record, seenAt) && !notificationPast(record) && notificationSourceEnabled(record, isEnabled)).length, [records, seenAt, isEnabled]);
}

export function NotificationBadge({ count, className = '' }: { count: number; className?: string }) {
  const { lang } = useThemeLanguage();
  if (count <= 0) return null;
  return <span data-notification-badge={count} aria-hidden="true" className={`pointer-events-none grid min-w-4 place-items-center rounded-full bg-danger-fill px-1 text-[10px] font-bold leading-4 text-white tabular-nums shadow-sm ${className}`}>{count > 99 ? (99).toLocaleString(lang) + '+' : count.toLocaleString(lang)}</span>;
}

/** The bell in the side navigation (the app launcher panel). */
export function NotificationBell({ onOpen }: { onOpen?: () => void }) {
  const { t } = useThemeLanguage();
  const { isZenMode } = useWorkspaceShellFlags();
  const unread = useUnreadNotificationCount();
  const label = unread ? t('notificationBellUnread', { count: unread }) : t('notificationsTitle');
  const Icon = isZenMode ? BellOff : Bell;
  return <button type="button" data-notification-history-open data-notification-bell aria-label={label} title={label} onClick={() => { onOpen?.(); openNotificationCenter(); }}
    className="relative shrink-0 cursor-pointer rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus">
    <Icon className="size-4.5" aria-hidden="true" />
    <NotificationBadge count={unread} className="absolute -top-0.5 -end-0.5" />
  </button>;
}

function relativeTime(iso: string, lang: string): string {
  const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000);
  const format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
  const abs = Math.abs(seconds);
  if (abs < 60) return format.format(0, 'second');
  if (abs < 3600) return format.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return format.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 7) return format.format(Math.round(seconds / 86400), 'day');
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export interface AthanAudioOverlayProps {
  isPlaying: boolean;
  audioFailed: boolean;
  prayer?: PrayerName | null;
  scheduledTime?: string | null;
  timeFormat?: '12h' | '24h';
  onStop: () => void;
  onRetry: () => void;
}

function PopupCard({
  popup,
  durationMs,
  onDismiss,
  onOpen,
  athanAudio,
}: {
  popup: Popup;
  durationMs: number;
  onDismiss: (id: string) => void;
  onOpen: (popup: Popup) => void;
  athanAudio?: AthanAudioOverlayProps;
}) {
  const { t, lang } = useThemeLanguage();
  const [hovered, setPaused] = useState(false);
  const [away, setAway] = useState(() => typeof document !== 'undefined' && (document.hidden || !document.hasFocus()));
  const showAthanControls = Boolean(
    athanAudio &&
      (athanAudio.isPlaying || athanAudio.audioFailed) &&
      popup.record?.kind === 'prayer' &&
      !popup.record.key.includes(':pre-reminder'),
  );
  const paused = hovered || away || showAthanControls;
  const [leaving, setLeaving] = useState(false);
  const remaining = useRef(durationMs);
  // While BagLib is in the background the five seconds wait, so a pop-up is not missed.
  useEffect(() => {
    const update = () => setAway(document.hidden || !document.hasFocus());
    window.addEventListener('focus', update); window.addEventListener('blur', update); document.addEventListener('visibilitychange', update);
    return () => { window.removeEventListener('focus', update); window.removeEventListener('blur', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  const startedAt = useRef(0);
  const leave = useCallback(() => {
    setLeaving(true);
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => onDismiss(popup.id), reduced ? 0 : 180);
  }, [onDismiss, popup.id]);
  useEffect(() => {
    if (paused || leaving) return;
    startedAt.current = Date.now();
    const timer = window.setTimeout(leave, remaining.current);
    return () => { window.clearTimeout(timer); remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current)); };
  }, [paused, leaving, leave]);
  const source = popup.record ? notificationSource(popup.record) : 'other';
  const Icon = popup.record ? SOURCE_ICON[source] : BellOff;
  const title = popup.record ? popup.record.title : t('notificationMissedWhileFocused', { count: popup.missed ?? 0 });
  return <div role="status" data-notification-popup={popup.record?.id ?? 'missed'} data-notification-source={popup.record ? source : 'missed'} data-leaving={leaving || undefined}
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
    onFocus={() => setPaused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); leave(); } }}
    className="notification-popup pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-2xl border border-subtle bg-surface-raised p-3 text-start text-main shadow-2xl">
    <div className="min-w-0 flex-1">
      <button type="button" data-notification-popup-open onClick={() => onOpen(popup)} className="flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-focus">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-text"><Icon className="size-4" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1 leading-relaxed">
          <span className="flex items-center gap-2 text-[11px] text-muted">
            <span className="font-semibold">{t(popup.record ? SOURCE_LABEL[source] : 'notificationsTitle')}</span>
            {popup.record && <time dateTime={popup.record.createdAt}>{relativeTime(popup.record.createdAt, lang)}</time>}
          </span>
          <span dir="auto" className="block break-words text-sm font-semibold">{title}</span>
          {popup.record?.body && <span dir="auto" className="line-clamp-2 block break-words text-xs text-muted">{popup.record.body}</span>}
        </span>
      </button>
      {showAthanControls && athanAudio && (
        <div className="mt-2.5 ps-11 flex flex-wrap items-center gap-2">
          {athanAudio.audioFailed && (
            <p className="w-full text-xs text-danger">{t('athanPlaybackFailed')}</p>
          )}
          <Button
            type="button"
            size="sm"
            variant="primary"
            data-athan-stop-button
            onClick={() => {
              athanAudio.onStop();
              leave();
            }}
          >
            <VolumeX className="size-3.5" aria-hidden="true" />
            {t('athanStopAudio')}
          </Button>
          {athanAudio.audioFailed && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-athan-retry-button
              onClick={athanAudio.onRetry}
            >
              {t('athanRetryAudio')}
            </Button>
          )}
        </div>
      )}
    </div>
    <button type="button" data-notification-popup-close onClick={leave} aria-label={t('close')} title={t('close')}
      className="shrink-0 cursor-pointer rounded-md p-1 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><X className="size-3.5" aria-hidden="true" /></button>
    {/* The bar shows the five seconds running out; it stops while the pop-up is hovered, focused, or playing the athan. */}
    {!showAthanControls && (
      <span aria-hidden="true" className="notification-popup-timer absolute bottom-0 start-0 h-0.5 w-full bg-primary-text/50" style={{ animationDuration: `${durationMs}ms`, animationPlayState: paused ? 'paused' : 'running' }} />
    )}
  </div>;
}

/** Mounted once in the app layout: wires the main-process feed, the pop-ups and the center sheet. */
export function NotificationCenter({ athanAudio }: { athanAudio?: AthanAudioOverlayProps } = {}) {
  const { t, lang, dir } = useThemeLanguage();
  const uiLang: 'ar' | 'en' = lang === 'ar' ? 'ar' : 'en';
  const { isZenMode } = useWorkspaceShellFlags();
  const { toggleZenMode } = useWorkspaceOverlayActions();
  const { setViewMode } = useTabView();
  const { isEnabled, loaded } = useAddons();
  const { records, open, popups, openedSeenAt, prefs } = useNotificationStore();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<NotificationSource | 'all'>('all');
  const [expanded, setExpanded] = useState<Partial<Record<NotificationSource, boolean>>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [audioCardDismissed, setAudioCardDismissed] = useState(false);
  const athanActive = Boolean(athanAudio && (athanAudio.isPlaying || athanAudio.audioFailed));
  const prevAthanActive = useRef(false);
  useEffect(() => {
    if (athanActive && !prevAthanActive.current) {
      setAudioCardDismissed(false);
    }
    prevAthanActive.current = athanActive;
  }, [athanActive]);
  const zen = useRef(isZenMode);
  const focusStartedAt = useRef<string | null>(null);
  useEffect(() => { zen.current = isZenMode; }, [isZenMode]);

  const visible = useMemo(() => records.filter(record => notificationSourceEnabled(record, isEnabled) && !notificationPast(record)), [records, isEnabled, open]);
  const reload = useCallback(() => {
    const bridge = api();
    if (!bridge) return;
    void bridge.history().then(next => setState({ records: next })).catch(() => setFailed(true));
  }, []);

  // Focus (zen) mode and the language reach the main process whatever add-ons are on.
  useEffect(() => {
    void api()?.setContext({ focused: isZenMode, language: lang }).catch(() => setFailed(true));
  }, [isZenMode, lang]);

  useEffect(() => {
    const bridge = api();
    if (!bridge) return;
    reload();
    void bridge.seenAt().then(at => setState({ seenAt: at })).catch(() => {});
    const received = bridge.onReceived(record => {
      const rest = state.records.filter(item => item.id !== record.id);
      setState({ records: [record, ...rest] });
      // Pop-ups only for a record that arrived loudly with the center closed, and only as Settings > Notifications
      // allows for its source (KEY-603). In focus mode only a source the user let through arrives as 'new'.
      if (record.status !== 'new' || state.open) return;
      const source = notificationSource(record);
      if (!showsPopup(state.prefs, source, zen.current)) return;
      // The wird's own button is on screen: it rings, and nothing covers the page (QRN-12).
      if (record.kind === 'khatmah' && document.querySelector('[data-quran-wird]')?.getClientRects().length) {
        window.dispatchEvent(new Event(WIRD_RING_EVENT));
        if (playsSound(state.prefs, source, zen.current)) playNotificationSound(state.prefs);
        return;
      }
      setState({ popups: [{ id: `${record.id}:${Date.now()}`, record }, ...state.popups.filter(popup => popup.record?.id !== record.id)].slice(0, POPUP_LIMIT) });
      if (playsSound(state.prefs, source, zen.current)) playNotificationSound(state.prefs);
    });
    const opened = bridge.onOpen(record => {
      if (record.taskId) {
        sessionStorage.setItem('baglib.planner.open-task', record.taskId);
        window.dispatchEvent(new CustomEvent('baglib:open-task', { detail: record.taskId }));
      }
      setState({ open: false });
      if (record.target === 'extensions') window.dispatchEvent(new CustomEvent('baglib:open-settings-panel', { detail: 'browserExtensions' }));
      else if (record.target === 'storage') window.dispatchEvent(new CustomEvent('baglib:open-settings-panel', { detail: 'appStorage' }));
      else setViewMode(record.target);
      if (record.kind === 'khatmah') void openWirdPage(record.key.split(':')[2]).catch(() => {});
    });
    const loadPrefs = () => { void loadNotificationPreferences().then(next => setState({ prefs: next })).catch(() => {}); };
    loadPrefs();
    window.addEventListener(NOTIFICATION_PREFERENCES_EVENT, loadPrefs);
    return () => { received(); opened(); window.removeEventListener(NOTIFICATION_PREFERENCES_EVENT, loadPrefs); };
  }, [reload, setViewMode]);

  // An add-on turned on or off changes what the main process lets through.
  useEffect(() => { if (loaded) reload(); }, [loaded, isEnabled, reload]);

  // Leaving focus mode: one quiet summary of what arrived meanwhile, instead of a burst of pop-ups.
  useEffect(() => {
    if (isZenMode) { focusStartedAt.current = new Date().toISOString(); return; }
    const since = focusStartedAt.current;
    focusStartedAt.current = null;
    if (!since) return;
    const missed = state.records.filter(record => record.status === 'suppressed' && record.createdAt >= since && notificationSourceEnabled(record, isEnabled)).length;
    if (missed > 0 && !state.open) setState({ popups: [{ id: `missed:${Date.now()}`, record: null, missed }, ...state.popups].slice(0, POPUP_LIMIT) });
  }, [isZenMode, isEnabled]);

  // Focus mode hides any pop-up that is still on screen.
  useEffect(() => { if (isZenMode && state.popups.length) setState({ popups: state.popups.filter(popup => focusPopup(popup, state.prefs)) }); }, [isZenMode]);

  // Opening the center marks everything seen; the unread dots keep the state from before opening.
  useEffect(() => {
    if (!open) return;
    void api()?.markSeen().then(at => setState({ seenAt: at })).catch(() => {});
  }, [open]);
  const closeCenter = () => { setState({ open: false }); setFilter('all'); setExpanded({}); setConfirmClear(false); };

  const dismissPopup = useCallback((id: string) => setState({ popups: state.popups.filter(popup => popup.id !== id) }), []);
  const openPopup = useCallback((popup: Popup) => {
    dismissPopup(popup.id);
    if (popup.record) void api()?.action(popup.record.id, 'open').catch(() => setFailed(true));
    else openNotificationCenter();
  }, [dismissPopup]);

  const act = async (record: NotificationRecord, action: 'snooze' | 'done' | 'open') => {
    const bridge = api();
    if (!bridge) return;
    setBusy(true); setFailed(false);
    try {
      setState({ records: await bridge.action(record.id, action) });
      if (action === 'snooze' && ['prayer', 'dhikr', 'wird'].includes(record.kind)) {
        window.dispatchEvent(new Event(NOTIFICATION_SNOOZE_EVENT));
        setState({ open: false });
      }
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };
  const clear = async (source?: NotificationSource) => {
    const bridge = api();
    if (!bridge) return;
    setBusy(true); setFailed(false);
    try { setState({ records: await bridge.clear(source) }); if (source) setFilter('all'); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };

  const groups = groupNotifications(visible);
  const shown = filter === 'all' ? groups : groups.filter(group => group.source === filter);
  const unreadIn = (list: NotificationRecord[]) => list.filter(record => isUnread(record, openedSeenAt)).length;
  const timeFormat = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const statusKey = (status: NotificationRecord['status']): TranslationKey => status === 'done' ? 'notificationCompleted' : status === 'snoozed' ? 'notificationSnoozed' : 'notificationSuppressed';
  const chip = (active: boolean) => `inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-relaxed focus-visible:outline-2 focus-visible:outline-focus ${active ? 'border-primary-text/40 bg-primary/10 text-primary-text' : 'border-subtle text-muted hover:bg-canvas hover:text-main'}`;

  const visiblePopups = popups.filter(popup => !isZenMode || focusPopup(popup, prefs));
  const hasPrayerAthanPopup = visiblePopups.some(
    popup => popup.record?.kind === 'prayer' && !popup.record.key.includes(':pre-reminder'),
  );
  const showStandaloneAthanCard = athanActive && !hasPrayerAthanPopup && !audioCardDismissed;
  const standaloneTitle = athanAudio?.prayer
    ? t('notificationPrayer', { prayer: PRAYER_LABELS[athanAudio.prayer][uiLang] })
    : t('notificationSourceAthan');
  const standaloneTime = athanAudio?.scheduledTime
    ? formatPrayerTimeLocalized(athanAudio.scheduledTime, athanAudio.timeFormat, uiLang)
    : '';

  return <>
    {/* The live region stays mounted (empty) so screen readers hear the first pop-up too. */}
    {typeof document !== 'undefined' && createPortal(
      <section dir={dir} aria-label={t('notificationPopupRegion')} aria-live="polite" aria-relevant="additions" data-notification-popups
        className="pointer-events-none fixed start-2 top-[3.25rem] z-[9500] flex w-[22rem] max-w-[calc(100vw-1rem)] flex-col gap-2">
        {visiblePopups.map(popup => <PopupCard key={popup.id} popup={popup} durationMs={prefs.popupSeconds * 1000} onDismiss={dismissPopup} onOpen={openPopup} athanAudio={athanAudio} />)}
        {showStandaloneAthanCard && athanAudio && (
          <div
            role="status"
            data-athan-audio-popup
            className="notification-popup pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-2xl border border-subtle bg-surface-raised p-3 text-start text-main shadow-2xl"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-text">
                  <MoonStar className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 leading-relaxed">
                  <p dir="auto" className="break-words text-sm font-semibold">{standaloneTitle}</p>
                  {standaloneTime && <p dir="auto" className="text-xs text-muted tabular-nums">{standaloneTime}</p>}
                  {athanAudio.audioFailed && <p className="mt-1 text-xs text-danger">{t('athanPlaybackFailed')}</p>}
                </div>
              </div>
              <div className="mt-2.5 ps-11 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  data-athan-stop-button
                  onClick={athanAudio.onStop}
                >
                  <VolumeX className="size-3.5" aria-hidden="true" />
                  {t('athanStopAudio')}
                </Button>
                {athanAudio.audioFailed && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    data-athan-retry-button
                    onClick={athanAudio.onRetry}
                  >
                    {t('athanRetryAudio')}
                  </Button>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAudioCardDismissed(true)}
              aria-label={t('close')}
              title={t('close')}
              className="shrink-0 cursor-pointer rounded-md p-1 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>, document.body)}
    {open && typeof document !== 'undefined' && createPortal(<Sheet open={open} side="start" onClose={closeCenter} title={t('notificationsTitle')}>
      <div dir={dir} className="space-y-4 text-start leading-loose" data-notification-history data-notification-focus={isZenMode || undefined}>
        {athanActive && athanAudio && (
          <div data-athan-sheet-controls className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-primary/5 p-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{standaloneTitle}</p>
              {athanAudio.audioFailed && <p className="text-xs text-danger">{t('athanPlaybackFailed')}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button type="button" size="sm" variant="primary" data-athan-stop-button onClick={athanAudio.onStop}>
                <VolumeX className="size-3.5" aria-hidden="true" />
                {t('athanStopAudio')}
              </Button>
              {athanAudio.audioFailed && (
                <Button type="button" size="sm" variant="secondary" data-athan-retry-button onClick={athanAudio.onRetry}>
                  {t('athanRetryAudio')}
                </Button>
              )}
            </div>
          </div>
        )}
        <button type="button" role="switch" aria-checked={isZenMode} data-focus-mode onClick={toggleZenMode}
          className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl border p-3 text-start focus-visible:outline-2 focus-visible:outline-focus ${isZenMode ? 'border-primary-text/40 bg-primary/10' : 'border-subtle hover:bg-canvas'}`}>
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-text"><BellOff className="size-4.5" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1 leading-relaxed"><span className="block text-sm font-bold">{t('focusMode')}</span><span className="block text-xs text-muted">{t(isZenMode ? 'notificationFocusOn' : 'focusModeAbout')}</span></span>
          <span aria-hidden="true" className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${isZenMode ? 'bg-primary' : 'bg-border'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-[inset-inline-start] ${isZenMode ? 'start-[1.125rem]' : 'start-0.5'}`} /></span>
        </button>
        <button type="button" data-notification-settings onClick={() => { closeCenter(); window.dispatchEvent(new CustomEvent('baglib:open-settings-panel', { detail: 'notifications' })); }}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus">
          <Settings2 className="size-3.5" aria-hidden="true" />{t('notificationPrefsOpen')}
        </button>
        {failed && <p role="alert">{t('studyActionFailed')}</p>}
        {!visible.length && <p className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted"><Bell className="size-8 opacity-40" aria-hidden="true" />{t('notificationEmpty')}</p>}
        {visible.length > 0 && <div className="flex items-start gap-2">
          <div role="toolbar" aria-label={t('notificationFilterLabel')} className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            <button type="button" data-notification-filter="all" aria-pressed={filter === 'all'} className={chip(filter === 'all')} onClick={() => setFilter('all')}>{t('notificationFilterAll')}</button>
            {groups.map(group => {
              const Icon = SOURCE_ICON[group.source];
              const unread = unreadIn(group.records);
              return <button key={group.source} type="button" data-notification-filter={group.source} aria-pressed={filter === group.source} className={chip(filter === group.source)} onClick={() => setFilter(group.source)}>
                <Icon className="size-3.5" aria-hidden="true" />{t(SOURCE_LABEL[group.source])}
                <span className="tabular-nums opacity-70">{(unread || group.records.length).toLocaleString(lang)}</span>
              </button>;
            })}
          </div>
          <Button size="sm" variant={confirmClear ? 'danger' : 'ghost'} disabled={busy} data-notification-clear="all" data-confirm={confirmClear || undefined}
            onClick={() => { if (!confirmClear) { setConfirmClear(true); return; } setConfirmClear(false); void clear(); }} onBlur={() => setConfirmClear(false)}>
            {t(confirmClear ? 'notificationClearAllConfirm' : 'notificationClearAll')}</Button>
        </div>}
        {shown.map(group => {
          const Icon = SOURCE_ICON[group.source];
          const label = t(SOURCE_LABEL[group.source]);
          const unread = unreadIn(group.records);
          const all = expanded[group.source] || filter !== 'all';
          const list = all ? group.records : group.records.slice(0, GROUP_PREVIEW);
          return <section key={group.source} data-notification-group={group.source} aria-label={label} className="space-y-2">
            <header className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary-text"><Icon className="size-4" aria-hidden="true" /></span>
              <h3 className="min-w-0 flex-1 truncate text-sm font-bold">{label}</h3>
              {unread > 0 && <span className="rounded-full bg-primary/10 px-2 text-[11px] font-semibold text-primary-text">{t('notificationUnreadCount', { count: unread.toLocaleString(lang) })}</span>}
              <button type="button" disabled={busy} data-notification-clear={group.source} aria-label={`${t('notificationClearGroup')}: ${label}`} onClick={() => void clear(group.source)} className="shrink-0 cursor-pointer rounded-md px-1.5 text-xs text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50">{t('notificationClearGroup')}</button>
            </header>
            {list.map(record => {
              const fresh = isUnread(record, openedSeenAt);
              return <article key={record.id} data-notification-id={record.id} data-notification-status={record.status} data-notification-unread={fresh || undefined} className={`relative space-y-1.5 rounded-xl border p-3 ${fresh ? 'border-primary-text/30 bg-primary/5' : 'border-subtle'}`}>
                {fresh && <span aria-hidden="true" className="absolute top-3.5 end-3 size-2 rounded-full bg-primary-text" />}
                <h4 dir="auto" className="break-words pe-4 text-sm font-semibold">{record.title}</h4>
                {record.body && <p dir="auto" className="break-words text-sm text-muted">{record.body}</p>}
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                  <time dateTime={record.createdAt} title={timeFormat.format(new Date(record.createdAt))}>{relativeTime(record.createdAt, lang)}</time>
                  {record.status !== 'new' && <span>· {t(statusKey(record.status))}</span>}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" disabled={busy} data-notification-action="open" onClick={() => void act(record, 'open')}>{t('notificationOpen')}</Button>
                  <Button size="sm" variant="secondary" disabled={busy || record.status === 'done'} data-notification-action="snooze" onClick={() => void act(record, 'snooze')}>{t('notificationSnooze')}</Button>
                  <Button size="sm" variant="secondary" disabled={busy || record.status === 'done'} data-notification-action="done" onClick={() => void act(record, 'done')}>{t('notificationDone')}</Button>
                </div>
              </article>;
            })}
            {!all && group.records.length > GROUP_PREVIEW && <button type="button" data-notification-more={group.source} onClick={() => setExpanded({ ...expanded, [group.source]: true })} className="w-full cursor-pointer rounded-lg py-1 text-xs font-semibold text-primary-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus">{t('notificationShowMore', { count: (group.records.length - GROUP_PREVIEW).toLocaleString(lang) })}</button>}
          </section>;
        })}
      </div>
    </Sheet>, document.body)}
  </>;
}
