import type React from 'react';
import type { BookItem, ReadingStatus } from '../../types/library';
import type { TranslationKey } from '../../translations';
import type { MenuItemProps } from '../ui/Menu';
import { isMediaForm, materialForm, type MaterialForm } from '../../../shared/material-form';
import { isOnlineLecture } from '../../../shared/online-lectures';

/** Icon names for card actions; the menu maps each to its lucide icon. */
export type CardActionIcon =
  | 'History'
  | 'Info'
  | 'FilePenLine'
  | 'FolderOpen'
  | 'Layers'
  | 'Layers2'
  | 'FolderTree'
  | 'Bookmark'
  | 'BookOpenCheck'
  | 'Sparkles'
  | 'Download'
  | 'ScanLine'
  | 'Play'
  | 'BookOpen'
  | 'ExternalLink'
  | 'Handshake'
  | 'CircleCheck'
  | 'Circle'
  | 'Trash2';

export type CardActionGroup = 'open' | 'organize' | 'study' | 'export' | 'danger';

export interface CardActionChild {
  id: string;
  label: string;
  onSelect: () => void | Promise<unknown>;
}

export interface CardAction {
  id: string;
  group: CardActionGroup;
  label: string;
  note?: string;
  icon: CardActionIcon;
  danger?: boolean;
  separator?: boolean;
  disabledReason?: string;
  children?: CardActionChild[];
  onSelect: () => void | Promise<unknown>;
}

