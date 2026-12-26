import type { Board, BoardColor, BoardEdge, BoardItem, BoardSummary } from './boards';

export const BOARD_MIGRATION_SETTING_KEY = 'boards.migration.v1';

export type BoardMigrationUnmappedKind =
  | 'card-target'
  | 'mindmap-edge-label'
  | 'dangling-edge'
  | 'unsupported-field';

export interface BoardMigrationUnmappedItem {
  kind: BoardMigrationUnmappedKind;
  itemId?: string;
  detail: string;
}

export interface BoardMigrationItemReport {
  boardId: string;
  boardTitle: string;
  documentId: string;
  mapped: {
    nodes: number;
    connectors: number;
    mindmapNodes: number;
    groups: number;
  };
  unmapped: BoardMigrationUnmappedItem[];
}

export interface BoardMigrationRecord {
  documentId: string;
  manuscriptId: string;
  boardTitle: string;
  migratedAt: string;
  unmappedCount: number;
}

export interface BoardMigrationState {
  promptDismissed?: boolean;
  manuscriptId?: string;
  migrated: Record<string, BoardMigrationRecord>;
}

export interface BoardMigrationStatus {
  pendingCount: number;
  pendingBoards: BoardSummary[];
  promptDismissed: boolean;
  manuscriptId?: string;
  migratedCount: number;
}

export interface BoardMigrationResult {
  manuscriptId: string;
  migrated: BoardMigrationItemReport[];
  skippedCount: number;
}

export interface BoardGroupInput {
  id: string;
  title?: string;
  itemIds: string[];
}

export type MigratedBoardInput = Board & {
  groups?: BoardGroupInput[];
};

const COLOR_MAP: Record<BoardColor, { fill: string; stroke: string }> = {
  amber: { fill: '--affine-palette-shape-yellow', stroke: '--affine-palette-line-yellow' },
  sky: { fill: '--affine-palette-shape-blue', stroke: '--affine-palette-line-blue' },
  emerald: { fill: '--affine-palette-shape-green', stroke: '--affine-palette-line-green' },
  rose: { fill: '--affine-palette-shape-red', stroke: '--affine-palette-line-red' },
  violet: { fill: '--affine-palette-shape-purple', stroke: '--affine-palette-line-purple' },
  slate: { fill: '--affine-palette-shape-grey', stroke: '--affine-palette-line-grey' },
};

const ARABIC_RE = /[\u0600-\u06FF]/u;

function surfaceText(value: string) {
  return {
    'affine:surface:text': true,
    delta: value ? [{ insert: value }] : [],
  };
}

function surfaceYMap(json: Record<string, unknown>) {
  return {
    'affine:surface:ymap': true,
    json,
  };
}

function fractionalIndex(order: number): string {
  // Valid monotonically increasing fractional-indexing keys ('a0', 'a1', ..., 'a9', 'b0', ...)
  const prefix = String.fromCharCode(97 + Math.min(25, Math.floor(order / 10)));
  const suffix = order % 10;
  return `${prefix}${suffix}${order >= 260 ? order.toString(36) : ''}`;
}

function formatItemText(item: BoardItem): string {
  const parts: string[] = [];
  if (item.label && item.label.trim() && item.label.trim() !== item.text.trim()) {
    parts.push(item.label.trim());
  }
  if (item.text.trim()) {
    parts.push(item.text.trim());
  }
  if (item.target) {
    parts.push(`[${item.target}]`);
  }
  return parts.join('\n');
}

function findMindmapRoot(items: BoardItem[], edges: BoardEdge[]): string | null {
  if (items.length === 0) return null;
  const ids = new Set(items.map(i => i.id));
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const item of items) {
    inDegree.set(item.id, 0);
    outDegree.set(item.id, 0);
  }
  for (const edge of edges) {
    if (edge.from === edge.to || !ids.has(edge.from) || !ids.has(edge.to)) continue;
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    outDegree.set(edge.from, (outDegree.get(edge.from) ?? 0) + 1);
  }
  // Prefer a node with 0 incoming edges and >0 outgoing edges
  const rootCandidate = items.find(
    i => (inDegree.get(i.id) ?? 0) === 0 && (outDegree.get(i.id) ?? 0) > 0
  );
  if (rootCandidate) return rootCandidate.id;
  // Otherwise top-most / first item
  return items[0].id;
}

