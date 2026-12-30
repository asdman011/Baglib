import type { TranslationKey } from '../../translations';
import { getLoadedLocale } from '../../locales/loader';
import { normalizeSearchString } from '../../../shared/utils/text-normalizer';
import { ADVANCED_USER_SETTING } from '../../../shared/catalog-export';
import { QURAN_ONLINE_SETTING } from '../../../shared/quran-online';
import { QURAN_PROFILE_SETTING } from '../quran/quran-view-prefs';
import { WORKSPACE_PREFS_SETTING } from '../../../shared/workspace-tabs';
import { BROWSER_EXTENSIONS_SETTING } from '../../../shared/browser-extensions';
import { NOTIFICATION_PREFERENCES_SETTING } from '../../../shared/notification-preferences';
import { STORAGE_LIMIT_SETTING } from '../../../shared/app-storage';
import { WHISPER_SETTINGS_KEY } from '../../../shared/transcription';
import {
  ADDONS_STATE_SETTING,
  isAddonEnabled,
  isSettingEnabledByAddons,
  type AddonEnabledMap,
  type AddonId,
} from '../../../shared/addons';
import { MODESTY_SETTING } from '../../../shared/modesty';
import { TODAY_HADITH_SHARH_GROUPED_KEY, TODAY_HADITH_SHARH_KEY } from '../../../shared/today-focus';
import { PLANNER_PREFS_KEY } from '../../../shared/study-planner';

/** Legacy 10 groups kept for backwards-compatible search terms and coverage invariants. */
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

/** KEY-679: Sidebar heading groups in the standalone Settings window (Obsidian-style layout). */
export const SETTINGS_SIDEBAR_GROUPS = [
  { id: 'options', label: 'settingsSidebarGroupOptions' },
  { id: 'apps', label: 'settingsSidebarGroupApps' },
] as const;

export type SettingsSidebarGroupId = typeof SETTINGS_SIDEBAR_GROUPS[number]['id'];

export interface SettingsSectionDef {
  id: SettingsSectionId;
  sidebarGroup: SettingsSidebarGroupId;
  label: TranslationKey;
  addonId?: AddonId;
  searchAliases?: readonly TranslationKey[];
  legacyTerms?: readonly string[];
}

export const SETTINGS_SECTIONS = [
  // Options (general sections)
  { id: 'general', sidebarGroup: 'options', label: 'settingsSectionGeneral' },
  { id: 'appearance', sidebarGroup: 'options', label: 'settingsSectionAppearance' },
  { id: 'workspace', sidebarGroup: 'options', label: 'settingsSectionWorkspace' },
  { id: 'notifications', sidebarGroup: 'options', label: 'settingsSectionNotifications' },
  { id: 'storage', sidebarGroup: 'options', label: 'settingsSectionStorage' },
  { id: 'privacy', sidebarGroup: 'options', label: 'settingsSectionPrivacy' },
  { id: 'sync', sidebarGroup: 'options', label: 'settingsSectionSync' },
  { id: 'ai', sidebarGroup: 'options', label: 'settingsSectionAi' },
  { id: 'advanced', sidebarGroup: 'options', label: 'settingsSectionAdvanced' },
  // Apps (one section per part of BagLib; reuses the launcher's locale keys, keeping old names searchable — SET-09)
  { id: 'today', sidebarGroup: 'apps', label: 'navDashboard', searchAliases: ['settingsSectionToday'] },
  { id: 'planner', sidebarGroup: 'apps', label: 'plannerTitle', searchAliases: ['settingsSectionPlanner'], legacyTerms: ['planner', 'مخطط', 'المخطط'] },
  { id: 'library', sidebarGroup: 'apps', label: 'navLibrary', searchAliases: ['settingsSectionLibrary'] },
  { id: 'reader', sidebarGroup: 'apps', label: 'settingsSectionReader' },
  { id: 'quran', sidebarGroup: 'apps', label: 'navQuran', addonId: 'quran', searchAliases: ['settingsSectionQuran'] },
  { id: 'sunnah', sidebarGroup: 'apps', label: 'navSunnah', addonId: 'sunnah', searchAliases: ['settingsSectionSunnah'] },
  { id: 'notes', sidebarGroup: 'apps', label: 'navNotesLog', searchAliases: ['settingsSectionNotes'] },
  { id: 'cards', sidebarGroup: 'apps', label: 'navNotesCards', addonId: 'anki', searchAliases: ['settingsSectionCards'] },
  { id: 'courses', sidebarGroup: 'apps', label: 'pathwaysTitle', addonId: 'courses', searchAliases: ['settingsSectionCourses'] },
  { id: 'feed', sidebarGroup: 'apps', label: 'navFeed', addonId: 'feed', searchAliases: ['settingsSectionFeed'] },
  { id: 'prayer', sidebarGroup: 'apps', label: 'settingsSectionPrayer', addonId: 'athan' },
] as const satisfies readonly {
  id: string;
  sidebarGroup: SettingsSidebarGroupId;
  label: TranslationKey;
  addonId?: AddonId;
  searchAliases?: readonly TranslationKey[];
  legacyTerms?: readonly string[];
}[];

