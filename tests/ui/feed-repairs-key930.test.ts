import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { FeedReaderPane } from '../../src/renderer/components/feed/FeedReaderPane';
import { FeedStream } from '../../src/renderer/components/feed/FeedStream';
import { FeedView } from '../../src/renderer/components/feed/FeedView';
import {
  classifyFeedEmptyState,
  formatFeedSyncBanner,
  type FeedSyncBannerState,
} from '../../src/renderer/components/feed/feed-ui-helpers';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import type {
  FeedBootstrapPayload,
  FeedItem,
  FeedList,
  FeedSource,
  FeedSyncResult,
} from '../../src/shared/feed';

function translate(lang: 'ar' | 'en') {
  return (key: TranslationKey, params?: Record<string, string | number>): string => {
    let text = translations[lang][key] as string;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  };
}

function makeItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    id: overrides.id ?? 'item-1',
    sourceId: overrides.sourceId ?? 'src-1',
    guid: overrides.guid ?? 'guid-1',
    title: overrides.title ?? 'Sample Article Title',
    author: overrides.author ?? 'Author Name',
    publishedAt: overrides.publishedAt ?? '2026-12-20T00:00:00Z',
    url: overrides.url ?? 'https://example.com/articles/1',
    summary: overrides.summary ?? '',
    contentHtml: overrides.contentHtml ?? null,
    contentMarkdown: overrides.contentMarkdown ?? null,
    mediaUrl: null,
    mediaType: overrides.mediaType ?? 'article',
    thumbnailUrl: null,
    isRead: overrides.isRead ?? false,
    isFavorite: overrides.isFavorite ?? false,
    isSavedLater: overrides.isSavedLater ?? false,
    isHidden: false,
    fetchedAt: '2026-12-20T00:00:00Z',
    sourceTitle: overrides.sourceTitle ?? 'Scholarly Journal',
    listIds: overrides.listIds ?? [],
    subjects: overrides.subjects ?? [{ subject: 'fiqh', origin: 'keyword', evidence: 'fiqh', locked: false }],
  };
}

function makeSource(overrides: Partial<FeedSource> = {}): FeedSource {
  return {
    id: overrides.id ?? 'src-1',
    title: overrides.title ?? 'Scholarly Journal',
    url: overrides.url ?? 'https://example.com',
    feedUrl: overrides.feedUrl ?? 'https://example.com/rss',
    sourceType: 'rss',
    domainPillar: overrides.domainPillar ?? 'akhirah',
    categorySlug: 'fiqh',
    selectorConfigJson: null,
    etag: null,
    lastModified: null,
    lastFetchedAt: null,
    enabled: true,
    isRaqaiqWird: false,
    bypassExtensions: false,
    catalogId: null,
    origin: 'user_custom',
    recipeId: null,
    recipeVersion: 0,
    isDismissed: false,
    healthStatus: 'ok',
    lastError: null,
    consecutiveFailures: 0,
    createdAt: '2026-12-20T00:00:00Z',
    updatedAt: '2026-12-20T00:00:00Z',
    unreadCount: overrides.unreadCount ?? 2,
  };
}

async function mountWithWorkspace(
  language: 'ar' | 'en',
  component: () => React.ReactNode,
  feedApi: Record<string, unknown>,
  run: (win: Window & typeof globalThis) => Promise<void>,
) {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const globals = {
    React,
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    });
  }
  if (!window.location) {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { origin: 'app://-', href: 'app://-/', protocol: 'app:' },
    });
  }
  if (!window.innerWidth) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  }
  if (!window.innerHeight) {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  }
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      feed: {
        getReaderBlur: async () => ({ mode: 'auto', extensionOn: false, active: false, smart: false }),
        knowledgeList: async () => [],
        browserHide: async () => ({ attached: false, loading: false, url: '', title: '', canGoBack: false, canGoForward: false, pickerActive: false }),
        ...feedApi,
      },
    },
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(component);
  }

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
    if (language === 'en') {
      await act(async () => workspace.toggleLanguage());
    }
    await run(window as unknown as Window & typeof globalThis);
  } finally {
    await act(async () => root.unmount());
    for (const [k, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else Reflect.deleteProperty(globalThis, k);
    }
  }
}

