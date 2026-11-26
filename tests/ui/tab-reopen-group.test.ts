import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_TABS,
  TAB_LIMITS,
  currentLocation,
  findTab,
  isClosedGroupEntry,
  parseClosed,
  pushClosed,
  tabsReducer,
  type ClosedEntry,
  type TabsState,
} from '../../src/shared/workspace-tabs';

// KEY-471 & KEY-476: Ctrl+Shift+T brings a closed grouped tab back into its group, or restores a whole closed group in one step.
function setup(): TabsState {
  let s = EMPTY_TABS;
  const views = ['library', 'quran', 'sunnah', 'notes'] as const;
  for (let n = 1; n <= 4; n++) s = tabsReducer(s, { type: 'open', id: `t${n}`, location: { view: views[n - 1], title: '' }, now: n });
  s = tabsReducer(s, { type: 'group', ids: ['t2', 't3'], groupId: 'g', name: 'مراجعة', color: 'green' });
  return tabsReducer(s, { type: 'activate', id: 't4', now: 10 });
}
const order = (s: TabsState) => s.tabs.map(tab => [tab.id, tab.groupId ?? null]);

test('a tab closed from a group that still exists reopens inside it, after its last tab', () => {
  let s = setup();
  const closed = pushClosed([], findTab(s, 't2')!, s.groups![0], { groupComplete: false, beforeId: 't3' });
  assert.equal(isClosedGroupEntry(closed[0]), false);
  s = tabsReducer(s, { type: 'close', id: 't2', homeId: 'h', now: 11 });
  if (isClosedGroupEntry(closed[0])) throw new Error('expected single tab');
  const r = tabsReducer(s, { type: 'reopen', tab: closed[0], id: 'r1', now: 12 });
  assert.deepEqual(order(r), [['t1', null], ['t3', 'g'], ['r1', 'g'], ['t4', null]]);
  assert.equal(r.activeId, 'r1');
});

test('closing all tabs of a group one after another restores the whole group in one step, persisted and sanitised', () => {
  let s = setup();
  const group = s.groups![0];
  let closed = pushClosed([], findTab(s, 't2')!, group, { groupComplete: false, beforeId: 't3' });
  s = tabsReducer(s, { type: 'close', id: 't2', homeId: 'h', now: 11 });
  closed = pushClosed(closed, findTab(s, 't3')!, s.groups![0], { groupComplete: true });
  s = tabsReducer(s, { type: 'close', id: 't3', homeId: 'h2', now: 12 });
  assert.equal(s.groups?.length ?? 0, 0, 'the group is gone with its last tab');
  assert.equal(closed.length, 1, 'consecutive tabs of the closed group collapse into one closed-group entry');

  const loaded = parseClosed(JSON.stringify(closed));
  assert.equal(loaded.length, 1);
  assert.equal(isClosedGroupEntry(loaded[0]), true);
  if (!isClosedGroupEntry(loaded[0])) throw new Error('expected closed group entry');
  assert.deepEqual(loaded[0].group, { id: 'g', name: 'مراجعة', color: 'green' });
  assert.deepEqual(loaded[0].tabs.map(tab => currentLocation(tab).view), ['quran', 'sunnah']);

  const r = tabsReducer(s, { type: 'reopenGroup', entry: loaded[0], ids: ['r1', 'r2'], now: 13 });
  assert.deepEqual(r.groups, [{ id: 'g', name: 'مراجعة', color: 'green', collapsed: false }]);
  assert.deepEqual(r.tabs.filter(tab => tab.groupId === 'g').map(tab => [tab.id, currentLocation(tab).view]), [['r1', 'quran'], ['r2', 'sunnah']]);
  assert.equal(findTab(r, 'r1')!.closedGroup, undefined);
  assert.equal(r.activeId, 'r1');
});

test('closing a 3-tab group in reverse order still restores its tabs in original order', () => {
  let s = EMPTY_TABS;
  s = tabsReducer(s, { type: 'open', id: 'a', location: { view: 'library', title: '' }, now: 1 });
  s = tabsReducer(s, { type: 'open', id: 'b', location: { view: 'quran', title: '' }, now: 2 });
  s = tabsReducer(s, { type: 'open', id: 'c', location: { view: 'sunnah', title: '' }, now: 3 });
  s = tabsReducer(s, { type: 'group', ids: ['a', 'b', 'c'], groupId: 'g3', name: 'Research', color: 'blue' });
  const group = s.groups![0];

  let closed: ClosedEntry[] = [];
  closed = pushClosed(closed, findTab(s, 'c')!, group, { groupComplete: false, afterId: 'b' });
  s = tabsReducer(s, { type: 'close', id: 'c', homeId: 'h1', now: 4 });
  closed = pushClosed(closed, findTab(s, 'b')!, s.groups![0], { groupComplete: false, afterId: 'a' });
  s = tabsReducer(s, { type: 'close', id: 'b', homeId: 'h2', now: 5 });
  closed = pushClosed(closed, findTab(s, 'a')!, s.groups![0], { groupComplete: true });
  s = tabsReducer(s, { type: 'close', id: 'a', homeId: 'h3', now: 6 });

  assert.equal(closed.length, 1);
  if (!isClosedGroupEntry(closed[0])) throw new Error('expected closed group entry');
  assert.deepEqual(closed[0].tabs.map(tab => tab.id), ['a', 'b', 'c']);

  const r = tabsReducer(s, { type: 'reopenGroup', entry: closed[0], ids: ['ra', 'rb', 'rc'], now: 7 });
  assert.deepEqual(r.tabs.filter(tab => tab.groupId === 'g3').map(tab => currentLocation(tab).view), ['library', 'quran', 'sunnah']);
});

test('closed group entries respect TAB_LIMITS.maxClosed and malformed entries are dropped', () => {
  let s = setup();
  const group = s.groups![0];
  let closed: ClosedEntry[] = [];
  for (let i = 0; i < TAB_LIMITS.maxClosed + 3; i++) {
    closed = pushClosed(closed, { ...findTab(s, 't2')!, id: `x${i}` }, group, { groupComplete: true });
  }
  assert.equal(closed.length, TAB_LIMITS.maxClosed);
  const parsed = parseClosed([
    { kind: 'group', group: { id: 'ok', name: 'OK', color: 'invalid' }, tabs: [findTab(s, 't2')] },
    { kind: 'group', group: { id: '', name: 'Bad', color: 'red' }, tabs: [findTab(s, 't2')] },
    { kind: 'group', group: { id: 'empty', name: 'Empty', color: 'red' }, tabs: [] },
  ]);
  assert.equal(parsed.length, 1);
  assert.ok(isClosedGroupEntry(parsed[0]) && parsed[0].group.color === 'grey');
});

test('closed tabs saved before this change (no group record) still reopen, ungrouped', () => {
  const s = setup();
  const legacy = parseClosed(JSON.stringify([{ id: 'x', openedAt: 1, lastActiveAt: 1, history: [{ view: 'library', title: '' }], index: 0 }]));
  assert.equal(isClosedGroupEntry(legacy[0]), false);
  if (isClosedGroupEntry(legacy[0])) throw new Error('expected single tab');
  const r = tabsReducer(s, { type: 'reopen', tab: legacy[0], id: 'r1', now: 12 });
  assert.equal(findTab(r, 'r1')!.groupId, undefined);
});