export type SettingsSectionId = typeof SETTINGS_SECTIONS[number]['id'];

export interface SettingEntry {
  id: string;
  group: typeof SETTINGS_GROUPS[number]['id'];
  section: SettingsSectionId;
  label: TranslationKey;
  description: TranslationKey;
  action: string;
  keys: readonly string[];
  /** Everyday English and Arabic search words that help find this setting (SET-08). */
  searchTerms?: readonly string[];
}

/** SET-02: a button says what it does; one that leaves the settings names the place it opens. */
export const SETTINGS_BUTTON_WORDS: Readonly<Record<string, TranslationKey>> = {
  workspace: 'settingsButtonChoose',
  notifications: 'settingsButtonChoose',
  tour: 'settingsButtonReadAgain',
  guide: 'settingsButtonShowAgain',
  dashboard: 'settingsButtonHome',
  folder: 'settingsButtonChange',
  modestyFilter: 'settingsButtonDetails',
  appStorage: 'settingsButtonLook',
  storage: 'settingsButtonLook',
  library: 'settingsButtonLibrary',
  feedCleanup: 'settingsButtonChange',
  feedSourceList: 'settingsButtonLook',
  feedRssHub: 'settingsButtonChange',
  feedReaderBlur: 'settingsButtonChange',
  saving: 'settingsButtonChoose',
  reader: 'settingsButtonReader',
  plugins: 'settingsButtonChoose',
  notes: 'settingsButtonNotes',
  srsRollover: 'settingsButtonChange',
  prayer: 'settingsButtonChange',
  rhythm: 'settingsButtonChange',
  weekly: 'settingsButtonHome',
  features: 'settingsButtonChoose',
  packs: 'settingsButtonLook',
  ai: 'settingsButtonSetUp',
  searchProviders: 'settingsButtonChoose',
  providers: 'settingsButtonChoose',
  sync: 'settingsButtonSetUp',
  driveBackup: 'settingsButtonSetUp',
  dataExport: 'settingsButtonChoose',
  lock: 'settingsButtonSetUp',
  ocr: 'settingsButtonReader',
  dictionary: 'settingsButtonChoose',
  actions: 'settingsButtonReader',
  courses: 'settingsButtonPathways',
  browserExtensions: 'settingsButtonLook',
  about: 'settingsButtonLook',
  advanced: 'settingsButtonLook',
};

