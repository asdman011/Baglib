import { randomUUID } from 'node:crypto';
import type { ISettingsRepository } from '../database/repositories/settings.repository';
import { NOTIFICATION_HISTORY_KEY, type NotificationRecord } from '../../shared/notifications';
import { notificationPast, notificationSource, type NotificationSource } from '../../shared/notification-sources';

/** KEY-599: when the notification center was last opened; records after it count as unread. */
export const NOTIFICATION_SEEN_KEY = 'notifications.seen-at.v1';
type PublishInput = Pick<NotificationRecord, 'key' | 'kind' | 'title' | 'body' | 'target' | 'taskId'>;

export interface NotificationSink {
  /** Called for every stored record; `status: 'suppressed'` means it arrived quietly (focus or quiet hours). */
  deliver: (record: NotificationRecord) => void;
  open: (record: NotificationRecord) => void;
}
export class NotificationService {
  private focused = false;
  /** KEY-599: a turned-off add-on publishes nothing; set by the IPC layer from the add-on state. */
  private sourceAllowed: (record: Pick<NotificationRecord, 'kind' | 'key'>) => boolean = () => true;
  /** KEY-601: a record that may still pop up while focusing (prayer time, when the user chose so). Quiet hours always win. */
  private breaksFocus: (record: Pick<NotificationRecord, 'kind' | 'key'>) => boolean = () => false;
  constructor(private repo: ISettingsRepository, private sink: NotificationSink, private suppressed: () => boolean, private now = () => new Date()) {}

  setFocused(focused: boolean): void { this.focused = focused; }
  setSourceFilter(allowed: (record: Pick<NotificationRecord, 'kind' | 'key'>) => boolean): void { this.sourceAllowed = allowed; }
  setFocusBreakthrough(breaks: (record: Pick<NotificationRecord, 'kind' | 'key'>) => boolean): void { this.breaksFocus = breaks; }
  isFocused(): boolean { return this.focused; }
  isQuietHours(): boolean { return this.suppressed(); }
  /** Whether this record arrives quietly: quiet hours, or focus mode unless it may break through. */
  isSuppressedFor(record: Pick<NotificationRecord, 'kind' | 'key'>): boolean { return this.suppressed() || (this.focused && !this.breaksFocus(record)); }
  seenAt(): string | null { return this.repo.get<string | null>(NOTIFICATION_SEEN_KEY, null) ?? null; }
  markSeen(): string { const at = this.now().toISOString(); this.repo.set(NOTIFICATION_SEEN_KEY, at); return at; }
  /** Removes every record of one source, or all records when no source is given. */
  clear(source?: NotificationSource): NotificationRecord[] {
    const kept = source ? this.history().filter(record => notificationSource(record) !== source) : [];
    this.save(kept);
    return kept;
  }
  history(): NotificationRecord[] { const now = this.now().getTime(); return (this.repo.get<NotificationRecord[]>(NOTIFICATION_HISTORY_KEY, []) ?? []).filter(record => !notificationPast(record, now)); }
  isSuppressed(): boolean { return this.focused || this.suppressed(); }
  publish(input: PublishInput): NotificationRecord | null {
    if (!this.sourceAllowed(input)) return null;
    const history = this.history();
    const existing = history.find(record => record.key === input.key);
    if (existing) return existing;
    const record: NotificationRecord = { ...input, id: randomUUID(), createdAt: this.now().toISOString(), status: this.isSuppressedFor(input) ? 'suppressed' : 'new' };
    this.save([record, ...history]);
    this.sink.deliver(record);
    return record;
  }
  action(id: string, action: 'snooze' | 'done' | 'open'): NotificationRecord[] {
    if (!['snooze', 'done', 'open'].includes(action)) throw new Error('invalid-action');
    const history = this.history();
    const record = history.find(item => item.id === id);
    if (!record) throw new Error('missing-notification');
    if (action === 'open') this.sink.open(record);
    else {
      record.status = action === 'done' ? 'done' : 'snoozed';
      record.snoozedUntil = action === 'snooze' ? new Date(this.now().getTime() + 10 * 60_000).toISOString() : undefined;
      this.save(history);
    }
    return history;
  }
  checkSnoozes(): void {
    if (this.isSuppressed()) return;
    const history = this.history();
    const due = history.filter(record => record.status === 'snoozed' && Date.parse(record.snoozedUntil ?? '') <= this.now().getTime());
    if (!due.length) return;
    for (const record of due) { record.status = 'new'; delete record.snoozedUntil; }
    this.save(history);
    for (const record of due) this.sink.deliver(record);
  }
  private save(history: NotificationRecord[]): void { this.repo.set(NOTIFICATION_HISTORY_KEY, history.slice(0, 500)); }
}