test('KEY-930: Feed article reader and DictionaryLookupModal apply prose-slate and globals.css styles headings, lists, Arabic digits, quotes, tables, and code', async () => {
  const globalsCss = fs.readFileSync(path.resolve('src/renderer/app/globals.css'), 'utf8');
  assert.match(globalsCss, /\.prose-slate\s+:where\(h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\)\s*\{[^}]*font-weight:\s*700/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(h2\)\s*\{[^}]*font-size:\s*1\.35em/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(ul\)\s*\{[^}]*list-style:\s*disc/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(ol\)\s*\{[^}]*list-style:\s*decimal/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(ol:dir\(rtl\)\)\s*\{[^}]*list-style:\s*arabic-indic/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(blockquote\)\s*\{[^}]*border-inline-start:/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(p,[^)]*\)\s*\{[^}]*margin-block:/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(pre\)\s*\{[^}]*padding:/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(code\)\s*\{[^}]*font-family:/);
  assert.match(globalsCss, /\.prose-slate\s+:where\(th,\s*td\)\s*\{[^}]*border:/);

  const dictSource = fs.readFileSync(path.resolve('src/renderer/components/reader/DictionaryLookupModal.tsx'), 'utf8');
  assert.match(dictSource, /\bprose\s+prose-slate\b/);

  const item = makeItem({ title: 'مقال في أصول الفقه', summary: '' });
  await mountWithWorkspace(
    'ar',
    () =>
      createElement(FeedReaderPane, {
        item,
        lists: [],
        onToggleRead: async () => {},
        onToggleFavorite: async () => {},
        onToggleSavedLater: async () => {},
        onSetItemList: async () => {},
      }),
    {
      extractReader: async () => ({
        contentHtml:
          '<h2>مقدمة</h2><p>فقرة أولى.</p><ol><li>النقطة الأولى</li><li>النقطة الثانية</li></ol><blockquote><p>اقتباس علمي</p></blockquote><pre><code>let x = 1;</code></pre>',
        contentMarkdown: 'مقدمة',
        cached: true,
      }),
    },
    async (win) => {
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      const articleBody = win.document.querySelector('[data-feed-reader-article]');
      assert.ok(articleBody, 'Expected rendered article container');
      assert.ok(
        articleBody.className.split(/\s+/).includes('prose-slate'),
        'FeedReaderPane article body must include prose-slate so headings, lists, and quotes receive styles',
      );
      assert.ok(articleBody.querySelector('h2'));
      assert.ok(articleBody.querySelector('ol'));
      assert.ok(articleBody.querySelector('blockquote'));
      assert.ok(articleBody.querySelector('pre code'));
    },
  );
});

