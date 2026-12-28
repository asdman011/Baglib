import { translations } from '../../../renderer/translations';
import { notificationMinutes } from '../../../shared/notification-text';
import { prayerSchedule, validateReminderSettings } from '../../../shared/notifications';
/**
 * Baglib — Main Process Athan & Prayer Times Service
 *
 * Manages SQLite settings persistence, automatic geolocation, Mawaqit mosque
 * synchronization with offline fallback, system timers, native OS notifications
 * with prayer-specific icons, and IPC broadcasts.
 */

import { randomUUID } from 'node:crypto';
import type { ISettingsRepository } from '../../database/repositories/settings.repository';
import type {
  AthanAlertPayload,
  AthanSettings,
  CoordinatesConfig,
  MandatoryPrayerName,
  MawaqitMosqueData,
  PrayerName,
  PrayerStatusSnapshot,
} from '../../../shared/types/athan';
import {
  DEFAULT_ATHAN_SETTINGS,
  PRAYER_LABELS,
  buildPrayerStatusSnapshot,
  parseHHMMToMinutes,
  resolveDefaultCalculationMethodForLocation,
} from './astronomical-calculator';
export { PRAYER_LABELS };
import {
  type FetchLike,
  detectAutomaticLocation,
  fetchMawaqitMosqueTimes,
} from './location-mawaqit.service';
import { getPrayerIconDataUrl } from './prayer-icons';
import { prayerClock } from '../../../shared/athan-calculator';
import { isValidIanaTimezone } from '../../../shared/notifications';
import { findExactPrayerPlaces, isMakkahName, prayerPlaceCountryName } from '../../../shared/prayer-places';

const SETTINGS_KEY = 'athan.settings.v1';
const MAWAQIT_CACHE_KEY = 'athan.mawaqit.cache.v1';
const OLD_DEFAULT_LAT = 21.4225;
const OLD_DEFAULT_LON = 39.8262;
const OLD_DEFAULT_ELEVATION = 277;



export interface NotificationDispatcher {
  showNotification: (options: {
    title: string;
    body: string;
    iconDataUrl: string;
    prayer: PrayerName;
    type: 'athan' | 'pre-reminder';
  }) => void;
  broadcastAlert: (alert: AthanAlertPayload) => void;
  broadcastState: (state: PrayerStatusSnapshot) => void;
}

