import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_TABS, findTab, parseClosed, pushClosed, tabsReducer, type TabsState } from '../../src/shared/workspace-tabs';

// KEY-471: Ctrl+Shift+T brings a closed grouped tab back into its group.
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
  const closed = pushClosed([], findTab(s, 't2')!, s.groups![0]);
  s = tabsReducer(s, { type: 'close', id: 't2', homeId: 'h', now: 11 });
  const r = tabsReducer(s, { type: 'reopen', tab: closed[0], id: 'r1', now: 12 });
  assert.deepEqual(order(r), [['t1', null], ['t3', 'g'], ['r1', 'g'], ['t4', null]]);
  assert.equal(r.activeId, 'r1');
});

test('a tab that closed with the last tab of its group brings the group back, same name and colour', () => {
  let s = setup();
  const group = s.groups![0];
  let closed = pushClosed([], findTab(s, 't2')!, group);
  s = tabsReducer(s, { type: 'close', id: 't2', homeId: 'h', now: 11 });
  closed = pushClosed(closed, findTab(s, 't3')!, s.groups![0]);
  s = tabsReducer(s, { type: 'close', id: 't3', homeId: 'h2', now: 12 });
  assert.equal(s.groups?.length ?? 0, 0, 'the group is gone with its last tab');
  // Saved and loaded again (the closed list is persisted).
  const loaded = parseClosed(JSON.stringify(closed));
  const r = tabsReducer(s, { type: 'reopen', tab: loaded[0], id: 'r1', now: 13 });
  assert.deepEqual(r.groups, [{ id: 'g', name: 'مراجعة', color: 'green', collapsed: false }]);
  assert.equal(findTab(r, 'r1')!.groupId, 'g');
  const r2 = tabsReducer(r, { type: 'reopen', tab: loaded[1], id: 'r2', now: 14 });
  assert.deepEqual(r2.tabs.filter(tab => tab.groupId === 'g').map(tab => tab.id), ['r1', 'r2'], 'the second reopened tab joins it');
  assert.equal(findTab(r2, 'r1')!.closedGroup, undefined, 'open tabs carry no closed-group record');
});

test('closed tabs saved before this change (no group record) still reopen, ungrouped', () => {
  const s = setup();
  const legacy = parseClosed(JSON.stringify([{ id: 'x', openedAt: 1, lastActiveAt: 1, history: [{ view: 'library', title: '' }], index: 0 }]));
  const r = tabsReducer(s, { type: 'reopen', tab: legacy[0], id: 'r1', now: 12 });
  assert.equal(findTab(r, 'r1')!.groupId, undefined);
});
