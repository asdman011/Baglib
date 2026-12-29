import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCardActions,
  composeBookMenu,
  type CardActionHandlers,
} from '../../src/renderer/components/library/library-card-actions';
import type { BookItem } from '../../src/types/library';
import type { TranslationKey } from '../../src/renderer/translations';
import type { MenuItemProps } from '../../src/renderer/components/ui/Menu';

const mockBook: BookItem = {
  id: 'book-1',
  title: 'مقدمة ابن خلدون',
  author: 'ابن خلدون',
  bookType: 'digital',
  filePath: 'C:/books/muqaddima.pdf',
  categories: ['تاريخ'],
  readingStatus: 'unread',
  lendingHistory: [],
  tags: [],
};

const mockTranslations: Record<string, string> = {
  ctxLastPage: 'المتابعة من آخر صفحة',
  bookDetailsBtn: 'تفاصيل الكتاب',
  ctxEditMetadata: 'تعديل البيانات',
  ctxShowFolder: 'إظهار الملف في المجلد',
  ctxUnavailable: 'غير متاح',
  ctxAddToSeries: 'إضافة إلى سلسلة…',
  ctxClassify: 'الوسوم والتصنيفات والمجموعات',
  readingStatus: 'حالة القراءة',
  statusUnread: 'لم يُقرأ',
  statusReading: 'قيد القراءة',
  statusCompleted: 'تمت قراءته',
  bookReviseDeck: 'أنشئ مجموعة مراجعة من هذا الكتاب',
  ctxAddToAiConversation: 'إضافة إلى الذكاء الاصطناعي',
  ctxExport: 'تصدير',
  delete: 'حذف',
};

const t = (key: TranslationKey) => mockTranslations[key] || key;

test('Library Card Actions (KEY-744)', async (tSub) => {
  await tSub.test('generates exact ordered actions and excludes removed entries', () => {
    const called: string[] = [];
    const handlers: CardActionHandlers = {
      onContinueLastPage: () => { called.push('last'); },
      onOpenDetails: () => { called.push('details'); },
      onEditMetadata: () => { called.push('metadata'); },
      onShowInFolder: () => { called.push('folder'); },
      onAddToSeries: () => { called.push('add-to-series'); },
      onOpenClassification: () => { called.push('classification'); },
      onUpdateReadingStatus: (_id, next) => { called.push(`status:${next}`); },
      onMakeRevisionDeck: () => { called.push('revise-deck'); },
      onAddToAi: () => { called.push('add-to-ai'); },
      onExport: () => { called.push('export'); },
      onDelete: () => { called.push('delete'); },
    };

    const actions = getCardActions(mockBook, handlers, t);
    assert.deepEqual(
      actions.map((a) => a.id),
      [
        'last',
        'details',
        'metadata',
        'folder',
        'add-to-series',
        'classification',
        'toggle-status',
        'revise-deck',
        'add-to-ai',
        'export',
        'delete',
      ]
    );

    // Removed actions must never appear
    for (const removed of ['read', 'lend', 'physical', 'wishlist', 'duplicates', 'revise-questions', 'tags', 'category']) {
      assert.equal(actions.some((a) => a.id === removed), false, `removed action ${removed} must not exist`);
    }

    // Delete is last, alone in danger group, with danger styling and a separator
    const last = actions[actions.length - 1];
    assert.equal(last.id, 'delete');
    assert.equal(last.group, 'danger');
    assert.equal(last.danger, true);
    assert.equal(last.separator, true);

    for (const action of actions) {
      action.onSelect();
    }
    assert.deepEqual(called, [
      'last',
      'details',
      'metadata',
      'folder',
      'add-to-series',
      'classification',
      'status:reading',
      'revise-deck',
      'add-to-ai',
      'export',
      'delete',
    ]);
  });

  await tSub.test('composeBookMenu places Star and Add to list at start of organize group with exact separators', () => {
    const noop = () => {};
    const actions = getCardActions(mockBook, {
      onContinueLastPage: noop,
      onOpenDetails: noop,
      onEditMetadata: noop,
      onShowInFolder: noop,
      onAddToSeries: noop,
      onOpenClassification: noop,
      onUpdateReadingStatus: noop,
      onMakeRevisionDeck: noop,
      onAddToAi: noop,
      onExport: noop,
      onDelete: noop,
    }, t);

    const listItems: MenuItemProps[] = [
      { id: 'list-star', label: 'Star', onClick: noop },
      { id: 'list-add', label: 'Add to list', children: [] },
    ];

    const composed = composeBookMenu(actions, listItems);
    assert.deepEqual(
      composed.map((item) => item.id),
      [
        'last',
        'details',
        'metadata',
        'folder',
        'list-star',
        'list-add',
        'add-to-series',
        'classification',
        'toggle-status',
        'revise-deck',
        'add-to-ai',
        'export',
        'delete',
      ]
    );

    // Separators appear ONLY on the first item of each group after group 1
    const separatedIds = composed.filter((item) => item.separator).map((item) => item.id);
    assert.deepEqual(separatedIds, ['list-star', 'revise-deck', 'export', 'delete']);
    assert.equal(composed[composed.length - 1].id, 'delete');
    assert.equal(composed[composed.length - 1].danger, true);
  });

  await tSub.test('leaves out Show in folder when book has no filePath', () => {
    const physicalBook: BookItem = { ...mockBook, bookType: 'physical', filePath: undefined };
    const actions = getCardActions(physicalBook, {
      onOpenDetails: () => {},
      onShowInFolder: () => {},
    }, t);
    assert.equal(actions.some((a) => a.id === 'folder'), false);
  });

  await tSub.test('offers the three reading statuses, the present one ticked (LIB-08)', () => {
    const readingBook: BookItem = {
      ...mockBook,
      readingStatus: 'reading',
    };

    let nextStatusResult = '';
    const handlers: CardActionHandlers = {
      onOpenDetails: () => {},
      onUpdateReadingStatus: (_id, s) => { nextStatusResult = s; },
    };

    const actions = getCardActions(readingBook, handlers, t);
    const statusAction = actions.find((a) => a.id === 'toggle-status');
    assert.ok(statusAction);
    assert.deepEqual(statusAction.children?.map(child => child.id), ['status-unread', 'status-reading', 'status-completed']);
    assert.match(statusAction.children![1].label, /^✓ /);
    void statusAction.children![2].onSelect();
    assert.strictEqual(nextStatusResult, 'completed');
  });
});

