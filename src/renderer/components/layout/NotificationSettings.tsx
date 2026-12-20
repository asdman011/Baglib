'use client';
import React, { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import { useAddons } from '../features/useAddons';
import { loadNotificationPreferences, playNotificationSound, SOURCE_ICON, SOURCE_LABEL } from './NotificationCenter';
import { NOTIFICATION_SOURCE_ADDON, NOTIFICATION_SOURCES, type NotificationSource } from '../../../shared/notification-sources';
import {
  NOTIFICATION_PREFERENCES_EVENT, NOTIFICATION_PREFERENCES_SETTING, POPUP_SECONDS,
  type FocusBehaviour, type NotificationPreferences, type NotificationTone, type SourcePreference,
} from '../../../shared/notification-preferences';
import type { TranslationKey } from '../../translations';
import { PRAYER_LABELS } from '../../../shared/athan-calculator';
import { LOCK_AFTER_IQAMAH, LOCK_PRAYERS, LOCK_START_BEFORE, QUIET_TIMES_MAX, type PrayerLock, type QuietPreferences, type QuietTime } from '../../../shared/quiet-times';

const field = 'w-full min-w-0 rounded-lg border border-subtle bg-surface p-2 text-main leading-loose';
const SECONDS_LABEL: Record<typeof POPUP_SECONDS[number], TranslationKey> = { 5: 'notificationPrefsShort', 8: 'notificationPrefsMedium', 12: 'notificationPrefsLong' };
const TONE_LABEL: Record<NotificationTone, TranslationKey> = { none: 'notificationToneNone', soft: 'notificationToneSoft', system: 'notificationToneSystem' };
const FOCUS_LABEL: Record<FocusBehaviour, TranslationKey> = { off: 'notificationFocusBreakthroughOff', popup: 'notificationFocusBreakthroughPopup', sound: 'notificationFocusBreakthroughSound' };

/** KEY-603: Settings > Notifications. Every change is saved at once and applies to the next notification. */
export function NotificationSettings() {
  const { t } = useThemeLanguage();
  const { isEnabled } = useAddons();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void loadNotificationPreferences().then(setPrefs).catch(() => setFailed(true)); }, []);
  if (!prefs) return failed ? <p role="alert">{t('studyActionFailed')}</p> : <p role="status">{t('loading')}</p>;

  const save = (next: NotificationPreferences) => {
    setPrefs(next); setFailed(false);
    void Promise.resolve(window.electronAPI?.settings?.set(NOTIFICATION_PREFERENCES_SETTING, next))
      .then(() => window.dispatchEvent(new Event(NOTIFICATION_PREFERENCES_EVENT)))
      .catch(() => setFailed(true));
  };
  const changeSource = (source: NotificationSource, partial: Partial<SourcePreference>) =>
    save({ ...prefs, sources: { ...prefs.sources, [source]: { ...prefs.sources[source], ...partial } } });
  // A turned-off add-on sends nothing, so its row is not shown.
  const sources = NOTIFICATION_SOURCES.filter(source => { const addon = NOTIFICATION_SOURCE_ADDON[source]; return addon === null || isEnabled(addon); });
  const silent = prefs.tone === 'none';

  return <div data-notification-settings className="space-y-5 text-start leading-loose">
    {failed && <p role="alert">{t('studyActionFailed')}</p>}
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label>{t('notificationPrefsDuration')}
        <select data-notification-pref="duration" className={field} value={prefs.popupSeconds} onChange={event => save({ ...prefs, popupSeconds: Number(event.target.value) as NotificationPreferences['popupSeconds'] })}>
          {POPUP_SECONDS.map(seconds => <option key={seconds} value={seconds}>{t(SECONDS_LABEL[seconds])}</option>)}
        </select>
      </label>
      <label>{t('notificationPrefsTone')}
        <select data-notification-pref="tone" className={field} value={prefs.tone} onChange={event => save({ ...prefs, tone: event.target.value as NotificationTone })}>
          {(Object.keys(TONE_LABEL) as NotificationTone[]).map(tone => <option key={tone} value={tone}>{t(TONE_LABEL[tone])}</option>)}
        </select>
      </label>
      {prefs.tone === 'soft' && <label>{t('notificationPrefsVolume')}
        <input data-notification-pref="volume" className="block w-full" type="range" min={0} max={1} step={0.05} value={prefs.volume} onChange={event => save({ ...prefs, volume: Number(event.target.value) })} />
      </label>}
      {!silent && <div className="flex items-end"><Button type="button" variant="secondary" data-notification-pref="test" onClick={() => playNotificationSound(prefs)}>{t('notificationPrefsTest')}</Button></div>}
    </section>

    <section className="space-y-3">
      <h3 className="font-semibold">{t('notificationPrefsSources')}</h3>
      <p className="text-sm text-muted">{t('notificationPrefsFocusIntro')}</p>
      {sources.map(source => {
        const each = prefs.sources[source];
        const Icon = SOURCE_ICON[source];
        return <fieldset key={source} data-notification-pref-source={source} className="min-w-0 space-y-2 rounded-xl border border-subtle p-3">
          <legend className="flex items-center gap-2 px-2 font-semibold"><Icon className="size-4" aria-hidden="true" />{t(SOURCE_LABEL[source])}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <label><input type="checkbox" data-notification-pref="popup" checked={each.popup} onChange={event => changeSource(source, { popup: event.target.checked })} /> {t('notificationPrefsPopup')}</label>
            {source !== 'athan' && <label className={silent || !each.popup ? 'opacity-60' : undefined}><input type="checkbox" data-notification-pref="sound" disabled={silent || !each.popup} checked={each.sound} onChange={event => changeSource(source, { sound: event.target.checked })} /> {t('notificationPrefsSound')}</label>}
          </div>
          {source === 'athan' && <p className="text-xs text-muted">{t('notificationPrefsAthanSound')}</p>}
          <label className="block">{t('notificationFocusBreakthrough')}
            <select data-notification-pref="focus" className={field} value={each.duringFocus} onChange={event => changeSource(source, { duringFocus: event.target.value as FocusBehaviour })}>
              {(Object.keys(FOCUS_LABEL) as FocusBehaviour[]).map(mode => <option key={mode} value={mode}>{t(mode === 'sound' && source === 'athan' ? 'notificationFocusAthanSound' : FOCUS_LABEL[mode])}</option>)}
            </select>
          </label>
        </fieldset>;
      })}
      <p className="text-xs text-muted">{t('notificationFocusBreakthroughHint')}</p>
    </section>

    <QuietTimesSection quiet={prefs.quiet} athanOn={isEnabled('athan')} onChange={quiet => save({ ...prefs, quiet })} />
  </div>;
}

