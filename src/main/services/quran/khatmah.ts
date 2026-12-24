import { randomUUID } from 'node:crypto';
import { WIRD_PRAYERS, addDays, dateDay, khatmahStats, localDate, validateKhatmah, wirdConfig } from '../../../shared/khatmah';
import type { KhatmahBinding, KhatmahConfig, KhatmahMutation, KhatmahPlan, WirdPrayer, WirdSettings } from '../../../shared/types/khatmah';
import type { ISettingsRepository } from '../../database/repositories/settings.repository';

const key = 'quran.khatmah.v1';

export class KhatmahService {
  constructor(private settings: ISettingsRepository, private now: () => Date = () => new Date()) {}

  list(): KhatmahPlan[] {
    const stored = this.settings.get<{ version: number; plans: KhatmahPlan[] }>(key);
    if (stored === undefined) return [];
    try {
      if (stored.version !== 1 || !Array.isArray(stored.plans) || stored.plans.length > 20) throw new Error();
      const ids = new Set<string>();
      for (const plan of stored.plans) {
        validateKhatmah(plan, plan.binding);
        if (typeof plan.id !== 'string' || ids.has(plan.id) || typeof plan.paused !== 'boolean' || !Array.isArray(plan.reads) || plan.reads.length > 604) throw new Error();
        ids.add(plan.id);
        const pages = new Set<number>();
        for (const read of plan.reads) {
          if (!Number.isInteger(read.page) || read.page < 1 || read.page > 604 || pages.has(read.page) || dateDay(read.date) < dateDay(plan.startDate)) throw new Error();
          pages.add(read.page);
        }
        if (plan.remindedOn) dateDay(plan.remindedOn);
      }
      return stored.plans;
    } catch { throw new Error('storage'); }
  }

  private save(plans: KhatmahPlan[]): KhatmahPlan[] {
    this.settings.set(key, { version: 1, plans });
    return plans;
  }

  create(config: KhatmahConfig, binding: KhatmahBinding): KhatmahPlan[] {
    const valid = validateKhatmah(config, binding);
    const plans = this.list();
    if (plans.length >= 20) throw new Error('busy');
    return this.save([...plans, { ...valid, id: randomUUID(), binding, paused: false, reads: [] }]);
  }

  /** The plan that is the daily wird, if there is one. */
  daily(): KhatmahPlan | undefined { return this.list().find(plan => plan.daily); }

  /** Sets the daily wird: a new plan the first time, and afterwards the same plan, which keeps what was read unless it starts at another page. */
  setDaily(settings: WirdSettings, base: { script: string; layout: string; title: string }, binding?: KhatmahBinding): KhatmahPlan[] {
    if (!settings || !Number.isInteger(settings.goal) || settings.goal < 1 || settings.goal > 3660 || typeof settings.prayers !== 'boolean') throw new Error('invalid-resource');
    const today = localDate(this.now());
    const plans = this.list();
    const plan = plans.find(candidate => candidate.daily);
    if (!plan) {
      if (!binding) throw new Error('invalid-resource');
      if (plans.length >= 20) throw new Error('busy');
      return this.save([...plans, { ...validateKhatmah(wirdConfig(settings, base, today), binding), id: randomUUID(), binding, paused: false, reads: [] }]);
    }
    const fresh = settings.startPage !== null;
    const elapsed = fresh ? 0 : Math.max(0, dateDay(today) - dateDay(plan.startDate));
    const config = wirdConfig(settings, { script: plan.script, layout: plan.layout, title: plan.title }, today);
    Object.assign(plan, validateKhatmah({ ...config, startDate: fresh ? today : plan.startDate, durationDays: settings.goal + elapsed, targetDate: addDays(today, settings.goal - 1), startPage: settings.startPage ?? plan.startPage }, plan.binding), { paused: false, remindedOn: undefined, remindedSlot: undefined });
    if (fresh) plan.reads = [];
    return this.save(plans);
  }

  mutate(query: Exclude<KhatmahMutation, { action: 'create' } | { action: 'daily' }>): KhatmahPlan[] {
    if (!query || typeof query.id !== 'string') throw new Error('invalid-resource');
    const plans = this.list();
    const plan = plans.find(candidate => candidate.id === query.id);
    if (!plan) throw new Error('invalid-resource');
    if (query.action === 'delete') return this.save(plans.filter(candidate => candidate.id !== query.id));
    if (query.action === 'edit') {
      const valid = validateKhatmah(plan.daily ? { ...query.config, daily: true, goal: plan.goal, startPage: plan.startPage, prayers: plan.prayers } : query.config, plan.binding);
      if (plan.reads.some(read => read.date < valid.startDate)) throw new Error('invalid-resource');
      Object.assign(plan, valid);
    } else if (query.action === 'pause') {
      if (typeof query.paused !== 'boolean') throw new Error('invalid-resource');
      plan.paused = query.paused;
    } else if (query.action === 'mark') {
      const today = localDate(this.now());
      if (query.script !== plan.script || query.layout !== plan.layout || typeof query.read !== 'boolean' || !Array.isArray(query.pages) || !query.pages.length || query.pages.length > 604 || query.pages.some(page => !Number.isInteger(page) || page < 1 || page > 604) || (query.read && (plan.paused || today < plan.startDate))) throw new Error('invalid-resource');
      const pages = new Set(query.pages);
      if (query.read) {
        for (const page of pages) if (!plan.reads.some(read => read.page === page)) plan.reads.push({ page, date: today });
      } else plan.reads = plan.reads.filter(read => !pages.has(read.page));
    } else throw new Error('invalid-resource');
    return this.save(plans);
  }

  /** `prayerTimes` are today's, on the same clock as `clock`; without them a reminder tied to a prayer waits. */
  remind(show: (plan: KhatmahPlan, slot?: WirdPrayer) => boolean, prayer?: { clock: string; times: Record<WirdPrayer, string> } | null): void {
    const now = this.now();
    const today = localDate(now);
    const own = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    // Ten minutes after the call, so the reminder does not meet the prayer itself.
    const minutes = (time: string) => { const [hour, minute] = time.split(':').map(Number); return hour * 60 + minute; };
    const passed = (name: WirdPrayer) => !!prayer && minutes(prayer.clock) >= minutes(prayer.times[name]) + 10;
    const plans = this.list();
    let changed = false;
    for (const plan of plans) {
      if (!plan.reminder.enabled || plan.paused || plan.startDate > today) continue;
      const stats = khatmahStats(plan, today);
      if (!stats.todayPages.length) continue;
      if (plan.reminder.each) {
        const slot = [...WIRD_PRAYERS].reverse().find(passed);
        const key = `${today}:${slot}`;
        if (!slot || plan.remindedSlot === key) continue;
        const due = Math.ceil(stats.todayShare.length * (WIRD_PRAYERS.indexOf(slot) + 1) / 5);
        if (stats.todayShare.length - stats.todayPages.length >= due) continue;
        if (show(plan, slot)) { plan.remindedSlot = key; changed = true; }
        continue;
      }
      if (plan.remindedOn === today || (plan.reminder.prayer ? !passed(plan.reminder.prayer) : own < plan.reminder.time)) continue;
      if (show(plan)) { plan.remindedOn = today; changed = true; }
    }
    if (changed) this.save(plans);
  }

  acknowledgeReminder(id: string, date: string): void {
    if (date !== localDate(this.now())) return;
    const plans = this.list();
    const plan = plans.find(candidate => candidate.id === id);
    if (!plan || !plan.reminder.enabled || plan.paused) return;
    plan.remindedOn = date;
    this.save(plans);
  }
}
