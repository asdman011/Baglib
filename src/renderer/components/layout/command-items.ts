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
  Globe,
  type LucideIcon,
} from 'lucide-react';
import { OPEN_APP_LAUNCHER_EVENT } from './AppLauncher';
import { SHORTCUTS, shortcutHint } from '../actions/shortcuts';
import { OPEN_DICTIONARY_EVENT, OPEN_READING_PAD_EVENT } from '../../../shared/dictionary-features';
import type { WorkspaceViewMode } from '../context/WorkspaceContext';
import { translations, type TranslationKey } from '../../translations';
import { openQuickNoteModal } from '../../utils/study-navigation';
import { scoreMatchExactBeforeFolded } from '../../../shared/global-search';
import { isCommandEnabledByAddons, type AddonEnabledMap } from '../../../shared/addons';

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
  setSearchHubOpen: (open: boolean) => void;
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
  { id: 'library', titleKey: 'navLibrary', groupKey: 'navLibraryGroup', icon: Library },
  { id: 'feed', titleKey: 'navFeed', groupKey: 'navLibraryGroup', icon: Rss },
  { id: 'categories', titleKey: 'navCategories', groupKey: 'navLibraryGroup', icon: Layers },
  { id: 'lectures', titleKey: 'lecturesTitle', groupKey: 'navLibraryGroup', icon: Clapperboard },
  { id: 'notes', titleKey: 'navNotes', groupKey: 'navNotesGroup', icon: FileText },
  { id: 'pathways', titleKey: 'pathwaysTitle', groupKey: 'navResearchGroup', icon: Route },
  { id: 'coursera', titleKey: 'courseraTitle', groupKey: 'navResearchGroup', icon: GraduationCap },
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
      id: 'tool:reading-pad',
      titleKey: 'readingPadTitle',
      subtitleKey: 'readerToolsGroup',
      extraKeywordKeys: ['readingPadHint'],
      icon: BookOpenText,
      kind: 'tool',
    },
    {
      id: 'tool:discovery-hub',
      titleKey: 'searchHubTitle',
      subtitleKey: 'navDiscoveryHub',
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

  if (researchEditorAvailable) {
    items.push({
      id: 'ws:notes-editor',
      titleKey: 'navEditor',
      subtitleKey: 'navNotesGroup',
      icon: FileText,
      kind: 'workspace',
      viewMode: 'notes-editor',
    });
  }

  return items.filter(item => isCommandEnabledByAddons(item.id, enabledAddons));
}

export function executeAppCommand(commandId: string, ctx: CommandExecutionContext): boolean {
  if (commandId.startsWith('ws:')) {
    const view = commandId.slice(3) as WorkspaceViewMode;
    ctx.setViewMode(view);
    return true;
  }
  switch (commandId) {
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
    case 'tool:reading-pad':
      window.dispatchEvent(new CustomEvent(OPEN_READING_PAD_EVENT));
      return true;
    case 'tool:discovery-hub':
      ctx.setSearchHubOpen(true);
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
  for (const def of defs) {
    const primaryTitle = translations[lang][def.titleKey] ?? '';
    const secondaryLang = lang === 'ar' ? 'en' : 'ar';
    const secondaryTitle = translations[secondaryLang][def.titleKey] ?? '';
    const extraBody = [
      translations.ar[def.subtitleKey] ?? '',
      translations.en[def.subtitleKey] ?? '',
      ...(def.extraKeywordKeys ?? []).flatMap(k => [translations.ar[k] ?? '', translations.en[k] ?? '']),
    ].join(' ');

    const primaryRes = scoreMatchExactBeforeFolded(trimmed, primaryTitle, extraBody);
    const secondaryRes = scoreMatchExactBeforeFolded(trimmed, secondaryTitle, extraBody);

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
      });
    }
  }

  matched.sort((a, b) => b.score - a.score);
  return matched;
}
