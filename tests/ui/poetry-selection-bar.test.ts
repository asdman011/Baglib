import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { PoetrySelectionBar } from '../../src/renderer/components/poetry/PoetrySelectionBar';

const none = () => {};
const bar = (over: Partial<Parameters<typeof PoetrySelectionBar>[0]> = {}) => renderToStaticMarkup(createElement(WorkspaceProvider, null, createElement(PoetrySelectionBar, {
  count: 2, copied: false, canAdd: true, onAdd: none, onNote: none, onCopy: none, lists: { label: 'Save to lists', children: [] }, more: [], onClose: none,
  colors: [{ id: 'amber', label: 'Amber', color: '#fbbf24', onPick: none }], ...over,
})));

test('BYN-04: the bar stands at the bottom, says how many verses are chosen, and holds no field of its own', () => {
  const html = bar();
  assert.match(html, /bottom-5/);
  assert.match(html, /data-poetry-selection-count[^>]*>[^<]+</);
  for (const name of ['add', 'note', 'copy', 'lists', 'color', 'more', 'close']) assert.ok(html.includes(`data-poetry-selection-${name}`), name);
  assert.ok(!html.includes('<textarea'));
});

test('BYN-04: at the last verse no more can be added, and copying is said in the button', () => {
  assert.match(bar({ canAdd: false }), /data-poetry-selection-add="true"[^>]*disabled/);
  assert.notEqual(bar({ copied: true }), bar());
});

test('BYN-04: a verse has one way to a note: the note box, not a second store', () => {
  const reader = fs.readFileSync('src/renderer/components/poetry/PoetryReader.tsx', 'utf8');
  assert.ok(!reader.includes('saveKnowledge'));
  assert.ok(reader.includes('SavedPoetryNotes'), 'what was saved the old way stays readable');
});
