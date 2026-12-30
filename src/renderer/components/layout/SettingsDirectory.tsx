'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useTabOptional, useWorkspace, useThemeLanguage } from '../context/WorkspaceContext';
import { readSnapshot } from '../../../shared/workspace-tabs';
import { Button, Modal } from '../ui';
import { SearchProviderSettings } from './SearchProviderSettings';
import { AdvancedSettings } from './AdvancedSettings';
import { BrowserExtensionsSettings } from './BrowserExtensionsSettings';
import { SaveSettings } from './SaveSettings';
import { FeedCleanupSettings } from './FeedCleanupSettings';
import { ModestyInlineSwitch } from './ModestyInlineSwitch';
import { SUNNAH_CHOICES, SunnahPreference } from './SunnahPreferences';
import { TranscribeLecturesChoice, TranscribeRecordingsSwitch } from './TranscriptionPreferences';
import { FeedReaderBlurSettings } from './FeedReaderBlurSettings';
import { FeedRssHubSettings } from './FeedRssHubSettings';
import { FeedSourceListSettings } from './FeedSourceListSettings';
import { ModestyFilterSettings } from './ModestyFilterSettings';
import { AppStorageSettings } from './AppStorageSettings';
import { PackStatus } from './PackStatus';
import { ONBOARDING_KEY, type OnboardingPreferences } from '../../../shared/onboarding';
import { useToastOptional } from '../ui/Toast';
import type { TranslationKey } from '../../translations';
import { formatLibraryNumber } from '../../utils/book-count';
import {
  SETTINGS_BUTTON_WORDS,
  SETTINGS_DIRECTORY,
  SETTINGS_SECTIONS,
  SETTINGS_SIDEBAR_GROUPS,
  filterSettingsDirectory,
  resolveSettingsTarget,
  searchSettings,
  visibleSettingsSections,
  type SettingEntry,
  type SettingsSectionId,
} from './settings-directory-model';
import { consumeSourceSearch, SOURCE_SEARCH_EVENT } from '../../utils/source-search-handoff';
import { FeaturesSettings } from '../features/FeaturesSettings';
import { useAddons } from '../features/useAddons';
import { QuranOnlineSwitch } from '../quran/QuranOnline';
import { KHATMAH_CHANGED_EVENT } from '../../hooks/useKhatmah';
import { QURAN_ONLINE_SETTING } from '../../../shared/quran-online';
import type { KhatmahPlan } from '../../../shared/types/khatmah';
import { StudyRhythmSettings } from '../dashboard/StudyRhythm';
import { TODAY_HADITH_SHARH_GROUPED_KEY, TODAY_HADITH_SHARH_KEY } from '../../../shared/today-focus';
import {
  DEFAULT_PLANNER_PREFERENCES,
  PLANNER_PREFS_KEY,
  parsePlannerPreferences,
  type PlannerPreferences,
} from '../../../shared/study-planner';
import {
  DEFAULT_WORKSPACE_PREFS,
  parsePrefs,
  restoreFocusEnabled,
  WORKSPACE_PREFS_SETTING,
  type WorkspacePrefs,
} from '../../../shared/workspace-tabs';
import type { useAthan } from '../../hooks/useAthan';

const Providers = React.lazy(() => import('../library/ProviderSettingsModal').then(module => ({ default: module.ProviderSettingsModal })));
const Sync = React.lazy(() => import('../sync/CloudSyncModal').then(module => ({ default: module.CloudSyncModal })));
const ExportData = React.lazy(() => import('../sync/ExportDataSettings').then(module => ({ default: module.ExportDataSettings })));
const Storage = React.lazy(() => import('../library/StorageManagerModal').then(module => ({ default: module.StorageManagerModal })));
const AI = React.lazy(() => import('../ai/AISettingsModal').then(module => ({ default: module.AISettingsModal })));
const Lock = React.lazy(() => import('../security/AppLockModal').then(module => ({ default: module.AppLockModal })));
const Plugins = React.lazy(() => import('../plugins/ReaderPluginsModal').then(module => ({ default: module.ReaderPluginsModal })));
const Wird = React.lazy(() => import('../quran/QuranWird').then(module => ({ default: module.WirdSettingsModal })));
const QuranBooks = React.lazy(() => import('../quran/QuranView').then(module => ({ default: module.QuranResourceView })));
// KEY-597: the Dictionaries panel lost its place in the 2026-12-03 cards redesign; it lives here now.
const Dictionaries = React.lazy(() => import('../knowledge/DictionariesPanel').then(module => ({ default: module.DictionariesPanel })));
const NotificationPrefs = React.lazy(() => import('./NotificationSettings').then(module => ({ default: module.NotificationSettings })));
const Prayer = React.lazy(() => import('./PrayerReminderSettings').then(module => ({ default: module.PrayerReminderSettings })));

const SEARCH_COUNT_KEYS: Record<Intl.LDMLPluralRule, TranslationKey> = {
  zero: 'settingsSearchCountZero',
  one: 'settingsSearchCountOne',
  two: 'settingsSearchCountTwo',
  few: 'settingsSearchCountFew',
  many: 'settingsSearchCountMany',
  other: 'settingsSearchCountOther',
};

const INLINE_BOOLEAN_SETTINGS: Record<string, { settingKey: string; fallback: boolean }> = {
  todayHadithSharh: { settingKey: TODAY_HADITH_SHARH_KEY, fallback: true },
  todayHadithSharhGrouped: { settingKey: TODAY_HADITH_SHARH_GROUPED_KEY, fallback: false },
  bookFinished: { settingKey: 'revision.finishedPrompt', fallback: true },
  honorifics: { settingKey: 'notes.honorifics.autoExpand.v1', fallback: true },
  quoteInline: { settingKey: 'notes.quoteInline.v1', fallback: false },
  questions: { settingKey: 'knowledge.questions.enabled', fallback: false },
  rss: { settingKey: 'rss.notify.v1', fallback: false },
};

