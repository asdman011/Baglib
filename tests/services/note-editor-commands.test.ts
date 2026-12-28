import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  QUICK_NOTE_BLOCKED_TOOLBAR_ACTIONS,
  QUICK_NOTE_EXCLUDED_VIEW_EXTENSIONS,
  isBlockedQuickNoteShortcut,
  isSlashItemAllowedInNote,
  isToolbarActionAllowedInNote,
  isViewExtensionAllowedInNote,
} from '../../src/shared/note-editor-commands';

describe('KEY-914: note editor command policy', () => {
  it('excludes the linked-doc widget in notes while keeping rendering extensions for older broken links', () => {
    assert.ok(QUICK_NOTE_EXCLUDED_VIEW_EXTENSIONS.includes('affine-linked-doc-widget'));
    assert.equal(isViewExtensionAllowedInNote('affine-linked-doc-widget'), false);

    // Existing broken links in older notes still render; slash menu and toolbar stay active.
    for (const kept of [
      'affine-embed-doc-block',
      'affine-reference-inline',
      'affine-slash-menu-widget',
      'affine-toolbar-widget',
      'affine-drag-handle-widget',
      'affine-paragraph-block',
    ]) {
      assert.equal(isViewExtensionAllowedInNote(kept), true, kept);
    }
  });

  it('blocks slash items that create, embed, or link a second AFFiNE document', () => {
    const blocked = [
      { name: 'New Doc', group: '3_Page@0', description: 'Start a new document.' },
      { name: 'Linked Doc', group: '3_Page@1', description: 'Link to another document.', searchAlias: ['dual link'] },
      { name: 'Synced Doc', group: '3_Page@2' },
      { name: 'Link Doc', group: '0_Other@0' },
      { name: 'Embed Linked Doc', group: '4_Content & Media@99' },
      { name: 'Embed Synced Doc', group: '4_Content & Media@99' },
      { name: 'Custom Page Action', group: '3_Page@5' },
      { name: 'Future Alias Item', group: '0_Basic@99', searchAlias: ['dual link'] },
    ];
    for (const item of blocked) {
      assert.equal(isSlashItemAllowedInNote(item), false, JSON.stringify(item));
    }
  });

  it('keeps BagLib sources, citations, canvas tools, and working note blocks in the slash menu', () => {
    const allowed = [
      // BagLib sources (EN & AR)
      { name: 'Quran ayah', group: '0_BagLib sources@0', searchAlias: ['ayah', 'quran', 'آية'] },
      { name: 'Hadith', group: '0_BagLib sources@1', searchAlias: ['hadith', 'حديث'] },
      { name: 'Poetry passage', group: '0_BagLib sources@2', searchAlias: ['poetry', 'شعر'] },
      { name: 'Book quote', group: '0_BagLib sources@3', searchAlias: ['book', 'كتاب'] },
      { name: 'Dictionary', group: '0_BagLib sources@4', searchAlias: ['dictionary', 'معجم'] },
      { name: 'People', group: '0_BagLib sources@5', searchAlias: ['people', 'أعلام'] },
      { name: 'Wikipedia', group: '0_BagLib sources@6', searchAlias: ['wikipedia', 'ويكيبيديا'] },
      { name: 'Quick note', group: '0_BagLib sources@9', searchAlias: ['note', 'quick note', 'ملاحظة'] },
      { name: 'Voice recording', group: '0_BagLib sources@10', searchAlias: ['voice', 'تسجيل صوتي'] },
      { name: 'آية قرآنية', group: '0_مصادر بغداد@0', searchAlias: ['ayah', 'quran'] },
      { name: 'ملاحظة سريعة', group: '0_مصادر بغداد@9', searchAlias: ['note', 'ملاحظة'] },
      // Apparatus & canvas
      { name: 'Bibliography', group: '0_Source citation@0' },
      { name: 'Table of contents', group: '0_Source citation@1' },
      { name: 'Insert citation · Quran ayah', group: '0_Source citation@2' },
      { name: 'Arrange Sources on Canvas', group: '1_Canvas@0' },
      { name: 'Undo Source Arrangement', group: '1_Canvas@1' },
      { name: 'Research Tasks Kanban', group: '1_Canvas@2' },
      // Verified working BlockSuite items
      { name: 'Text', group: '0_Basic@0' },
      { name: 'Heading 1', group: '0_Basic@1' },
      { name: 'Code Block', group: '0_Basic@5' },
      { name: 'Quote', group: '0_Basic@6' },
      { name: 'Divider', group: '0_Basic@7' },
      { name: 'Inline equation', group: '0_Basic@8' },
      { name: 'Callout', group: '0_Basic@9' },
      { name: 'Bulleted List', group: '1_List@0' },
      { name: 'Numbered List', group: '1_List@1' },
      { name: 'To-do List', group: '1_List@2' },
      { name: 'Align left', group: '2_Align@0' },
      { name: 'Bold', group: '2_Style@0' },
      { name: 'Table', group: '4_Content & Media@0' },
      { name: 'Image', group: '4_Content & Media@1' },
      { name: 'Link', group: '4_Content & Media@2' },
      { name: 'Attachment', group: '4_Content & Media@3' },
      { name: 'PDF', group: '4_Content & Media@4' },
      { name: 'Embed', group: '4_Content & Media@5' },
      { name: 'YouTube', group: '4_Content & Media@6' },
      { name: 'GitHub', group: '4_Content & Media@7' },
      { name: 'Figma', group: '4_Content & Media@8' },
      { name: 'Loom', group: '4_Content & Media@9' },
      { name: 'Equation', group: '4_Content & Media@10' },
      { name: 'Frame', group: '5_Edgeless Element@0' },
      { name: 'Mind Map', group: '5_Edgeless Element@1' },
      { name: 'Today', group: '6_Date@0' },
      { name: 'Table View', group: '7_Database@0' },
      { name: 'Calendar View', group: '7_Database@1' },
      { name: 'Kanban View', group: '7_Database@2' },
      { name: 'Duplicate', group: '8_Actions@3' },
    ];
    for (const item of allowed) {
      assert.equal(isSlashItemAllowedInNote(item), true, JSON.stringify(item));
    }
  });

  it('blocks linked-doc toolbar actions while keeping formatting, colours, tables, copy, duplicate, and delete', () => {
    for (const rule of QUICK_NOTE_BLOCKED_TOOLBAR_ACTIONS) {
      assert.equal(isToolbarActionAllowedInNote(rule.flavour, rule.actionId), false, JSON.stringify(rule));
    }
    assert.equal(isToolbarActionAllowedInNote('affine:note', 'z.future-synced-doc'), false);

    for (const [flavour, id] of [
      ['affine:note', 'a.conversions'],
      ['affine:note', 'b.align'],
      ['affine:note', 'bold'],
      ['affine:note', 'italic'],
      ['affine:note', 'underline'],
      ['affine:note', 'inline-latex'],
      ['affine:note', 'strike'],
      ['affine:note', 'code'],
      ['affine:note', 'link'],
      ['affine:note', 'c.highlight'],
      ['affine:note', 'e.convert-to-database'],
      ['affine:note', 'copy'],
      ['affine:note', 'duplicate'],
      ['affine:note', 'delete'],
      ['affine:surface:*', 'a.create-frame'],
      ['affine:surface:*', 'b.create-group'],
      ['affine:surface:*', 'duplicate'],
    ]) {
      assert.equal(isToolbarActionAllowedInNote(flavour, id), true, `${flavour}:${id}`);
    }
  });

  it('blocks Mod-Shift-l linked-doc shortcut on block selection while preserving LTR text-direction toggle', () => {
    const ctrlShiftL = { key: 'L', code: 'KeyL', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false };
    const metaShiftL = { key: 'l', code: 'KeyL', ctrlKey: false, metaKey: true, shiftKey: true, altKey: false };

    assert.equal(isBlockedQuickNoteShortcut(ctrlShiftL, { hasTextSelection: false, hasBlockSelection: true }), true);
    assert.equal(isBlockedQuickNoteShortcut(metaShiftL, { hasTextSelection: false, hasBlockSelection: true }), true);
    assert.equal(isBlockedQuickNoteShortcut(ctrlShiftL, { hasTextSelection: false, hasBlockSelection: false }), true);
    assert.equal(isBlockedQuickNoteShortcut(ctrlShiftL, { hasTextSelection: true, hasBlockSelection: true }), true);

    // Active text selection with no block selection: LTR paragraph/list direction toggle must keep working.
    assert.equal(isBlockedQuickNoteShortcut(ctrlShiftL, { hasTextSelection: true, hasBlockSelection: false }), false);

    // Unrelated shortcuts must never be blocked.
    assert.equal(
      isBlockedQuickNoteShortcut(
        { key: 'R', code: 'KeyR', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false },
        { hasTextSelection: false, hasBlockSelection: true }
      ),
      false
    );
    assert.equal(
      isBlockedQuickNoteShortcut(
        { key: 'b', code: 'KeyB', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false },
        { hasTextSelection: false, hasBlockSelection: true }
      ),
      false
    );
  });

  it('guards against upstream BlockSuite updates reintroducing linked-doc slash or toolbar commands', () => {
    const vendorRoot = path.resolve('research-editor/vendor/blocksuite/affine');
    if (!fs.existsSync(vendorRoot)) return;

    const linkedSlashFile = path.join(
      vendorRoot,
      'blocks/embed-doc/src/embed-linked-doc-block/configs/slash-menu.ts'
    );
    const linkedSlashSrc = fs.readFileSync(linkedSlashFile, 'utf8');
    const slashNames = [...linkedSlashSrc.matchAll(/\bname:\s*'([^']+)'/g)].map(m => m[1]);
    assert.ok(slashNames.length >= 2, 'expected linked-doc slash items in vendor');
    for (const name of slashNames) {
      assert.equal(
        isSlashItemAllowedInNote({ name }),
        false,
        `vendor linked-doc slash item "${name}" must be rejected in notes`
      );
    }

    const toolbarFiles: Array<{ rel: string; flavour: string }> = [
      { rel: 'blocks/root/src/configs/toolbar.ts', flavour: 'affine:note' },
      { rel: 'blocks/embed/src/embed-iframe-block/configs/toolbar.ts', flavour: 'affine:embed-iframe' },
      { rel: 'blocks/root/src/edgeless/configs/toolbar/more.ts', flavour: 'affine:surface:*' },
    ];
    for (const { rel, flavour } of toolbarFiles) {
      const src = fs.readFileSync(path.join(vendorRoot, rel), 'utf8');
      const ids = [...src.matchAll(/\bid:\s*'([^']*linked-doc[^']*)'/g)].map(m => m[1]);
      assert.ok(ids.length >= 1, `expected linked-doc toolbar id in ${rel}`);
      for (const actionId of ids) {
        assert.ok(
          QUICK_NOTE_BLOCKED_TOOLBAR_ACTIONS.some(r => r.flavour === flavour && r.actionId === actionId),
          `vendor linked-doc toolbar action ${flavour}:${actionId} must be in QUICK_NOTE_BLOCKED_TOOLBAR_ACTIONS`
        );
        assert.equal(isToolbarActionAllowedInNote(flavour, actionId), false);
      }
    }
  });

  it('hides the offer to make a linked doc in the details of a table row of a note', () => {
    const css = fs.readFileSync(path.resolve('research-editor/app/src/host-style.css'), 'utf8');
    assert.match(css, /html\[data-quick-note='true'\] database-datasource-note-renderer \{ display: none !important; \}/);
    const effects = path.resolve('research-editor/vendor/blocksuite/affine/blocks/database/src/effects.ts');
    if (fs.existsSync(effects)) {
      assert.match(fs.readFileSync(effects, 'utf8'), /define\('database-datasource-note-renderer'/, 'the element kept its name');
    }
  });
});