export class AthanService {
  private mawaqitLive: MawaqitMosqueData | null = null;
  private notifiedKeys = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private settingsRepo: ISettingsRepository,
    private now: () => Date = () => new Date(),
    private fetchFn?: FetchLike,
    private dispatcher?: NotificationDispatcher
  ) {
    const cached = this.settingsRepo.get<MawaqitMosqueData>(MAWAQIT_CACHE_KEY);
    if (cached && cached.times) {
      this.mawaqitLive = cached;
    }
  }

  getSettings(): AthanSettings {
    const stored = this.settingsRepo.get<Partial<AthanSettings>>(SETTINGS_KEY);
    if (!stored || typeof stored !== 'object') {
      return structuredClone(DEFAULT_ATHAN_SETTINGS);
    }

    const methodConfiguredByUser = stored.methodConfiguredByUser ?? false;
    let manualLocation: CoordinatesConfig = {
      ...DEFAULT_ATHAN_SETTINGS.manualLocation,
      ...(stored.manualLocation || {}),
    };
    // A place without a name keeps none: the default name belongs to the default coordinates only (KEY-939).
    if (stored.manualLocation && Number.isFinite(stored.manualLocation.latitude)) {
      manualLocation.cityName = stored.manualLocation.cityName || undefined;
      manualLocation.countryName = stored.manualLocation.countryName || undefined;
    }
    let repaired = false;

    // KEY-939 (F): Legacy default elevation 277 shifted sunrise/maghrib by ~3 minutes.
    // Published timetables use elevation 0; any other elevation explicitly stored stays untouched.
    if (manualLocation.elevation === OLD_DEFAULT_ELEVATION) {
      manualLocation = { ...manualLocation, elevation: 0 };
      repaired = true;
    }

    // KEY-939 (F): Legacy settings where the user typed another city without coordinates updating.
    const isOldDefaultCoords =
      manualLocation.latitude === OLD_DEFAULT_LAT && manualLocation.longitude === OLD_DEFAULT_LON;
    const rawCity = (manualLocation.cityName ?? '').trim();
    if (isOldDefaultCoords && rawCity && !isMakkahName(rawCity)) {
      const exactMatches = findExactPrayerPlaces(rawCity);
      if (exactMatches.length === 1) {
        const place = exactMatches[0];
        manualLocation = {
          latitude: place.lat,
          longitude: place.lon,
          elevation: 0,
          timezone: place.tz,
          cityName: place.en,
          countryName: prayerPlaceCountryName(place.country, 'en'),
        };
      } else {
        manualLocation = {
          ...manualLocation,
          timezone: isValidIanaTimezone(manualLocation.timezone) ? manualLocation.timezone : 'Asia/Riyadh',
          cityName: 'Makkah',
          countryName: 'Saudi Arabia',
        };
      }
      repaired = true;
    }

    let calculationMethod = stored.calculationMethod || DEFAULT_ATHAN_SETTINGS.calculationMethod;

    // If calculation method has not been explicitly locked in by user,
    // dynamically resolve the standard authority preset for the active location.
    if (!methodConfiguredByUser) {
      const activeCoords =
        stored.locationMode === 'auto' && stored.autoLocationCache
          ? stored.autoLocationCache
          : manualLocation;
      if (activeCoords) {
        calculationMethod = resolveDefaultCalculationMethodForLocation(activeCoords);
      }
    }

    const result: AthanSettings = {
      ...DEFAULT_ATHAN_SETTINGS,
      ...stored,
      calculationMethod,
      methodConfiguredByUser,
      manualLocation,
      mawaqit: {
        ...DEFAULT_ATHAN_SETTINGS.mawaqit,
        ...(stored.mawaqit || {}),
      },
      sunnahPrayers: {
        ...DEFAULT_ATHAN_SETTINGS.sunnahPrayers,
        ...(stored.sunnahPrayers || {}),
      },
      adjustments: {
        ...DEFAULT_ATHAN_SETTINGS.adjustments,
        ...(stored.adjustments || {}),
      },
      iqamahOffsets: {
        ...DEFAULT_ATHAN_SETTINGS.iqamahOffsets,
        ...(stored.iqamahOffsets || {}),
      },
      notifications: {
        ...DEFAULT_ATHAN_SETTINGS.notifications,
        ...(stored.notifications || {}),
        enabledPrayers: {
          ...DEFAULT_ATHAN_SETTINGS.notifications.enabledPrayers,
          ...(stored.notifications?.enabledPrayers || {}),
        },
      },
      audio: {
        ...DEFAULT_ATHAN_SETTINGS.audio,
        ...(stored.audio || {}),
      },
      localization: {
        ...DEFAULT_ATHAN_SETTINGS.localization,
        ...(stored.localization || {}),
      },
    };

    if (repaired) {
      this.settingsRepo.set(SETTINGS_KEY, result);
    }

    return result;
  }

  updateSettings(partial: Partial<AthanSettings>): PrayerStatusSnapshot {
    const current = this.getSettings();
    const explicitMethodConfigured =
      partial.methodConfiguredByUser !== undefined
        ? partial.methodConfiguredByUser
        : partial.calculationMethod !== undefined
        ? true
        : current.methodConfiguredByUser;

    const merged: AthanSettings = {
      ...current,
      ...partial,
      methodConfiguredByUser: explicitMethodConfigured,
      manualLocation: {
        ...current.manualLocation,
        ...(partial.manualLocation || {}),
      },
      mawaqit: {
        ...current.mawaqit,
        ...(partial.mawaqit || {}),
      },
      sunnahPrayers: {
        ...current.sunnahPrayers,
        ...(partial.sunnahPrayers || {}),
      },
      adjustments: {
        ...current.adjustments,
        ...(partial.adjustments || {}),
      },
      iqamahOffsets: {
        ...current.iqamahOffsets,
        ...(partial.iqamahOffsets || {}),
      },
      notifications: {
        ...current.notifications,
        ...(partial.notifications || {}),
        preReminderByPrayer: { ...current.notifications.preReminderByPrayer, ...partial.notifications?.preReminderByPrayer },
        enabledPrayers: {
          ...current.notifications.enabledPrayers,
          ...(partial.notifications?.enabledPrayers || {}),
        },
      },
      audio: {
        ...current.audio,
        ...(partial.audio || {}),
        prayerSounds: { ...current.audio.prayerSounds, ...partial.audio?.prayerSounds },
      },
      localization: {
        ...current.localization,
        ...(partial.localization || {}),
      },
    };

    validateReminderSettings(merged);
    this.settingsRepo.set(SETTINGS_KEY, merged);
    const snapshot = this.getState();
    this.dispatcher?.broadcastState(snapshot);
    return snapshot;
  }

  getState(): PrayerStatusSnapshot {
    const settings = this.getSettings();
    const activeMawaqit =
      settings.locationMode === 'mawaqit' && settings.mawaqit.enabled ? this.mawaqitLive : null;
    return buildPrayerStatusSnapshot(settings, this.now(), activeMawaqit);
  }

  async detectAutoLocation(options?: { save?: boolean }): Promise<{
    ok: boolean;
    location?: CoordinatesConfig;
    error?: string;
    state: PrayerStatusSnapshot;
  }> {
    const save = options?.save !== false;
    const result = await detectAutomaticLocation(this.fetchFn);
    if (result.ok && result.location) {
      if (!save) {
        return { ok: true, location: result.location, state: this.getState() };
      }
      const current = this.getSettings();
      const partial: Partial<AthanSettings> = {
        locationMode: 'auto',
        autoLocationCache: {
          ...result.location,
          fetchedAt: this.now().toISOString(),
        },
      };
      if (!current.methodConfiguredByUser) {
        partial.calculationMethod = resolveDefaultCalculationMethodForLocation(result.location);
      }
      const state = this.updateSettings(partial);
      return { ok: true, location: result.location, state };
    }
    return {
      ok: false,
      error: result.error,
      state: this.getState(),
    };
  }

  async syncMawaqit(mosqueIdOrSlug?: string): Promise<{
    ok: boolean;
    mosque?: MawaqitMosqueData;
    error?: string;
    state: PrayerStatusSnapshot;
  }> {
    const current = this.getSettings();
    const target = (mosqueIdOrSlug ?? current.mawaqit.mosqueIdOrSlug).trim();
    const res = await fetchMawaqitMosqueTimes(target, this.fetchFn);

    if (res.ok && res.mosque) {
      this.mawaqitLive = res.mosque;
      this.settingsRepo.set(MAWAQIT_CACHE_KEY, res.mosque);
      const state = this.updateSettings({
        locationMode: 'mawaqit',
        mawaqit: {
          ...current.mawaqit,
          enabled: true,
          mosqueIdOrSlug: target,
          mosqueName: res.mosque.name,
        },
      });
      return { ok: true, mosque: res.mosque, state };
    }

    // Disconnect live Mawaqit state so fallback coordinates take effect cleanly
    this.mawaqitLive = null;
    const state = this.getState();
    this.dispatcher?.broadcastState(state);
    return {
      ok: false,
      error: res.error,
      state,
    };
  }

  /**
   * Evaluates current clock against today's prayer schedule and fires any due
   * pre-prayer reminders or Athan alerts (deduplicated per date + prayer + type).
   */
  checkReminders(): AthanAlertPayload[] {
    const snapshot = this.getState();
    const { settings, times } = snapshot;
    if (!settings.notifications.enabled && (!settings.audio.enabled || settings.audio.muted)) return [];

    const now = this.now();
    const clock = prayerClock(now, snapshot.coordinates.timezone);
    const currentMinutes = clock.hour * 60 + clock.minute;
    const triggered: AthanAlertPayload[] = [];
    const prayers: PrayerName[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
    const schedule = prayerSchedule(times, settings);

    for (const prayer of prayers) {
      if (!settings.notifications.enabledPrayers[prayer]) continue;
      const scheduledTime = times[prayer];
      const pMins = parseHHMMToMinutes(scheduledTime);
      const iqamahTime =
        prayer !== 'sunrise' ? times.iqamah[prayer as MandatoryPrayerName] : undefined;

      const preMins = settings.notifications.preReminderByPrayer?.[prayer] ?? settings.notifications.preReminderMinutes;
      // 1. Pre-prayer reminder check
      if (
        settings.notifications.enabled && settings.notifications.preReminderEnabled &&
        prayer !== 'sunrise' &&
        schedule.some(entry => entry.prayer === prayer && entry.type === 'pre-reminder' && entry.dayOffset === 0 && entry.minute === currentMinutes)
      ) {
        const key = `${times.date}:${prayer}:pre-reminder`;
        if (!this.notifiedKeys.has(key)) {
          this.notifiedKeys.add(key);
          const alert = this.dispatchAlert(prayer, 'pre-reminder', scheduledTime, iqamahTime, preMins, key);
          triggered.push(alert);
        }
      }

      // 2. Exact Athan time entry check
      if (currentMinutes === pMins) {
        const key = `${times.date}:${prayer}:athan`;
        if (!this.notifiedKeys.has(key)) {
          this.notifiedKeys.add(key);
          const alert = this.dispatchAlert(prayer, 'athan', scheduledTime, iqamahTime, undefined, key);
          triggered.push(alert);
        }
      }
    }

    for (const delta of [-1, 1]) {
      const adjacent = buildPrayerStatusSnapshot(settings, new Date(now.getTime() + delta * 86_400_000), this.mawaqitLive);
      for (const entry of prayerSchedule(adjacent.times, settings)) {
        if (entry.type !== 'pre-reminder' || entry.dayOffset !== -delta || entry.minute !== currentMinutes || !entry.prayer || this.notifiedKeys.has(entry.key)) continue;
        this.notifiedKeys.add(entry.key);
        triggered.push(this.dispatchAlert(entry.prayer, 'pre-reminder', adjacent.times[entry.prayer], undefined, entry.minutesRemaining, entry.key));
      }
    }
    return triggered;
  }

  triggerTestAlert(
    prayer: PrayerName = 'asr',
    type: 'athan' | 'pre-reminder' = 'athan'
  ): AthanAlertPayload {
    const snapshot = this.getState();
    const scheduledTime = snapshot.times[prayer];
    const iqamahTime =
      prayer !== 'sunrise' ? snapshot.times.iqamah[prayer as MandatoryPrayerName] : undefined;
    const preMins =
      type === 'pre-reminder' ? snapshot.settings.notifications.preReminderMinutes : undefined;
    return this.dispatchAlert(prayer, type, scheduledTime, iqamahTime, preMins);
  }

  private dispatchAlert(
    prayer: PrayerName,
    type: 'athan' | 'pre-reminder',
    scheduledTime: string,
    iqamahTime?: string,
    minutesRemaining?: number,
    scheduleKey?: string
  ): AthanAlertPayload {
    const settings = this.getSettings();
    const useAr = settings.localization.forceArabicWidgets;
    const label = PRAYER_LABELS[prayer];
    const iconDataUrl = getPrayerIconDataUrl(prayer);

    const text = translations[useAr ? 'ar' : 'en'];
    const title = type === 'athan'
      ? text.athanTimeForPrayerBanner.replace('{prayer}', useAr ? label.ar : label.en)
      : text.notificationPrePrayer.replace('{prayer}', useAr ? label.ar : label.en).replace('{minutes}', notificationMinutes(minutesRemaining ?? 0, useAr ? 'ar' : 'en'));
    const body = `${text.athanAthanLabel} ${scheduledTime}${iqamahTime ? ` · ${text.athanIqamahLabel} ${iqamahTime}` : ''}`;

    const payload: AthanAlertPayload = {
      id: randomUUID(),
      type,
      prayer,
      scheduledTime,
      iqamahTime,
      minutesRemaining,
      scheduleKey,
      timestamp: this.now().toISOString(),
    };

    if (settings.notifications.enabled) this.dispatcher?.showNotification({
      title,
      body,
      iconDataUrl,
      prayer,
      type,
    });
    this.dispatcher?.broadcastAlert(payload);

    return payload;
  }

  startScheduler(intervalMs = 15_000): void {
    this.stopScheduler();
    this.timer = setInterval(() => {
      try {
        this.checkReminders();
      } catch (err) {
        console.error('[baglib:athan] Reminder check error:', err);
      }
    }, intervalMs);
    this.timer.unref?.();
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
