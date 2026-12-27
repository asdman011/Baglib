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

  await tSub.test('disables Show in folder when book has no filePath', () => {
    const physicalBook: BookItem = { ...mockBook, bookType: 'physical', filePath: undefined };
    const actions = getCardActions(physicalBook, {
      onOpenDetails: () => {},
      onShowInFolder: () => {},
    }, t);
    const folder = actions.find((a) => a.id === 'folder');
    assert.ok(folder);
    assert.equal(folder.disabledReason, 'غير متاح');
  });

  await tSub.test('cycles reading status from reading to completed', () => {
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
    assert.match(statusAction.label, /تمت قراءته/);
    statusAction.onSelect();
    assert.strictEqual(nextStatusResult, 'completed');
  });
});

test('only a paper book without a file offers to scan its pages (KEY-787)', () => {
  const ids = (book: Partial<BookItem>) => getCardActions({ ...mockBook, ...book }, { onOpenDetails: () => {}, onScanPages: () => {} }, t).map(action => action.id);
  assert.ok(ids({ bookType: 'physical', filePath: undefined }).includes('scan-pages'));
  assert.ok(!ids({}).includes('scan-pages'));
  assert.ok(!ids({ bookType: 'hybrid' }).includes('scan-pages'));
});
