import { BrowserWindow, ipcMain, Notification, shell } from 'electron';
import { settingsRepository } from '../database/repositories/settings.repository';
import { NotificationService } from '../services/notifications';
import type { NotificationRecord } from '../../shared/notifications';
import { quietState, type LockStatus, type QuietState } from '../../shared/quiet-times';
import { NOTIFICATION_PREFERENCES_SETTING, normalizeNotificationPreferences, playsSound, showsPopup, type NotificationPreferences } from '../../shared/notification-preferences';
import { NOTIFICATION_SOURCE_ADDON, NOTIFICATION_SOURCES, notificationSource, notificationSourceEnabled, type NotificationSource } from '../../shared/notification-sources';
import type { AddonId } from '../../shared/addons';
import { prayerClock } from '../../shared/athan-calculator';
import type { AthanSettings, DailyPrayerTimes } from '../../shared/types/athan';
import { translations } from '../../renderer/translations';
import { confirmedQuitCleanup } from '../services/quit-cleanup';

let language: 'ar' | 'en' = 'ar';
const active = new Set<Notification>();
function broadcast(channel: string, record: NotificationRecord): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, record);
  }
}
export function notificationLanguage(): 'ar' | 'en' { return language; }
/** KEY-603: Settings > Notifications, read fresh each time so a change applies to the next notification. */
export function notificationPreferences(): NotificationPreferences {
  return normalizeNotificationPreferences(settingsRepository.get(NOTIFICATION_PREFERENCES_SETTING), settingsRepository.get<AthanSettings>('athan.settings.v1'));
}
export const notificationService = new NotificationService(settingsRepository, {
  deliver(record) {
    // KEY-599: the renderer always hears about a record (badge + center); only a 'new' one may show a pop-up.
    broadcast('notifications:received', record);
    if (record.status !== 'new') return;
    // While a BagLib window has focus the in-app pop-up is enough; the OS banner is for when BagLib is in the background.
    // The wird asks for both: the desktop and the app (set by the user, 2026-12-24).
    if (BrowserWindow.getFocusedWindow() && record.kind !== 'khatmah' && record.kind !== 'wird') return;
    if (!Notification.isSupported()) return;
    const preferences = notificationPreferences();
    const source = notificationSource(record);
    const focused = notificationService.isFocused();
    if (!showsPopup(preferences, source, focused)) return;
    try {
      const text = translations[language];
      const notification = new Notification({ title: record.title, body: record.body, silent: !playsSound(preferences, source, focused),
        actions: [{ type: 'button', text: text.notificationSnooze }, { type: 'button', text: text.notificationDone }],
      });
      active.add(notification);
      notification.once('close', () => active.delete(notification));
      notification.once('failed', () => active.delete(notification));
      notification.on('action', (_event, index) => notificationService.action(record.id, index === 0 ? 'snooze' : 'done'));
      notification.once('click', () => notificationService.action(record.id, 'open'));
      notification.show();
    } catch (error) { console.warn('[baglib:notifications] OS delivery failed', error); }
  },
  open(record) {
    const win = BrowserWindow.getAllWindows().find(candidate => !candidate.isDestroyed());
    if (win?.isMinimized()) win.restore();
    win?.show(); win?.focus();
    broadcast('notifications:open', record);
  },
}, () => {
  // KEY-606: a quiet time or a lock silences everything, with no focus exceptions.
  const state = currentQuiet();
  return !!state.quiet || !!state.lock;
});

