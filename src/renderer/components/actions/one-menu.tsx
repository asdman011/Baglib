'use client';
import React from 'react';
import { Ellipsis, Highlighter, ListPlus } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import type { MenuItemProps } from '../ui/Menu';
import { PASSAGE_HIGHLIGHT_COLORS, type PassageHighlightColor } from '../../../shared/passage-highlights';
import { STARRED_LIST_ID, type PersonalList } from '../../../shared/personal-lists';
import { personalLists } from '../../libs/personal-lists';
import { createListWith, toggleInList, type ListItemInput } from '../lists/PersonalListControls';
import { colorKeys } from '../reader/ReaderMarkupBar';

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Items = readonly (MenuItemProps | false | null | undefined)[];

/**
 * KEY-819: the one menu of the app. An ayah, a hadith, a line of poetry, words in a book and a note all have it: first what
 * opens the thing, then what keeps it, then what takes it along, then the rest. A line stands between the four, and what is
 * seldom used is under "More actions". An action has the same name and the same place in every one of them.
 */
export function oneMenu(groups: { open?: Items; keep?: Items; take?: Items; more?: Items; remove?: Items }, t: T): MenuItemProps[] {
  const kept = (items: Items = []) => items.filter((item): item is MenuItemProps => !!item);
  const more = kept(groups.more);
  const rest: MenuItemProps[] = more.length ? [{ id: 'more-actions', label: t('quranMenuOthers'), icon: <Ellipsis size={15} />, children: more }] : [];
  return [kept(groups.open), kept(groups.keep), kept(groups.take), [...rest, ...kept(groups.remove)]]
    .filter(group => group.length)
    .flatMap((group, index) => group.map((item, at) => ({ ...item, separator: index > 0 && at === 0 })));
}

const HIGHLIGHT_DOTS: Record<PassageHighlightColor, string> = { amber: '#f6d565', emerald: '#a9d7a0', rose: '#f2b3c4', sky: '#a5cdea', violet: '#cdb5ea' };
/** "Highlight", with the colours beside it; the keyboard finds them by name in its submenu. */
export function highlightItem(t: T, onPick: (color: PassageHighlightColor) => unknown, onRemove?: (() => unknown) | null, disabledReason?: string): MenuItemProps {
  return {
    id: 'highlight', label: t('passageHighlight'), icon: <Highlighter size={15} />, ...(disabledReason ? { disabled: true, disabledReason } : {}),
    swatches: disabledReason ? undefined : PASSAGE_HIGHLIGHT_COLORS.map(color => ({ id: color, label: t(colorKeys[color]), color: HIGHLIGHT_DOTS[color], onPick: () => onPick(color) })),
    children: disabledReason ? undefined : [
      ...PASSAGE_HIGHLIGHT_COLORS.map(color => ({ id: `highlight-${color}`, label: t(colorKeys[color]), onClick: () => onPick(color) })),
      ...(onRemove ? [{ id: 'highlight-remove', label: t('passageHighlightRemove'), separator: true, onClick: onRemove }] : []),
    ],
  };
}

/** "Save to lists": Starred, the reader's own lists, and a new one. A list that has it is ticked, and pressing takes it out. */
export function listsItem(item: ListItemInput, lists: readonly PersonalList[], heldBy: readonly string[], t: T): MenuItemProps {
  const tick = (id: string, name: string) => heldBy.includes(id) ? `✓ ${name}` : name;
  return {
    id: 'lists', label: t('quranMenuSave'), icon: <ListPlus size={15} />, children: [
      { id: 'list-star', label: tick(STARRED_LIST_ID, t('listsStarred')), onClick: () => personalLists.toggleStar({ itemKind: item.kind, itemRef: item.itemRef, label: item.label }) },
      ...lists.filter(list => list.kind === 'custom').map(list => ({ id: `list-${list.id}`, label: <bdi>{tick(list.id, list.name)}</bdi>, onClick: () => toggleInList(list.id, item, heldBy.includes(list.id)) })),
      { id: 'list-new', label: t('listsNew'), separator: true, onClick: () => createListWith(item) },
    ],
  };
}