export const SETTINGS_DIRECTORY: readonly SettingEntry[] = [
  { id: 'advanced', group: 'advanced', section: 'advanced', label: 'advancedTools', description: 'advancedToolsDescription', action: 'advanced', keys: [ADVANCED_USER_SETTING], searchTerms: ['database', 'sql', 'reset', 'health', 'check', 'reindex', 'repair', 'قاعدة البيانات', 'فحص', 'إصلاح', 'إعادة ضبط', 'تصفير'] },
  { id: 'language', group: 'general', section: 'general', label: 'settingLanguage', description: 'settingLanguageDescription', action: 'language', keys: ['baglib-lang'], searchTerms: ['language', 'english', 'arabic', 'rtl', 'ltr', 'لغة', 'اللغة', 'عربي', 'عربية', 'إنجليزي', 'إنجليزية'] },
  { id: 'workspace', group: 'general', section: 'workspace', label: 'settingWorkspace', description: 'settingWorkspaceDescription', action: 'workspace', keys: [WORKSPACE_PREFS_SETTING], searchTerms: ['tabs', 'startup', 'open', 'links', 'window', 'تبويبات', 'بدء', 'تشغيل', 'روابط', 'نافذة'] },
  { id: 'notifications', group: 'general', section: 'notifications', label: 'settingNotifications', description: 'settingNotificationsDescription', action: 'notifications', keys: [NOTIFICATION_PREFERENCES_SETTING], searchTerms: ['alert', 'alerts', 'sound', 'quiet', 'bell', 'mute', 'silent', 'reminder', 'إشعارات', 'تنبيه', 'تنبيهات', 'صوت', 'هدوء', 'صامت', 'كتم'] },
  { id: 'tour', group: 'general', section: 'general', label: 'settingTour', description: 'settingTourDescription', action: 'tour', keys: ['onboarding.v1'] },
  { id: 'guide', group: 'general', section: 'general', label: 'settingWelcome', description: 'settingWelcomeDescription', action: 'guide', keys: [] },
  { id: 'theme', group: 'appearance', section: 'appearance', label: 'settingTheme', description: 'settingThemeDescription', action: 'theme', keys: ['baglib-theme'], searchTerms: ['dark', 'light', 'night', 'mode', 'color', 'colour', 'parchment', 'داكن', 'غامق', 'فاتح', 'مظلم', 'ليلي', 'نهاري', 'ألوان', 'ثيم'] },
  { id: 'todayHadithSharh', group: 'appearance', section: 'today', label: 'settingTodayHadithSharh', description: 'settingTodayHadithSharhDescription', action: 'todayHadithSharh', keys: [TODAY_HADITH_SHARH_KEY] },
  { id: 'todayHadithSharhGrouped', group: 'appearance', section: 'today', label: 'settingTodayHadithSharhGrouped', description: 'settingTodayHadithSharhGroupedDescription', action: 'todayHadithSharhGrouped', keys: [TODAY_HADITH_SHARH_GROUPED_KEY] },
  { id: 'plannerAddNewOnTop', group: 'general', section: 'planner', label: 'plannerPrefAddNewOnTop', description: 'plannerPrefAddNewOnTopDesc', action: 'plannerAddNewOnTop', keys: [PLANNER_PREFS_KEY] },
  { id: 'plannerMoveStarredToTop', group: 'general', section: 'planner', label: 'plannerPrefMoveStarredToTop', description: 'plannerPrefMoveStarredToTopDesc', action: 'plannerMoveStarredToTop', keys: [PLANNER_PREFS_KEY] },
  { id: 'plannerPlayCompletionSound', group: 'general', section: 'planner', label: 'plannerPrefPlayCompletionSound', description: 'plannerPrefPlayCompletionSoundDesc', action: 'plannerPlayCompletionSound', keys: [PLANNER_PREFS_KEY] },
  { id: 'plannerRecognizeDates', group: 'general', section: 'planner', label: 'plannerPrefRecognizeDates', description: 'plannerPrefRecognizeDatesDesc', action: 'plannerRecognizeDates', keys: [PLANNER_PREFS_KEY] },
  { id: 'plannerRemoveDates', group: 'general', section: 'planner', label: 'plannerPrefRemoveDates', description: 'plannerPrefRemoveDatesDesc', action: 'plannerRemoveDates', keys: [PLANNER_PREFS_KEY] },
  { id: 'plannerShowDueTodayInMyDay', group: 'general', section: 'planner', label: 'plannerPrefShowDueTodayInMyDay', description: 'plannerPrefShowDueTodayInMyDayDesc', action: 'plannerShowDueTodayInMyDay', keys: [PLANNER_PREFS_KEY] },
  { id: 'plannerHideCompletedInSearch', group: 'general', section: 'planner', label: 'plannerPrefHideCompletedInSearch', description: 'plannerPrefHideCompletedInSearchDesc', action: 'plannerHideCompletedInSearch', keys: [PLANNER_PREFS_KEY] },
  { id: 'dashboard', group: 'appearance', section: 'today', label: 'settingDashboard', description: 'settingDashboardDescription', action: 'dashboard', keys: ['dashboard.layout.v1', 'dashboard.study.preferences.v1'] },
  { id: 'folder', group: 'library', section: 'storage', label: 'settingFolder', description: 'settingFolderDescription', action: 'folder', keys: [], searchTerms: ['folder', 'directory', 'path', 'books', 'library', 'مجلد', 'مسار', 'كتب', 'مكتبة'] },
  { id: 'modestyFilter', group: 'general', section: 'general', label: 'settingModestyFilter', description: 'settingModestyFilterDescription', action: 'modestyFilter', keys: [MODESTY_SETTING], searchTerms: ['blur', 'hide', 'images', 'pictures', 'photos', 'women', 'modesty', 'filter', 'تغبيش', 'تمويه', 'حجب', 'صور', 'فلتر', 'غض البصر'] },
  { id: 'appStorage', group: 'general', section: 'storage', label: 'settingAppStorage', description: 'settingAppStorageDescription', action: 'appStorage', keys: [STORAGE_LIMIT_SETTING], searchTerms: ['space', 'size', 'disk', 'folder', 'location', 'drive', 'cache', 'trash', 'deleted', 'cleanup', 'clean', 'delete', 'مساحة', 'حجم', 'قرص', 'مجلد', 'نقل', 'تنظيف', 'حذف', 'محذوف', 'محذوفات', 'سلة', 'المهملات', 'ذاكرة مؤقتة'] },
  { id: 'storage', group: 'library', section: 'storage', label: 'settingStorage', description: 'settingStorageDescription', action: 'storage', keys: [], searchTerms: ['files', 'missing', 'duplicate', 'trash', 'deleted', 'broken', 'relink', 'size', 'disk', 'ملفات', 'مفقود', 'مفقودة', 'مكرر', 'مكررة', 'حذف', 'محذوف', 'محذوفات', 'سلة', 'مساحة', 'حجم'] },
  { id: 'library', group: 'library', section: 'library', label: 'settingLibrary', description: 'settingLibraryDescription', action: 'library', keys: ['library_view_preferences'] },
  { id: 'rss', group: 'library', section: 'feed', label: 'settingRss', description: 'settingRssDescription', action: 'rss', keys: ['rss.notify.v1'] },
  { id: 'feedCleanup', group: 'library', section: 'feed', label: 'settingFeedCleanup', description: 'settingFeedCleanupDescription', action: 'feedCleanup', keys: ['feed.cleanup.days'], searchTerms: ['trash', 'deleted', 'delete', 'clean', 'cleanup', 'old', 'days', 'سلة', 'محذوف', 'محذوفات', 'حذف', 'تنظيف', 'قديمة'] },
  { id: 'feedSourceList', group: 'library', section: 'feed', label: 'settingFeedSourceList', description: 'settingFeedSourceListDescription', action: 'feedSourceList', keys: ['feed.registry.auto'] },
  { id: 'feedRssHub', group: 'library', section: 'feed', label: 'settingFeedRssHub', description: 'settingFeedRssHubDescription', action: 'feedRssHub', keys: ['feed.rsshub.instances'] },
  { id: 'feedReaderBlur', group: 'library', section: 'feed', label: 'settingFeedReaderBlur', description: 'settingFeedReaderBlurDescription', action: 'feedReaderBlur', keys: ['feed.reader.blur'] },
  { id: 'saving', group: 'reader', section: 'reader', label: 'settingSaving', description: 'settingSavingDescription', action: 'saving', keys: ['save.policy.v1', 'save.backupFolder.v1', 'undo.scope.v1', 'save.embedOcrTextLayer.v1'], searchTerms: ['save', 'autosave', 'auto-save', 'backup', 'undo', 'interval', 'حفظ', 'تلقائي', 'تراجع', 'نسخ'] },
  { id: 'reader', group: 'reader', section: 'reader', label: 'settingReader', description: 'settingReaderDescription', action: 'reader', keys: ['reader.chrome.v1:'], searchTerms: ['font', 'fonts', 'letters', 'size', 'text', 'zoom', 'page', 'color', 'colour', 'dark', 'sepia', 'خط', 'خطوط', 'حروف', 'حجم', 'نص', 'صفحة', 'لون', 'داكن'] },
  { id: 'plugins', group: 'reader', section: 'reader', label: 'settingPlugins', description: 'settingPluginsDescription', action: 'plugins', keys: ['reader_plugins:state'], searchTerms: ['font', 'fonts', 'letters', 'parchment', 'extras', 'typography', 'root', 'خط', 'خطوط', 'حروف', 'ورق', 'مخطوطات', 'إضافات', 'جذر'] },
  { id: 'notes', group: 'notes', section: 'notes', label: 'settingNotes', description: 'settingNotesDescription', action: 'notes', keys: ['baglib-knowledge-card-hover', 'baglib.wordLayout.v1'] },
  { id: 'sunnahOpenWith', group: 'islamic', section: 'sunnah', label: 'settingSunnahOpenWith', description: 'settingSunnahOpenWithDescription', action: 'sunnah', keys: ['baglib:sunnah:position:v1'] },
  { id: 'sunnahEnglishBeside', group: 'islamic', section: 'sunnah', label: 'settingSunnahEnglish', description: 'settingSunnahEnglishDescription', action: 'sunnah', keys: ['baglib:sunnah:position:v1'] },
  { id: 'sunnah', group: 'islamic', section: 'sunnah', label: 'settingSunnah', description: 'settingSunnahDescription', action: 'sunnah', keys: ['baglib:sunnah:isnad-scope'] },
  { id: 'srsRollover', group: 'notes', section: 'cards', label: 'settingSrsRollover', description: 'settingSrsRolloverDescription', action: 'srsRollover', keys: ['srs.rolloverHour', 'srs.balance.v1', 'srs.options.v1'], searchTerms: ['cards', 'review', 'anki', 'flashcards', 'day', 'midnight', 'بطاقات', 'مراجعة', 'انكي', 'يوم'] },
  { id: 'bookFinished', group: 'notes', section: 'cards', label: 'settingBookFinished', description: 'settingBookFinishedDescription', action: 'bookFinished', keys: ['revision.finishedPrompt'] },
  { id: 'quoteInline', group: 'notes', section: 'notes', label: 'settingQuoteInline', description: 'settingQuoteInlineDescription', action: 'quoteInline', keys: ['notes.quoteInline.v1'] },
  { id: 'honorifics', group: 'notes', section: 'notes', label: 'settingHonorifics', description: 'settingHonorificsDescription', action: 'honorifics', keys: ['notes.honorifics.autoExpand.v1'] },
  { id: 'transcribeRecordings', group: 'notes', section: 'notes', label: 'settingTranscribeRecordings', description: 'settingTranscribeRecordingsDescription', action: 'transcribeRecordings', keys: [WHISPER_SETTINGS_KEY], searchTerms: ['microphone', 'mic', 'voice', 'audio', 'record', 'recording', 'speech', 'dictation', 'whisper', 'مايك', 'ميكروفون', 'ميكرفون', 'صوت', 'تسجيل', 'تسجيلات', 'تفريغ', 'إملاء'] },
  { id: 'transcribeLectures', group: 'library', section: 'library', label: 'settingTranscribeLectures', description: 'settingTranscribeLecturesDescription', action: 'transcribeLectures', keys: [WHISPER_SETTINGS_KEY], searchTerms: ['microphone', 'audio', 'video', 'lecture', 'subtitles', 'caption', 'whisper', 'صوت', 'فيديو', 'محاضرات', 'تفريغ'] },
  { id: 'questions', group: 'notes', section: 'notes', label: 'settingQuestions', description: 'settingQuestionsDescription', action: 'questions', keys: ['knowledge.questions.enabled'] },
  { id: 'wird', group: 'islamic', section: 'quran', label: 'settingWird', description: 'settingWirdDescription', action: 'wird', keys: ['study.wird.v1', 'quran.khatmah.v1'], searchTerms: ['khatmah', 'daily', 'reading', 'goal', 'reminder', 'ورد', 'ختمة', 'يومي', 'قراءة'] },
  { id: 'quran', group: 'islamic', section: 'quran', label: 'settingProfile', description: 'settingProfileDescription', action: 'quran', keys: [QURAN_PROFILE_SETTING] },
  { id: 'quranOnline', group: 'islamic', section: 'quran', label: 'settingQuranOnline', description: 'settingQuranOnlineDescription', action: 'quranOnline', keys: [QURAN_ONLINE_SETTING] },
  { id: 'prayer', group: 'islamic', section: 'prayer', label: 'settingPrayer', description: 'settingPrayerDescription', action: 'prayer', keys: ['athan.settings.v1'], searchTerms: ['athan', 'adhan', 'azan', 'fajr', 'salah', 'salat', 'city', 'location', 'angles', 'أذان', 'صلاة', 'مواقيت', 'فجر', 'مدينة', 'موقع'] },
  { id: 'rhythm', group: 'islamic', section: 'today', label: 'settingRhythm', description: 'settingRhythmDescription', action: 'rhythm', keys: ['dashboard.study.rhythm.v1'] },
  { id: 'weekly', group: 'islamic', section: 'today', label: 'settingWeekly', description: 'settingWeeklyDescription', action: 'dashboard', keys: ['study.rhythm.v1'] },
  { id: 'features', group: 'general', section: 'general', label: 'settingFeatures', description: 'settingFeaturesDescription', action: 'features', keys: [ADDONS_STATE_SETTING, 'sources.feed.v1', 'sources.feed.auto.v1', 'sources.feed.checked.v1'], searchTerms: ['addons', 'add-ons', 'modules', 'enable', 'disable', 'turn off', 'ميزات', 'إضافات', 'تفعيل', 'تعطيل', 'إخفاء'] },
  { id: 'packs', group: 'islamic', section: 'storage', label: 'settingPacks', description: 'settingPacksDescription', action: 'packs', keys: [] },
  { id: 'ai', group: 'ai', section: 'ai', label: 'settingAi', description: 'settingAiDescription', action: 'ai', keys: ['ai_settings'], searchTerms: ['assistant', 'chatgpt', 'openai', 'claude', 'gemini', 'ollama', 'key', 'api', 'translate', 'translation', 'مساعد', 'ذكاء', 'مفتاح', 'ترجمة', 'نموذج'] },
  { id: 'searchProviders', group: 'ai', section: 'ai', label: 'settingSearchProviders', description: 'settingSearchProvidersDescription', action: 'searchProviders', keys: ['search.providers.*.enabled'] },
  { id: 'providers', group: 'ai', section: 'ai', label: 'settingProviders', description: 'settingProvidersDescription', action: 'providers', keys: ['metadata_providers', 'sources.urls.v1', 'sources.urls.update.v1'] },
  { id: 'sync', group: 'sync', section: 'sync', label: 'settingSync', description: 'settingSyncDescription', action: 'sync', keys: ['cloud_storage_config'], searchTerms: ['backup', 'copy', 'copies', 'restore', 'cloud', 'server', 'نسخة', 'نسخ', 'احتياطي', 'احتياطية', 'لقطة', 'استعادة', 'سحابة', 'سحابي'] },
  { id: 'driveBackup', group: 'sync', section: 'sync', label: 'driveBackupTitle', description: 'settingDriveBackupDescription', action: 'driveBackup', keys: [], searchTerms: ['backup', 'copy', 'copies', 'google', 'drive', 'onedrive', 'dropbox', 'nextcloud', 'restore', 'cloud', 'نسخة', 'نسخ', 'احتياطي', 'احتياطية', 'استعادة', 'جوجل', 'غوغل', 'درايف', 'سحابة'] },
  { id: 'dataExport', group: 'sync', section: 'sync', label: 'settingDataExport', description: 'settingDataExportDescription', action: 'dataExport', keys: [], searchTerms: ['backup', 'copy', 'copies', 'export', 'zip', 'download', 'نسخة', 'نسخ', 'تصدير', 'حفظ'] },
  { id: 'lock', group: 'privacy', section: 'privacy', label: 'settingLock', description: 'settingLockDescription', action: 'lock', keys: ['app_lock:config', 'app_lock:failures'], searchTerms: ['password', 'passcode', 'pin', 'lock', 'security', 'fingerprint', 'biometric', 'hello', 'privacy', 'كلمة المرور', 'كلمة السر', 'باسورد', 'رمز', 'رقم سري', 'قفل', 'بصمة', 'خصوصية', 'حماية'] },
  { id: 'ocr', group: 'advanced', section: 'advanced', label: 'settingOcr', description: 'settingOcrDescription', action: 'ocr', keys: ['ocr.engine.v1', 'ocr.layout.v1'] },
  { id: 'dictionary', group: 'reader', section: 'reader', label: 'settingDictionary', description: 'settingDictionaryDescription', action: 'dictionaries', keys: ['dictionary.sciences.v1', 'dictionary.order.v1', 'dictionary.lexiconPack.v1'], searchTerms: ['dictionaries', 'lexicon', 'word', 'meaning', 'root', 'معجم', 'معاجم', 'قاموس', 'كلمة', 'معنى', 'جذر'] },
  { id: 'actions', group: 'advanced', section: 'advanced', label: 'settingActions', description: 'settingActionsDescription', action: 'ocr', keys: ['pdf.actions.v1', 'baglib_stirling_favorites'] },
  { id: 'courses', group: 'advanced', section: 'courses', label: 'settingCourses', description: 'settingCoursesDescription', action: 'pathways', keys: ['courses.coursera.account.v1'] },
  { id: 'browserExtensions', group: 'advanced', section: 'advanced', label: 'settingBrowserExtensions', description: 'settingBrowserExtensionsDescription', action: 'browserExtensions', keys: [BROWSER_EXTENSIONS_SETTING] },
  { id: 'about', group: 'advanced', section: 'general', label: 'settingAbout', description: 'settingAboutDescription', action: 'about', keys: [], searchTerms: ['version', 'update', 'shortcuts', 'help', 'bug', 'report', 'إصدار', 'نسخة', 'اختصارات', 'مساعدة', 'مشكلة'] },
  { id: 'crashLogs', group: 'advanced', section: 'general', label: 'settingCrashLogs', description: 'settingCrashLogsDescription', action: 'openLogs', keys: [], searchTerms: ['crash', 'logs', 'error', 'debug', 'bug', 'أعطال', 'سجل', 'سجلات', 'أخطاء'] },
];