/** KEY-606: today's prayer times, given by the Athan IPC once it is registered. */
let prayerTimes: () => DailyPrayerTimes | null = () => null;
export function setPrayerTimesProvider(provider: () => DailyPrayerTimes | null): void { prayerTimes = provider; }
/** Today's prayer times with the time now on their clock, or null when prayer times are off. */
export function prayerClockNow(now = new Date()): { clock: string; times: DailyPrayerTimes } | null {
  if (!addonEnabled('athan')) return null;
  try {
    const times = prayerTimes();
    const athan = settingsRepository.get<AthanSettings>('athan.settings.v1');
    if (!times) return null;
    const zone = athan ? ((athan.locationMode === 'auto' ? athan.autoLocationCache?.timezone : undefined) ?? athan.manualLocation.timezone) : Intl.DateTimeFormat().resolvedOptions().timeZone;
    const clock = prayerClock(now, zone);
    return { clock: `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`, times };
  } catch { return null; }
}
/** Quiet times and locks run on the prayer-times clock (the user's prayer location), like the Athan. */
export function currentQuiet(now = new Date()): QuietState {
  const athan = settingsRepository.get<AthanSettings>('athan.settings.v1');
  const zone = athan ? ((athan.locationMode === 'auto' ? athan.autoLocationCache?.timezone : undefined) ?? athan.manualLocation.timezone) : Intl.DateTimeFormat().resolvedOptions().timeZone;
  const clock = prayerClock(now, zone);
  const date = `${clock.year}-${String(clock.month).padStart(2, '0')}-${String(clock.day).padStart(2, '0')}`;
  let times: DailyPrayerTimes | null = null;
  if (addonEnabled('athan')) { try { times = prayerTimes(); } catch { times = null; } }
  return quietState(date, clock.hour * 60 + clock.minute, notificationPreferences().quiet, times);
}
/** Whether a quiet time (not the prayer-time lock) is on now: the Athan sound waits for it. */
export function inQuietTime(): boolean { return !!currentQuiet().quiet; }

let bypassedKey: string | null = null;
function lockStatus(): LockStatus {
  const { lock } = currentQuiet();
  return { lock, bypassed: !!lock && lock.key === bypassedKey, allowBypass: notificationPreferences().quiet.allowBypass };
}
let lastLock = '';
function broadcastLock(force = false): LockStatus {
  const status = lockStatus();
  const signature = JSON.stringify([status.lock?.key ?? null, status.bypassed, status.allowBypass]);
  if (force || signature !== lastLock) {
    lastLock = signature;
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('notifications:lock-changed', status);
  }
  return status;
}

let addonEnabled: (id: AddonId) => boolean = () => true;
const visible = (records: NotificationRecord[]) => records.filter(record => notificationSourceEnabled(record, addonEnabled));

/** Core channels (never add-on guarded): the center must keep working when any add-on is off. */
export function registerNotificationIpc(addons?: { isEnabled(id: AddonId): boolean }): void {
  if (addons) addonEnabled = id => addons.isEnabled(id);
  notificationService.setSourceFilter(record => notificationSourceEnabled(record, addonEnabled));
  // KEY-601/KEY-603: any source the user let through focus mode (Settings > Notifications) still pops up.
  notificationService.setFocusBreakthrough(record => notificationPreferences().sources[notificationSource(record)].duringFocus !== 'off');
  ipcMain.handle('notifications:history', () => visible(notificationService.history()));
  ipcMain.handle('notifications:action', (_event, id: string, action: 'snooze' | 'done' | 'open') => visible(notificationService.action(id, action)));
  ipcMain.handle('notifications:system-sound', () => { shell.beep(); });
  // KEY-606: the quiet-time / prayer-time lock. Main decides; every window shows the same lock screen.
  ipcMain.handle('notifications:lock-state', () => lockStatus());
  ipcMain.handle('notifications:lock-bypass', () => {
    const status = lockStatus();
    if (!status.allowBypass) throw new Error('bypass-off');
    if (status.lock) bypassedKey = status.lock.key;
    return broadcastLock(true);
  });
  const lockTimer = setInterval(() => broadcastLock(), 15_000);
  lockTimer.unref?.();
  ipcMain.handle('notifications:seen-at', () => notificationService.seenAt());
  ipcMain.handle('notifications:mark-seen', () => notificationService.markSeen());
  ipcMain.handle('notifications:clear', (_event, source?: NotificationSource) => {
    if (source !== undefined && !NOTIFICATION_SOURCES.includes(source)) throw new Error('invalid-source');
    if (source) return visible(notificationService.clear(source));
    // "Clear all" clears what the user can see; a turned-off add-on's records stay for when it is back on.
    let kept = notificationService.history();
    for (const each of NOTIFICATION_SOURCES) {
      const addon = NOTIFICATION_SOURCE_ADDON[each];
      if (addon === null || addonEnabled(addon)) kept = notificationService.clear(each);
    }
    return visible(kept);
  });
  ipcMain.handle('notifications:context', (_event, context: { focused: boolean; language: 'ar' | 'en' }) => {
    if (typeof context?.focused !== 'boolean' || !['ar', 'en'].includes(context.language)) throw new Error('invalid-context');
    language = context.language;
    notificationService.setFocused(context.focused);
  });
  confirmedQuitCleanup.register(() => { clearInterval(lockTimer); for (const notification of active) notification.close(); active.clear(); });
}