function computeBoundingBox(items: BoardItem[]): [number, number, number, number] {
  if (items.length === 0) return [0, 0, 200, 100];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of items) {
    if (item.x < minX) minX = item.x;
    if (item.y < minY) minY = item.y;
    if (item.x + item.w > maxX) maxX = item.x + item.w;
    if (item.y + item.h > maxY) maxY = item.y + item.h;
  }
  return [
    Math.round(minX),
    Math.round(minY),
    Math.max(100, Math.round(maxX - minX)),
    Math.max(60, Math.round(maxY - minY)),
  ];
}

function edgeBoundingBox(from: BoardItem, to: BoardItem): string {
  const x1 = from.x + from.w / 2;
  const y1 = from.y + from.h / 2;
  const x2 = to.x + to.w / 2;
  const y2 = to.y + to.h / 2;
  const minX = Math.round(Math.min(x1, x2));
  const minY = Math.round(Math.min(y1, y2));
  const w = Math.max(1, Math.round(Math.abs(x2 - x1)));
  const h = Math.max(1, Math.round(Math.abs(y2 - y1)));
  return `[${minX},${minY},${w},${h}]`;
}

/**
 * Pure mapper from a legacy Study Board JSON object into a BlockSuite edgeless DocSnapshot JSON string.
 * Reports every aspect that cannot be losslessly represented in BlockSuite edgeless.
 */