export function isSettingsSectionId(value: string | null | undefined): value is SettingsSectionId {
  return Boolean(value && SETTINGS_SECTIONS.some(s => s.id === value));
}

export function filterSettingsDirectory(enabledAddons?: AddonEnabledMap): readonly SettingEntry[] {
  return SETTINGS_DIRECTORY.filter(entry => isSettingEnabledByAddons(entry.id, enabledAddons));
}

/** Sections visible in the sidebar: hides any section whose add-on is off or that has no enabled entries. */
export function visibleSettingsSections(enabledAddons?: AddonEnabledMap): readonly SettingsSectionDef[] {
  const enabledEntries = filterSettingsDirectory(enabledAddons);
  const sectionsWithEntries = new Set(enabledEntries.map(e => e.section));
  return SETTINGS_SECTIONS.filter(section => {
    if ('addonId' in section && section.addonId && !isAddonEnabled(enabledAddons, section.addonId)) {
      return false;
    }
    return sectionsWithEntries.has(section.id);
  });
}

/** Resolves a section id and/or legacy panel name into the sidebar section to select and optional panel to open. */
export function resolveSettingsTarget(
  target: { section?: string | null; panel?: string | null },
  enabledAddons?: AddonEnabledMap
): { section: SettingsSectionId; panel: string | null } {
  const visible = visibleSettingsSections(enabledAddons);
  const visibleIds = new Set<SettingsSectionId>(visible.map(s => s.id));
  const fallback: SettingsSectionId = visible[0]?.id ?? 'general';

  const panel = target.panel && target.panel.trim() ? target.panel.trim() : null;
  if (target.section && isSettingsSectionId(target.section) && visibleIds.has(target.section)) {
    return { section: target.section, panel };
  }
  if (panel) {
    if (isSettingsSectionId(panel) && visibleIds.has(panel)) {
      return { section: panel, panel: null };
    }
    const entry = filterSettingsDirectory(enabledAddons).find(e => e.action === panel || e.id === panel);
    if (entry && visibleIds.has(entry.section)) {
      return { section: entry.section, panel };
    }
  }
  return { section: fallback, panel };
}

