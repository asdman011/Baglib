/**
 * BagLib — Shared Command Definitions (KEY-581)
 *
 * Extracted from CommandPalette so both the command palette (empty/quick view)
 * and the global grouped search (Commands group + standalone search window IPC)
 * share one authoritative list of commands.
 */

import {
  FileText,
  LayoutDashboard,
  CalendarDays,
  Library,
  Layers,
  Clapperboard,
  Rss,
  GraduationCap,
  Route,
  BookMarked,
  BookOpenText,
  BookA,
  Feather,
  Settings,
  Sparkles,
  Globe,
  ChartNoAxesColumn,
  Compass,
  Landmark,
  LayoutGrid,
  LifeBuoy,
  type LucideIcon,
} from 'lucide-react';
import { OPEN_APP_LAUNCHER_EVENT } from './AppLauncher';
import { SHORTCUTS, shortcutHint } from '../actions/shortcuts';
import { OPEN_DICTIONARY_EVENT } from '../../../shared/dictionary-features';
import type { WorkspaceViewMode } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import { getLoadedLocale, translateLoaded } from '../../locales/loader';
import { openQuickNoteModal } from '../../utils/study-navigation';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { findBooksOnline } from '../../utils/search-hub';
import { startTour } from '../tours/tour-store';
import type { TourId } from '../../../shared/onboarding';
import { scoreMatchExactBeforeFolded } from '../../../shared/global-search';
import { foldForSearch } from '../../../shared/utils/fts-query';
import { isCommandEnabledByAddons, type AddonEnabledMap } from '../../../shared/addons';

export const OPEN_SUPPORT_EVENT = 'baglib:open-support';

export interface AppCommandDef {
  id: string;
  titleKey: TranslationKey;
  subtitleKey: TranslationKey;
  extraKeywordKeys?: readonly TranslationKey[];
  shortcut?: string;
  icon: LucideIcon;
  kind: 'workspace' | 'shortcut' | 'tool' | 'search-hub';
  viewMode?: WorkspaceViewMode;
}

export interface CommandExecutionContext {
  setViewMode: (view: WorkspaceViewMode) => void;
  toggleSearchWindow?: () => void;
}

const WORKSPACE_COMMANDS: readonly {
  id: WorkspaceViewMode;
  titleKey: TranslationKey;
  groupKey: TranslationKey;
  icon: LucideIcon;
}[] = [
  { id: 'dashboard', titleKey: 'navDashboard', groupKey: 'navHomeGroup', icon: LayoutDashboard },
  { id: 'planner', titleKey: 'plannerTitle', groupKey: 'navHomeGroup', icon: CalendarDays },
  { id: 'pathways', titleKey: 'pathwaysTitle', groupKey: 'navHomeGroup', icon: Route },
  { id: 'coursera', titleKey: 'courseraTitle', groupKey: 'pathwaysTitle', icon: GraduationCap },
  { id: 'statistics', titleKey: 'statisticsTitle', groupKey: 'navHomeGroup', icon: ChartNoAxesColumn },
  { id: 'library', titleKey: 'navLibrary', groupKey: 'navLibraryGroup', icon: Library },
  { id: 'feed', titleKey: 'navFeed', groupKey: 'navLibraryGroup', icon: Rss },
  { id: 'categories', titleKey: 'navCategories', groupKey: 'navLibraryGroup', icon: Layers },
  { id: 'lectures', titleKey: 'lecturesTitle', groupKey: 'navLibraryGroup', icon: Clapperboard },
  { id: 'notes', titleKey: 'navNotes', groupKey: 'navNotesGroup', icon: FileText },
  { id: 'cards', titleKey: 'navNotesCards', groupKey: 'navNotesGroup', icon: Sparkles },
  { id: 'islamic', titleKey: 'islamicHub', groupKey: 'navIslamicGroup', icon: Landmark },
  { id: 'quran', titleKey: 'navQuran', groupKey: 'navIslamicGroup', icon: BookMarked },
  { id: 'sunnah', titleKey: 'navSunnah', groupKey: 'navIslamicGroup', icon: BookOpenText },
  { id: 'bayan', titleKey: 'navBayan', groupKey: 'navIslamicGroup', icon: Feather },
  { id: 'settings', titleKey: 'navSettings', groupKey: 'breadcrumbSystem', icon: Settings },
];

