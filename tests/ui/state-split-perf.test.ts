import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import '../../src/renderer/translations';
import {
  WorkspaceProvider,
  TabScope,
  useThemeLanguage,
  useTabView,
  useTabReading,
  useWorkspaceOverlays,
  useWorkspaceOverlayActions,
  useWorkspaceLibraryActions,
  useWorkspace,
} from '../../src/renderer/components/context/WorkspaceContext';
import { newTab, homeLocation } from '../../src/shared/workspace-tabs';

describe('KEY-765: WorkspaceContext state split (theme/language, overlays, library, tab reading)', () => {
  it('page turns, reading-progress saves, and pop-up toggles cause zero redraws of unrelated panels and background tabs', async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const prev = new Map(
      ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]),
    );
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: window });
    Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: window.document });
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [
          { id: 'b1', title: 'Book 1', bookType: 'digital', readingStatus: 'reading', readingProgress: 10 },
        ],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        tags: { getAll: async () => [] },
        updateReadingStatus: async () => true,
      },
    });

    const counts = {
      themeOnly: 0,
      shellBar: 0,
      bgTab: 0,
      activeReader: 0,
      overlayConsumer: 0,
    };

    const ThemeOnlyPanel = React.memo(function ThemeOnlyPanel() {
      const { theme, lang, dir, t } = useThemeLanguage();
      counts.themeOnly += 1;
      return createElement('div', { 'data-theme-panel': `${theme}:${lang}:${dir}` }, t('brand'));
    });

    const ShellBar = React.memo(function ShellBar() {
      const { dir, t } = useThemeLanguage();
      const { viewMode } = useTabView();
      const { setCommandPaletteOpen } = useWorkspaceOverlayActions();
      counts.shellBar += 1;
      return createElement('header', { dir, onClick: () => setCommandPaletteOpen(true) }, `${viewMode}:${t('brand')}`);
    });

    const OverlayConsumer = React.memo(function OverlayConsumer() {
      const { isCommandPaletteOpen, isSearchHubOpen } = useWorkspaceOverlays();
      counts.overlayConsumer += 1;
      return createElement('aside', { 'data-overlays': `${isCommandPaletteOpen}:${isSearchHubOpen}` });
    });

    const BgTabView = React.memo(function BgTabView() {
      const { lang, dir, t } = useThemeLanguage();
      const { viewMode } = useTabView();
      counts.bgTab += 1;
      return createElement('section', { dir }, `${viewMode}:${lang}:${t('brand')}`);
    });

    let themeApi!: ReturnType<typeof useThemeLanguage>;
    let readerApi!: ReturnType<typeof useTabReading>;
    let libActionsApi!: ReturnType<typeof useWorkspaceLibraryActions>;
    let overlayActionsApi!: ReturnType<typeof useWorkspaceOverlayActions>;
    let compatApi!: ReturnType<typeof useWorkspace>;

    function ActiveReader() {
      themeApi = useThemeLanguage();
      readerApi = useTabReading();
      libActionsApi = useWorkspaceLibraryActions();
      overlayActionsApi = useWorkspaceOverlayActions();
      counts.activeReader += 1;
      return createElement('main', null, `page:${readerApi.readingPage}`);
    }

    function CompatProbe() {
      compatApi = useWorkspace();
      return null;
    }

    const initialTabs = {
      tabs: [
        newTab('tab-reader', { view: 'reader', target: 'book:b1', title: 'Book 1' }, 0),
        newTab('tab-bg', homeLocation(), 0),
      ],
      activeId: 'tab-reader',
    };

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () =>
        root.render(
          createElement(
            WorkspaceProvider,
            { initialTabs },
            createElement(ShellBar),
            createElement(ThemeOnlyPanel),
            createElement(OverlayConsumer),
            createElement(CompatProbe),
            createElement(TabScope, { tabId: 'tab-reader' }, createElement(ActiveReader)),
            createElement(TabScope, { tabId: 'tab-bg' }, createElement(BgTabView)),
          ),
        ),
      );

      counts.themeOnly = counts.shellBar = counts.bgTab = counts.activeReader = counts.overlayConsumer = 0;

      // 1. 10 page turns in the focused reader tab
      for (let p = 2; p <= 11; p += 1) {
        await act(async () => readerApi.setReadingPage(p));
      }
      assert.equal(counts.themeOnly, 0, 'page turns must not redraw theme/language-only panels');
      assert.equal(counts.shellBar, 0, 'page turns must not redraw shell header/titlebar');
      assert.equal(counts.bgTab, 0, 'page turns must not redraw background tabs');
      assert.equal(counts.overlayConsumer, 0, 'page turns must not redraw overlay consumers');
      assert.equal(counts.activeReader, 10, 'active reader updates on each page turn');
      assert.equal(compatApi.readingPage, 11, 'backward-compatible useWorkspace() sees latest readingPage');

      counts.themeOnly = counts.shellBar = counts.bgTab = counts.activeReader = counts.overlayConsumer = 0;

      // 2. 5 reading-progress saves
      for (let pct = 20; pct <= 60; pct += 10) {
        await act(async () => {
          await libActionsApi.updateBookReadingStatus('b1', 'reading', pct);
        });
      }
      assert.equal(counts.themeOnly, 0, 'reading-progress saves must not redraw theme/language-only panels');
      assert.equal(counts.shellBar, 0, 'reading-progress saves must not redraw shell header/titlebar');
      assert.equal(counts.bgTab, 0, 'reading-progress saves must not redraw background tabs');
      assert.equal(counts.activeReader, 0, 'reading-progress saves must not redraw active reader');
      assert.equal(counts.overlayConsumer, 0, 'reading-progress saves must not redraw overlay consumers');
      assert.equal(compatApi.books[0]?.readingProgress, 60, 'books state still updates accurately');

      counts.themeOnly = counts.shellBar = counts.bgTab = counts.activeReader = counts.overlayConsumer = 0;

      // 3. 4 pop-up / quick-menu toggles
      await act(async () => overlayActionsApi.setCommandPaletteOpen(true));
      await act(async () => overlayActionsApi.setCommandPaletteOpen(false));
      await act(async () => overlayActionsApi.setSearchHubOpen(true));
      await act(async () => overlayActionsApi.setSearchHubOpen(false));
      assert.equal(counts.themeOnly, 0, 'pop-up toggles must not redraw theme/language-only panels');
      assert.equal(counts.shellBar, 0, 'pop-up toggles must not redraw shell header/titlebar');
      assert.equal(counts.bgTab, 0, 'pop-up toggles must not redraw background tabs');
      assert.equal(counts.activeReader, 0, 'pop-up toggles must not redraw active reader');
      assert.equal(counts.overlayConsumer, 4, 'overlay consumer updates on each toggle');

      // 4. Theme and language toggles still propagate to theme/language consumers & useWorkspace()
      counts.themeOnly = counts.shellBar = counts.bgTab = 0;
      await act(async () => themeApi.toggleTheme());
      await act(async () => themeApi.toggleLanguage());
      assert.equal(compatApi.theme, 'light');
      assert.equal(compatApi.lang, 'en');
      assert.equal(compatApi.dir, 'ltr');
      assert.ok(counts.themeOnly >= 2, 'theme/language panel updates on theme and language toggles');
    } finally {
      await act(async () => root.render(null));
      for (const [k, d] of prev) {
        if (d) Object.defineProperty(globalThis, k, d);
        else delete (globalThis as Record<string, unknown>)[k];
      }
    }
  });

  it('shell, tab keep-alive, overlays, and reader components use focused hooks instead of monolithic useWorkspace()', () => {
    const guardedFiles = [
      'src/renderer/components/layout/AppLayout.tsx',
      'src/renderer/components/layout/Titlebar.tsx',
      'src/renderer/components/layout/WorkspaceTabs.tsx',
      'src/renderer/components/layout/DeferredOverlays.tsx',
      'src/renderer/components/layout/SupportSheet.tsx',
      'src/renderer/components/layout/NotificationCenter.tsx',
      'src/renderer/components/actions/ActionOverlays.tsx',
      'src/renderer/components/library/MediaCoverBackfill.tsx',
      'src/renderer/components/library/LibraryGridView.tsx',
      'src/renderer/components/notes/NotesOverviewView.tsx',
      'src/renderer/components/reader/FullPageBookReader.tsx',
      'src/renderer/hooks/useStudyNotes.ts',
      'src/renderer/utils/use-study-link.ts',
    ];
    for (const rel of guardedFiles) {
      const content = fs.readFileSync(path.resolve(rel), 'utf8');
      assert.ok(
        !/\buseWorkspace\s*\(/.test(content),
        `${rel} must use focused WorkspaceContext hooks instead of monolithic useWorkspace()`,
      );
    }
  });
});
