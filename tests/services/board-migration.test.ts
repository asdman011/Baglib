import test from 'node:test';
import assert from 'node:assert/strict';
import { areStudyBoardsVisible, STUDY_BOARDS_RETIRED } from '../../src/shared/boards';
import { mapBoardToEdgelessSnapshot, type MigratedBoardInput } from '../../src/shared/board-migration';
import { parseBoardTarget, validStudyTarget } from '../../src/shared/study-notes';
import { navItemAvailable } from '../../src/renderer/components/layout/nav-model';
import { navigateStudyReference, studyTargetView } from '../../src/renderer/utils/study-navigation';
import { hasOlderWriting } from '../../src/renderer/components/notes/EditorBringIn';
import { parseTabs } from '../../src/shared/workspace-tabs';

test('Switch and fallback visibility for study boards', () => {
  assert.equal(STUDY_BOARDS_RETIRED, true);
  // Research editor installed -> boards hidden by default
  assert.equal(areStudyBoardsVisible(true), false);
  assert.equal(navItemAvailable('notes-boards', true), false);

  // Research editor NOT installed -> fallback keeps boards visible
  assert.equal(areStudyBoardsVisible(false), true);
  assert.equal(navItemAvailable('notes-boards', false), true);

  // Internal switch flipped off -> boards visible even when editor installed
  assert.equal(areStudyBoardsVisible(true, false), true);
});

test('mapBoardToEdgelessSnapshot maps nodes, connectors, groups and reports unmapped targets', () => {
  const board: MigratedBoardInput = {
    id: 'en-board-1',
    title: 'Argument Structure',
    preset: 'argument',
    createdAt: '2026-11-24T10:00:00.000Z',
    updatedAt: '2026-11-24T10:00:00.000Z',
    revision: 1,
    items: [
      { id: 'c1', kind: 'card', x: 10, y: 20, w: 220, h: 100, text: 'Main claim', color: 'amber', target: 'note:n1' },
      { id: 'c2', kind: 'sticky', x: 300, y: 180, w: 200, h: 90, text: 'Supporting evidence', color: 'emerald' },
    ],
    edges: [
      { id: 'e1', from: 'c2', to: 'c1', label: 'supports' },
      { id: 'e-bad', from: 'c2', to: 'missing-id', label: 'dangling' },
    ],
    groups: [
      { id: 'g1', title: 'Core', itemIds: ['c1', 'c2'] },
    ],
  };

  const { snapshot, report } = mapBoardToEdgelessSnapshot(board, { documentId: 'doc-en-1', dir: 'ltr' });
  const parsed = JSON.parse(snapshot);
  const surface = parsed.blocks.children.find((b: { flavour: string }) => b.flavour === 'affine:surface');
  assert.ok(surface);
  const elements = surface.props.elements;

  assert.equal(elements.c1.type, 'shape');
  assert.equal(elements.c1.xywh, '[10,20,220,100]');
  assert.equal(elements.c1.textAlign, 'center');
  assert.ok(elements.c1.text['affine:surface:text']);
  assert.equal(elements.c2.type, 'shape');
  assert.equal(elements.e1.type, 'connector');
  assert.equal(elements.e1.source.id, 'c2');
  assert.equal(elements.e1.target.id, 'c1');
  assert.equal(elements.e1.text.delta[0].insert, 'supports');
  assert.equal(elements.g1.type, 'group');
  assert.equal(elements.g1.children['affine:surface:ymap'], true);
  assert.deepEqual(elements.g1.children.json, { c1: true, c2: true });

  assert.deepEqual(report.mapped, { nodes: 2, connectors: 1, mindmapNodes: 0, groups: 1 });
  assert.equal(report.unmapped.length, 2);
  assert.equal(report.unmapped[0].kind, 'card-target');
  assert.equal(report.unmapped[1].kind, 'dangling-edge');
});