export function searchSettings(query: string, enabledAddons?: AddonEnabledMap): readonly SettingEntry[] {
  const tokens = normalizeSearchString(query).split(' ').filter(Boolean);
  const enabled = filterSettingsDirectory(enabledAddons);
  if (tokens.length === 0) return enabled;
  const loadedDicts = (['ar', 'en'] as const)
    .map(language => getLoadedLocale(language))
    .filter((dict): dict is NonNullable<typeof dict> => Boolean(dict));
  const primary: SettingEntry[] = [];
  const secondary: SettingEntry[] = [];
  for (const entry of enabled) {
    const group = SETTINGS_GROUPS.find(g => g.id === entry.group)!;
    const section = SETTINGS_SECTIONS.find(s => s.id === entry.section)!;
    const aliasKeys: readonly TranslationKey[] = 'searchAliases' in section ? section.searchAliases : [];
    const legacyTerms: readonly string[] = 'legacyTerms' in section ? section.legacyTerms : [];
    const directText = normalizeSearchString([
      ...loadedDicts.map(text => text[entry.label]),
      ...(entry.searchTerms ?? []),
    ].join(' '));
    const fullText = normalizeSearchString([
      ...loadedDicts.map(text =>
        [
          text[entry.label],
          text[entry.description],
          text[group.label],
          text[section.label],
          ...aliasKeys.map(key => text[key]),
        ].join(' ')
      ),
      ...legacyTerms,
      ...(entry.searchTerms ?? []),
    ].join(' '));
    if (!tokens.every(token => fullText.includes(token))) continue;
    if (tokens.every(token => directText.includes(token))) primary.push(entry);
    else secondary.push(entry);
  }
  return [...primary, ...secondary];
}
