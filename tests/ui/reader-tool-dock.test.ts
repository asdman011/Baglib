import test from 'node:test';
import assert from 'node:assert/strict';
import { clampDockPosition, DEFAULT_DOCK_TOOLS, DOCK_MARGIN, dropDock, parseDockPrefs, placeDockTool, snapDockPosition } from '../../src/renderer/libs/reader/tool-dock';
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
  assert.deepEqual(snapDockPosition({ x: 930, y: 390 }, size, area), { x: 1000 - 48 - DOCK_MARGIN, y: 292 }, 'above the assistant button');
  assert.deepEqual(snapDockPosition({ x: 400, y: 100 }, size, area), { x: 400, y: 100 });
});

test('KEY-828: a drop beside the page sticks to it, one over the page or in the open stays, and the window edge wins', () => {
  const size = { width: 44, height: 300 }, area = { width: 1400, height: 700 }, page = { start: 400, end: 1000 };
  assert.deepEqual(dropDock({ x: 330, y: 50 }, size, area, page), { x: 340, y: 50, beside: 'start' });
  assert.deepEqual(dropDock({ x: 1025, y: 50 }, size, area, page), { x: 1016, y: 50, beside: 'end' });
  assert.deepEqual(dropDock({ x: 600, y: 50 }, size, area, page), { x: 600, y: 50 });
  assert.deepEqual(dropDock({ x: 200, y: 50 }, size, area, page), { x: 200, y: 50 });
  assert.deepEqual(dropDock({ x: 30, y: 50 }, size, area, page), { x: DOCK_MARGIN, y: 50 });
  assert.deepEqual(dropDock({ x: 100, y: 50 }, size, { width: 700, height: 700 }, { start: 60, end: 660 }), { x: 100, y: 50 }, 'no room beside the page');
  assert.deepEqual(parseDockPrefs(JSON.stringify({ position: { x: 5, y: 9, beside: 'end' } })).position, { x: 5, y: 9, beside: 'end' });
  assert.deepEqual(parseDockPrefs(JSON.stringify({ position: { x: 5, y: 9, beside: 'top' } })).position, { x: 5, y: 9 });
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
