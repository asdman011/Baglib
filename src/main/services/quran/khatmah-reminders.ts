import { powerMonitor } from 'electron';
import { notificationService, prayerClockNow } from '../../ipc/notifications';
import { settingsRepository } from '../../database/repositories/settings.repository';
import { confirmedQuitCleanup } from '../quit-cleanup';
import { translations } from '../../../renderer/translations';
import { KhatmahService } from './khatmah';
import { WIRD_PRAYERS, khatmahStats, localDate, pageRanges } from '../../../shared/khatmah';

export const khatmahService = new KhatmahService(settingsRepository);
let stopHandle: (() => void) | null = null;
let quitCleanupRegistered = false;

export function isKhatmahRemindersRunning(): boolean {
  return stopHandle !== null;
}

export function stopKhatmahReminders(): void {
  if (!stopHandle) return;
  const cleanup = stopHandle;
  stopHandle = null;
  cleanup();
}

export function startKhatmahReminders(): void {
  if (stopHandle) return;
  const check = () => {
    try {
      khatmahService.remind((plan, slot) => {
        const text = translations[plan.reminder.language];
        const pages = khatmahStats(plan).todayPages;
        const share = slot ? pages.slice(0, Math.max(1, Math.ceil(pages.length / (WIRD_PRAYERS.length - WIRD_PRAYERS.indexOf(slot))))) : pages;
        notificationService.publish({ key: `${localDate()}:khatmah:${plan.id}${slot ? ':' + slot : ''}`, kind: 'khatmah', target: 'quran',
          title: plan.daily ? text.wirdReminderTitle : text.khatmahReminderTitle,
          body: plan.daily ? text.khatmahPages.replace('{pages}', pageRanges(share)) : text.khatmahReminderBody.replace('{title}', plan.title) });
        return true;
      }, prayerClockNow());
    } catch (error) { console.error('[baglib:khatmah] Reminder check failed', error); }
  };
  const timer = setInterval(check, 30_000);
  timer.unref();
  const initial = setTimeout(check, 10_000);
  initial.unref?.();
  powerMonitor.on('resume', check);
  stopHandle = () => {
    clearInterval(timer);
    clearTimeout(initial);
    powerMonitor.removeListener('resume', check);
  };
  if (!quitCleanupRegistered) {
    quitCleanupRegistered = true;
    confirmedQuitCleanup.register(() => stopKhatmahReminders());
  }
}
