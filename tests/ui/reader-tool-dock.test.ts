import test from 'node:test';
import assert from 'node:assert/strict';
import { clampDockPosition, DEFAULT_DOCK_TOOLS, DOCK_MARGIN, parseDockPrefs, placeDockTool, snapDockPosition } from '../../src/renderer/libs/reader/tool-dock';
import { recentlyOpened } from '../../src/shared/recent-books';

test('saved dock settings: missing or broken values fall back to the default tools, shown and not faded', () => {
  assert.deepEqual(parseDockPrefs(null), { tools: [...DEFAULT_DOCK_TOOLS], position: null, fade: false, hidden: false });
  assert.deepEqual(parseDockPrefs('{not json'), { tools: [...DEFAULT_DOCK_TOOLS], position: null, fade: false, hidden: false });
  const parsed = parseDockPrefs(JSON.stringify({ tools: ['comment', 'nope', 'select', 'comment'], position: { x: 40, y: 'x' }, fade: true, hidden: 1 }));
  assert.deepEqual(parsed, { tools: ['comment', 'select'], position: null, fade: true, hidden: false });
  assert.deepEqual(parseDockPrefs(JSON.stringify({ tools: [], position: { x: 5, y: 9 } })).position, { x: 5, y: 9 });
});

test('the dock stays inside the reading area and snaps to an edge when dropped near it', () => {
  const size = { width: 48, height: 300 };
  const area = { width: 1000, height: 700 };
  assert.deepEqual(clampDockPosition({ x: -30, y: 900 }, size, area), { x: 0, y: 400 });
  assert.deepEqual(snapDockPosition({ x: 30, y: 100 }, size, area), { x: DOCK_MARGIN, y: 100 });
  assert.deepEqual(snapDockPosition({ x: 930, y: 100 }, size, area), { x: 1000 - 48 - DOCK_MARGIN, y: 100 });
  assert.deepEqual(snapDockPosition({ x: 400, y: 100 }, size, area), { x: 400, y: 100 });
});

test('tools are added or reordered at the place they are dropped', () => {
  assert.deepEqual(placeDockTool(['select', 'highlight', 'comment'], 'comment', 0), ['comment', 'select', 'highlight']);
  assert.deepEqual(placeDockTool(['select', 'highlight'], 'stamp', 1), ['select', 'stamp', 'highlight']);
  assert.deepEqual(placeDockTool(['select'], 'measure', 99), ['select', 'measure']);
});

test('Open recent lists other books by when they were last opened, newest first', () => {
  const book = (id: string) => ({ id, title: id });
  const opened = new Map([['a', 10], ['b', 30], ['c', 20]]);
  assert.deepEqual(recentlyOpened([book('a'), book('b'), book('c'), book('d')], opened, 'b').map(entry => entry.id), ['c', 'a']);
});
