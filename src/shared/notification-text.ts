import { translations } from '../renderer/translations';
import { PRAYER_LABELS } from './athan-calculator';
import type { DhikrReminder } from './notifications';
export function notificationMinutes(count: number, language: 'ar' | 'en'): string {
  const text = translations[language];
  const forms = { zero: text.notificationMinutesZero, one: text.notificationMinutesOne, two: text.notificationMinutesTwo, few: text.notificationMinutesFew, many: text.notificationMinutesMany, other: text.notificationMinutesOther };
  const numberLocale = language === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US';
  return forms[new Intl.PluralRules(language).select(count)].replace('{count}', new Intl.NumberFormat(numberLocale).format(count));
}
export function dhikrTitle(reminder: DhikrReminder, language: 'ar' | 'en'): string {
  const text = translations[language];
  if (reminder.kind === 'afterPrayer' && reminder.prayer) {
    return text.notificationAfterPrayerNamed.replace('{prayer}', PRAYER_LABELS[reminder.prayer][language]);
  }
  return { morning: text.notificationMorning, evening: text.notificationEvening, afterPrayer: text.notificationAfterPrayer, custom: reminder.title || text.notificationCustom }[reminder.kind];
}
