import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { BoardStore } from '../../src/main/services/boards';
import { BoardMigrationService } from '../../src/main/services/board-migration.service';
import { areStudyBoardsVisible, STUDY_BOARDS_RETIRED, type Board } from '../../src/shared/boards';
import { mapBoardToEdgelessSnapshot, type MigratedBoardInput } from '../../src/shared/board-migration';
import { parseBoardTarget, validStudyTarget } from '../../src/shared/study-notes';
import { navItemAvailable } from '../../src/renderer/components/layout/nav-model';
import { navigateStudyReference, studyTargetView } from '../../src/renderer/utils/study-navigation';
import { consumeOpenManuscriptDocument, MANUSCRIPT_OPEN_EVENT } from '../../src/shared/manuscript-transfer';

function sha256File(filePath: string): string {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

test('Switch and fallback visibility for study boards', () => {
  assert.equal(STUDY_BOARDS_RETIRED, true);
  // Research editor installed -> boards hidden by default
  assert.equal(areStudyBoardsVisible(true), false);
  assert.equal(navItemAvailable('notes-boards', true), false);
  assert.equal(navItemAvailable('notes-editor', true), true);

  // Research editor NOT installed -> fallback keeps boards visible
  assert.equal(areStudyBoardsVisible(false), true);
  assert.equal(navItemAvailable('notes-boards', false), true);
  assert.equal(navItemAvailable('notes-editor', false), false);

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

test('BoardMigrationService migrates idempotently and never modifies original JSON files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-k454-'));
  try {
    const db = new Database(':memory:');
    runMigrations(db, migrations);
    const store = new BoardStore(tmpDir);

    store.save({
      id: 'b-ar',
      title: 'خريطة النحو',
      preset: 'mind',
      items: [
        { id: 'n1', kind: 'card', x: 0, y: 0, w: 200, h: 90, text: 'الكلام', color: 'amber' },
        { id: 'n2', kind: 'card', x: -300, y: 0, w: 200, h: 90, text: 'الاسم', color: 'sky' },
      ],
      edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '' }],
      expectedRevision: 0,
    });
    store.save({
      id: 'b-en',
      title: 'Logic Notes',
      preset: 'blank',
      items: [
        { id: 'n3', kind: 'sticky', x: 50, y: 50, w: 180, h: 90, text: 'Premise', color: 'rose' },
      ],
      edges: [],
      expectedRevision: 0,
    });

    const hashArBefore = sha256File(path.join(tmpDir, 'b-ar.json'));
    const hashEnBefore = sha256File(path.join(tmpDir, 'b-en.json'));

    const service = new BoardMigrationService(db, store);
    const status1 = service.getStatus();
    assert.equal(status1.pendingCount, 2);
    assert.equal(status1.promptDismissed, false);

    const res1 = service.migrateAll({ manuscriptTitle: 'Migrated Study Boards', dir: 'rtl' });
    assert.equal(res1.migrated.length, 2);
    assert.equal(res1.skippedCount, 0);

    // Verify original JSON files are byte-identical
    assert.equal(sha256File(path.join(tmpDir, 'b-ar.json')), hashArBefore);
    assert.equal(sha256File(path.join(tmpDir, 'b-en.json')), hashEnBefore);

    // Verify documents exist in manuscript_document with primary_mode='edgeless'
    const resolved = service.resolveMigratedDocument('b-ar');
    assert.ok(resolved);
    const docRow = db
      .prepare('SELECT primary_mode, title FROM manuscript_document WHERE id = ?')
      .get(resolved.documentId) as { primary_mode: string; title: string };
    assert.equal(docRow.primary_mode, 'edgeless');
    assert.equal(docRow.title, 'خريطة النحو');

    // Second run is idempotent -> 0 new documents
    const status2 = service.getStatus();
    assert.equal(status2.pendingCount, 0);
    const res2 = service.migrateAll();
    assert.equal(res2.migrated.length, 0);
    assert.equal(res2.skippedCount, 2);

    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('board: target links validate and redirect to migrated canvas document when editor is installed', async () => {
  assert.equal(validStudyTarget('board:ar-mind-1'), true);
  assert.equal(validStudyTarget('board:bad/id'), false);
  assert.deepEqual(parseBoardTarget('board:ar-mind-1'), { id: 'ar-mind-1' });
  assert.equal(studyTargetView('board:ar-mind-1', []), 'notes-editor');

  const events: string[] = [];
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window: unknown }).window = {
    CustomEvent: class CustomEventPolyfill {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    dispatchEvent(evt: { type: string }) {
      events.push(evt.type);
      return true;
    },
    electronAPI: {
      researchEditor: { available: async () => true },
      boards: {
        resolveMigrated: async (id: string) =>
          id === 'ar-mind-1' ? { manuscriptId: 'ms-1', documentId: 'doc-ar-1' } : null,
      },
    },
  };

  try {
    await navigateStudyReference('board:ar-mind-1', [], () => {}, () => {});
    assert.equal(consumeOpenManuscriptDocument(), 'doc-ar-1');
    assert.ok(events.includes(MANUSCRIPT_OPEN_EVENT));
  } finally {
    (globalThis as { window?: unknown }).window = origWindow;
  }
});
