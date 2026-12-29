import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/renderer/translations';
import { notificationActions, notificationDays } from '../../src/shared/notification-sources';
import { orderGlobalSearchGroups, type GlobalSearchGroup, type GlobalSearchResult } from '../../src/shared/global-search';
import { searchAppCommands } from '../../src/renderer/components/layout/command-items';
import { onePerPlace } from '../../src/renderer/components/layout/recent-places';
import type { RecentItem } from '../../src/shared/workspace-tabs';

const result = (source: GlobalSearchResult['source'], extra: Partial<GlobalSearchResult> = {}): GlobalSearchResult =>
  ({ id: source, source, title: source, snippet: '', target: '', copyText: '', score: 1, ...extra });
const group = (source: GlobalSearchGroup['source'], extra: Partial<GlobalSearchResult> = {}) =>
  ({ source, items: [result(source, extra)], total: 1 }) as unknown as GlobalSearchGroup;

describe('KEY-966: the top bar', () => {
  it('puts a place first when its name is what was typed, in English and in Arabic', () => {
    for (const [query, lang] of [['Quran', 'en'], ['القرآن', 'ar'], ['القران', 'ar'], ['قرآن', 'ar'], ['quran', 'ar']] as const) {
      const place = searchAppCommands(query, true, lang).find(match => match.def.viewMode === 'quran');
      assert.equal(place?.titleMatch, true, query);
    }
    assert.ok(!searchAppCommands('Qur', true, 'en').some(match => match.titleMatch), 'the beginning of a name is not the name');
  });

  it('leaves the settings at their own place behind such a place', () => {
    const groups = new Map([group('settings', { wholeQueryMatch: true }), group('quran'), group('commands', { titleMatch: true, wholeQueryMatch: true })].map(entry => [entry.source, entry] as const));
    const order = orderGlobalSearchGroups(groups, 'quran').map(entry => entry.source);
    assert.equal(order[0], 'commands');
    assert.ok(order.indexOf('settings') > order.indexOf('quran'));
    assert.equal(order.length, 3);
  });

  it('shows the newest message first, under its day', () => {
    const now = new Date(2026, 11, 29, 9, 0), at = (day: number, hour: number) => ({ createdAt: new Date(2026, 11, day, hour).toISOString() });
    const days = notificationDays([at(28, 23), at(29, 5), at(20, 8), at(29, 8), { createdAt: 'nonsense' }], now);
    assert.deepEqual(days.map(entry => [entry.day, entry.records.length]), [['today', 2], ['yesterday', 1], ['earlier', 2]]);
    assert.equal(days[0].records[0].createdAt, at(29, 8).createdAt);
    assert.equal(days[2].records[1].createdAt, 'nonsense');
    assert.deepEqual(notificationDays([], now), []);
  });

  it('offers only what can be done', () => {
    const can = (kind: string, status = 'unread', extra = {}) => notificationActions({ kind, status, key: kind, ...extra } as Parameters<typeof notificationActions>[0]);
    assert.deepEqual(can('prayer'), { open: null, later: false });
    assert.deepEqual(can('wird'), { open: 'page', later: true });
    assert.deepEqual(can('wird', 'done'), { open: null, later: false });
    assert.deepEqual(can('rss'), { open: 'read', later: false });
    assert.deepEqual(can('storage'), { open: 'space', later: false });
    assert.equal(can('study', 'unread', { taskId: 'a' }).open, 'task');
    assert.equal(can('study').open, 'planner');
  });

  it('names a book once, at its last page', () => {
    const item = (view: string, target: string) => ({ view, target, title: target }) as unknown as RecentItem;
    const kept = onePerPlace([item('reader', 'book:a#p=9'), item('reader', 'book:a#p=3'), item('notes', 'note:1'), item('notes', 'note:2'), item('quran', 'quran:hafs:2:3'), item('quran', 'quran:hafs:2:1')]);
    assert.deepEqual(kept.map(entry => entry.target), ['book:a#p=9', 'note:1', 'note:2', 'quran:hafs:2:3']);
  });
});