const INLINE_PLANNER_PREF_SETTINGS: Record<string, keyof PlannerPreferences> = {
  plannerAddNewOnTop: 'addNewTasksOnTop',
  plannerMoveStarredToTop: 'moveStarredToTop',
  plannerPlayCompletionSound: 'playCompletionSound',
  plannerRecognizeDates: 'recognizeDatesInTitles',
  plannerRemoveDates: 'removeDatesFromTitles',
  plannerShowDueTodayInMyDay: 'showDueTodayInMyDay',
  plannerHideCompletedInSearch: 'hideCompletedInSearch',
};

function QuranOnlineSettings() {
  const { t } = useThemeLanguage();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.quranOnline.state().then(result => { if (alive) setEnabled(result.ok && result.data); }, () => { if (alive) setEnabled(false); });
    return () => { alive = false; };
  }, []);
  return enabled === null ? <p role="status">{t('loading')}</p> : <QuranOnlineSwitch enabled={enabled} onChange={setEnabled} t={t} />;
}

/** QRN-09: inline switch for quran.ai directly in Settings > Quran. */
function QuranOnlineInlineSwitch({ label }: { label: string }) {
  const { t } = useThemeLanguage();
  const [value, setValue] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const onlineApi = typeof window !== 'undefined' ? window.electronAPI?.quranOnline : undefined;
    if (!onlineApi?.state) {
      setBusy(false);
      return;
    }
    void onlineApi.state().then(
      result => {
        if (alive) {
          setValue(Boolean(result.ok && result.data));
          setBusy(false);
        }
      },
      () => {
        if (alive) {
          setValue(false);
          setBusy(false);
        }
      },
    );
    return () => { alive = false; };
  }, []);

  const toggle = async () => {
    const onlineApi = window.electronAPI?.quranOnline;
    if (!onlineApi?.setEnabled) return;
    const next = !value;
    setBusy(true);
    setFailed(false);
    try {
      const result = await onlineApi.setEnabled(next);
      if (!result.ok) throw new Error();
      setValue(result.data);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        disabled={busy}
        data-settings-entry="quranOnline"
        data-settings-switch={QURAN_ONLINE_SETTING}
        onClick={() => void toggle()}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50 ${
          value ? 'border-primary bg-primary' : 'border-subtle bg-canvas'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block size-4 rounded-full bg-white shadow-xs transition-transform ${
            value ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'
          }`}
        />
      </button>
      {failed && <p role="alert" className="text-[11px] text-danger">{t('quranOnlineFailed')}</p>}
    </div>
  );
}

/** QRN-09: live summary of how the daily wird is currently set. */
function QuranWirdSummary({ fallback }: { fallback: string }) {
  const { t, lang } = useThemeLanguage();
  const [plan, setPlan] = useState<KhatmahPlan | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    const load = () => {
      const khatmahList = typeof window !== 'undefined' ? window.electronAPI?.quran?.khatmahList : undefined;
      if (!khatmahList) {
        if (alive) setPlan(undefined);
        return;
      }
      void khatmahList().then(
        result => {
          if (alive) setPlan(result.ok ? (result.data.plans.find(item => item.daily) ?? null) : undefined);
        },
        () => { if (alive) setPlan(undefined); },
      );
    };
    load();
    window.addEventListener(KHATMAH_CHANGED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(KHATMAH_CHANGED_EVENT, load);
    };
  }, []);

  if (plan === undefined) return <>{fallback}</>;
  if (plan === null) return <>{t('settingWirdNotSet')}</>;
  if (plan.paused) return <>{t('settingWirdPaused')}</>;
  const days = plan.goal ?? plan.durationDays;
  const formattedDays = new Intl.NumberFormat(lang).format(days);
  const duration = days === 1
    ? t('settingWirdDaysOne')
    : days === 2
      ? t('settingWirdDaysTwo')
      : days <= 10
        ? t('settingWirdDaysFew', { days: formattedDays })
        : t('settingWirdDaysMany', { days: formattedDays });
  const reminder = !plan.reminder.enabled
    ? t('settingWirdReminderOff')
    : plan.reminder.each
      ? t('settingWirdReminderEach')
      : plan.reminder.prayer
        ? t('settingWirdReminderFajr')
        : t('settingWirdReminderAt', { time: plan.reminder.time });
  return <>{t('settingWirdSummary', { duration, reminder })}</>;
}

function PreferenceToggle({ settingKey, fallback }: { settingKey: string; fallback: boolean }) {
  const { t } = useThemeLanguage();
  const [value, setValue] = useState(fallback);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.settings.get(settingKey, fallback).then(saved => { if (alive) { setValue(saved === true); setBusy(false); } }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [settingKey, fallback]);
  return <div><label className="flex items-center gap-3"><input type="checkbox" checked={value} disabled={busy} onChange={async event => {
    const next = event.target.checked;
    setBusy(true); setFailed(false);
    try { if (await window.electronAPI.settings.set(settingKey, next) !== true) throw new Error(); setValue(next); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }} />{t('settingsEnabled')}</label>{failed && <p role="alert">{t('studyActionFailed')}</p>}</div>;
}

/** Inline toggle switch rendered at the end of a setting row (Obsidian-style). */
function InlineSettingSwitch({
  entryId,
  settingKey,
  fallback,
  label,
}: {
  entryId: string;
  settingKey: string;
  fallback: boolean;
  label: string;
}) {
  const { t } = useThemeLanguage();
  const [value, setValue] = useState(fallback);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const settingsApi = typeof window !== 'undefined' ? window.electronAPI?.settings : undefined;
    if (!settingsApi?.get) {
      setBusy(false);
      return;
    }
    void settingsApi.get(settingKey, fallback).then(
      saved => {
        if (alive) {
          setValue(typeof saved === 'boolean' ? saved : fallback);
          setBusy(false);
        }
      },
      () => {
        if (alive) {
          setFailed(true);
          setBusy(false);
        }
      }
    );
    const onChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string; value?: unknown }>).detail;
      if (detail?.key === settingKey && typeof detail.value === 'boolean') {
        setValue(detail.value);
      }
    };
    window.addEventListener('baglib:settings-changed', onChanged);
    return () => {
      alive = false;
      window.removeEventListener('baglib:settings-changed', onChanged);
    };
  }, [settingKey, fallback]);

  const toggle = async () => {
    const next = !value;
    setBusy(true);
    setFailed(false);
    try {
      const settingsApi = window.electronAPI?.settings;
      if (settingsApi?.set) {
        if ((await settingsApi.set(settingKey, next)) !== true) throw new Error();
      }
      setValue(next);
      window.dispatchEvent(new CustomEvent('baglib:settings-changed', { detail: { key: settingKey, value: next } }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        disabled={busy}
        data-settings-entry={entryId}
        data-settings-switch={settingKey}
        onClick={() => void toggle()}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50 ${
          value ? 'border-primary bg-primary' : 'border-subtle bg-canvas'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block size-4 rounded-full bg-white shadow-xs transition-transform ${
            value ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'
          }`}
        />
      </button>
      {failed && <p role="alert" className="text-[11px] text-danger">{t('studyActionFailed')}</p>}
    </div>
  );
}

