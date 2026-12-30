'use client';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Minus, Play, Plus, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import { PRAYER_LABELS } from '../../../shared/athan-calculator';
import { formatCountText } from '../../../shared/count-format';
import { DEFAULT_DHIKR_REMINDERS, PRAYERS, type DhikrReminder } from '../../../shared/notifications';
import type { AthanSettings, MandatoryPrayerName, PrayerName } from '../../../shared/types/athan';
import type { useAthan } from '../../hooks/useAthan';

const FIVE: readonly MandatoryPrayerName[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const MINUTES = [5, 10, 15, 20, 30, 45, 60] as const;
const box = 'min-w-0 rounded-[10px] border border-border bg-surface px-2 py-1.5 text-sm text-text focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50';
type TypedField = 'title' | 'time' | 'offset';
type Sound = AthanSettings['audio']['soundPreset'];

/**
 * PRA-03: one line for each prayer with its time, its reminder and its athan, and the dhikr times one step further.
 * Every change is kept at once, on its own, so a town that is still being chosen above is never saved with it.
 */
export function PrayerAlertRows({ athan, times }: { athan: ReturnType<typeof useAthan>; times: Partial<Record<PrayerName, string>> }) {
  const { t, lang } = useThemeLanguage();
  const uiLang: 'ar' | 'en' = lang === 'ar' ? 'ar' : 'en';
  const { settings, hijriDate } = athan.snapshot;
  const { notifications, audio } = settings;
  const [state, setState] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [volume, setVolume] = useState<number | null>(null);
  /** What is being typed in a line of the dhikr times; kept after a short rest, on leaving the field and when the window closes. */
  const [typed, setTyped] = useState<Record<string, Partial<Record<TypedField, string>>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const keep = (changes: Partial<AthanSettings> | ((now: AthanSettings) => Partial<AthanSettings>)) => {
    queue.current = queue.current.then(async () => {
      try { latest.current = (await athan.updateSettings(typeof changes === 'function' ? changes(latest.current) : changes)).settings; setState('saved'); } catch { setState('failed'); }
    });
    return queue.current;
  };
  const latest = useRef(settings);
  latest.current = settings;

  const alerts = (changes: Partial<AthanSettings['notifications']>) => keep(now => ({ notifications: { ...now.notifications, ...changes } }));
  const minutesOf = (prayer: MandatoryPrayerName) => notifications.preReminderEnabled ? notifications.preReminderByPrayer?.[prayer] ?? notifications.preReminderMinutes : 0;
  const remind = (prayer: MandatoryPrayerName, minutes: number) => alerts({
    // One reminder chosen while all were off switches on this one, not the other four.
    ...(notifications.preReminderEnabled || !minutes ? {} : { preReminderEnabled: true }),
    preReminderByPrayer: { ...(notifications.preReminderEnabled ? {} : Object.fromEntries(FIVE.map(name => [name, 0]))), [prayer]: minutes },
  });
  const choose = (prayer: MandatoryPrayerName, value: string) => keep(now => ({
    notifications: { ...now.notifications, enabledPrayers: { ...now.notifications.enabledPrayers, [prayer]: value !== 'none' } },
    ...(value === 'none' ? {} : { audio: { ...now.audio, prayerSounds: { ...now.audio.prayerSounds, [prayer]: (value || undefined) as Sound | undefined } } }),
  }));
  const before = (minutes: number) => {
    const forms = (name: 'one' | 'two' | 'few' | 'many' | 'other') => t(`prayerBefore_${name}`);
    return formatCountText(minutes, uiLang, { ar: { zero: forms('other'), one: forms('one'), two: forms('two'), few: forms('few'), many: forms('many'), other: forms('other') }, en: { one: forms('one'), other: forms('other') } }, { localizeDigits: true });
  };

  const reminders = settings.dhikrReminders ?? DEFAULT_DHIKR_REMINDERS;
  const nameOf = (item: DhikrReminder) => item.kind === 'afterPrayer' && item.prayer ? t('notificationAfterPrayerNamed', { prayer: PRAYER_LABELS[item.prayer][uiLang] })
    : { morning: t('notificationMorning'), evening: t('notificationEvening'), afterPrayer: t('notificationAfterPrayer'), custom: item.title || t('notificationCustom') }[item.kind];
  const change = (id: string, partial: Partial<DhikrReminder>) => keep(now => ({ dhikrReminders: (now.dhikrReminders ?? DEFAULT_DHIKR_REMINDERS).map(item => item.id === id ? { ...item, ...partial } : item) }));
  const waiting = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; keep: () => void }>());
  const keepTyped = (item: DhikrReminder, field: TypedField, value: string) => {
    if (field === 'title') { if (value !== item.title) void change(item.id, { title: value }); return; }
    if (field === 'time') { if (/^\d\d:\d\d$/.test(value) && value !== item.time) void change(item.id, { time: value }); return; }
    const minutes = Math.round(Number(value));
    if (value.trim() !== '' && Number.isFinite(minutes) && Math.abs(minutes) <= 720 && minutes !== item.offsetMinutes) void change(item.id, { offsetMinutes: minutes });
  };
  const type = (item: DhikrReminder, field: TypedField, value: string) => {
    const key = `${item.id}:${field}`;
    setTyped(all => ({ ...all, [item.id]: { ...all[item.id], [field]: value } }));
    clearTimeout(waiting.current.get(key)?.timer);
    const run = () => { waiting.current.delete(key); keepTyped(item, field, value); };
    waiting.current.set(key, { keep: run, timer: setTimeout(run, 600) });
  };
  const leave = (item: DhikrReminder, field: TypedField) => {
    const entry = waiting.current.get(`${item.id}:${field}`);
    if (entry) { clearTimeout(entry.timer); entry.keep(); }
    void queue.current.then(() => setTyped(all => ({ ...all, [item.id]: { ...all[item.id], [field]: undefined } })));
  };
  useEffect(() => { const open = waiting.current; return () => { for (const entry of [...open.values()]) { clearTimeout(entry.timer); entry.keep(); } }; }, []);
  const move = (step: number) => keep(now => ({ hijriAdjustmentDays: Math.max(-2, Math.min(2, now.hijriAdjustmentDays + step)) }));
  const moved = settings.hijriAdjustmentDays;
  const on = reminders.filter(item => item.enabled);
  const aloud = audio.enabled && !audio.muted;

  return <section data-prayer-alerts className="space-y-4 text-start leading-relaxed">
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" data-prayer-messages checked={notifications.enabled} onChange={event => void alerts({ enabled: event.target.checked })} />{t('notificationEnable')}</label>
      <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" data-prayer-aloud checked={aloud} onChange={event => { const yes = event.target.checked; void keep(now => ({ audio: { ...now.audio, enabled: yes, muted: !yes } })); }} />{t('prayerPlayAthan')}</label>
      <label className="flex min-w-40 flex-1 items-center gap-2 text-muted">{t('prayerVolume')}
        <input type="range" data-prayer-volume className="min-w-0 flex-1" min={0} max={1} step={0.05} disabled={!aloud} value={volume ?? audio.volume}
          onChange={event => { const next = Number(event.target.value); setVolume(next); }}
          onPointerUp={() => { if (volume !== null) void keep(now => ({ audio: { ...now.audio, volume } })).then(() => setVolume(null)); }}
          onBlur={() => { if (volume !== null) void keep(now => ({ audio: { ...now.audio, volume } })).then(() => setVolume(null)); }} /></label>
    </div>
    <table className="w-full table-fixed border-collapse text-sm">
      <caption className="sr-only">{t('notificationPerPrayer')}</caption>
      <colgroup><col className="w-[19%]" /><col className="w-[17%]" /><col className="w-[28%]" /><col /><col className="w-10" /></colgroup>
      <thead><tr className="border-b border-border text-muted">{(['prayerColumn', 'prayerToday', 'prayerRemind', 'prayerAthan'] as const).map(key => <th key={key} scope="col" className="py-2 pe-2 text-start font-normal">{t(key)}</th>)}<th scope="col"><span className="sr-only">{t('prayerHear')}</span></th></tr></thead>
      <tbody>{FIVE.map(prayer => {
        const name = PRAYER_LABELS[prayer][uiLang], active = notifications.enabledPrayers[prayer], minutes = minutesOf(prayer);
        const choices = [...new Set([...MINUTES, ...(minutes > 0 ? [minutes] : [])])].sort((a, b) => a - b);
        const sound = audio.prayerSounds?.[prayer] ?? '';
        return <tr key={prayer} data-prayer-row={prayer} className="border-b border-border">
          <th scope="row" className="py-2 pe-2 text-start font-semibold text-text">{name}</th>
          <td className="py-2 pe-2 tabular-nums">{times[prayer] ?? ''}</td>
          <td className="py-2 pe-2"><select data-prayer-remind={prayer} aria-label={`${name}: ${t('prayerRemind')}`} className={`${box} w-full`} disabled={!active || !notifications.enabled} value={minutes} onChange={event => void remind(prayer, Number(event.target.value))}>
            <option value={0}>{t('prayerNoReminder')}</option>{choices.map(value => <option key={value} value={value}>{before(value)}</option>)}</select></td>
          <td className="py-2 pe-2"><select data-prayer-sound={prayer} aria-label={`${name}: ${t('prayerAthan')}`} className={`${box} w-full`} value={active ? sound : 'none'} onChange={event => void choose(prayer, event.target.value)}>
            <option value="">{t('notificationInherit')}</option><option value="madinah-recorded">{t('athanSoundMadinah')}</option><option value="adhan-recorded">{t('athanSoundShort')}</option>
            {sound && sound !== 'madinah-recorded' && sound !== 'adhan-recorded' && <option value={sound}>{t('prayerOwnSound')}</option>}
            <option value="none">{t('prayerNoAlert')}</option></select></td>
          <td className="py-2"><button type="button" data-prayer-hear={prayer} title={t('prayerHear')} aria-label={`${name}: ${t('prayerHear')}`} disabled={!active || !aloud} onClick={() => void athan.triggerTestAlert(prayer)}
            className="grid size-8 place-items-center rounded-lg text-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40"><Play className="size-4" aria-hidden="true" /></button></td>
        </tr>;
      })}</tbody>
    </table>
    <p data-prayer-focus-moved className="text-xs text-muted">{t('notificationPrefsMoved')}</p>
    <details data-prayer-dhikr className="group rounded-xl border border-border">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-3 focus-visible:outline-2 focus-visible:outline-focus"><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-text">{t('notificationDhikr')}</span>
        <span data-prayer-dhikr-on className="block truncate text-xs text-muted">{on.length ? on.map(nameOf).join(' · ') : t('prayerDhikrNone')}</span></span><ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" /></summary>
      <div className="border-t border-border px-3 pb-3">
        {reminders.map(item => <div key={item.id} data-dhikr-row={item.id} className="flex flex-wrap items-center gap-2 border-b border-border py-2 text-sm">
          <label className="flex min-w-40 flex-1 cursor-pointer items-center gap-2"><input type="checkbox" checked={item.enabled} onChange={event => void change(item.id, { enabled: event.target.checked })} />{nameOf(item)}</label>
          {(item.enabled || item.kind === 'custom') && <>
            {item.kind === 'custom' && <input maxLength={200} dir="auto" aria-label={t('notificationTitle')} placeholder={t('notificationTitle')} className={`${box} min-w-40 flex-1`} value={typed[item.id]?.title ?? item.title} onChange={event => type(item, 'title', event.target.value)} onBlur={() => leave(item, 'title')} />}
            <select aria-label={`${nameOf(item)}: ${t('notificationTime')}`} className={box} value={item.prayer ?? ''} onChange={event => void change(item.id, { prayer: (event.target.value || null) as PrayerName | null })}>
              <option value="">{t('notificationFixed')}</option>{PRAYERS.filter(prayer => prayer !== 'sunrise').map(prayer => <option key={prayer} value={prayer}>{PRAYER_LABELS[prayer][uiLang]}</option>)}</select>
            {item.prayer
              ? <input type="number" min={-720} max={720} title={t('notificationOffset')} aria-label={`${nameOf(item)}: ${t('notificationOffset')}`} className={`${box} w-20`} value={typed[item.id]?.offset ?? item.offsetMinutes} onChange={event => type(item, 'offset', event.target.value)} onBlur={() => leave(item, 'offset')} />
              : <input type="time" aria-label={`${nameOf(item)}: ${t('notificationFixed')}`} className={box} value={typed[item.id]?.time ?? item.time} onChange={event => type(item, 'time', event.target.value)} onBlur={() => leave(item, 'time')} />}
            {item.prayer && <span className="order-last w-full text-end text-xs text-muted">{t('notificationOffset')}</span>}
            {item.kind === 'custom' && <button type="button" data-dhikr-remove title={t('notificationRemove')} aria-label={`${nameOf(item)}: ${t('notificationRemove')}`} onClick={() => void keep(now => ({ dhikrReminders: (now.dhikrReminders ?? DEFAULT_DHIKR_REMINDERS).filter(other => other.id !== item.id) }))}
              className="grid size-8 place-items-center rounded-lg text-muted hover:text-danger focus-visible:outline-2 focus-visible:outline-focus"><Trash2 className="size-4" aria-hidden="true" /></button>}
          </>}
        </div>)}
        <Button type="button" size="sm" variant="secondary" className="mt-3" data-notification-add-custom disabled={reminders.length >= 60}
          onClick={() => void keep(now => ({ dhikrReminders: [...(now.dhikrReminders ?? DEFAULT_DHIKR_REMINDERS), { id: crypto.randomUUID(), kind: 'custom', title: '', enabled: false, time: '12:00', prayer: null, offsetMinutes: 0 }] }))}>{t('notificationAddCustom')}</Button>
      </div>
    </details>
    <div data-prayer-hijri className="flex items-center gap-2 rounded-xl border border-border p-3" title={t('athanHijriAdjustHint')}>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-text">{t('prayerHijri')}</span><span dir="auto" className="block text-xs text-muted">{uiLang === 'ar' ? hijriDate.formattedAr : hijriDate.formattedEn}</span></span>
      {([-1, 1] as const).map(step => <React.Fragment key={step}>{step === 1 && <bdi dir="ltr" data-prayer-hijri-value className="min-w-8 text-center text-sm tabular-nums">{new Intl.NumberFormat(uiLang === 'ar' ? 'ar-EG' : 'en', { signDisplay: 'exceptZero' }).format(moved)}</bdi>}
        <button type="button" data-prayer-hijri-step={step} disabled={moved * step >= 2} title={t(step < 0 ? 'athanHijriAdjustMinus' : 'athanHijriAdjustPlus')} aria-label={t(step < 0 ? 'athanHijriAdjustMinus' : 'athanHijriAdjustPlus')} onClick={() => void move(step)}
          className="grid size-8 place-items-center rounded-lg border border-border text-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40">{step < 0 ? <Minus className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}</button></React.Fragment>)}
    </div>
    <p role={state === 'failed' ? 'alert' : 'status'} data-prayer-kept={state} className={`min-h-4 text-xs ${state === 'failed' ? 'text-danger' : 'text-muted'}`}>{state === 'failed' ? t('studyActionFailed') : state === 'saved' ? t('prayerKept') : t('prayerKeptHint')}</p>
  </section>;
}