export function mapBoardToEdgelessSnapshot(
  board: MigratedBoardInput,
  options: {
    documentId: string;
    dir?: 'rtl' | 'ltr';
    untitledLabel?: string;
  }
): {
  snapshot: string;
  report: Omit<BoardMigrationItemReport, 'boardId' | 'boardTitle' | 'documentId'>;
} {
  const title = board.title?.trim() || options.untitledLabel || 'Untitled';
  const isRtl =
    options.dir === 'rtl' ||
    ARABIC_RE.test(title) ||
    board.items.some(item => ARABIC_RE.test(item.text) || ARABIC_RE.test(item.label ?? ''));

  const elements: Record<string, Record<string, unknown>> = {};
  const unmapped: BoardMigrationUnmappedItem[] = [];
  const itemById = new Map<string, BoardItem>();
  let order = 0;

  // 1. Map nodes (cards & sticky notes) to BlockSuite shape elements
  for (const item of board.items) {
    itemById.set(item.id, item);
    const palette = COLOR_MAP[item.color] ?? COLOR_MAP.slate;
    const textValue = formatItemText(item);
    const shapeId = item.id;

    elements[shapeId] = {
      id: shapeId,
      type: 'shape',
      index: fractionalIndex(order++),
      seed: Math.abs(hashString(shapeId)) % 100000 || 1,
      shapeType: 'rect',
      radius: item.kind === 'card' ? 0.1 : 0,
      filled: true,
      fillColor: palette.fill,
      strokeWidth: 2,
      strokeColor: palette.stroke,
      strokeStyle: 'solid',
      shapeStyle: 'General',
      xywh: `[${Math.round(item.x)},${Math.round(item.y)},${Math.round(item.w)},${Math.round(item.h)}]`,
      text: surfaceText(textValue),
      textAlign: isRtl ? 'right' : 'center',
      textHorizontalAlign: isRtl ? 'right' : 'center',
      textVerticalAlign: 'center',
      textResizing: 1, // AUTO_HEIGHT
      fontSize: 16,
      color: '--affine-palette-line-black',
    };

    if (item.target) {
      unmapped.push({
        kind: 'card-target',
        itemId: item.id,
        detail: `Interactive study-card link "${item.target}" preserved as text in shape`,
      });
    }
  }

  // 2. Map mind-map tree when preset === 'mind'
  let mindmapNodes = 0;
  const mindmapEdgeIds = new Set<string>();
  if (board.preset === 'mind' && board.items.length > 0) {
    const rootId = findMindmapRoot(board.items, board.edges);
    if (rootId) {
      const nodeDetails: Record<string, { index: string; parent?: string }> = {};
      nodeDetails[rootId] = { index: 'a0' };
      const visited = new Set<string>([rootId]);
      const queue: string[] = [rootId];
      let childSeq = 0;

      while (queue.length > 0) {
        const currentId = queue.shift()!;
        for (const edge of board.edges) {
          if (edge.from === currentId && itemById.has(edge.to) && !visited.has(edge.to)) {
            visited.add(edge.to);
            nodeDetails[edge.to] = {
              index: fractionalIndex(childSeq++),
              parent: currentId,
            };
            mindmapEdgeIds.add(edge.id);
            if (edge.label.trim()) {
              unmapped.push({
                kind: 'mindmap-edge-label',
                itemId: edge.id,
                detail: `Mind-map branch label "${edge.label.trim()}" kept as overlay connector`,
              });
              // Keep as connector too so the label is not lost
              mindmapEdgeIds.delete(edge.id);
            }
            queue.push(edge.to);
          }
        }
      }

      mindmapNodes = visited.size;
      if (mindmapNodes > 1) {
        const mindmapId = `${board.id}-mindmap`;
        const mindmapItems = board.items.filter(i => visited.has(i.id));
        const [bx, by, bw, bh] = computeBoundingBox(mindmapItems);
        elements[mindmapId] = {
          id: mindmapId,
          type: 'mindmap',
          index: fractionalIndex(order++),
          layoutType: isRtl ? 1 : 0, // 1 = LayoutType.LEFT (RTL), 0 = LayoutType.RIGHT (LTR)
          style: 1,
          xywh: `[${bx},${by},${bw},${bh}]`,
          children: surfaceYMap(nodeDetails),
        };
      }
    }
  }

  // 3. Map arrows / edges to BlockSuite connector elements
  let connectors = 0;
  for (const edge of board.edges) {
    if (mindmapEdgeIds.has(edge.id)) continue;
    const fromItem = itemById.get(edge.from);
    const toItem = itemById.get(edge.to);
    if (!fromItem || !toItem) {
      unmapped.push({
        kind: 'dangling-edge',
        itemId: edge.id,
        detail: `Edge "${edge.id}" references missing node (${edge.from} -> ${edge.to})`,
      });
      continue;
    }

    const connectorId = edge.id;
    const hasLabel = Boolean(edge.label && edge.label.trim());
    elements[connectorId] = {
      id: connectorId,
      type: 'connector',
      index: fractionalIndex(order++),
      mode: 0, // ConnectorMode.Straight
      stroke: '--affine-palette-line-grey',
      strokeWidth: 2,
      strokeStyle: 'solid',
      frontEndpointStyle: 'None',
      rearEndpointStyle: 'Arrow',
      source: { id: edge.from },
      target: { id: edge.to },
      xywh: edgeBoundingBox(fromItem, toItem),
      ...(hasLabel
        ? {
            text: surfaceText(edge.label.trim()),
            labelDisplay: true,
          }
        : {}),
    };
    connectors += 1;
  }

  // 4. Map optional groups to BlockSuite group elements
  let groups = 0;
  if (Array.isArray(board.groups)) {
    for (const grp of board.groups) {
      const validIds = grp.itemIds.filter(id => itemById.has(id));
      if (validIds.length === 0) continue;
      const childrenJson: Record<string, boolean> = {};
      for (const id of validIds) childrenJson[id] = true;
      const groupItems = validIds.map(id => itemById.get(id)!);
      const [gx, gy, gw, gh] = computeBoundingBox(groupItems);
      elements[grp.id] = {
        id: grp.id,
        type: 'group',
        index: fractionalIndex(order++),
        title: surfaceText(grp.title?.trim() || title),
        xywh: `[${gx},${gy},${gw},${gh}]`,
        children: surfaceYMap(childrenJson),
      };
      groups += 1;
    }
  }

  const snapshotObj = {
    type: 'page',
    meta: {
      id: options.documentId,
      title,
      createDate: Date.now(),
      tags: [],
    },
    blocks: {
      type: 'block',
      id: `${options.documentId}-page`,
      flavour: 'affine:page',
      version: 2,
      props: {
        title: { '$blocksuite:internal:text$': true, delta: [{ insert: title }] },
      },
      children: [
        {
          type: 'block',
          id: `${options.documentId}-surface`,
          flavour: 'affine:surface',
          version: 5,
          props: {
            elements,
          },
          children: [],
        },
        {
          type: 'block',
          id: `${options.documentId}-note`,
          flavour: 'affine:note',
          version: 1,
          // The page is for reading only: it would lie on the canvas as a blank box behind the board.
          props: {
            displayMode: 'doc',
          },
          children: [
            {
              type: 'block',
              id: `${options.documentId}-paragraph`,
              flavour: 'affine:paragraph',
              version: 1,
              props: {
                type: 'text',
                text: { '$blocksuite:internal:text$': true, delta: [] },
              },
              children: [],
            },
          ],
        },
      ],
    },
  };

  return {
    snapshot: JSON.stringify(snapshotObj),
    report: {
      mapped: {
        nodes: board.items.length,
        connectors,
        mindmapNodes,
        groups,
      },
      unmapped,
    },
  };
}

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return h;
}
