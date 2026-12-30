'use client';

import React from 'react';
import { ArrowUpDown, Check, Copy, EyeOff, MoreHorizontal, Palette, Pencil, Printer, Settings, Share2, Tag, Trash2 } from 'lucide-react';
import { PLANNER_THEMES, type PlannerSort, type PlannerTheme, type TaskList } from '../../../shared/study-planner';
import type { TranslationKey } from '../../translations';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { PLANNER_THEME_STYLES } from './planner-themes';

const THEME_NAMES: Record<PlannerTheme, TranslationKey> = {
  blue: 'plannerThemeBlue', violet: 'plannerThemeViolet', rose: 'plannerThemeRose', red: 'plannerThemeRed', green: 'plannerThemeGreen', teal: 'plannerThemeTeal', slate: 'plannerThemeSlate',
  sky: 'plannerThemeSky', lavender: 'plannerThemeLavender', pink: 'plannerThemePink', peach: 'plannerThemePeach', mint: 'plannerThemeMint', aqua: 'plannerThemeAqua', silver: 'plannerThemeSilver',
  dawn: 'plannerThemeDawn', forest: 'plannerThemeForest', sea: 'plannerThemeSea', desert: 'plannerThemeDesert', night: 'plannerThemeNight',
};

export interface PlannerListMenuProps {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  controlClassName: string;
  selectedList: TaskList | null;
  defaultListId: string;
  sort: PlannerSort;
  sortItems: readonly Exclude<PlannerSort, 'manual'>[];
  sortLabels: Record<Exclude<PlannerSort, 'manual'>, TranslationKey>;
  subject: string;
  subjects: readonly string[];
  hideCompleted: boolean;
  onManageList: (list: TaskList) => void;
  onDuplicateList: () => void;
  onChooseSort: (sort: PlannerSort) => void;
  onClearSort: () => void;
  onChooseSubject: (subject: string) => void;
  onToggleHideCompleted: () => void;
  onChooseTheme: (theme: PlannerTheme | null) => void;
  onPrintList: () => void;
  onCopyList: () => void;
  onOpenSettings: () => void;
  onDeleteList: (list: TaskList) => void;
}

/** TSK-10: the menu of a task list in nine lines; order, subject, colour and printing open beside it. */
export function PlannerListMenu(props: PlannerListMenuProps) {
  const { t, selectedList: list, sort, subject } = props;
  const chosen = (on: boolean) => on ? <Check size={14} aria-hidden="true" className="text-primary-text" /> : undefined;
  const items: MenuItemProps[] = [
    ...(list ? [
      { id: 'edit', label: t('plannerNameSignGroup'), icon: <Pencil size={15} />, marks: { 'data-planner-edit-list': true }, onClick: () => props.onManageList(list) },
      { id: 'duplicate', label: t('plannerMakeCopyMenu'), icon: <Copy size={15} />, marks: { 'data-planner-duplicate-list': true }, onClick: props.onDuplicateList },
    ] : []),
    {
      id: 'sort', label: t('plannerOrderMenu'), icon: <ArrowUpDown size={15} />, separator: true, note: sort === 'manual' ? t('plannerOrderManual') : t(props.sortLabels[sort]), children: [
        { id: 'sort-manual', label: t('plannerOrderManual'), note: chosen(sort === 'manual'), marks: { 'data-planner-sort': 'manual' }, onClick: props.onClearSort },
        ...props.sortItems.map(value => ({ id: `sort-${value}`, label: t(props.sortLabels[value]), note: chosen(sort === value), marks: { 'data-planner-sort': value }, onClick: () => props.onChooseSort(value) })),
      ],
    },
    {
      id: 'subject', label: t('plannerSubject'), icon: <Tag size={15} />, note: <bdi className="block max-w-24 truncate">{subject || t('plannerAllShort')}</bdi>, children: [
        { id: 'subject-all', label: t('plannerAllSubjects'), note: chosen(!subject), marks: { 'data-planner-subject-option': '' }, onClick: () => props.onChooseSubject('') },
        ...props.subjects.map(name => ({ id: `subject-${name}`, label: <bdi>{name}</bdi>, note: chosen(subject === name), marks: { 'data-planner-subject-option': name }, onClick: () => props.onChooseSubject(name) })),
      ],
    },
    { id: 'hide-completed', label: t('plannerHideDoneMenu'), icon: <EyeOff size={15} />, note: chosen(props.hideCompleted), marks: { 'data-planner-hide-completed': props.hideCompleted ? 'on' : 'off' }, onClick: props.onToggleHideCompleted },
    ...(list ? [{
      id: 'theme', label: t('plannerColourMenu'), icon: <Palette size={15} />, children: [
        { id: 'theme-none', label: t('plannerThemeNone'), icon: <span className="block size-4 rounded-full border border-border" />, note: chosen(!list.theme), marks: { 'data-planner-theme-option': 'none' }, onClick: () => props.onChooseTheme(null) },
        ...PLANNER_THEMES.map(value => ({ id: `theme-${value}`, label: t(THEME_NAMES[value]), icon: <span className={`block size-4 rounded-full ${PLANNER_THEME_STYLES[value].className}`} style={PLANNER_THEME_STYLES[value].style} />, note: chosen(list.theme === value), marks: { 'data-planner-theme-option': value }, onClick: () => props.onChooseTheme(value) })),
      ],
    }] : []),
    {
      id: 'export', label: t('plannerPrintOrCopy'), icon: <Share2 size={15} />, separator: true, children: [
        { id: 'print', label: t('plannerPrintList'), icon: <Printer size={15} />, marks: { 'data-planner-print': true }, onClick: props.onPrintList },
        { id: 'copy', label: t('plannerCopyList'), icon: <Copy size={15} />, marks: { 'data-planner-copy': true }, onClick: props.onCopyList },
      ],
    },
    { id: 'settings', label: t('plannerSettingsMenu'), icon: <Settings size={15} />, marks: { 'data-screen-settings-entry': 'planner' }, onClick: props.onOpenSettings },
    ...(list && list.id !== props.defaultListId ? [{ id: 'delete', label: t('plannerDeleteListEllipsis'), icon: <Trash2 size={15} />, danger: true, separator: true, marks: { 'data-planner-menu-delete-list': true }, onClick: () => props.onDeleteList(list) }] : []),
  ];
  return <Menu portal align="end" items={items} trigger={open => <button type="button" data-planner-list-menu {...open} className={props.controlClassName} aria-label={t('plannerListOptions')} title={t('plannerListOptions')}><MoreHorizontal size={18} aria-hidden="true" /></button>} />;
}