for (const lang of ['en', 'ar'] as const) {
  test(`KEY-931 (${lang}): confirmation modal precedes source & list removal, list bin aria-label names list, and Mark all read offers Undo`, async () => {
    const src = makeSource({ id: 'src-custom', title: 'Custom Research Feed' });
    const list: FeedList = { id: 'list-1', name: 'My Study List', createdAt: '2026-12-20T00:00:00Z', itemCount: 2 };
    let removeCalls = 0;
    let deleteListCalls = 0;
    let undoIdsReceived: string[] | null = null;
    const bootstrap: FeedBootstrapPayload = {
      onboarding: {
        completed: true,
        selectedInterests: ['fiqh'],
        raqaiqWirdEnabled: false,
        raqaiqPromptShown: true,
        raqaiqPromptDismissed: true,
        sessionCount: 1,
        remoteRegistryUrl: null,
        lastRegistrySyncAt: null,
      },
      sources: [src],
      lists: [list],
      rules: [],
      counts: {
        totalUnread: 2,
        totalItems: 3,
        raqaiqUnread: 0,
        savedCount: 1,
        favoritesCount: 2,
        bySource: { [src.id]: 2 },
        byPillar: { akhirah: 2, dunya: 0, raqaiq: 0 },
      },
      directory: [],
      showRaqaiqNudge: false,
    };

    await mountWithWorkspace(
      lang,
      () => createElement(FeedView),
      {
        getBootstrap: async () => bootstrap,
        listItems: async () => [makeItem({ id: 'u1', sourceId: src.id, isRead: false }), makeItem({ id: 'u2', sourceId: src.id, isRead: false })],
        getSourceRemovalSummary: async () => ({
          starredCount: 2,
          savedLaterCount: 1,
          listedCount: 0,
          totalKeptCount: 3,
          unkeptCount: 4,
        }),
        removeSource: async () => {
          removeCalls += 1;
          return true;
        },
        deleteList: async () => {
          deleteListCalls += 1;
          return true;
        },
        markAllReadWithIds: async () => ({ count: 2, itemIds: ['u1', 'u2'] }),
        markItemsUnread: async (ids: string[]) => {
          undoIdsReceived = ids;
          return ids.length;
        },
      },
      async (win) => {
        await act(async () => new Promise((r) => setTimeout(r, 20)));

        // 1. Source menu says "Remove source…" and asks before removing
        const menuTrigger = win.document.querySelector<HTMLButtonElement>(`[data-feed-source-menu="${src.id}"]`);
        assert.ok(menuTrigger);
        await act(async () => menuTrigger.click());
        const removeMenuItem = win.document.querySelector<HTMLButtonElement>('[data-menu-action="remove"]');
        assert.ok(removeMenuItem);
        assert.equal(removeMenuItem.textContent?.trim(), translations[lang].feedRemoveSourceMenu);

        await act(async () => removeMenuItem.click());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        assert.equal(removeCalls, 0, 'Source must NOT be removed before user confirms');
        const removeDialog = win.document.querySelector('[data-feed-remove-source-dialog]');
        assert.ok(removeDialog, 'Source removal confirmation modal must open');
        assert.ok(win.document.body.textContent?.includes(src.title));

        // Cancel keeps source intact
        const cancelBtn = win.document.querySelector<HTMLButtonElement>('[data-feed-remove-source-cancel]');
        assert.ok(cancelBtn);
        await act(async () => cancelBtn.click());
        assert.equal(removeCalls, 0);

        // Open again and confirm
        await act(async () => menuTrigger.click());
        const removeMenuItem2 = win.document.querySelector<HTMLButtonElement>('[data-menu-action="remove"]')!;
        await act(async () => removeMenuItem2.click());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        const confirmBtn = win.document.querySelector<HTMLButtonElement>('[data-feed-remove-source-confirm]')!;
        await act(async () => confirmBtn.click());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        assert.equal(removeCalls, 1);

        // 2. Reading list bin has accurate list aria-label and asks before deleting
        const deleteListBtn = win.document.querySelector<HTMLButtonElement>(`[data-feed-delete-list="${list.id}"]`);
        assert.ok(deleteListBtn);
        const listAria = deleteListBtn.getAttribute('aria-label') || '';
        assert.ok(listAria.includes(list.name), 'Reading list bin aria-label must name the reading list');
        assert.ok(!/source|مصدر/i.test(listAria), 'Reading list bin aria-label must not speak of a source');

        await act(async () => deleteListBtn.click());
        assert.equal(deleteListCalls, 0, 'Reading list must NOT be deleted before user confirms');
        const listDialog = win.document.querySelector('[data-feed-delete-list-dialog]');
        assert.ok(listDialog);
        await act(async () => win.document.querySelector<HTMLButtonElement>('[data-feed-delete-list-cancel]')!.click());
        assert.equal(deleteListCalls, 0);

        await act(async () => deleteListBtn.click());
        await act(async () => win.document.querySelector<HTMLButtonElement>('[data-feed-delete-list-confirm]')!.click());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        assert.equal(deleteListCalls, 1);

        // 3. Mark all read offers Undo toast that restores exact unread IDs
        const moreMenu = win.document.querySelector<HTMLDetailsElement>('details[data-screen-more-menu="feed"]');
        assert.ok(moreMenu, 'the menu of Feed exists');
        await act(async () => { moreMenu.setAttribute('open', ''); moreMenu.open = true; moreMenu.dispatchEvent(new win.Event('toggle')); });
        const markAllBtn = win.document.querySelector<HTMLButtonElement>('[data-screen-menu-item="mark-all-read"]');
        assert.ok(markAllBtn);
        await act(async () => markAllBtn.click());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        const toastEl = win.document.querySelector('[data-feedback-toast]');
        assert.ok(toastEl, 'Undo toast should appear after Mark all read');
        const undoBtn = Array.from(toastEl.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === translations[lang].undo,
        );
        assert.ok(undoBtn, 'Toast must include an Undo button');
        await act(async () => undoBtn.click());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        assert.deepEqual(undoIdsReceived, ['u1', 'u2']);
      },
    );
  });
}

