import { translations, type TranslationKey } from '../../translations';
import { normalizeSearchString } from '../../../shared/utils/text-normalizer';
import { ADVANCED_USER_SETTING } from '../../../shared/catalog-export';
import { QURAN_ONLINE_SETTING } from '../../../shared/quran-online';
import { WORKSPACE_PREFS_SETTING } from '../../../shared/workspace-tabs';
import { BROWSER_EXTENSIONS_SETTING } from '../../../shared/browser-extensions';
import { NOTIFICATION_PREFERENCES_SETTING } from '../../../shared/notification-preferences';
import { STORAGE_LIMIT_SETTING } from '../../../shared/app-storage';
import { ADDONS_STATE_SETTING, isSettingEnabledByAddons, type AddonEnabledMap } from '../../../shared/addons';
import { MODESTY_SETTING } from '../../../shared/modesty';

export const SETTINGS_GROUPS = [
  { id: 'general', label: 'settingsGroupGeneral' },
  { id: 'appearance', label: 'settingsGroupAppearance' },
  { id: 'library', label: 'settingsGroupLibrary' },
  { id: 'reader', label: 'settingsGroupReader' },
  { id: 'notes', label: 'settingsGroupNotes' },
  { id: 'islamic', label: 'settingsGroupIslamic' },
  { id: 'ai', label: 'settingsGroupAi' },
  { id: 'sync', label: 'settingsGroupSync' },
  { id: 'privacy', label: 'settingsGroupPrivacy' },
  { id: 'advanced', label: 'settingsGroupAdvanced' },
] as const;
export interface SettingEntry {
  id: string;
  group: typeof SETTINGS_GROUPS[number]['id'];
  label: TranslationKey;
  description: TranslationKey;
  action: string;
  keys: readonly string[];
}
export const SETTINGS_DIRECTORY: readonly SettingEntry[] = [
  { id: 'advanced', group: 'advanced', label: 'advancedTools', description: 'advancedToolsDescription', action: 'advanced', keys: [ADVANCED_USER_SETTING] },
  { id: 'language', group: 'general', label: 'settingLanguage', description: 'settingLanguageDescription', action: 'language', keys: ["baglib-lang"] },
  { id: 'workspace', group: 'general', label: 'settingWorkspace', description: 'settingWorkspaceDescription', action: 'workspace', keys: [WORKSPACE_PREFS_SETTING] },
  { id: 'notifications', group: 'general', label: 'settingNotifications', description: 'settingNotificationsDescription', action: 'notifications', keys: [NOTIFICATION_PREFERENCES_SETTING] },
  { id: 'tour', group: 'general', label: 'settingReplayTour', description: 'settingReplayTourDescription', action: 'tour', keys: [] },
  { id: 'guide', group: 'general', label: 'settingRunSetupAgain', description: 'settingGuideDescription', action: 'guide', keys: ["onboarding.v1"] },
  { id: 'theme', group: 'appearance', label: 'settingTheme', description: 'settingThemeDescription', action: 'theme', keys: ["baglib-theme"] },
  { id: 'dashboard', group: 'appearance', label: 'settingDashboard', description: 'settingDashboardDescription', action: 'dashboard', keys: ["dashboard.layout.v1", "dashboard.study.preferences.v1"] },
  { id: 'folder', group: 'library', label: 'settingFolder', description: 'settingFolderDescription', action: 'folder', keys: [] },
  { id: 'modestyFilter', group: 'general', label: 'settingModestyFilter', description: 'settingModestyFilterDescription', action: 'modestyFilter', keys: [MODESTY_SETTING] },
  { id: 'appStorage', group: 'general', label: 'settingAppStorage', description: 'settingAppStorageDescription', action: 'appStorage', keys: [STORAGE_LIMIT_SETTING] },
  { id: 'storage', group: 'library', label: 'settingStorage', description: 'settingStorageDescription', action: 'storage', keys: [] },
  { id: 'library', group: 'library', label: 'settingLibrary', description: 'settingLibraryDescription', action: 'library', keys: ["library_view_preferences"] },
  { id: 'rss', group: 'library', label: 'settingRss', description: 'settingRssDescription', action: 'rss', keys: ["rss.notify.v1"] },
  { id: 'feedCleanup', group: 'library', label: 'settingFeedCleanup', description: 'settingFeedCleanupDescription', action: 'feedCleanup', keys: ['feed.cleanup.days'] },
  { id: 'feedSourceList', group: 'library', label: 'settingFeedSourceList', description: 'settingFeedSourceListDescription', action: 'feedSourceList', keys: ['feed.registry.auto'] },
  { id: 'feedRssHub', group: 'library', label: 'settingFeedRssHub', description: 'settingFeedRssHubDescription', action: 'feedRssHub', keys: ['feed.rsshub.instances'] },
  { id: 'feedReaderBlur', group: 'library', label: 'settingFeedReaderBlur', description: 'settingFeedReaderBlurDescription', action: 'feedReaderBlur', keys: ['feed.reader.blur'] },
  { id: 'saving', group: 'reader', label: 'settingSaving', description: 'settingSavingDescription', action: 'saving', keys: ["save.policy.v1", "save.backupFolder.v1", "undo.scope.v1", "save.embedOcrTextLayer.v1"] },
  { id: 'reader', group: 'reader', label: 'settingReader', description: 'settingReaderDescription', action: 'reader', keys: ['reader.chrome.v1:'] },
  { id: 'plugins', group: 'reader', label: 'settingPlugins', description: 'settingPluginsDescription', action: 'plugins', keys: ["reader_plugins:state"] },
  { id: 'notes', group: 'notes', label: 'settingNotes', description: 'settingNotesDescription', action: 'notes', keys: ["baglib-knowledge-card-hover", "baglib.wordLayout.v1", "baglib:sunnah:isnad-scope"] },
  { id: 'srsRollover', group: 'notes', label: 'settingSrsRollover', description: 'settingSrsRolloverDescription', action: 'srsRollover', keys: ["srs.rolloverHour", "srs.balance.v1", "srs.options.v1"] },
  { id: 'bookFinished', group: 'notes', label: 'settingBookFinished', description: 'settingBookFinishedDescription', action: 'bookFinished', keys: ['revision.finishedPrompt'] },
  { id: 'honorifics', group: 'notes', label: 'settingHonorifics', description: 'settingHonorificsDescription', action: 'honorifics', keys: ["notes.honorifics.autoExpand.v1"] },
  { id: 'questions', group: 'notes', label: 'settingQuestions', description: 'settingQuestionsDescription', action: 'questions', keys: ["knowledge.questions.enabled"] },
  { id: 'quran', group: 'islamic', label: 'settingProfile', description: 'settingProfileDescription', action: 'quran', keys: [] },
  { id: 'quranOnline', group: 'islamic', label: 'settingQuranOnline', description: 'settingQuranOnlineDescription', action: 'quranOnline', keys: [QURAN_ONLINE_SETTING] },
  { id: 'wird', group: 'islamic', label: 'settingWird', description: 'settingWirdDescription', action: 'wird', keys: ["study.wird.v1"] },
  { id: 'prayer', group: 'islamic', label: 'settingPrayer', description: 'settingPrayerDescription', action: 'prayer', keys: ["athan.settings.v1"] },
  { id: 'rhythm', group: 'islamic', label: 'settingRhythm', description: 'settingRhythmDescription', action: 'rhythm', keys: ["dashboard.study.rhythm.v1"] },
  { id: 'weekly', group: 'islamic', label: 'settingWeekly', description: 'settingWeeklyDescription', action: 'dashboard', keys: ['study.rhythm.v1'] },
  { id: 'features', group: 'general', label: 'settingFeatures', description: 'settingFeaturesDescription', action: 'features', keys: [ADDONS_STATE_SETTING, "sources.feed.v1", "sources.feed.auto.v1", "sources.feed.checked.v1"] },
  { id: 'packs', group: 'islamic', label: 'settingPacks', description: 'settingPacksDescription', action: 'packs', keys: [] },
  { id: 'ai', group: 'ai', label: 'settingAi', description: 'settingAiDescription', action: 'ai', keys: ["ai_settings"] },
  { id: 'searchProviders', group: 'ai', label: 'settingSearchProviders', description: 'settingSearchProvidersDescription', action: 'searchProviders', keys: ['search.providers.*.enabled'] },
  { id: 'providers', group: 'ai', label: 'settingProviders', description: 'settingProvidersDescription', action: 'providers', keys: ["metadata_providers", "sources.urls.v1", "sources.urls.update.v1"] },
  { id: 'sync', group: 'sync', label: 'settingSync', description: 'settingSyncDescription', action: 'sync', keys: ["cloud_storage_config"] },
  { id: 'driveBackup', group: 'sync', label: 'driveBackupTitle', description: 'settingDriveBackupDescription', action: 'driveBackup', keys: [] },
  { id: 'dataExport', group: 'sync', label: 'settingDataExport', description: 'settingDataExportDescription', action: 'dataExport', keys: [] },
  { id: 'lock', group: 'privacy', label: 'settingLock', description: 'settingLockDescription', action: 'lock', keys: ["app_lock:config", "app_lock:failures"] },
  { id: 'ocr', group: 'advanced', label: 'settingOcr', description: 'settingOcrDescription', action: 'ocr', keys: ["ocr.engine.v1", "ocr.layout.v1"] },
  { id: 'dictionary', group: 'reader', label: 'settingDictionary', description: 'settingDictionaryDescription', action: 'dictionaries', keys: ["dictionary.sciences.v1", "dictionary.order.v1", "dictionary.lexiconPack.v1"] },
  { id: 'companion', group: 'reader', label: 'settingCompanion', description: 'settingCompanionDescription', action: 'reader', keys: ["baglib.companion.v1"] },
  { id: 'actions', group: 'advanced', label: 'settingActions', description: 'settingActionsDescription', action: 'ocr', keys: ["pdf.actions.v1", "baglib_stirling_favorites"] },
  { id: 'courses', group: 'advanced', label: 'settingCourses', description: 'settingCoursesDescription', action: 'pathways', keys: ["courses.coursera.account.v1"] },
  { id: 'browserExtensions', group: 'advanced', label: 'settingBrowserExtensions', description: 'settingBrowserExtensionsDescription', action: 'browserExtensions', keys: [BROWSER_EXTENSIONS_SETTING] },
  { id: 'about', group: 'advanced', label: 'settingAbout', description: 'settingAboutDescription', action: 'about', keys: [] },
];
export function filterSettingsDirectory(enabledAddons?: AddonEnabledMap): readonly SettingEntry[] {
  return SETTINGS_DIRECTORY.filter(entry => isSettingEnabledByAddons(entry.id, enabledAddons));
}

export function searchSettings(query: string, enabledAddons?: AddonEnabledMap): readonly SettingEntry[] {
  const tokens = normalizeSearchString(query).split(' ').filter(Boolean);
  return filterSettingsDirectory(enabledAddons).filter(entry => {
    const content = normalizeSearchString(['ar', 'en'].map(language => {
      const text = translations[language as 'ar' | 'en'];
      const group = SETTINGS_GROUPS.find(group => group.id === entry.group)!;
      return `${text[entry.label]} ${text[entry.description]} ${text[group.label]}`;
    }).join(' '));
    return tokens.every(token => content.includes(token));
  });
}
