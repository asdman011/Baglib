/**
 * KEY-914: rules for which BlockSuite extensions, "/" menu items, toolbar buttons,
 * and keyboard shortcuts a BagLib note (`?mode=quicknote`) allows.
 *
 * A BagLib note is a single document stored as Markdown plus an optional canvas snapshot;
 * it has no AFFiNE multi-document workspace. Any BlockSuite command that creates, embeds,
 * or links a second AFFiNE document erases the user's text and leaves a broken "Deleted doc"
 * reference on reopen. The full research editor (without `?mode=quicknote`) keeps its own
 * commands untouched.
 */

export interface NoteSlashItemLike {
  name: string;
  group?: string;
  description?: string;
  searchAlias?: readonly string[];
}

export interface NoteToolbarActionRule {
  flavour: string;
  actionId: string;
  groupId?: string;
  more?: boolean;
}

export interface NoteShortcutEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * View extensions omitted from `quickNoteMode` so `@`, `[[`, `【【` and `[[selected]]` stay plain text.
 * Existing broken links in older notes still render because `EmbedDocViewExtension` and
 * `ReferenceViewExtension` stay registered.
 */
export const QUICK_NOTE_EXCLUDED_VIEW_EXTENSIONS: readonly string[] = [
  'affine-linked-doc-widget',
];

/**
 * Built-in BlockSuite toolbar actions hidden in `quickNoteMode` via `custom:<flavour>` modules.
 */
export const QUICK_NOTE_BLOCKED_TOOLBAR_ACTIONS: readonly NoteToolbarActionRule[] = [
  { flavour: 'affine:note', actionId: 'f.convert-to-linked-doc' },
  { flavour: 'affine:embed-iframe', actionId: 'e.convert-to-linked-doc' },
  { flavour: 'affine:surface:*', groupId: 'd.conversions', actionId: 'a.turn-into-linked-doc', more: true },
  { flavour: 'affine:surface:*', groupId: 'd.conversions', actionId: 'b.create-linked-doc', more: true },
];

const BLOCKED_SLASH_GROUP = /^3_Page(?:@|$)/i;
const BLOCKED_SLASH_NAME =
  /\b(?:new|linked|link|synced|embed(?:ded)?)\s+(?:doc|document|page)\b|\b(?:create|turn\s+into)\s+(?:a\s+)?(?:linked|synced)\s+(?:doc|document|page)\b/i;
const BLOCKED_SLASH_ALIASES = new Set([
  'dual link',
  'linked doc',
  'new doc',
  'synced doc',
  'linked page',
  'embed linked doc',
  'embed synced doc',
]);
const BLOCKED_TOOLBAR_ACTION_PATTERN = /(?:linked|synced)[-_]?doc/i;

export function isViewExtensionAllowedInNote(extensionName: string): boolean {
  return !QUICK_NOTE_EXCLUDED_VIEW_EXTENSIONS.includes(extensionName);
}

export function isSlashItemAllowedInNote(item: NoteSlashItemLike): boolean {
  const group = (item.group ?? '').trim();
  if (BLOCKED_SLASH_GROUP.test(group)) return false;

  const name = item.name.trim();
  if (BLOCKED_SLASH_NAME.test(name)) return false;

  for (const alias of item.searchAlias ?? []) {
    const clean = alias.trim().toLowerCase();
    if (BLOCKED_SLASH_ALIASES.has(clean) || BLOCKED_SLASH_NAME.test(clean)) return false;
  }

  return true;
}

export function isToolbarActionAllowedInNote(flavour: string, actionId: string): boolean {
  if (BLOCKED_TOOLBAR_ACTION_PATTERN.test(actionId)) return false;
  return !QUICK_NOTE_BLOCKED_TOOLBAR_ACTIONS.some(
    rule => rule.flavour === flavour && rule.actionId === actionId
  );
}

/**
 * Blocks `Mod-Shift-l` in `quickNoteMode` when it would invoke BlockSuite's
 * `convertSelectedBlocksToLinkedDoc` (on block selection or outside a text selection),
 * while preserving `Mod-Shift-l` on an active text selection where BagLib's paragraph/list
 * keymap switches block direction to LTR.
 */
export function isBlockedQuickNoteShortcut(
  event: NoteShortcutEventLike,
  selection: { hasTextSelection: boolean; hasBlockSelection?: boolean }
): boolean {
  const mod = event.ctrlKey || event.metaKey;
  if (!mod || !event.shiftKey || event.altKey) return false;
  const isKeyL = event.code === 'KeyL' || event.key.toLowerCase() === 'l';
  if (!isKeyL) return false;
  return Boolean(selection.hasBlockSelection) || !selection.hasTextSelection;
}