/** Inline toggle switch for a single boolean field inside `planner.prefs.v1`. */
function InlinePlannerPrefSwitch({
  entryId,
  prefKey,
  label,
}: {
  entryId: string;
  prefKey: keyof PlannerPreferences;
  label: string;
}) {
  const { t } = useThemeLanguage();
  const [value, setValue] = useState(DEFAULT_PLANNER_PREFERENCES[prefKey]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const settingsApi = typeof window !== 'undefined' ? window.electronAPI?.settings : undefined;
    if (!settingsApi?.get) {
      setBusy(false);
      return;
    }
    void settingsApi.get(PLANNER_PREFS_KEY).then(
      saved => {
        if (alive) {
          setValue(parsePlannerPreferences(saved)[prefKey]);
          setBusy(false);
        }
      },
      () => {
        if (alive) {
          setFailed(true);
          setBusy(false);
        }
      },
    );
    const onChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string; value?: unknown }>).detail;
      if (detail?.key === PLANNER_PREFS_KEY) {
        setValue(parsePlannerPreferences(detail.value)[prefKey]);
      }
    };
    window.addEventListener('baglib:settings-changed', onChanged);
    return () => {
      alive = false;
      window.removeEventListener('baglib:settings-changed', onChanged);
    };
  }, [prefKey]);

  const toggle = async () => {
    const nextVal = !value;
    setBusy(true);
    setFailed(false);
    try {
      const settingsApi = window.electronAPI?.settings;
      const currentRaw = settingsApi?.get ? await settingsApi.get(PLANNER_PREFS_KEY) : undefined;
      const current = parsePlannerPreferences(currentRaw);
      const nextPrefs: PlannerPreferences = { ...current, [prefKey]: nextVal };
      if (settingsApi?.set) {
        if ((await settingsApi.set(PLANNER_PREFS_KEY, nextPrefs)) !== true) throw new Error();
      }
      setValue(nextVal);
      window.dispatchEvent(new CustomEvent('baglib:settings-changed', { detail: { key: PLANNER_PREFS_KEY, value: nextPrefs } }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        disabled={busy}
        data-settings-entry={entryId}
        data-planner-pref={prefKey}
        data-settings-switch={`${PLANNER_PREFS_KEY}:${prefKey}`}
        onClick={() => void toggle()}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50 ${
          value ? 'border-primary bg-primary' : 'border-subtle bg-canvas'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block size-4 rounded-full bg-white shadow-xs transition-transform ${
            value ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'
          }`}
        />
      </button>
      {failed && <p role="alert" className="text-[11px] text-danger">{t('studyActionFailed')}</p>}
    </div>
  );
}

function SrsRolloverPreference() {
  const { t } = useThemeLanguage();
  const [hour, setHour] = useState<0 | 4>(4);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.knowledgeCards
      .getRolloverHour()
      .then(
        saved => {
          if (alive) {
            setHour(saved === 0 ? 0 : 4);
            setBusy(false);
          }
        },
        () => {
          if (alive) setFailed(true);
        }
      );
    return () => {
      alive = false;
    };
  }, []);
  const applyRollover = async (next: 0 | 4) => {
    setBusy(true);
    setFailed(false);
    try {
      await window.electronAPI.knowledgeCards.setRolloverHour(next);
      setHour(next);
      window.dispatchEvent(new CustomEvent('baglib:srs-reviewed'));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3" data-srs-rollover-settings>
      <p className="text-xs leading-loose text-muted">{t('settingSrsRolloverDescription')}</p>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold">{t('settingSrsRollover')}</span>
        <select
          data-settings-srs-rollover
          value={hour}
          disabled={busy}
          onChange={event => void applyRollover(Number(event.target.value) === 0 ? 0 : 4)}
          className="rounded-lg border border-subtle bg-canvas p-2 text-sm text-main"
        >
          <option value={4}>{t('srsRollover4Am')}</option>
          <option value={0}>{t('srsRolloverMidnight')}</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-rollover-option={4}
          aria-pressed={hour === 4}
          disabled={busy}
          onClick={() => void applyRollover(4)}
          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
            hour === 4 ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
          }`}
        >
          {t('srsRollover4Am')}
        </button>
        <button
          type="button"
          data-rollover-option={0}
          aria-pressed={hour === 0}
          disabled={busy}
          onClick={() => void applyRollover(0)}
          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
            hour === 0 ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
          }`}
        >
          {t('srsRolloverMidnight')}
        </button>
      </div>
      {failed && <p role="alert">{t('studyActionFailed')}</p>}
    </div>
  );
}

function WorkspaceRestoreSettings() {
  const { t } = useThemeLanguage();
  const [prefs, setPrefs] = useState<WorkspacePrefs>(DEFAULT_WORKSPACE_PREFS);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void window.electronAPI.settings.get(WORKSPACE_PREFS_SETTING).then(
      saved => {
        if (alive) {
          setPrefs(parsePrefs(saved));
          setBusy(false);
        }
      },
      () => {
        if (alive) {
          setFailed(true);
          setBusy(false);
        }
      },
    );
    return () => { alive = false; };
  }, []);

  const updatePrefs = async (patch: Partial<WorkspacePrefs>) => {
    setBusy(true);
    setFailed(false);
    try {
      const latest = parsePrefs(await window.electronAPI.settings.get(WORKSPACE_PREFS_SETTING).catch(() => prefs));
      const next: WorkspacePrefs = { ...latest, ...patch };
      if (await window.electronAPI.settings.set(WORKSPACE_PREFS_SETTING, next) !== true) throw new Error();
      setPrefs(next);
      window.dispatchEvent(new CustomEvent('baglib:workspace-prefs-changed', { detail: next }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const focusEnabled = restoreFocusEnabled(prefs);

  return (
    <div className="space-y-5" data-workspace-restore-settings>
      <p className="text-xs leading-loose text-muted">{t('settingWorkspaceDescription')}</p>

      <div className="space-y-2" role="group" aria-labelledby="workspace-on-startup-label">
        <span id="workspace-on-startup-label" className="block text-sm font-semibold leading-loose">
          {t('settingWorkspaceOnStartup')}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-workspace-restore-tabs="restore"
            aria-pressed={prefs.restoreTabs}
            disabled={busy}
            onClick={() => void updatePrefs({ restoreTabs: true })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              prefs.restoreTabs ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceRestorePrevious')}
          </button>
          <button
            type="button"
            data-workspace-restore-tabs="fresh"
            aria-pressed={!prefs.restoreTabs}
            disabled={busy}
            onClick={() => void updatePrefs({ restoreTabs: false })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              !prefs.restoreTabs ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceStartFresh')}
          </button>
        </div>
      </div>

      <div className={`space-y-2 ${focusEnabled ? '' : 'opacity-60'}`} role="group" aria-labelledby="workspace-after-restore-label">
        <span id="workspace-after-restore-label" className="block text-sm font-semibold leading-loose">
          {t('settingWorkspaceAfterRestore')}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-workspace-restore-focus="new"
            aria-pressed={prefs.restoreFocus === 'new'}
            disabled={busy || !focusEnabled}
            onClick={() => void updatePrefs({ restoreFocus: 'new' })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              !focusEnabled ? 'cursor-not-allowed' : 'cursor-pointer'
            } ${
              prefs.restoreFocus === 'new' ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceShowNewHome')}
          </button>
          <button
            type="button"
            data-workspace-restore-focus="last"
            aria-pressed={prefs.restoreFocus === 'last'}
            disabled={busy || !focusEnabled}
            onClick={() => void updatePrefs({ restoreFocus: 'last' })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              !focusEnabled ? 'cursor-not-allowed' : 'cursor-pointer'
            } ${
              prefs.restoreFocus === 'last' ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceShowLastTab')}
          </button>
        </div>
      </div>

      <div className="space-y-2" role="group" aria-labelledby="workspace-open-links-label">
        <span id="workspace-open-links-label" className="block text-sm font-semibold leading-loose">
          {t('settingWorkspaceLinks')}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-workspace-link-target="new"
            aria-pressed={prefs.linkTarget === 'new'}
            disabled={busy}
            onClick={() => void updatePrefs({ linkTarget: 'new' })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              prefs.linkTarget === 'new' ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceLinksNewTab')}
          </button>
          <button
            type="button"
            data-workspace-link-target="same"
            aria-pressed={prefs.linkTarget === 'same'}
            disabled={busy}
            onClick={() => void updatePrefs({ linkTarget: 'same' })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              prefs.linkTarget === 'same' ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceLinksSameTab')}
          </button>
        </div>
      </div>

      <div className="space-y-2" role="group" aria-labelledby="workspace-share-mode-label">
        <span id="workspace-share-mode-label" className="block text-sm font-semibold leading-loose">
          {t('settingWorkspaceShareMode')}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-workspace-share-mode="annotations"
            aria-pressed={!prefs.shareSourceOnly}
            disabled={busy}
            onClick={() => void updatePrefs({ shareSourceOnly: false })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              !prefs.shareSourceOnly ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceShareWithAnnotations')}
          </button>
          <button
            type="button"
            data-workspace-share-mode="source-only"
            aria-pressed={prefs.shareSourceOnly}
            disabled={busy}
            onClick={() => void updatePrefs({ shareSourceOnly: true })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              prefs.shareSourceOnly ? 'border-primary bg-primary text-primary-contrast' : 'border-subtle bg-canvas text-main'
            }`}
          >
            {t('settingWorkspaceShareSourceOnly')}
          </button>
        </div>
      </div>

      {failed && <p role="alert">{t('studyActionFailed')}</p>}
    </div>
  );
}

