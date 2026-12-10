import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NotificationService } from '../../src/main/services/notifications';
import { groupNotifications, isUnread, notificationSource, notificationSourceEnabled, visibleNotifications } from '../../src/shared/notification-sources';
import type { NotificationRecord } from '../../src/shared/notifications';
import type { ISettingsRepository } from '../../src/main/database/repositories/settings.repository';
import type { AddonId } from '../../src/shared/addons';

function repository(): ISettingsRepository {
  const values = new Map<string, unknown>();
  return {
    get: <T>(key: string, fallback?: T) => structuredClone((values.has(key) ? values.get(key) : fallback) as T),
    set: (key, value) => { values.set(key, structuredClone(value)); },
    delete: key => values.delete(key),
    getAll: () => Object.fromEntries(values),
  };
}
const input = (kind: NotificationRecord['kind'], key: string) => ({ kind, key, title: `${kind} ${key}`, body: '', target: 'dashboard' as const });

test('every record kind maps to one source; deck sync is cards, planner is tasks', () => {
  assert.equal(notificationSource({ kind: 'prayer', key: 'x' }), 'athan');
  assert.equal(notificationSource({ kind: 'dhikr', key: 'x' }), 'athan');
  assert.equal(notificationSource({ kind: 'wird', key: 'x' }), 'quran');
  assert.equal(notificationSource({ kind: 'khatmah', key: 'x' }), 'quran');
  assert.equal(notificationSource({ kind: 'rss', key: 'x' }), 'feed');
  assert.equal(notificationSource({ kind: 'extension', key: 'x' }), 'extensions');
  assert.equal(notificationSource({ kind: 'study', key: 'deck-sync:abc:1' }), 'cards');
  assert.equal(notificationSource({ kind: 'study', key: 'planner:t1:2026-12-10T10:00' }), 'tasks');
  assert.equal(notificationSource({ kind: 'unknown' as NotificationRecord['kind'], key: 'x' }), 'other');
});

test('groups follow the fixed source order and keep record order inside a group', () => {
  const records = [input('rss', 'r1'), input('study', 'planner:a'), input('prayer', 'p1'), input('rss', 'r2')];
  const groups = groupNotifications(records);
  assert.deepEqual(groups.map(group => group.source), ['tasks', 'athan', 'feed']);
  assert.deepEqual(groups[2].records.map(record => record.key), ['r1', 'r2']);
});

test('a turned-off add-on hides its records; core sources always show', () => {
  const records = [input('rss', 'r'), input('extension', 'e'), input('study', 'planner:a'), input('study', 'deck-sync:d'), input('wird', 'w')];
  const visible = visibleNotifications(records, { feed: false, browserExtensions: false, anki: false, quran: true });
  assert.deepEqual(visible.map(record => record.key), ['planner:a', 'w']);
  assert.equal(notificationSourceEnabled({ kind: 'study', key: 'planner:x' }, () => false), true);
});

test('unread means waiting and newer than the last time the center was opened', () => {
  assert.equal(isUnread({ createdAt: '2026-12-10T10:00:00Z', status: 'new' }, null), true);
  assert.equal(isUnread({ createdAt: '2026-12-10T10:00:00Z', status: 'suppressed' }, '2026-12-10T09:00:00Z'), true);
  assert.equal(isUnread({ createdAt: '2026-12-10T10:00:00Z', status: 'new' }, '2026-12-10T11:00:00Z'), false);
  assert.equal(isUnread({ createdAt: '2026-12-10T10:00:00Z', status: 'done' }, null), false);
});

test('service: a turned-off source publishes nothing and stores nothing', () => {
  const delivered: NotificationRecord[] = [];
  const enabled = new Set<AddonId>(['athan']);
  const service = new NotificationService(repository(), { deliver: record => delivered.push(record), open: () => {} }, () => false);
  service.setSourceFilter(record => notificationSourceEnabled(record, id => enabled.has(id)));
  assert.equal(service.publish(input('rss', 'rss:1')), null);
  assert.ok(service.publish(input('prayer', 'p:1')));
  assert.ok(service.publish(input('study', 'planner:t')));
  assert.deepEqual(service.history().map(record => record.key).sort(), ['p:1', 'planner:t']);
  assert.equal(delivered.length, 2);
});

test('service: in focus mode records are stored and announced quietly (suppressed), never as new', () => {
  const delivered: NotificationRecord[] = [];
  const service = new NotificationService(repository(), { deliver: record => delivered.push(record), open: () => {} }, () => false);
  service.setFocused(true);
  const record = service.publish(input('study', 'planner:quiet'));
  assert.equal(record?.status, 'suppressed');
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].status, 'suppressed');
  service.setFocused(false);
  assert.equal(service.publish(input('study', 'planner:loud'))?.status, 'new');
});

test('service: clear by source keeps the others; seen time is stored', () => {
  let now = new Date('2026-12-10T10:00:00Z');
  const service = new NotificationService(repository(), { deliver: () => {}, open: () => {} }, () => false, () => now);
  service.publish(input('rss', 'rss:1'));
  service.publish(input('prayer', 'p:1'));
  service.publish(input('study', 'planner:t'));
  assert.deepEqual(service.clear('feed').map(record => record.key).sort(), ['p:1', 'planner:t']);
  assert.equal(service.seenAt(), null);
  now = new Date('2026-12-10T11:00:00Z');
  assert.equal(service.markSeen(), '2026-12-10T11:00:00.000Z');
  assert.equal(service.seenAt(), '2026-12-10T11:00:00.000Z');
  assert.deepEqual(service.clear(), []);
});

test('KEY-601: focus breakthrough lets prayer alerts pop up; quiet hours and other kinds stay quiet', () => {
  let quiet = false;
  let mode: 'off' | 'popup' | 'sound' = 'off';
  const service = new NotificationService(repository(), { deliver: () => {}, open: () => {} }, () => quiet);
  service.setFocusBreakthrough(record => record.kind === 'prayer' && mode !== 'off');
  service.setFocused(true);
  assert.equal(service.publish(input('prayer', 'p:off'))?.status, 'suppressed');
  mode = 'popup';
  assert.equal(service.publish(input('prayer', 'p:popup'))?.status, 'new');
  assert.equal(service.publish(input('dhikr', 'd:popup'))?.status, 'suppressed');
  assert.equal(service.publish(input('study', 'planner:popup'))?.status, 'suppressed');
  mode = 'sound';
  assert.equal(service.publish(input('prayer', 'p:sound'))?.status, 'new');
  quiet = true;
  assert.equal(service.publish(input('prayer', 'p:quiet'))?.status, 'suppressed');
});

test('KEY-601: saved breakthrough choice is read safely and validated', async () => {
  const { focusBreakthrough, validateReminderSettings } = await import('../../src/shared/notifications');
  const { DEFAULT_ATHAN_SETTINGS } = await import('../../src/shared/athan-calculator');
  assert.equal(focusBreakthrough(DEFAULT_ATHAN_SETTINGS), 'off');
  assert.equal(focusBreakthrough(null), 'off');
  const settings = structuredClone(DEFAULT_ATHAN_SETTINGS);
  settings.notifications.focusBreakthrough = 'sound';
  assert.equal(focusBreakthrough(settings), 'sound');
  validateReminderSettings(settings);
  (settings.notifications as { focusBreakthrough?: string }).focusBreakthrough = 'loud';
  assert.equal(focusBreakthrough(settings), 'off');
  assert.throws(() => validateReminderSettings(settings), /invalid-breakthrough/);
});