test('mapBoardToEdgelessSnapshot maps Arabic RTL mind maps with LayoutType.LEFT', () => {
  const arMind: Board = {
    id: 'ar-mind-1',
    title: 'أصول الفقه',
    preset: 'mind',
    createdAt: '2026-11-24T10:00:00.000Z',
    updatedAt: '2026-11-24T10:00:00.000Z',
    revision: 1,
    items: [
      { id: 'root', kind: 'card', x: 0, y: 0, w: 220, h: 100, text: 'الأدلة الشرعية', color: 'amber' },
      { id: 'b1', kind: 'card', x: -320, y: -120, w: 200, h: 90, text: 'القرآن الكريم', color: 'sky' },
      { id: 'b2', kind: 'card', x: -320, y: 120, w: 200, h: 90, text: 'السنة النبوية', color: 'emerald' },
    ],
    edges: [
      { id: 'e1', from: 'root', to: 'b1', label: '' },
      { id: 'e2', from: 'root', to: 'b2', label: 'مصدر ثانٍ' },
    ],
  };

  const { snapshot, report } = mapBoardToEdgelessSnapshot(arMind, { documentId: 'doc-ar-1', dir: 'rtl' });
  const parsed = JSON.parse(snapshot);
  const surface = parsed.blocks.children.find((b: { flavour: string }) => b.flavour === 'affine:surface');
  const elements = surface.props.elements;
  const mindmap = elements['ar-mind-1-mindmap'];

  assert.ok(mindmap, 'mindmap element should be created');
  assert.equal(mindmap.type, 'mindmap');
  assert.equal(mindmap.layoutType, 1, 'Arabic RTL mind map must use LayoutType.LEFT (1)');
  assert.equal(mindmap.children['affine:surface:ymap'], true);
  assert.equal(mindmap.children.json.b1.parent, 'root');
  assert.equal(mindmap.children.json.b2.parent, 'root');
  assert.equal(elements.root.textAlign, 'right');

  // e2 had a label, so it is kept as an overlay connector and reported
  assert.equal(report.mapped.mindmapNodes, 3);
  assert.equal(report.mapped.connectors, 1);
  assert.equal(report.unmapped.some(u => u.kind === 'mindmap-edge-label'), true);
});

// KEY-837: the Notes Editor is gone; what pointed at it opens Notes.
const BOARD = '162be7a7-3a82-4b5d-adac-9f67f4f0d4e4';
const withApi = async (api: unknown, run: () => Promise<void>) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const events: string[] = [];
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: { electronAPI: api, dispatchEvent: (event: Event) => { events.push(event.type); return true; } } });
  try { await run(); } finally { if (before) Object.defineProperty(globalThis, 'window', before); else delete (globalThis as { window?: unknown }).window; }
  return events;
};

test('a link to a board opens the note it became, and the boards themselves only where notes have no canvas', async () => {
  const target = `board:${BOARD}`;
  assert.equal(validStudyTarget(target), true);
  assert.equal(parseBoardTarget(target)?.id, BOARD);
  assert.equal(studyTargetView(target), 'notes');
  const opened: string[] = [];
  const go = () => navigateStudyReference(target, [], () => {}, id => { opened.push(id); });
  await withApi({ studyNotes: { list: async () => [{ id: BOARD }] }, researchEditor: { available: async () => true } }, go);
  assert.deepEqual(opened, [BOARD]);
  await withApi({ studyNotes: { list: async () => [] }, researchEditor: { available: async () => true } }, async () => { await assert.rejects(go(), /missing-board/); });
  assert.deepEqual(await withApi({ studyNotes: { list: async () => [] }, researchEditor: { available: async () => false } }, go), ['baglib:open-boards']);
  assert.deepEqual(opened, [BOARD]);
});

test('older boards are offered to Notes until they are there; an empty board is not', async () => {
  const board = (items: unknown[]) => ({ id: BOARD, title: 'خريطة', preset: 'blank', revision: 1, createdAt: '', updatedAt: '', items, edges: [] });
  const card = { id: 'c1', kind: 'card', x: 0, y: 0, w: 200, h: 90, text: 'الفكرة', color: 'amber' };
  const api = (items: unknown[]) => ({ manuscripts: { list: async () => [] }, boards: { list: async () => [{ id: BOARD, title: 'خريطة' }], get: async () => board(items) } });
  await withApi(api([card]), async () => {
    assert.equal(await hasOlderWriting(new Set()), true);
    assert.equal(await hasOlderWriting(new Set([BOARD])), false);
  });
  await withApi(api([]), async () => { assert.equal(await hasOlderWriting(new Set()), false); });
});

test('a tab that was left on the Notes Editor opens the notes', () => {
  const state = parseTabs({ version: 1, tabs: [{ id: 't1', openedAt: 1, lastActiveAt: 1, history: [{ view: 'notes-editor', title: 'مسودة' }], index: 0 }], activeId: 't1' });
  assert.equal(state.tabs[0].history[0].view, 'notes');
});