test('KEY-932a: 404 / empty article extraction shows clear failure message with Try again and Open the website', async () => {
  let extractCalls = 0;
  let lastForceRefresh = false;
  const item = makeItem({
    id: 'gone-404',
    title: 'Missing Article',
    url: 'https://example.com/gone-404',
    summary: '',
  });

  await mountWithWorkspace(
    'en',
    () =>
      createElement(FeedReaderPane, {
        item,
        lists: [],
        onToggleRead: async () => {},
        onToggleFavorite: async () => {},
        onToggleSavedLater: async () => {},
        onSetItemList: async () => {},
      }),
    {
      extractReader: async (payload: { itemId: string; forceRefresh?: boolean }) => {
        extractCalls += 1;
        lastForceRefresh = Boolean(payload.forceRefresh);
        return { contentHtml: '', contentMarkdown: '', cached: false, partial: false };
      },
    },
    async (win) => {
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      const failBox = win.document.querySelector('[data-feed-reader-load-failed]');
      assert.ok(failBox, 'Empty 404 article must render a failure notice instead of staying blank');
      assert.ok(failBox.textContent?.includes(translations.en.feedReaderLoadFailed));
      const retryBtn = win.document.querySelector<HTMLButtonElement>('[data-feed-reader-retry]');
      const openSiteBtn = win.document.querySelector<HTMLButtonElement>('[data-feed-reader-open-website]');
      assert.ok(retryBtn);
      assert.ok(openSiteBtn);
      assert.equal(retryBtn.textContent?.trim(), translations.en.feedTryAgain);
      assert.equal(openSiteBtn.textContent?.trim(), translations.en.feedOpenWebsite);

      const callsBefore = extractCalls;
      await act(async () => retryBtn.click());
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      assert.equal(extractCalls, callsBefore + 1);
      assert.equal(lastForceRefresh, true);
    },
  );
});

for (const lang of ['en', 'ar'] as const) {
  test(`KEY-932b (${lang}): the four empty states (search, filters, all read, no sources) render distinct sentences and actions`, async () => {
    const cases: Array<{
      kind: 'search' | 'filters' | 'all_read' | 'no_sources';
      props: Partial<React.ComponentProps<typeof FeedStream>>;
    }> = [
      {
        kind: 'search',
        props: { searchQuery: 'al-ghazali', activeSourceCount: 3, hasAnyItemsInScope: true },
      },
      {
        kind: 'filters',
        props: { mediaFilter: 'video', activeSourceCount: 3, hasAnyItemsInScope: true },
      },
      {
        kind: 'all_read',
        props: { selection: { smartView: 'all_unread' }, unreadOnly: false, activeSourceCount: 3, hasAnyItemsInScope: true },
      },
      {
        kind: 'no_sources',
        props: { selection: { smartView: 'all_unread' }, activeSourceCount: 0, hasAnyItemsInScope: false },
      },
    ];

    const seenTexts = new Set<string>();
    for (const c of cases) {
      let actionCalled = false;
      await mountWithWorkspace(
        lang,
        () =>
          createElement(FeedStream, {
            items: [],
            selectedItemId: null,
            selection: c.props.selection ?? { smartView: 'all' },
            activeSourceCount: c.props.activeSourceCount ?? 1,
            hasAnyItemsInScope: c.props.hasAnyItemsInScope ?? true,
            searchQuery: c.props.searchQuery ?? '',
            mediaFilter: c.props.mediaFilter ?? 'all',
            subjectFilter: 'all',
            subjectCounts: {},
            unsortedUnread: 0,
            unreadOnly: c.props.unreadOnly ?? false,
            syncing: false,
            syncBanner: null,
            onSearchChange: () => { if (c.kind === 'search') actionCalled = true; },
            onMediaFilterChange: () => {},
            onSubjectFilterChange: () => {},
            onUnreadOnlyChange: () => {},
            onClearFilters: () => { if (c.kind === 'filters') actionCalled = true; },
            onShowEverything: () => { if (c.kind === 'all_read') actionCalled = true; },
            onOpenSubscribe: () => { if (c.kind === 'no_sources') actionCalled = true; },
            onSelectItem: () => {},
            onToggleFavorite: () => {},
            onToggleSavedLater: () => {},
            onUpdateItemSubjects: () => {},
            onRefreshAll: () => {},
            onMarkAllRead: () => {},
          }),
        {},
        async (win) => {
          const box = win.document.querySelector(`[data-feed-empty-state="${c.kind}"]`);
          assert.ok(box, `Expected empty state ${c.kind}`);
          const text = box.querySelector('p')?.textContent?.trim() ?? '';
          assert.ok(text.length > 0);
          assert.notEqual(text, translations[lang].feedNoItems);
          if (c.kind === 'search') assert.ok(text.includes('al-ghazali'));
          seenTexts.add(text);

          const btn = win.document.querySelector<HTMLButtonElement>(`[data-feed-empty-action="${c.kind}"]`);
          assert.ok(btn, `Expected action button for ${c.kind}`);
          await act(async () => btn.click());
          assert.equal(actionCalled, true);
        },
      );
    }
    assert.equal(seenTexts.size, 4, 'All four empty states must display distinct messages');

    assert.equal(
      classifyFeedEmptyState({
        searchQuery: '',
        mediaFilter: 'all',
        subjectFilter: 'all',
        unreadOnly: false,
        smartView: 'all_unread',
        activeSourceCount: 6,
        hasAnyItemsInScope: false,
      }),
      'empty',
    );
  });
}

