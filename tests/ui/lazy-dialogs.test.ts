import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function assertLazyNotStatic(fileRel: string, moduleFragment: string, symbolName: string) {
  const src = readSrc(fileRel);
  const staticValueImport = new RegExp(
    `^\\s*import\\s+(?!type\\b)[^;]*\\b${symbolName}\\b[^;]*from\\s+['"][^'"]*${moduleFragment}['"]`,
    'mu',
  );
  assert.equal(
    staticValueImport.test(src),
    false,
    `${fileRel} must not statically import ${symbolName} from ${moduleFragment}`,
  );
  const lazyImport = new RegExp(
    `React\\.lazy\\(\\(\\)\\s*=>\\s*import\\(['"][^'"]*${moduleFragment}['"]\\)`,
    'u',
  );
  assert.equal(
    lazyImport.test(src),
    true,
    `${fileRel} must lazy-load ${symbolName} via React.lazy(() => import(...${moduleFragment}...))`,
  );
}

describe('KEY-762 heavy Library and Reader dialogs load lazily on first open', () => {
  it('LibraryGridView lazy-loads all heavy dialogs', () => {
    const file = 'src/renderer/components/library/LibraryGridView.tsx';
    assertLazyNotStatic(file, 'StirlingToolsHub', 'StirlingToolsHub');
    assertLazyNotStatic('src/renderer/components/add-material/AddMaterialWindow.tsx', 'BooksView', 'BooksView');
    assertLazyNotStatic(file, 'CloudSyncModal', 'CloudSyncModal');
    assertLazyNotStatic(file, 'OPDSHubModal', 'OPDSHubModal');
    assertLazyNotStatic(file, 'WebClipperModal', 'WebClipperModal');
    assertLazyNotStatic(file, 'MetadataAuditModal', 'MetadataAuditModal');
    assertLazyNotStatic(file, 'BookDetailModal', 'BookDetailModal');
    assertLazyNotStatic(file, 'StorageManagerModal', 'StorageManagerModal');
    assertLazyNotStatic(file, 'TrashBinModal', 'TrashBinModal');
    assertLazyNotStatic(file, 'ReadingStatisticsModal', 'ReadingStatisticsModal');
    assertLazyNotStatic(file, 'AppLockModal', 'AppLockModal');
  });

  it('FullPageBookReader lazy-loads heavy dialogs and PDF workstation panel', () => {
    const file = 'src/renderer/components/reader/FullPageBookReader.tsx';
    assertLazyNotStatic(file, 'PdfCompareDialog', 'PdfCompareDialog');
    assertLazyNotStatic(file, 'AudiobookPairingDialog', 'AudiobookPairingDialog');
    assertLazyNotStatic(file, 'CloudSyncModal', 'CloudSyncModal');
    assertLazyNotStatic(file, 'ReaderPluginsModal', 'ReaderPluginsModal');
    assertLazyNotStatic(file, 'PdfWorkstationPanel', 'PdfWorkstationPanel');
    assertLazyNotStatic(file, 'PdfAccessibilityDrawer', 'PdfAccessibilityDrawer');
    assertLazyNotStatic(file, 'PdfReflowModal', 'PdfReflowModal');
    assertLazyNotStatic(file, 'OcrInspectorDrawer', 'OcrInspectorDrawer');
    assertLazyNotStatic(file, 'SplitPaneReader', 'SplitPaneReader');
  });

  it('PdfWorkstationPanel, PdfWorkstationTools, ReaderFileMenu, and PdfCreationLauncher lazy-load heavy sub-panels', () => {
    const panel = 'src/renderer/components/reader/PdfWorkstationPanel.tsx';
    assertLazyNotStatic(panel, 'StirlingToolsHub', 'StirlingToolsHub');
    assertLazyNotStatic(panel, 'PdfWorkstationTools', 'PdfWorkstationTools');
    assertLazyNotStatic(panel, 'PdfPageEditor', 'PdfPageEditor');
    assertLazyNotStatic(panel, 'PdfAccessibilityDrawer', 'PdfAccessibilityDrawer');
    assertLazyNotStatic(panel, 'PdfReflowModal', 'PdfReflowModal');

    assertLazyNotStatic('src/renderer/components/reader/PdfWorkstationTools.tsx', 'PdfCloudPanel', 'PdfCloudPanel');
    assertLazyNotStatic('src/renderer/components/reader/ReaderFileMenu.tsx', 'PdfWorkstationPanel', 'PdfWorkstationPanel');
    assertLazyNotStatic('src/renderer/components/reader/PdfCreationLauncher.tsx', 'PdfWorkstationPanel', 'PdfWorkstationPanel');
  });
});
