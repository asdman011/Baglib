'use client';

import React from 'react';
import { BarChart2, Camera, Cloud, Cpu, Ellipsis, FolderPlus, Globe, HardDrive, Layers, Plus, PlusCircle, Scissors, Settings, ShieldCheck, Sparkles, Trash2, Wrench } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { useAddons } from '../features/useAddons';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { BAR_ICON } from '../ui/ScreenBar';

export interface LibraryMoreMenuProps {
  onAddNewBook?: () => void;
  onNewSeries?: () => void;
  /** The detailed import: tags, folders and duplicates are chosen before anything is added. */
  onImport: () => void;
  onOpenScanner: () => void;
  onOpenWebClipper: () => void;
  onOpenPdfTools: () => void;
  onOpenStorageManager: () => void;
  onOpenAudit: () => void;
  onOpenTrash: () => void;
  onOpenStats: () => void;
  onOpenSecurity: () => void;
  onOpenCloudSync: () => void;
  onOpenOpds: () => void;
  storageIssueCount?: number;
  trashCount?: number;
  selectedBooksCount?: number;
}

/** KEY-820: ⋯ of the library: other ways to add, the care of the library, what is online, and its settings. */
export const LibraryMoreMenu: React.FC<LibraryMoreMenuProps> = ({
  onAddNewBook,
  onNewSeries,
  onImport,
  onOpenScanner,
  onOpenWebClipper,
  onOpenPdfTools,
  onOpenStorageManager,
  onOpenAudit,
  onOpenTrash,
  onOpenStats,
  onOpenSecurity,
  onOpenCloudSync,
  onOpenOpds,
  storageIssueCount = 0,
  trashCount = 0,
  selectedBooksCount = 0,
}) => {
  const { t, lang } = useThemeLanguage();
  const { isEnabled: isAddonOn } = useAddons();
  const showWebClipper = isAddonOn('webClipper');
  const showScanner = isAddonOn('bookScanner');
  const showPdfTools = isAddonOn('pdfTools');
  const showStatistics = isAddonOn('statistics');
  const showCloudSync = isAddonOn('cloudSync');
  const showOpds = isAddonOn('opds');
  const icon = (Icon: typeof Plus) => <Icon size={15} />;
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
  const some = (items: (MenuItemProps | false | undefined)[]) => items.filter((item): item is MenuItemProps => !!item);
  const online = some([
    showCloudSync && { id: 'cloud', label: t('tabCloudStorage'), icon: icon(Cloud), onClick: onOpenCloudSync },
    showOpds && { id: 'opds', label: t('tabOpdsCatalogs'), icon: icon(Globe), onClick: onOpenOpds },
  ]);
  const items = some([
    { id: 'add', label: t('libraryAddOther'), icon: icon(PlusCircle), children: some([
      onAddNewBook && { id: 'add-material', label: t('addBook'), icon: icon(Plus), marks: { 'data-library-add-material': true }, onClick: onAddNewBook },
      onNewSeries && { id: 'new-series', label: t('seriesNew'), icon: icon(Layers), marks: { 'data-library-new-series': true }, onClick: onNewSeries },
      { id: 'import-options', label: t('addWithOptions'), icon: icon(FolderPlus), marks: { 'data-library-import-options': true }, onClick: onImport },
      showScanner && { id: 'scanner', label: t('scannerMenu'), icon: icon(Camera), onClick: onOpenScanner },
      showWebClipper && { id: 'web-clipper', label: t('webClipperTitle'), icon: icon(Scissors), onClick: onOpenWebClipper },
    ]) },
    showPdfTools && { id: 'pdf-tools', label: t('pdfToolsHubTitle'), icon: icon(Cpu), onClick: onOpenPdfTools },
    showStatistics && { id: 'statistics', label: t('statsDashboardTitle'), icon: icon(BarChart2), onClick: onOpenStats },
    { id: 'care', label: t('libraryCare'), icon: icon(Wrench), separator: true, note: storageIssueCount > 0 ? number(storageIssueCount) : undefined, children: [
      { id: 'storage', label: t('storageManagerTitle'), icon: icon(HardDrive), note: storageIssueCount > 0 ? number(storageIssueCount) : undefined, onClick: onOpenStorageManager },
      { id: 'audit', label: selectedBooksCount > 0 ? `${t('auditAndRefreshMetadata')} (${number(selectedBooksCount)})` : t('auditAndRefreshMetadata'), icon: icon(Sparkles), onClick: onOpenAudit },
      { id: 'security', label: t('securityModalTitle'), icon: icon(ShieldCheck), onClick: onOpenSecurity },
    ] },
    online.length > 0 && { id: 'online', label: t('libraryRibbonOnline'), icon: icon(Cloud), children: online },
    { id: 'trash', label: t('trashBin'), icon: icon(Trash2), note: trashCount > 0 ? number(trashCount) : undefined, onClick: onOpenTrash },
    { id: 'settings', label: t('settingsForThisScreen'), icon: icon(Settings), separator: true, marks: { 'data-screen-settings-entry': 'library' }, onClick: () => openSettingsWindow({ section: 'library' }) },
  ]);
  return <Menu portal align="end" items={items} trigger={({ onClick, ref, ...props }) => (
    <button type="button" ref={ref} onClick={onClick} {...props} data-library-dialog="more-menu" aria-label={t('todayMoreActions')} title={t('todayMoreActions')} className={`relative ${BAR_ICON}`}><Ellipsis className="size-[18px]" aria-hidden="true" />
      {storageIssueCount > 0 && <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-accent" />}</button>
  )} />;
};
