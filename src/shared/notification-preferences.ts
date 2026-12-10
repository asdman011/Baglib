import { NOTIFICATION_SOURCES, type NotificationSource } from './notification-sources';
import type { AthanSettings, FocusBreakthrough } from './types/athan';
import { focusBreakthrough } from './notifications';
import { defaultQuietPreferences, normalizeQuietPreferences, type QuietPreferences } from './quiet-times';

/**
 * KEY-603: the user's notification preferences (Settings > Notifications), kept as one JSON value in the
 * settings store. Every field is optional on disk; `normalizeNotificationPreferences` fills the defaults.
 */
export const NOTIFICATION_PREFERENCES_SETTING = 'notifications.preferences.v1';
/** In-window event after the preferences were saved, so the pop-ups follow at once. */
export const NOTIFICATION_PREFERENCES_EVENT = 'baglib:notification-preferences';

export type NotificationTone = 'none' | 'soft' | 'system';
export const NOTIFICATION_TONES: readonly NotificationTone[] = ['none', 'soft', 'system'];
export const POPUP_SECONDS = [5, 8, 12] as const;
export type FocusBehaviour = FocusBreakthrough;
export const FOCUS_BEHAVIOURS: readonly FocusBehaviour[] = ['off', 'popup', 'sound'];

export interface SourcePreference {
  /** Show an in-app pop-up (and the system banner while BagLib is in the background). */
  popup: boolean;
  /** Play the notification sound with the pop-up. Not used for prayer times: the Athan has its own sound settings. */
  sound: boolean;
  /** What happens while focus mode is on: stay silent, pop up, or pop up with sound. */
  duringFocus: FocusBehaviour;
}
export interface NotificationPreferences {
  popupSeconds: typeof POPUP_SECONDS[number];
  tone: NotificationTone;
  volume: number;
  sources: Record<NotificationSource, SourcePreference>;
  /** KEY-606: quiet times, the prayer-time lock and whether a lock may be bypassed. */
  quiet: QuietPreferences;
}

export const DEFAULT_SOURCE_PREFERENCE: SourcePreference = { popup: true, sound: true, duringFocus: 'off' };
/** Defaults keep the behaviour from before this setting existed: 5 s pop-ups, no sound, silent focus mode. */
export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    popupSeconds: 5, tone: 'none', volume: 0.6,
    sources: Object.fromEntries(NOTIFICATION_SOURCES.map(source => [source, { ...DEFAULT_SOURCE_PREFERENCE }])) as Record<NotificationSource, SourcePreference>,
    quiet: defaultQuietPreferences(),
  };
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

/**
 * Reads whatever is stored (possibly old, partial or hand-edited) into a complete, valid value.
 * Prayer times fall back to the older Prayer times choice (KEY-601) until the user sets it here.
 */
export function normalizeNotificationPreferences(raw: unknown, athan?: Pick<AthanSettings, 'notifications'> | null): NotificationPreferences {
  const stored = record(raw);
  const base = defaultNotificationPreferences();
  const seconds = Number(stored.popupSeconds);
  if ((POPUP_SECONDS as readonly number[]).includes(seconds)) base.popupSeconds = seconds as NotificationPreferences['popupSeconds'];
  if (NOTIFICATION_TONES.includes(stored.tone as NotificationTone)) base.tone = stored.tone as NotificationTone;
  const volume = Number(stored.volume);
  if (Number.isFinite(volume)) base.volume = Math.min(1, Math.max(0, volume));
  base.quiet = normalizeQuietPreferences(stored.quiet, athan);
  const sources = record(stored.sources);
  for (const source of NOTIFICATION_SOURCES) {
    const each = record(sources[source]);
    const target = base.sources[source];
    if (typeof each.popup === 'boolean') target.popup = each.popup;
    if (typeof each.sound === 'boolean') target.sound = each.sound;
    if (FOCUS_BEHAVIOURS.includes(each.duringFocus as FocusBehaviour)) target.duringFocus = each.duringFocus as FocusBehaviour;
    else if (source === 'athan') target.duringFocus = focusBreakthrough(athan);
  }
  return base;
}

/** Whether a 'new' notification from this source shows a pop-up now. */
export function showsPopup(preferences: NotificationPreferences, source: NotificationSource, focused: boolean): boolean {
  const each = preferences.sources[source];
  return focused ? each.duringFocus !== 'off' : each.popup;
}
/** Whether that pop-up plays the notification sound. Prayer times never do: the Athan plays its own sound. */
export function playsSound(preferences: NotificationPreferences, source: NotificationSource, focused: boolean): boolean {
  if (preferences.tone === 'none' || source === 'athan') return false;
  const each = preferences.sources[source];
  return focused ? each.duringFocus === 'sound' : each.popup && each.sound;
}