test('only a paper book without a file offers to scan its pages (KEY-787)', () => {
  const ids = (book: Partial<BookItem>) => getCardActions({ ...mockBook, ...book }, { onOpenDetails: () => {}, onScanPages: () => {} }, t).map(action => action.id);
  assert.ok(ids({ bookType: 'physical', filePath: undefined }).includes('scan-pages'));
  assert.ok(!ids({}).includes('scan-pages'));
  assert.ok(!ids({ bookType: 'hybrid' }).includes('scan-pages'));
});

test('KEY-927: the menu fits what the item is', () => {
  const noop = () => {};
  const all: CardActionHandlers = { onContinueLastPage: noop, onOpenDetails: noop, onEditMetadata: noop, onOpenWeb: noop, onShowInFolder: noop, onScanPages: noop, onLend: noop, onOpenSeries: noop, onChannelSeries: noop, onAddToSeries: noop, onOpenClassification: noop, onUpdateReadingStatus: noop, onMakeRevisionDeck: noop, onAddToAi: noop, onExport: noop, onDelete: noop };
  const say = (key: TranslationKey) => key;
  const menu = (item: Partial<BookItem>, context = {}) => getCardActions({ ...mockBook, filePath: undefined, ...item }, all, say, context);
  const ids = (item: Partial<BookItem>, context = {}) => menu(item, context).map(action => action.id);
  const label = (item: Partial<BookItem>, id: string, context = {}) => menu(item, context).find(action => action.id === id)?.label;
  const video: Partial<BookItem> = { workType: 'lecture', onlineSource: 'YouTube', recordingUrl: 'https://www.youtube.com/watch?v=x' };
  assert.deepEqual(ids(video), ['last', 'details', 'metadata', 'web', 'add-to-series', 'classification', 'toggle-status', 'add-to-ai', 'delete']);
  assert.deepEqual([label(video, 'last'), label(video, 'details'), label(video, 'web'), label(video, 'toggle-status')], ['lecturePlay', 'materialDetails', 'ctxOnYouTube', 'ctxMarkFinished']);
  assert.equal(label(video, 'toggle-status', { finished: true }), 'ctxMarkUnfinished');
  assert.ok(ids(video, { channel: 2 }).includes('channel-series'));
  const held = ids(video, { channel: 2, series: 'S' });
  assert.ok(held.includes('open-series') && !held.includes('channel-series'));
  assert.equal(label(video, 'add-to-series', { series: 'S' }), 'ctxChangeSeries');
  const article: Partial<BookItem> = { workType: 'article', filePath: 'C:/a.html', digitalFormat: 'HTML', sourceUrl: 'https://example.org/a' };
  assert.deepEqual(ids(article), ['last', 'details', 'metadata', 'web', 'folder', 'add-to-series', 'classification', 'toggle-status', 'revise-deck', 'add-to-ai', 'delete']);
  assert.deepEqual([label(article, 'last'), label(article, 'web'), label(article, 'revise-deck')], ['readBook', 'ctxWebPage', 'ctxReviseDeck']);
  assert.equal(label({ filePath: 'C:/a.docx', digitalFormat: 'DOCX', workType: 'book' }, 'last'), 'ctxOpen');
  const paper = ids({ bookType: 'physical', workType: 'book' });
  assert.ok(!paper.includes('last') && !paper.includes('folder') && paper.includes('lend') && paper.includes('scan-pages'));
  assert.ok(!ids({ sourceUrl: 'javascript:alert(1)' }).includes('web'));
});