test('KEY-932c: sync banner reports when all or some sources failed with Try again, in English and Arabic', async () => {
  const allSixFailed: FeedSyncResult = {
    syncedCount: 0,
    newItemsCount: 0,
    unchangedCount: 0,
    failedSources: Array.from({ length: 6 }, (_, i) => ({
      sourceId: `s-${i}`,
      title: `Source ${i}`,
      error: 'network-error',
    })),
    syncedAt: '2026-12-28T00:00:00Z',
  };
  const partialFailed: FeedSyncResult = {
    syncedCount: 4,
    newItemsCount: 3,
    unchangedCount: 1,
    failedSources: [
      { sourceId: 's-1', title: 'S1', error: 'timeout' },
      { sourceId: 's-2', title: 'S2', error: '503' },
    ],
    syncedAt: '2026-12-28T00:00:00Z',
  };

  const enAll = formatFeedSyncBanner(allSixFailed, { scope: 'all' }, 'en', translate('en'));
  assert.equal(enAll.tone, 'error');
  assert.ok(enAll.text.includes('6'));
  assert.match(enAll.text, /internet/i);
  assert.ok(enAll.retry);

  const arAll = formatFeedSyncBanner(allSixFailed, { scope: 'all' }, 'ar', translate('ar'));
  assert.equal(arAll.tone, 'error');
  assert.ok(arAll.text.includes('٦'), `Expected Arabic digit ٦ in "${arAll.text}"`);
  assert.ok(arAll.retry);

  const enPartial = formatFeedSyncBanner(partialFailed, { scope: 'all' }, 'en', translate('en'));
  assert.equal(enPartial.tone, 'warning');
  assert.ok(enPartial.text.includes('4') && enPartial.text.includes('2'));
  assert.ok(enPartial.retry);

  const arPartial = formatFeedSyncBanner(partialFailed, { scope: 'all' }, 'ar', translate('ar'));
  assert.equal(arPartial.tone, 'warning');
  assert.ok(arPartial.text.includes('٤') && arPartial.text.includes('مصدران'));
  assert.ok(arPartial.retry);

  let retried = false;
  const banner: FeedSyncBannerState = enAll;
  await mountWithWorkspace(
    'en',
    () =>
      createElement(FeedStream, {
        items: [],
        selectedItemId: null,
        selection: { smartView: 'all_unread' },
        activeSourceCount: 6,
        hasAnyItemsInScope: false,
        searchQuery: '',
        mediaFilter: 'all',
        subjectFilter: 'all',
        subjectCounts: {},
        unsortedUnread: 0,
        unreadOnly: false,
        syncing: false,
        syncBanner: banner,
        onSearchChange: () => {},
        onMediaFilterChange: () => {},
        onSubjectFilterChange: () => {},
        onUnreadOnlyChange: () => {},
        onClearFilters: () => {},
        onShowEverything: () => {},
        onOpenSubscribe: () => {},
        onSelectItem: () => {},
        onToggleFavorite: () => {},
        onToggleSavedLater: () => {},
        onUpdateItemSubjects: () => {},
        onRefreshAll: () => {},
        onRetrySync: () => { retried = true; },
        onMarkAllRead: () => {},
      }),
    {},
    async (win) => {
      const bannerEl = win.document.querySelector('[data-feed-sync-banner="error"]');
      assert.ok(bannerEl);
      assert.ok(bannerEl.textContent?.includes('6'));
      const retryBtn = win.document.querySelector<HTMLButtonElement>('[data-feed-sync-retry]');
      assert.ok(retryBtn);
      await act(async () => retryBtn.click());
      assert.equal(retried, true);
    },
  );
});

