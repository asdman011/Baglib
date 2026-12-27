import type React from 'react';
import type { BookItem, ReadingStatus } from '../../types/library';
import type { TranslationKey } from '../../translations';
import type { MenuItemProps } from '../ui/Menu';

/** Icon names for card actions; the menu maps each to its lucide icon. */
export type CardActionIcon =
  | 'History'
  | 'Info'
  | 'FilePenLine'
  | 'FolderOpen'
  | 'Layers'
  | 'FolderTree'
  | 'Bookmark'
  | 'BookOpenCheck'
  | 'Sparkles'
  | 'Download'
  | 'ScanLine'
  | 'Trash2';

export type CardActionGroup = 'open' | 'organize' | 'study' | 'export' | 'danger';

export interface CardAction {
  id: string;
  group: CardActionGroup;
  label: string;
  icon: CardActionIcon;
  danger?: boolean;
  separator?: boolean;
  disabledReason?: string;
  onSelect: () => void | Promise<unknown>;
}

export interface CardActionHandlers {
  onContinueLastPage?: (book: BookItem) => void;
  onOpenDetails: (book: BookItem) => void;
  onEditMetadata?: (book: BookItem) => void;
  onShowInFolder?: (book: BookItem) => void | Promise<unknown>;
  /** A paper book: its pages are photographed and kept with it. */ onScanPages?: (book: BookItem) => void;
  onAddToSeries?: (book: BookItem) => void;
  onOpenClassification?: (book: BookItem) => void;
  onUpdateReadingStatus?: (bookId: string, status: ReadingStatus) => void;
  onMakeRevisionDeck?: (book: BookItem) => void;
  onAddToAi?: (book: BookItem) => void;
  onExport?: (book: BookItem) => void;
  onDelete?: (bookId: string) => void;
  onAction?: (id: string, book: BookItem) => void | Promise<unknown>;
}

const GROUP_ORDER: readonly CardActionGroup[] = ['open', 'organize', 'study', 'export', 'danger'];

/**
 * Builds the centralized, grouped list of actions available in a book card's More / context menu (KEY-744).
 * Order:
 *   open:     Continue from last page, Book details, Edit metadata, Show in folder
 *   organize: (Star, Add to list inserted by composeBookMenu), Add to series…, Tags, categories & collections, Reading status
 *   study:    Make a revision deck, Add to AI
 *   export:   Export
 *   danger:   Delete (alone, last, danger style)
 */