/** The main thing to do with it, as the card, the list, the menu and the details page say it. A paper book has nothing to open. */
export function openAction(form: MaterialForm): { label: TranslationKey; icon: 'Play' | 'BookOpen' } | null {
  if (form === 'paper') return null;
  if (isMediaForm(form)) return { label: 'lecturePlay', icon: 'Play' };
  return { label: form === 'document' ? 'ctxOpen' : 'readBook', icon: 'BookOpen' };
}
/** What it is, in a word. Books need none. */
export const FORM_NAME: Partial<Record<MaterialForm, TranslationKey>> = { video: 'materialVideo', audio: 'materialAudio', article: 'materialArticle', document: 'materialDocument' };
/** Something opens when it is pressed: a file, or a video that plays from YouTube. */
export const canOpen = (book: BookItem): boolean => !!book.filePath || isOnlineLecture(book);
/** Its page on the web: where a video plays from, or where an article was taken from. */
export const webAddress = (book: BookItem): string | undefined => [isOnlineLecture(book) ? book.recordingUrl : undefined, book.sourceUrl].find(url => /^https?:\/\//iu.test(url ?? ''));
export const hasLending = (book: BookItem): boolean => book.bookType !== 'digital';

/** What the library knows of the item besides its details. */
export interface CardContext {
  /** The series it stands in. */ series?: string;
  /** Other videos of its channel that stand in no series. */ channel?: number;
  /** A lecture that Lectures knows as heard. */ finished?: boolean;
}

export interface CardActionHandlers {
  onContinueLastPage?: (book: BookItem) => void;
  onOpenDetails: (book: BookItem) => void;
  onEditMetadata?: (book: BookItem) => void;
  onShowInFolder?: (book: BookItem) => void | Promise<unknown>;
  /** A paper book: its pages are photographed and kept with it. */ onScanPages?: (book: BookItem) => void;
  onOpenWeb?: (book: BookItem) => void | Promise<unknown>;
  /** Lends a paper book, or takes back one that is lent. */ onLend?: (book: BookItem) => void;
  onOpenSeries?: (book: BookItem) => void;
  onChannelSeries?: (book: BookItem) => void;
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
 * Builds the centralized, grouped list of actions available in a card's More / context menu (KEY-744).
 * It fits what the item is (KEY-927): a video plays, an article has its web page, a paper book is lent and its pages are
 * photographed. What the item cannot do is not in the menu.
 * Order:
 *   open:     Continue / Play / Read / Open, Details, Edit metadata, Web page, Show in folder, Photograph pages, Lend
 *   organize: (Star, Add to list inserted by composeBookMenu), its series, Tags, categories & collections, status
 *   study:    Make a revision deck, Add to AI
 *   export:   Export (books)
 *   danger:   Delete (alone, last, danger style)
 */
export function getCardActions(
  book: BookItem,
  handlers: CardActionHandlers,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
  context: CardContext = {},
): CardAction[] {
  const actions: CardAction[] = [];
  const form = materialForm(book), isBook = form === 'book' || form === 'paper', open = openAction(form);

  const push = (action: Omit<CardAction, 'separator'>) => {
    const prev = actions[actions.length - 1];
    actions.push({
      ...action,
      separator: Boolean(prev && prev.group !== action.group),
    });
  };

  // Group 1: Open / inspect
  if (open && canOpen(book) && (handlers.onContinueLastPage || handlers.onAction)) {
    push({
      id: 'last',
      group: 'open',
      label: t(form === 'book' ? 'ctxLastPage' : open.label),
      icon: form === 'book' ? 'History' : open.icon,
      onSelect: () => (handlers.onContinueLastPage ? handlers.onContinueLastPage(book) : handlers.onAction!('last', book)),
    });
  }

  push({
    id: 'details',
    group: 'open',
    label: t(isBook ? 'bookDetailsBtn' : 'materialDetails'),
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

  if (handlers.onOpenWeb && webAddress(book)) {
    push({ id: 'web', group: 'open', label: t(isOnlineLecture(book) ? 'ctxOnYouTube' : 'ctxWebPage'), icon: 'ExternalLink', onSelect: () => handlers.onOpenWeb!(book) });
  }

  if (book.filePath && (handlers.onShowInFolder || handlers.onAction)) {
    push({
      id: 'folder',
      group: 'open',
      label: t('ctxShowFolder'),
      icon: 'FolderOpen',
      onSelect: () => (handlers.onShowInFolder ? handlers.onShowInFolder(book) : handlers.onAction!('folder', book)),
    });
  }

  if (handlers.onScanPages && form === 'paper') {
    push({ id: 'scan-pages', group: 'open', label: t('ctxScanPages'), icon: 'ScanLine', onSelect: () => handlers.onScanPages!(book) });
  }

  if (handlers.onLend && hasLending(book)) {
    push({ id: 'lend', group: 'open', label: t((book.lendingHistory ?? []).some(loan => !loan.isReturned) ? 'returnBookBtn' : 'lendBookBtn'), icon: 'Handshake', onSelect: () => handlers.onLend!(book) });
  }

  // Group 2: Organize (Star & Add to list are placed before these by composeBookMenu)
  if (handlers.onOpenSeries && context.series) {
    push({ id: 'open-series', group: 'organize', label: t('ctxOpenSeries', { name: context.series }), icon: 'Layers2', onSelect: () => handlers.onOpenSeries!(book) });
  }

  if (handlers.onChannelSeries && !context.series && (context.channel ?? 0) >= 2) {
    push({ id: 'channel-series', group: 'organize', label: t('ctxChannelSeries'), icon: 'Layers2', onSelect: () => handlers.onChannelSeries!(book) });
  }

  if (handlers.onAddToSeries || handlers.onAction) {
    push({
      id: 'add-to-series',
      group: 'organize',
      label: t(context.series ? 'ctxChangeSeries' : 'ctxAddToSeries'),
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

  if (handlers.onUpdateReadingStatus && !isBook) {
    const finished = context.finished || book.readingStatus === 'completed';
    push({ id: 'toggle-status', group: 'organize', label: t(finished ? 'ctxMarkUnfinished' : 'ctxMarkFinished'), icon: finished ? 'Circle' : 'CircleCheck', onSelect: () => handlers.onUpdateReadingStatus!(book.id, finished ? 'unread' : 'completed') });
  } else if (handlers.onUpdateReadingStatus) {
    const currentStatus: ReadingStatus = book.readingStatus || 'unread';
    const nextStatus: ReadingStatus =
      currentStatus === 'unread' ? 'reading' : currentStatus === 'reading' ? 'completed' : 'unread';
    const labelKeyFor = (status: ReadingStatus): TranslationKey =>
      status === 'reading' ? 'statusReading' : status === 'completed' ? 'statusCompleted' : 'statusUnread';
    const choices: readonly ReadingStatus[] = ['unread', 'reading', 'completed'];
    push({
      id: 'toggle-status',
      group: 'organize',
      label: t('readingStatus'),
      note: t(labelKeyFor(currentStatus)),
      icon: 'Bookmark',
      children: choices.map((status) => ({
        id: `status-${status}`,
        label: `${currentStatus === status ? '✓ ' : ''}${t(labelKeyFor(status))}`,
        onSelect: () => handlers.onUpdateReadingStatus!(book.id, status),
      })),
      onSelect: () => handlers.onUpdateReadingStatus!(book.id, nextStatus),
    });
  }

  // Group 3: Study
  if (!isMediaForm(form) && (handlers.onMakeRevisionDeck || handlers.onAction)) {
    push({
      id: 'revise-deck',
      group: 'study',
      label: t(isBook ? 'bookReviseDeck' : 'ctxReviseDeck'),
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
  if (isBook && (handlers.onExport || handlers.onAction)) {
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
      note: action.note,
      icon: renderIcon ? renderIcon(action.icon) : undefined,
      danger: action.danger,
      disabled: !!action.disabledReason,
      disabledReason: action.disabledReason,
      onClick: action.children?.length ? undefined : action.onSelect,
      children: action.children?.map((child) => ({
        id: child.id,
        label: child.label,
        onClick: child.onSelect,
      })),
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