test('KEY-933: subject popover renders in a portal outside any row and read rows do not use container opacity', async () => {
  const readItem = makeItem({ id: 'read-1', title: 'Read Article', isRead: true });
  const unreadItem = makeItem({ id: 'unread-1', title: 'Unread Article', isRead: false });

  await mountWithWorkspace(
    'en',
    () =>
      createElement(FeedStream, {
        items: [readItem, unreadItem],
        selectedItemId: null,
        selection: { smartView: 'all' },
        activeSourceCount: 1,
        hasAnyItemsInScope: true,
        searchQuery: '',
        mediaFilter: 'all',
        subjectFilter: 'all',
        subjectCounts: {},
        unsortedUnread: 0,
        unreadOnly: false,
        syncing: false,
        syncBanner: null,
        onSearchChange: () => {},
        onMediaFilterChange: () => {},
        onSubjectFilterChange: () => {},
        onUnreadOnlyChange: () => {},
        onClearFilters: () => {},
        onShowEverything: () => {},
        onOpenSubscribe: () => {},
        onSelectItem: () => {},
        onToggleFavorite: () => {},
        onToggleSavedLater: () => {},
        onUpdateItemSubjects: () => {},
        onRefreshAll: () => {},
        onMarkAllRead: () => {},
      }),
    {},
    async (win) => {
      const readRow = win.document.querySelector<HTMLElement>('[data-feed-row="read-1"]');
      assert.ok(readRow);
      assert.equal(readRow.getAttribute('data-feed-row-read'), 'true');
      assert.ok(
        !/\bopacity-\d+/.test(readRow.className),
        `Read row must dim by text colour, not opacity class: got "${readRow.className}"`,
      );
      const readHeading = readRow.querySelector('h3');
      assert.ok(readHeading?.className.includes('text-text-muted'));

      const pill = readRow.querySelector<HTMLButtonElement>('[data-feed-subject-pill="fiqh"]');
      assert.ok(pill);
      await act(async () => pill.click());

      const popover = win.document.querySelector<HTMLElement>('[data-feed-subject-popover]');
      assert.ok(popover, 'Subject popover must open when pill is clicked');
      assert.equal(
        readRow.contains(popover),
        false,
        'Subject popover must render in a portal outside the row, not inside a row container',
      );
      assert.equal(popover.parentElement, win.document.body);
      assert.ok(popover.className.includes('bg-surface'));

      // Close and simulate opening on the last row near the bottom of the viewport: popover flips upwards
      await act(async () => pill.click());
      pill.getBoundingClientRect = () =>
        ({ left: 100, right: 180, top: 750, bottom: 772, width: 80, height: 22, x: 100, y: 750, toJSON: () => ({}) }) as DOMRect;
      const origProto = win.HTMLElement.prototype.getBoundingClientRect;
      win.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        if (this.hasAttribute?.('data-feed-subject-popover')) {
          return { left: 0, right: 256, top: 0, bottom: 260, width: 256, height: 260, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
        }
        return origProto.call(this);
      };
      try {
        await act(async () => pill.click());
        const flipped = win.document.querySelector<HTMLElement>('[data-feed-subject-popover]');
        assert.ok(flipped);
        const topPx = parseFloat(flipped.style.top);
        assert.ok(topPx < 750, `Expected last-row popover to open upwards above button top 750, got top=${topPx}`);
      } finally {
        win.HTMLElement.prototype.getBoundingClientRect = origProto;
      }
    },
  );
});