/**
 * KEY-606: quiet times (no exceptions; optionally lock BagLib, e.g. for a wird) and the prayer-time lock.
 * Everything is off by default; "Bypass now" is allowed by default.
 */
function QuietTimesSection({ quiet, athanOn, onChange }: { quiet: QuietPreferences; athanOn: boolean; onChange: (next: QuietPreferences) => void }) {
  const { t, lang } = useThemeLanguage();
  const changeTime = (id: string, partial: Partial<QuietTime>) => onChange({ ...quiet, times: quiet.times.map(each => each.id === id ? { ...each, ...partial } : each) });
  const changeLock = (partial: Partial<PrayerLock>) => onChange({ ...quiet, prayerLock: { ...quiet.prayerLock, ...partial } });
  const lock = quiet.prayerLock;
  return <>
    <section data-quiet-times className="space-y-3">
      <h3 className="font-semibold">{t('notificationQuiet')}</h3>
      <p className="text-sm text-muted">{t('quietTimesIntro')}</p>
      {quiet.times.map(each => <fieldset key={each.id} data-quiet-time={each.id} className="min-w-0 space-y-2 rounded-xl border border-subtle p-3">
        <legend className="px-2 font-semibold" dir="auto">{each.label.trim() || t('quietTimesUnnamed')}</legend>
        <label className="block"><input type="checkbox" data-quiet-pref="enabled" checked={each.enabled} onChange={event => changeTime(each.id, { enabled: event.target.checked })} /> {t('settingsEnabled')}</label>
        <label className="block">{t('quietTimesName')}<input data-quiet-pref="label" dir="auto" maxLength={80} className={field} value={each.label} placeholder={t('quietTimesNamePlaceholder')} onChange={event => changeTime(each.id, { label: event.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label>{t('notificationStart')}<input type="time" required data-quiet-pref="start" className={field} value={each.start} onChange={event => event.target.value && changeTime(each.id, { start: event.target.value })} /></label>
          <label>{t('notificationEnd')}<input type="time" required data-quiet-pref="end" className={field} value={each.end} onChange={event => event.target.value && changeTime(each.id, { end: event.target.value })} /></label>
        </div>
        <label className="block"><input type="checkbox" data-quiet-pref="lock" checked={each.lock} onChange={event => changeTime(each.id, { lock: event.target.checked })} /> {t('quietTimesLock')}</label>
        <Button type="button" variant="ghost" data-quiet-pref="remove" onClick={() => onChange({ ...quiet, times: quiet.times.filter(item => item.id !== each.id) })}>{t('quietTimesRemove')}</Button>
      </fieldset>)}
      <Button type="button" variant="secondary" data-quiet-add disabled={quiet.times.length >= QUIET_TIMES_MAX}
        onClick={() => onChange({ ...quiet, times: [...quiet.times, { id: crypto.randomUUID(), label: '', enabled: true, start: '22:00', end: '06:00', lock: false }] })}>{t('quietTimesAdd')}</Button>
    </section>

    {athanOn && <section data-prayer-lock className="space-y-3">
      <h3 className="font-semibold">{t('prayerLockTitle')}</h3>
      <label className="block"><input type="checkbox" data-prayer-lock-pref="enabled" checked={lock.enabled} onChange={event => changeLock({ enabled: event.target.checked })} /> {t('prayerLockEnable')}</label>
      <p className="text-sm text-muted">{t('prayerLockIntro')}</p>
      <fieldset disabled={!lock.enabled} className={`min-w-0 space-y-3 ${lock.enabled ? '' : 'opacity-60'}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label>{t('prayerLockStarts')}
            <select data-prayer-lock-pref="start" className={field} value={lock.startBefore} onChange={event => changeLock({ startBefore: Number(event.target.value) as PrayerLock['startBefore'] })}>
              {LOCK_START_BEFORE.map(minutes => <option key={minutes} value={minutes}>{minutes ? t('prayerLockMinutesBefore', { count: minutes }) : t('prayerLockAtAthan')}</option>)}
            </select>
          </label>
          <label>{t('prayerLockEnds')}
            <select data-prayer-lock-pref="end" className={field} value={lock.afterIqamah} onChange={event => changeLock({ afterIqamah: Number(event.target.value) as PrayerLock['afterIqamah'] })}>
              {LOCK_AFTER_IQAMAH.map(minutes => <option key={minutes} value={minutes}>{t('prayerLockMinutesAfter', { count: minutes })}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {LOCK_PRAYERS.map(prayer => <label key={prayer}><input type="checkbox" data-prayer-lock-prayer={prayer} checked={lock.prayers[prayer]} onChange={event => changeLock({ prayers: { ...lock.prayers, [prayer]: event.target.checked } })} /> {PRAYER_LABELS[prayer][lang]}</label>)}
        </div>
      </fieldset>
    </section>}

    <section className="space-y-2">
      <label className="block"><input type="checkbox" data-quiet-pref="bypass" checked={quiet.allowBypass} onChange={event => onChange({ ...quiet, allowBypass: event.target.checked })} /> {t('quietLockAllowBypass')}</label>
      <p className={`text-xs ${quiet.allowBypass ? 'text-muted' : 'font-semibold text-main'}`}>{t(quiet.allowBypass ? 'quietLockAllowBypassHint' : 'quietLockStrictHint')}</p>
    </section>
  </>;
}
