import type { LockStatus } from './quiet-times';
import type { AddonEnabledMap, AddonId } from './addons';
import type { NotificationRecord } from './notifications';

/**
 * KEY-599: notifications are grouped by where they come from. The source is derived from the
 * stored record (kind + key prefix), so older history needs no migration and no stored field.
 */
export type NotificationSource = 'tasks' | 'athan' | 'quran' | 'feed' | 'extensions' | 'cards' | 'other';

/** Display order of the groups in the notification center. */
export const NOTIFICATION_SOURCES: readonly NotificationSource[] = ['tasks', 'athan', 'quran', 'feed', 'extensions', 'cards', 'other'];

/** The add-on that owns a source; `null` means it is part of the core app and is never turned off. */
export const NOTIFICATION_SOURCE_ADDON: Readonly<Record<NotificationSource, AddonId | null>> = {
  tasks: null,
  athan: 'athan',
  quran: 'quran',
  feed: 'feed',
  extensions: 'browserExtensions',
  cards: 'anki',
  other: null,
};

type SourceInput = Pick<NotificationRecord, 'kind' | 'key'>;

export function notificationSource(record: SourceInput): NotificationSource {
  switch (record.kind) {
    case 'prayer':
    case 'dhikr':
      return 'athan';
    case 'wird':
    case 'khatmah':
      return 'quran';
    case 'rss':
      return 'feed';
    case 'extension':
      return 'extensions';
    case 'study':
      return typeof record.key === 'string' && record.key.startsWith('deck-sync:') ? 'cards' : 'tasks';
    default:
      return 'other';
  }
}

/** True when the add-on behind this record's source is on (core sources are always on). */
export function notificationSourceEnabled(record: SourceInput, isEnabled: (id: AddonId) => boolean): boolean {
  const addon = NOTIFICATION_SOURCE_ADDON[notificationSource(record)];
  return addon === null || isEnabled(addon);
}

export function visibleNotifications<T extends SourceInput>(records: readonly T[], enabled: AddonEnabledMap | undefined): T[] {
  return records.filter(record => notificationSourceEnabled(record, id => enabled?.[id] !== false));
}

/** A prayer time or a dhikr means nothing the day after: such a notice leaves the list after a whole day. */
export function notificationPast(record: Pick<NotificationRecord, 'kind' | 'createdAt'>, now = Date.now()): boolean {
  return (record.kind === 'prayer' || record.kind === 'dhikr') && now - Date.parse(record.createdAt) >= 86_400_000;
}

/** Unread = created after the center was last opened, and still waiting (new or suppressed while focusing). */
export function isUnread(record: Pick<NotificationRecord, 'createdAt' | 'status'>, seenAt: string | null): boolean {
  if (record.status !== 'new' && record.status !== 'suppressed') return false;
  if (!seenAt) return true;
  return Date.parse(record.createdAt) > Date.parse(seenAt);
}

export interface NotificationGroup<T> { source: NotificationSource; records: T[] }

export function groupNotifications<T extends SourceInput>(records: readonly T[]): NotificationGroup<T>[] {
  const buckets = new Map<NotificationSource, T[]>();
  for (const record of records) {
    const source = notificationSource(record);
    const bucket = buckets.get(source);
    if (bucket) bucket.push(record); else buckets.set(source, [record]);
  }
  return NOTIFICATION_SOURCES.filter(source => buckets.has(source)).map(source => ({ source, records: buckets.get(source)! }));
}

/** KEY-599: the core notification bridge (`window.electronAPI.notifications`), independent of any add-on. */
export interface NotificationsAPI {
  history: () => Promise<NotificationRecord[]>;
  action: (id: string, action: 'snooze' | 'done' | 'open') => Promise<NotificationRecord[]>;
  clear: (source?: NotificationSource) => Promise<NotificationRecord[]>;
  seenAt: () => Promise<string | null>;
  markSeen: () => Promise<string>;
  /** KEY-603: the operating system's own alert sound. */
  systemSound: () => Promise<void>;
  setContext: (context: { focused: boolean; language: 'ar' | 'en' }) => Promise<void>;
  onReceived: (callback: (record: NotificationRecord) => void) => () => void;
  onOpen: (callback: (record: NotificationRecord) => void) => () => void;
  /** KEY-606: the quiet-time / prayer-time lock. */
  lockState: () => Promise<LockStatus>;
  lockBypass: () => Promise<LockStatus>;
  onLockChanged: (callback: (status: LockStatus) => void) => () => void;
}
