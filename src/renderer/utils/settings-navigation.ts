import type { SettingsSectionId } from '../components/layout/settings-directory-model';

export const OPEN_SETTINGS_WINDOW_EVENT = 'baglib:open-settings-window';

export interface OpenSettingsWindowOptions {
  section?: SettingsSectionId;
  panel?: string;
  query?: string;
}

/** Canonical mapping from every BagLib screen to its section in the Settings window. */
export const SCREEN_SETTINGS_SECTION = {
  today: 'today',
  dashboard: 'today',
  library: 'library',
  reader: 'reader',
  quran: 'quran',
  sunnah: 'sunnah',
  notes: 'notes',
  'notes-editor': 'notes',
  cards: 'cards',
  courses: 'courses',
  pathways: 'courses',
  lectures: 'courses',
  coursera: 'courses',
  feed: 'feed',
  statistics: 'today',
  planner: 'planner',
  bayan: 'storage',
} as const satisfies Record<string, SettingsSectionId>;

export type SettingsScreenId = keyof typeof SCREEN_SETTINGS_SECTION;

/**
 * Opens the standalone Settings window (or focuses it if already open) at the given section/panel/query.
 * Also dispatches `baglib:open-settings-window` for unit tests and non-Electron environments.
 */
export function openSettingsWindow(options?: OpenSettingsWindowOptions): void {
  if (typeof window === 'undefined') return;
  const payload: OpenSettingsWindowOptions = options ? { ...options } : {};
  const api = window.electronAPI?.settingsWindow;
  if (api?.open) {
    void api.open(payload);
  }
  const EventCtor = window.CustomEvent ?? CustomEvent;
  window.dispatchEvent(new EventCtor<OpenSettingsWindowOptions>(OPEN_SETTINGS_WINDOW_EVENT, { detail: payload }));
}

export function openScreenSettings(screen: SettingsScreenId): void {
  openSettingsWindow({ section: SCREEN_SETTINGS_SECTION[screen] });
}