export function getCardActions(
  book: BookItem,
  handlers: CardActionHandlers,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
): CardAction[] {
  const actions: CardAction[] = [];

  const push = (action: Omit<CardAction, 'separator'>) => {
    const prev = actions[actions.length - 1];
    actions.push({
      ...action,
      separator: Boolean(prev && prev.group !== action.group),
    });
  };

  // Group 1: Open / inspect
  if (handlers.onContinueLastPage || handlers.onAction) {
    push({
      id: 'last',
      group: 'open',
      label: t('ctxLastPage'),
      icon: 'History',
      onSelect: () => (handlers.onContinueLastPage ? handlers.onContinueLastPage(book) : handlers.onAction!('last', book)),
    });
  }

  push({
    id: 'details',
    group: 'open',
    label: t('bookDetailsBtn'),
    icon: 'Info',
    onSelect: () => handlers.onOpenDetails(book),
  });

  if (handlers.onEditMetadata || handlers.onAction) {
    push({
      id: 'metadata',
      group: 'open',
      label: t('ctxEditMetadata'),
      icon: 'FilePenLine',
      onSelect: () => (handlers.onEditMetadata ? handlers.onEditMetadata(book) : handlers.onAction!('metadata', book)),
    });
  }

  if (handlers.onShowInFolder || handlers.onAction) {
    push({
      id: 'folder',
      group: 'open',
      label: t('ctxShowFolder'),
      icon: 'FolderOpen',
      disabledReason: !book.filePath ? t('ctxUnavailable') : undefined,
      onSelect: () => (handlers.onShowInFolder ? handlers.onShowInFolder(book) : handlers.onAction!('folder', book)),
    });
  }

  if (handlers.onScanPages && book.bookType === 'physical' && !book.filePath) {
    push({ id: 'scan-pages', group: 'open', label: t('ctxScanPages'), icon: 'ScanLine', onSelect: () => handlers.onScanPages!(book) });
  }

  // Group 2: Organize (Star & Add to list are placed before these by composeBookMenu)
  if (handlers.onAddToSeries || handlers.onAction) {
    push({
      id: 'add-to-series',
      group: 'organize',
      label: t('ctxAddToSeries'),
      icon: 'Layers',
      onSelect: () => (handlers.onAddToSeries ? handlers.onAddToSeries(book) : handlers.onAction!('add-to-series', book)),
    });
  }

  if (handlers.onOpenClassification || handlers.onAction) {
    push({
      id: 'classification',
      group: 'organize',
      label: t('ctxClassify'),
      icon: 'FolderTree',
      onSelect: () => (handlers.onOpenClassification ? handlers.onOpenClassification(book) : handlers.onAction!('classification', book)),
    });
  }

  if (handlers.onUpdateReadingStatus) {
    const currentStatus = book.readingStatus || 'unread';
    const nextStatus: ReadingStatus =
      currentStatus === 'unread' ? 'reading' : currentStatus === 'reading' ? 'completed' : 'unread';
    const nextLabelKey =
      nextStatus === 'reading' ? 'statusReading' : nextStatus === 'completed' ? 'statusCompleted' : 'statusUnread';
    push({
      id: 'toggle-status',
      group: 'organize',
      label: `${t('readingStatus')}: ${t(nextLabelKey as TranslationKey)}`,
      icon: 'Bookmark',
      onSelect: () => handlers.onUpdateReadingStatus!(book.id, nextStatus),
    });
  }

  // Group 3: Study
  if (handlers.onMakeRevisionDeck || handlers.onAction) {
    push({
      id: 'revise-deck',
      group: 'study',
      label: t('bookReviseDeck'),
      icon: 'BookOpenCheck',
      onSelect: () => (handlers.onMakeRevisionDeck ? handlers.onMakeRevisionDeck(book) : handlers.onAction!('revise-deck', book)),
    });
  }

  if (handlers.onAddToAi || handlers.onAction) {
    push({
      id: 'add-to-ai',
      group: 'study',
      label: t('ctxAddToAiConversation'),
      icon: 'Sparkles',
      onSelect: () => (handlers.onAddToAi ? handlers.onAddToAi(book) : handlers.onAction!('add-to-ai', book)),
    });
  }

  // Group 4: Export
  if (handlers.onExport || handlers.onAction) {
    push({
      id: 'export',
      group: 'export',
      label: t('ctxExport'),
      icon: 'Download',
      onSelect: () => (handlers.onExport ? handlers.onExport(book) : handlers.onAction!('export', book)),
    });
  }

  // Group 5: Danger (Delete always last, alone, after a separator)
  if (handlers.onDelete) {
    push({
      id: 'delete',
      group: 'danger',
      label: t('delete'),
      icon: 'Trash2',
      danger: true,
      onSelect: () => handlers.onDelete!(book.id),
    });
  }

  return actions;
}

/**
 * Composes the full menu item list from `getCardActions` plus personal-list items (Star, Add to list),
 * placing Star and Add to list at the top of the organize group and setting clean group separators.
 */
export function composeBookMenu(
  actions: readonly CardAction[],
  listItems: readonly MenuItemProps[] = [],
  renderIcon?: (icon: CardActionIcon) => React.ReactNode
): MenuItemProps[] {
  const byGroup = new Map<CardActionGroup, MenuItemProps[]>();
  for (const group of GROUP_ORDER) byGroup.set(group, []);

  for (const item of listItems) {
    byGroup.get('organize')!.push({
      ...item,
      separator: false,
    });
  }

  for (const action of actions) {
    byGroup.get(action.group)!.push({
      id: action.id,
      label: action.label,
      icon: renderIcon ? renderIcon(action.icon) : undefined,
      danger: action.danger,
      disabled: !!action.disabledReason,
      disabledReason: action.disabledReason,
      onClick: action.onSelect,
      separator: false,
    });
  }

  const result: MenuItemProps[] = [];
  for (const group of GROUP_ORDER) {
    const groupItems = byGroup.get(group)!;
    if (groupItems.length === 0) continue;
    const needsSeparator = result.length > 0;
    for (let i = 0; i < groupItems.length; i++) {
      result.push({
        ...groupItems[i],
        separator: needsSeparator && i === 0,
      });
    }
  }

  return result;
}