function readInitialUrlParams(): { section: string | null; panel: string | null; query: string | null } {
  if (typeof window === 'undefined') return { section: null, panel: null, query: null };
  try {
    const params = new URLSearchParams(window.location.search);
    return {
      section: params.get('section'),
      panel: params.get('panel'),
      query: params.get('query'),
    };
  } catch {
    return { section: null, panel: null, query: null };
  }
}

export function SettingsDirectory({
  athan,
  standalone = false,
  initialSection,
}: {
  athan?: ReturnType<typeof useAthan>;
  standalone?: boolean;
  initialSection?: SettingsSectionId;
}) {
  const { t, lang, dir, theme, toggleTheme, toggleLanguage, setViewMode, setIsSupportSheetOpen, activeBook, books } = useWorkspace();
  const { enabledMap } = useAddons();
  const contentRef = useRef<HTMLElement>(null);

  const initialParams = useMemo(() => readInitialUrlParams(), []);

  const [query, setQuery] = useState(() => {
    if (initialParams.query) return initialParams.query;
    return consumeSourceSearch('settings') ?? '';
  });

  const initialResolved = useMemo(() => {
    let pendingPanel: string | null = initialParams.panel;
    if (!pendingPanel) {
      try {
        pendingPanel = sessionStorage.getItem('baglib:pending-settings-panel') || null;
      } catch {
        pendingPanel = null;
      }
    }
    return resolveSettingsTarget(
      { section: initialSection ?? initialParams.section, panel: pendingPanel },
      enabledMap
    );
  }, [initialSection, initialParams.section, initialParams.panel, enabledMap]);

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialResolved.section);
  const [panel, setPanel] = useState<string | null>(initialResolved.panel);

  // Sync window title in standalone Settings window
  useEffect(() => {
    if (!standalone || typeof document === 'undefined') return;
    document.title = t('settingsTitle');
  }, [standalone, t]);

  useEffect(() => {
    try {
      sessionStorage.removeItem('baglib:pending-settings-panel');
    } catch {
      // Ignore storage error
    }
  }, []);

  // Ensure activeSection remains valid if an add-on is toggled off while viewing its section
  const visibleSections = useMemo(() => visibleSettingsSections(enabledMap), [enabledMap]);
  useEffect(() => {
    if (!visibleSections.some(s => s.id === activeSection) && visibleSections.length > 0) {
      setActiveSection(visibleSections[0].id);
    }
  }, [visibleSections, activeSection]);

  useEffect(() => {
    const onSourceSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; query?: string }>).detail;
      if (detail?.source === 'settings' && typeof detail.query === 'string') {
        setQuery(detail.query);
      }
    };
    window.addEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
    return () => window.removeEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
  }, []);

  useEffect(() => {
    const applyNavigation = (payload: { section?: string; panel?: string; query?: string }) => {
      if (typeof payload.query === 'string') {
        setQuery(payload.query);
      } else if (payload.section || payload.panel) {
        setQuery('');
      }
      const next = resolveSettingsTarget({ section: payload.section, panel: payload.panel }, enabledMap);
      setActiveSection(next.section);
      setPanel(next.panel);
      contentRef.current?.scrollTo?.({ top: 0 });
    };

    const onOpenPanel = (ev: Event) => {
      const next = (ev as CustomEvent<string>).detail;
      if (typeof next === 'string' && next) {
        try {
          sessionStorage.removeItem('baglib:pending-settings-panel');
        } catch {}
        applyNavigation({ panel: next });
      }
    };
    window.addEventListener('baglib:open-settings-panel', onOpenPanel);
    const offNavigate = window.electronAPI?.settingsWindow?.onNavigate?.(payload => {
      applyNavigation(payload);
    });
    return () => {
      window.removeEventListener('baglib:open-settings-panel', onOpenPanel);
      offNavigate?.();
    };
  }, [enabledMap]);

  const tab = useTabOptional();
  const registerSnapshot = tab?.registerSnapshot;
  const snapshotRef = useRef({ query, panel, activeSection });
  useEffect(() => { snapshotRef.current = { query, panel, activeSection }; });
  useEffect(() => {
    if (!registerSnapshot) return;
    return registerSnapshot({
      saveState: () => ({
        version: 1,
        data: {
          query: snapshotRef.current.query,
          panel: snapshotRef.current.panel,
          activeSection: snapshotRef.current.activeSection,
        },
      }),
      restoreState: snapshot => {
        const data = readSnapshot<{ query?: string; panel?: string | null; activeSection?: SettingsSectionId }>(snapshot, 1, {
          query: v => typeof v === 'string',
          panel: v => v === null || typeof v === 'string',
          activeSection: v => typeof v === 'string',
        });
        if (data.query !== undefined) setQuery(data.query);
        if (data.panel !== undefined) setPanel(data.panel);
        if (data.activeSection !== undefined) setActiveSection(data.activeSection);
      },
    });
  }, [registerSnapshot]);

  const [failed, setFailed] = useState(false);
  const toast = useToastOptional();
  const [folder, setFolder] = useState('');

  const isSearching = query.trim().length > 0;
  const displayedEntries = useMemo(() => {
    if (isSearching) return searchSettings(query, enabledMap);
    return filterSettingsDirectory(enabledMap).filter(entry => entry.section === activeSection);
  }, [isSearching, query, enabledMap, activeSection]);

  const currentSectionDef = useMemo(
    () => SETTINGS_SECTIONS.find(s => s.id === activeSection),
    [activeSection]
  );
  const sectionLabelById = useMemo(
    () => new Map<SettingsSectionId, TranslationKey>(SETTINGS_SECTIONS.map(s => [s.id, s.label])),
    []
  );

  const selected = SETTINGS_DIRECTORY.find(entry => entry.action === panel || entry.id === panel);
  const close = () => setPanel(null);

  const dispatchMain = (action: import('../../../main/ipc/settings-window').SettingsWindowMainAction, fallback: () => void) => {
    if (standalone && window.electronAPI?.settingsWindow?.dispatch) {
      void window.electronAPI.settingsWindow.dispatch(action);
      return;
    }
    fallback();
  };

  const open = async (action: string) => {
    setFailed(false);
    switch (action) {
      case 'theme': toggleTheme(); return;
      case 'language': toggleLanguage(); return;
      case 'tour':
        dispatchMain({ type: 'replay-tour' }, () => window.dispatchEvent(new Event('baglib:replay-tour')));
        return;
      case 'guide':
        dispatchMain({ type: 'first-run' }, () => window.dispatchEvent(new Event('baglib:first-run')));
        return;
      case 'about':
        dispatchMain({ type: 'open-support' }, () => setIsSupportSheetOpen(true));
        return;
      case 'openLogs': {
        try {
          const error = await window.electronAPI?.openLogsFolder?.();
          if (error) setFailed(true);
        } catch {
          setFailed(true);
        }
        return;
      }
      case 'quran':
        if (standalone) {
          setPanel('quranBooks');
          return;
        }
        try { sessionStorage.setItem('baglib.quran.open-place', 'resources'); } catch { /* ignore */ }
        try { window.dispatchEvent(new window.CustomEvent('baglib:quran-place', { detail: 'resources' })); } catch { /* ignore */ }
        dispatchMain({ type: 'open-view', view: 'quran' }, () => setViewMode('quran'));
        return;
      case 'library':
      case 'dashboard':
      case 'notes':
      case 'sunnah':
      case 'pathways':
        dispatchMain({ type: 'open-view', view: action }, () => setViewMode(action));
        return;
      case 'reader':
      case 'ocr':
        if (standalone) {
          dispatchMain({ type: 'open-view', view: 'reader' }, () => setPanel('reader'));
          return;
        }
        if (activeBook) { setViewMode('reader'); return; }
        setPanel('reader'); return;
      case 'folder': {
        try {
          const saved = await window.electronAPI.settings.get(ONBOARDING_KEY) as OnboardingPreferences | undefined;
          setFolder(saved?.libraryFolder || '');
          setPanel(action);
        } catch { setFailed(true); }
        return;
      }
      default: setPanel(action);
    }
  };

  const chooseFolder = async () => {
    try {
      const next = await window.electronAPI.openDirectoryDialog();
      if (!next) return;
      const saved = await window.electronAPI.settings.get(ONBOARDING_KEY) as OnboardingPreferences | undefined;
      if (await window.electronAPI.settings.set(ONBOARDING_KEY, { ...saved, libraryFolder: next }) !== true) throw new Error();
      setFolder(next);
    } catch { setFailed(true); }
  };

  const renderEntryControl = (entry: SettingEntry) => {
    const inlineSwitch = INLINE_BOOLEAN_SETTINGS[entry.id];
    if (inlineSwitch) {
      return (
        <InlineSettingSwitch
          entryId={entry.id}
          settingKey={inlineSwitch.settingKey}
          fallback={inlineSwitch.fallback}
          label={t(entry.label)}
        />
      );
    }
    if (SUNNAH_CHOICES.includes(entry.id)) return <SunnahPreference entryId={entry.id} label={t(entry.label)} />;
    if (entry.id === 'transcribeRecordings') return <TranscribeRecordingsSwitch label={t(entry.label)} />;
    if (entry.id === 'transcribeLectures') return <TranscribeLecturesChoice label={t(entry.label)} />;
    if (entry.id === 'modestyFilter') return <ModestyInlineSwitch label={t(entry.label)} keys={entry.keys} onDetails={() => void open(entry.action)} />;
    if (entry.id === 'quranOnline') return <QuranOnlineInlineSwitch label={t(entry.label)} />;
    if (entry.id === 'wird') {
      return (
        <Button
          size="sm"
          variant="secondary"
          data-settings-entry={entry.id}
          data-settings-keys={entry.keys.join(' ')}
          onClick={() => void open(entry.action)}
        >
          {t('settingWirdChange')}
        </Button>
      );
    }
    if (entry.id === 'quran') {
      return (
        <Button
          size="sm"
          variant="secondary"
          data-settings-entry={entry.id}
          data-settings-keys={entry.keys.join(' ')}
          onClick={() => void open(entry.action)}
        >
          {t('settingBooksOpen')}
        </Button>
      );
    }
    const plannerPrefKey = INLINE_PLANNER_PREF_SETTINGS[entry.id];
    if (plannerPrefKey) {
      return (
        <InlinePlannerPrefSwitch
          entryId={entry.id}
          prefKey={plannerPrefKey}
          label={t(entry.label)}
        />
      );
    }
    if (entry.action === 'theme') {
      return (
        <div
          role="group"
          aria-label={t(entry.label)}
          className="inline-flex items-center rounded-xl border border-border bg-canvas p-0.5"
        >
          {(['light', 'dark'] as const).map(mode => {
            const active = theme === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                data-settings-entry={!active ? entry.id : undefined}
                data-settings-theme-option={mode}
                data-settings-keys={!active ? entry.keys.join(' ') : undefined}
                onClick={() => { if (!active) void open('theme'); }}
                className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
                  active ? 'bg-primary text-primary-contrast shadow-2xs' : 'text-text-muted hover:text-text'
                }`}
              >
                {t(mode === 'light' ? 'themeLight' : 'themeDark')}
              </button>
            );
          })}
        </div>
      );
    }
    if (entry.action === 'language') {
      return (
        <Button
          size="sm"
          variant="secondary"
          data-settings-entry={entry.id}
          data-settings-keys={entry.keys.join(' ')}
          onClick={() => void open('language')}
        >
          {lang === 'ar' ? 'العربية' : 'English'}
        </Button>
      );
    }
    if (entry.action === 'openLogs') {
      return (
        <Button
          size="sm"
          variant="secondary"
          data-settings-entry={entry.id}
          data-open-logs-folder
          data-settings-keys={entry.keys.join(' ')}
          onClick={() => void open('openLogs')}
        >
          {t('supportLogs')}
        </Button>
      );
    }
    return (
      <Button
        size="sm"
        variant="secondary"
        data-settings-entry={entry.id}
        data-settings-keys={entry.keys.join(' ')}
        onClick={() => void open(entry.action)}
      >
        {t(SETTINGS_BUTTON_WORDS[entry.id] ?? 'settingsButtonLook')}
      </Button>
    );
  };

  const modalProps = { isOpen: true, onClose: close };

  return (
    <div
      data-settings-directory
      data-settings-active-section={activeSection}
      dir={dir}
      className="flex h-full min-h-0 flex-1 overflow-hidden bg-canvas text-start text-main"
    >
      {/* Sidebar: search box at top, grouped sections underneath (left in LTR, right in RTL) */}
      <aside
        data-settings-sidebar
        className="flex w-60 shrink-0 flex-col border-ie border-subtle bg-surface/60"
      >
        <div className="border-b border-subtle p-3">
          <label className="focus-field-shell flex items-center gap-2 rounded-xl border border-subtle bg-canvas px-3 py-2 transition-colors">
            <Search size={15} aria-hidden="true" className="shrink-0 text-muted" />
            <input
              data-settings-search
              type="search"
              dir="auto"
              value={query}
              onChange={event => setQuery(event.target.value)}
              aria-label={t('settingsSearch')}
              placeholder={t('settingsSearch')}
              className="min-w-0 flex-1 bg-transparent text-xs leading-relaxed text-main outline-none"
            />
          </label>
        </div>

        <nav aria-label={t('settingsTitle')} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5 space-y-4">
          {SETTINGS_SIDEBAR_GROUPS.map(group => {
            const groupSections = visibleSections.filter(section => section.sidebarGroup === group.id);
            if (!groupSections.length) return null;
            return (
              <div key={group.id} data-settings-sidebar-group={group.id} className="space-y-1">
                <h2 className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-muted">
                  {t(group.label)}
                </h2>
                <ul className="space-y-0.5">
                  {groupSections.map(section => {
                    const isActive = !isSearching && activeSection === section.id;
                    return (
                      <li key={section.id}>
                        <button
                          type="button"
                          data-settings-section={section.id}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => {
                            setActiveSection(section.id);
                            if (isSearching) setQuery('');
                            contentRef.current?.scrollTo?.({ top: 0 });
                          }}
                          className={`flex w-full cursor-pointer items-center rounded-xl px-2.5 py-2 text-start text-xs leading-relaxed transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
                            isActive
                              ? 'bg-primary/14 font-semibold text-primary-text'
                              : 'text-main hover:bg-surface-raised'
                          }`}
                        >
                          <span className="truncate">{t(section.label)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Right pane: chosen section's options in rounded panels */}
      <main
        ref={contentRef}
        data-settings-content
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-canvas p-5 sm:p-8"
      >
        <div className="mx-auto max-w-3xl space-y-5">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-3">
            <h1 data-settings-section-heading className="font-display text-xl font-semibold leading-loose">
              {isSearching
                ? t(SEARCH_COUNT_KEYS[new Intl.PluralRules(lang).select(displayedEntries.length)], {
                    count: formatLibraryNumber(displayedEntries.length, lang),
                    query: query.trim(),
                  })
                : t(currentSectionDef?.label ?? 'settingsTitle')}
            </h1>
          </header>

          {failed && <p role="alert" className="text-sm text-danger">{t('studyActionFailed')}</p>}

          {displayedEntries.length > 0 ? (
            <div className="rounded-2xl border border-subtle bg-surface divide-y divide-subtle shadow-2xs">
              {displayedEntries.map(entry => (
                <div
                  key={entry.id}
                  data-settings-row={entry.id}
                  data-settings-keys={entry.keys.join(' ')}
                  className="flex items-center justify-between gap-4 px-5 py-4"
                >
                  <div className="min-w-0 flex-1">
                    {isSearching && (
                      <div
                        data-settings-result-section={entry.section}
                        className="mb-0.5 text-xs text-text-muted"
                      >
                        {t(sectionLabelById.get(entry.section) ?? 'settingsTitle')}
                      </div>
                    )}
                    <div className="text-sm font-semibold leading-relaxed text-main">
                      {t(entry.label)}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      {entry.id === 'wird' ? <QuranWirdSummary fallback={t(entry.description)} /> : t(entry.description)}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {renderEntryControl(entry)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p role="status" className="text-sm text-muted">{t('studyNoResults')}</p>
          )}
        </div>

        <React.Suspense fallback={<p role="status">{t('loading')}</p>}>
          {panel === 'providers' && <Providers {...modalProps} />}
          {panel === 'sync' && <Sync {...modalProps} />}
          {panel === 'driveBackup' && <Sync {...modalProps} initialTab="drive" />}
          {panel === 'storage' && <Storage {...modalProps} books={books} />}
          {panel === 'ai' && <AI {...modalProps} t={t} />}
          {panel === 'lock' && <Lock {...modalProps} lang={lang} />}
          {panel === 'plugins' && <Plugins {...modalProps} lang={lang} />}
          {panel === 'wird' && <Wird isOpen onClose={() => { close(); try { window.dispatchEvent(new window.Event(KHATMAH_CHANGED_EVENT)); } catch { /* ignore */ } }} />}
          {[
            'theme', 'language', 'advanced', 'browserExtensions', 'saving', 'rhythm', 'packs',
            'folder', 'reader', 'honorifics', 'quoteInline', 'questions', 'rss', 'feedCleanup', 'feedReaderBlur',
            'feedRssHub', 'feedSourceList', 'modestyFilter', 'appStorage', 'prayer',
            'searchProviders', 'srsRollover', 'bookFinished', 'workspace', 'quranOnline', 'quranBooks',
            'features', 'dictionaries', 'dataExport', 'notifications', 'todayHadithSharh',
            'todayHadithSharhGrouped',
          ].includes(panel || '') && (
            <Modal
              open
              onClose={close}
              size={panel === 'features' || panel === 'dictionaries' || panel === 'dataExport' || panel === 'quranBooks' || panel === 'prayer' ? 'xl' : undefined}
              title={panel === 'quranBooks' ? t('settingProfile') : t(selected?.label || 'settingReader')}
            >
              {panel === 'theme' && (
                <div data-settings-theme-panel className="space-y-4">
                  <p className="text-sm leading-loose text-muted">{t('settingThemeDescription')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant={theme === 'light' ? 'primary' : 'secondary'} onClick={() => { if (theme !== 'light') toggleTheme(); }}>
                      {t('themeLight')}
                    </Button>
                    <Button variant={theme === 'dark' ? 'primary' : 'secondary'} onClick={() => { if (theme !== 'dark') toggleTheme(); }}>
                      {t('themeDark')}
                    </Button>
                  </div>
                </div>
              )}
              {panel === 'language' && (
                <div data-settings-language-panel className="space-y-4">
                  <p className="text-sm leading-loose text-muted">{t('settingLanguageDescription')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant={lang === 'ar' ? 'primary' : 'secondary'} onClick={() => { if (lang !== 'ar') toggleLanguage(); }}>
                      العربية
                    </Button>
                    <Button variant={lang === 'en' ? 'primary' : 'secondary'} onClick={() => { if (lang !== 'en') toggleLanguage(); }}>
                      English
                    </Button>
                  </div>
                </div>
              )}
              {panel === 'workspace' && <WorkspaceRestoreSettings />}
              {panel === 'quranOnline' && <QuranOnlineSettings />}
              {panel === 'quranBooks' && <div className="h-[65dvh] flex flex-col"><QuranBooks /></div>}
              {panel === 'features' && <FeaturesSettings />}
              {panel === 'dictionaries' && <Dictionaries open />}
              {panel === 'dataExport' && <ExportData />}
              {panel === 'searchProviders' && <SearchProviderSettings />}
              {panel === 'srsRollover' && <SrsRolloverPreference />}
              {panel === 'advanced' && <AdvancedSettings />}
              {panel === 'browserExtensions' && <BrowserExtensionsSettings />}
              {panel === 'saving' && <SaveSettings />}
              {panel === 'rhythm' && <StudyRhythmSettings />}
              {panel === 'packs' && <PackStatus />}
              {panel === 'folder' && (
                <div className="space-y-4">
                  <p className="text-sm leading-loose">{t('firstRunFolderHint')}</p>
                  <p dir="auto" className="break-all">{folder}</p>
                  <Button variant="secondary" onClick={() => void chooseFolder()}>{t('settingFolder')}</Button>
                </div>
              )}
              {panel === 'reader' && <p className="leading-loose">{t('settingsReaderRequired')}</p>}
              {panel === 'todayHadithSharh' && <PreferenceToggle settingKey={TODAY_HADITH_SHARH_KEY} fallback />}
              {panel === 'todayHadithSharhGrouped' && <PreferenceToggle settingKey={TODAY_HADITH_SHARH_GROUPED_KEY} fallback={false} />}
              {panel === 'bookFinished' && <PreferenceToggle settingKey="revision.finishedPrompt" fallback />}
              {panel === 'honorifics' && <PreferenceToggle settingKey="notes.honorifics.autoExpand.v1" fallback />}
              {panel === 'quoteInline' && <PreferenceToggle settingKey="notes.quoteInline.v1" fallback={false} />}
              {panel === 'questions' && <PreferenceToggle settingKey="knowledge.questions.enabled" fallback={false} />}
              {panel === 'rss' && <PreferenceToggle settingKey="rss.notify.v1" fallback={false} />}
              {panel === 'feedCleanup' && <FeedCleanupSettings />}
              {panel === 'feedReaderBlur' && <FeedReaderBlurSettings />}
              {panel === 'feedRssHub' && <FeedRssHubSettings />}
              {panel === 'feedSourceList' && <FeedSourceListSettings />}
              {panel === 'modestyFilter' && <ModestyFilterSettings />}
              {panel === 'appStorage' && <AppStorageSettings />}
              {panel === 'notifications' && <NotificationPrefs />}
              {panel === 'prayer' && (athan?.snapshot ? <Prayer athan={athan} /> : <p role="status">{t('loading')}</p>)}
            </Modal>
          )}
        </React.Suspense>
      </main>
    </div>
  );
}
