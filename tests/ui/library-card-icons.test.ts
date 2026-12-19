import test from 'node:test';
import assert from 'node:assert/strict';
import { getCardActions } from '../../src/renderer/components/library/library-card-actions';
import type { BookItem } from '../../src/types/library';
import type { TranslationKey } from '../../src/renderer/translations';

// KEY-308 & KEY-744: every card menu action has its own icon, and only Book details uses Info.
const book: BookItem = {
  id: 'book-1', title: 'مقدمة ابن خلدون', author: 'ابن خلدون', bookType: 'digital', filePath: 'C:/books/a.pdf',
  categories: [], readingStatus: 'unread', lendingHistory: [], tags: [],
};
const t = (key: TranslationKey) => key;
const noop = () => {};

test('every library card action has its own icon, and only Book details uses Info', () => {
  const actions = getCardActions(book, {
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
  assert.equal(actions.length, 11);
  const icons = actions.map(action => action.icon);
  assert.equal(new Set(icons).size, icons.length, 'icons repeat: ' + icons.join(', '));
  assert.deepEqual(actions.filter(action => action.icon === 'Info').map(action => action.id), ['details']);
});

test('the book card actions keep their KEY-744 order and their icons', () => {
  const actions = getCardActions(book, {
    onOpenDetails: noop,
    onUpdateReadingStatus: noop,
    onDelete: noop,
    onAction: noop,
  }, t);
  assert.deepEqual(actions.map(action => [action.id, action.icon]), [
    ['last', 'History'],
    ['details', 'Info'],
    ['metadata', 'FilePenLine'],
    ['folder', 'FolderOpen'],
    ['add-to-series', 'Layers'],
    ['classification', 'FolderTree'],
    ['toggle-status', 'Bookmark'],
    ['revise-deck', 'BookOpenCheck'],
    ['add-to-ai', 'Sparkles'],
    ['export', 'Download'],
    ['delete', 'Trash2'],
  ]);
});