export function buildAppCommands(
  researchEditorAvailable: boolean,
  enabledAddons?: AddonEnabledMap
): AppCommandDef[] {
  const items: AppCommandDef[] = [];

  for (const shortcut of SHORTCUTS.filter(entry => ['help', 'new-note', 'navigation', 'search-window'].includes(entry.id))) {
    items.push({
      id: `shortcut:${shortcut.id}`,
      titleKey: shortcut.labelKey,
      subtitleKey: 'readerShortcutsTitle',
      shortcut: shortcutHint(shortcut.id),
      icon: FileText,
      kind: 'shortcut',
    });
  }

  items.push(
    {
      id: 'tool:dictionary-lookup',
      titleKey: 'dictionaryLookupTitle',
      subtitleKey: 'readerToolsGroup',
      icon: BookA,
      kind: 'tool',
    },
    {
      id: 'tool:discovery-hub',
      titleKey: 'searchHubTitle',
      subtitleKey: 'navLibraryGroup',
      extraKeywordKeys: ['searchHubSubtitle'],
      icon: Globe,
      kind: 'search-hub',
    },
  );

  for (const ws of WORKSPACE_COMMANDS) {
    items.push({
      id: `ws:${ws.id}`,
      titleKey: ws.titleKey,
      subtitleKey: ws.groupKey,
      icon: ws.icon,
      kind: 'workspace',
      viewMode: ws.id,
    });
  }

  items.push(
    { id: 'tool:boards', titleKey: 'navNotesBoards', subtitleKey: 'navNotesGroup', icon: LayoutGrid, kind: 'tool' },
    { id: 'tool:support', titleKey: 'navSupport', subtitleKey: 'breadcrumbSystem', icon: LifeBuoy, kind: 'tool' },
    // KEY-794: every guide can be played again from here.
    { id: 'tour:firstBook', titleKey: 'firstBookTitle', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tool:demo-books', titleKey: 'demoBooksAdd', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:library', titleKey: 'commandTourLibrary', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:notes', titleKey: 'commandTourNotes', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:quran', titleKey: 'commandTourQuran', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:sunnah', titleKey: 'commandTourSunnah', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:feed', titleKey: 'commandTourFeed', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:planner', titleKey: 'commandTourPlanner', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:bayan', titleKey: 'commandTourBayan', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:pathways', titleKey: 'commandTourPathways', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
    { id: 'tour:cards', titleKey: 'commandTourCards', subtitleKey: 'commandTourGroup', icon: Compass, kind: 'tool' },
  );

  return items.filter(item => isCommandEnabledByAddons(item.id, enabledAddons));
}

export function executeAppCommand(commandId: string, ctx: CommandExecutionContext): boolean {
  if (commandId === 'ws:settings') {
    openSettingsWindow();
    return true;
  }
  if (commandId.startsWith('ws:')) {
    const view = commandId.slice(3) as WorkspaceViewMode;
    ctx.setViewMode(view);
    return true;
  }
  if (commandId.startsWith('tour:')) {
    startTour(commandId.slice(5) as TourId);
    return true;
  }
  switch (commandId) {
    case 'tool:boards':
      ctx.setViewMode('notes');
      window.dispatchEvent(new CustomEvent('baglib:open-boards'));
      return true;
    case 'tool:demo-books':
      window.dispatchEvent(new Event('baglib:add-demo-books'));
      return true;
    case 'tool:support':
      window.dispatchEvent(new CustomEvent(OPEN_SUPPORT_EVENT));
      return true;
    case 'shortcut:help':
      window.dispatchEvent(new CustomEvent('baglib:shortcut-help'));
      return true;
    case 'shortcut:new-note':
      openQuickNoteModal();
      return true;
    case 'shortcut:navigation':
      window.dispatchEvent(new CustomEvent(OPEN_APP_LAUNCHER_EVENT));
      return true;
    case 'shortcut:search-window':
      if (ctx.toggleSearchWindow) ctx.toggleSearchWindow();
      else void window.electronAPI?.searchWindow?.toggle?.();
      return true;
    case 'tool:dictionary-lookup':
      window.dispatchEvent(new CustomEvent(OPEN_DICTIONARY_EVENT));
      return true;
    case 'tool:discovery-hub':
      findBooksOnline();
      return true;
    default:
      return false;
  }
}

export interface MatchedAppCommand {
  def: AppCommandDef;
  score: number;
  exactMatch: boolean;
  wholeQueryMatch: boolean;
  titleMatch?: boolean;
}

/**
 * Matches commands against both Arabic and English translations so bilingual users
 * can find commands in either language, ranking exact matches above folded ones.
 */
export function searchAppCommands(
  query: string,
  researchEditorAvailable: boolean,
  lang: 'ar' | 'en',
  enabledAddons?: AddonEnabledMap
): MatchedAppCommand[] {
  const trimmed = query.trim();
  const defs = buildAppCommands(researchEditorAvailable, enabledAddons);
  if (!trimmed) {
    return defs.map(def => ({ def, score: 0, exactMatch: false, wholeQueryMatch: false }));
  }

  const matched: MatchedAppCommand[] = [];
  const primaryDict = getLoadedLocale(lang);
  const secondaryLang = lang === 'ar' ? 'en' : 'ar';
  const secondaryDict = getLoadedLocale(secondaryLang);
  // "القرآن" is the place "القرآن الكريم": the first word of its name is enough, also without "ال".
  const typed = foldForSearch(trimmed).trim();
  const names = (title: string) => Boolean(typed) && [typed + ' ', 'ال' + typed + ' '].some(start => `${foldForSearch(title).trim()} `.startsWith(start));
  for (const def of defs) {
    const primaryTitle = primaryDict?.[def.titleKey] ?? translateLoaded(lang, def.titleKey);
    const secondaryTitle = secondaryDict?.[def.titleKey] ?? '';
    const extraBody = [
      primaryDict?.[def.subtitleKey] ?? '',
      secondaryDict?.[def.subtitleKey] ?? '',
      ...(def.extraKeywordKeys ?? []).flatMap(k => [primaryDict?.[k] ?? '', secondaryDict?.[k] ?? '']),
    ].join(' ');

    const primaryRes = scoreMatchExactBeforeFolded(trimmed, primaryTitle, extraBody);
    const secondaryRes = secondaryTitle ? scoreMatchExactBeforeFolded(trimmed, secondaryTitle, extraBody) : { matched: false, score: 0, exactMatch: false, wholeQueryMatch: false };

    const best =
      primaryRes.score >= secondaryRes.score
        ? primaryRes
        : { ...secondaryRes, score: Math.max(1, secondaryRes.score - 50) };

    if (best.matched) {
      matched.push({
        def,
        score: best.score,
        exactMatch: best.exactMatch,
        wholeQueryMatch: best.wholeQueryMatch,
        titleMatch: best.titleMatch || Boolean(def.viewMode) && (names(primaryTitle) || names(secondaryTitle)),
      });
    }
  }

  matched.sort((a, b) => b.score - a.score);
  return matched;
}
