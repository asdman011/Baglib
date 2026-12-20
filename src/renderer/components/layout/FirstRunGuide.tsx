'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { useWorkspace, useThemeLanguage } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { getQuranReaderCatalog } from '../../utils/quran-catalog';
import { Button, Modal } from '../ui';
import {
  ONBOARDING_KEY,
  getOnboardingSteps,
  nextOnboardingPreferences,
  parseOnboardingPreferences,
  resolveOnboardingArrowDelta,
  shouldShowOnboardingOnStartup,
  type OnboardingMode,
  type OnboardingPreferences,
} from '../../../shared/onboarding';
import {
  OnboardingDayStage,
  OnboardingReadStage,
  OnboardingRememberStage,
  OnboardingWelcomeStage,
} from './OnboardingTourStages';

export { ONBOARDING_KEY, type OnboardingPreferences };

export function PackStatus() {
  const { t } = useThemeLanguage();
  const quranEnabled = useAddonEnabled('quran');
  const sunnahEnabled = useAddonEnabled('sunnah');
  const poetryEnabled = useAddonEnabled('poetry');
  const [status, setStatus] = useState<('loading' | 'firstRunPresent' | 'firstRunMissing' | 'firstRunUnknown')[]>(['loading', 'loading', 'loading']);
  useEffect(() => {
    let alive = true;
    const checks: Array<{ enabled: boolean; run: () => Promise<boolean> }> = [
      {
        enabled: quranEnabled,
        run: async () => {
          const result = await getQuranReaderCatalog({ quranEnabled: true });
          if (!result || !result.ok) throw new Error();
          return result.data.sources.length > 0;
        },
      },
      {
        enabled: sunnahEnabled,
        run: async () => {
          const result = await window.electronAPI.sunnah.catalog();
          if (!result.ok) throw new Error();
          return !!result.data?.hadithCount;
        },
      },
      {
        enabled: poetryEnabled,
        run: async () => {
          const result = await window.electronAPI.poetry.status();
          if (!result.ok) throw new Error();
          return result.data.phase === 'ready';
        },
      },
    ];
    checks.forEach(({ enabled, run }, index) => {
      if (!enabled) {
        setStatus(current => current.map((value, i) => i === index ? 'firstRunUnknown' : value));
        return;
      }
      void run().then(present => {
        if (alive) setStatus(current => current.map((value, i) => i === index ? present ? 'firstRunPresent' : 'firstRunMissing' : value));
      }, () => { if (alive) setStatus(current => current.map((value, i) => i === index ? 'firstRunUnknown' : value)); });
    });
    return () => { alive = false; };
  }, [quranEnabled, sunnahEnabled, poetryEnabled]);
  return <div data-pack-status className="space-y-3">
    <p className="text-sm leading-loose text-muted">{t('firstRunPacksHint')}</p>
    <dl className="space-y-3">{(['navQuran', 'navSunnah', 'navBayan'] as const).map((label, index) => <div key={label} className="flex flex-wrap justify-between gap-2 rounded-xl border border-subtle p-3"><dt>{t(label)}</dt><dd role="status">{t(status[index])}</dd></div>)}</dl>
  </div>;
}

export function FirstRunGuide({ ready }: { ready: boolean }) {
  const {
    t,
    dir,
    theme,
    lang,
    toggleTheme,
    toggleLanguage,
    setViewMode,
    setDroppedImportPaths,
    setIsImportWizardOpen,
    setIsSupportSheetOpen,
  } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<OnboardingMode>('full');
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');
  const [preferences, setPreferences] = useState<OnboardingPreferences>({ seen: false });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const steps = getOnboardingSteps(mode);
  const currentStep = steps[Math.min(stepIndex, steps.length - 1)] ?? steps[0];
  const isLastStep = stepIndex >= steps.length - 1;

  useEffect(() => {
    if (!ready) return;
    // The renderer can also load in a plain browser tab (the dev server), where there is no BagLib bridge: no guide.
    const settings = window.electronAPI?.settings;
    if (!settings) return;
    let alive = true;
    void settings.get(ONBOARDING_KEY).then(value => {
      if (!alive) return;
      const saved = parseOnboardingPreferences(value);
      setPreferences(saved);
      const startupMode = shouldShowOnboardingOnStartup(value);
      if (startupMode) {
        setMode(startupMode);
        setStepIndex(0);
        setDirection('forward');
        setOpen(true);
      } else {
        setOpen(false);
      }
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [ready]);

  useEffect(() => {
    const reopenSetup = () => {
      setMode('setup');
      setStepIndex(0);
      setDirection('forward');
      setFailed(false);
      setOpen(true);
      setIsSupportSheetOpen(false);
    };
    const reopenTour = () => {
      setMode('tour');
      setStepIndex(0);
      setDirection('forward');
      setFailed(false);
      setOpen(true);
      setIsSupportSheetOpen(false);
    };
    window.addEventListener('baglib:first-run', reopenSetup);
    window.addEventListener('baglib:replay-tour', reopenTour);
    return () => {
      window.removeEventListener('baglib:first-run', reopenSetup);
      window.removeEventListener('baglib:replay-tour', reopenTour);
    };
  }, [setIsSupportSheetOpen]);

  const goStep = useCallback((delta: -1 | 1) => {
    setStepIndex(current => {
      const next = current + delta;
      if (next < 0 || next >= steps.length) return current;
      setDirection(delta > 0 ? 'forward' : 'backward');
      return next;
    });
  }, [steps.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      const delta = resolveOnboardingArrowDelta(event.key, dir);
      if (delta === 0) return;
      event.preventDefault();
      goStep(delta);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, dir, goStep]);

  const finish = async (options?: { importBooks?: boolean; openToday?: boolean }) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const next = nextOnboardingPreferences(preferences, mode);
      const saved = await window.electronAPI.settings.set(ONBOARDING_KEY, next);
      if (saved !== true) throw new Error();
      setPreferences(next);
      setOpen(false);
      if (options?.importBooks) {
        setViewMode('library');
        setDroppedImportPaths(next.libraryFolder ? [next.libraryFolder] : []);
        setIsImportWizardOpen(true);
      } else if (options?.openToday) {
        setViewMode('dashboard');
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const chooseFolder = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const folder = await window.electronAPI.openDirectoryDialog();
      if (folder) {
        const next = { ...preferences, libraryFolder: folder };
        if (await window.electronAPI.settings.set(ONBOARDING_KEY, next) !== true) throw new Error();
        setPreferences(next);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const progressLabel = t('onboardingStepProgress')
    .replace('{current}', String(stepIndex + 1))
    .replace('{total}', String(steps.length));

  const nextButtonLabel = (() => {
    if (currentStep === 'welcome') return t('onboardingStart');
    if (isLastStep) {
      return currentStep === 'intro-remember' ? t('onboardingOpenToday') : t('firstRunFinish');
    }
    return t('firstRunNext');
  })();

  const handlePrimaryNext = () => {
    if (!isLastStep) {
      goStep(1);
      return;
    }
    void finish({ openToday: currentStep === 'intro-remember' });
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) void finish(); }}
      size="lg"
      title={t(mode === 'tour' ? 'onboardingTourTitle' : 'firstRunTitle')}
    >
      <div
        data-first-run
        data-first-run-mode={mode}
        data-first-run-step={stepIndex}
        data-first-run-step-id={currentStep}
        className="space-y-5 text-start leading-loose"
      >
        <div
          role="group"
          aria-label={progressLabel}
          className="flex items-center justify-center gap-2 pt-1"
          data-onboarding-dots
        >
          {steps.map((id, index) => (
            <span
              key={id}
              data-onboarding-dot={index}
              data-active={index === stepIndex ? 'true' : undefined}
              aria-current={index === stepIndex ? 'step' : undefined}
              className={`h-2 rounded-full transition-all ${
                index === stepIndex
                  ? 'w-6 bg-primary'
                  : index < stepIndex
                    ? 'w-2 bg-primary/45'
                    : 'w-2 bg-border'
              }`}
            />
          ))}
        </div>

        <div
          key={`${mode}-${currentStep}`}
          className={`onboarding-stage ${direction === 'forward' ? 'onboarding-stage-forward' : 'onboarding-stage-backward'}`}
        >
          {currentStep === 'welcome' && <OnboardingWelcomeStage t={t} />}

          {currentStep === 'language' && (
            <div className="space-y-4">
              <h3 className="font-display text-lg font-semibold text-text">{t('settingLanguage')}</h3>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-canvas px-4 py-3">
                <span>{t('settingLanguage')}</span>
                <Button variant="secondary" data-guide-language onClick={toggleLanguage}>
                  {t(lang === 'ar' ? 'bayanArabic' : 'bayanEnglish')}
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-canvas px-4 py-3">
                <span>{t('settingTheme')}</span>
                <Button variant="secondary" data-guide-theme onClick={toggleTheme}>
                  {t(theme === 'dark' ? 'themeDark' : 'themeLight')}
                </Button>
              </div>
            </div>
          )}

          {currentStep === 'folder' && (
            <div className="space-y-3">
              <h3 className="font-display text-lg font-semibold text-text">{t('settingFolder')}</h3>
              <p className="text-sm text-muted">{t('firstRunFolderHint')}</p>
              {preferences.libraryFolder && (
                <p dir="auto" className="break-all rounded-lg border border-subtle bg-canvas px-3 py-2 text-sm">
                  {preferences.libraryFolder}
                </p>
              )}
              <Button variant="secondary" data-guide-folder disabled={busy} onClick={() => void chooseFolder()}>
                {t('settingFolder')}
              </Button>
            </div>
          )}

          {currentStep === 'packs' && (
            <div className="space-y-3">
              <h3 className="font-display text-lg font-semibold text-text">{t('settingPacks')}</h3>
              <PackStatus />
            </div>
          )}

          {currentStep === 'import' && (
            <div className="space-y-4">
              <h3 className="font-display text-lg font-semibold text-text">{t('firstRunImport')}</h3>
              <p className="text-sm text-muted">{t('settingsLibraryHint')}</p>
              <div className="flex flex-col items-start gap-2 pt-1">
                <Button
                  data-guide-import
                  disabled={busy}
                  onClick={() => void finish({ importBooks: true })}
                  className="w-full sm:w-auto px-6 py-3 text-base"
                >
                  {t('onboardingImportBooks')}
                </Button>
                <p className="text-xs text-muted">{t('onboardingImportSkipHint')}</p>
              </div>
            </div>
          )}

          {currentStep === 'intro-day' && <OnboardingDayStage t={t} dir={dir} />}
          {currentStep === 'intro-read' && <OnboardingReadStage t={t} dir={dir} />}
          {currentStep === 'intro-remember' && <OnboardingRememberStage t={t} dir={dir} />}
        </div>

        {failed && <p role="alert" className="text-sm text-danger">{t('studyActionFailed')}</p>}

        <div className="flex flex-wrap items-center gap-2 border-t border-subtle pt-4">
          <Button variant="ghost" data-guide-skip disabled={busy} onClick={() => void finish()}>
            {t('firstRunSkip')}
          </Button>
          <div className="ms-auto flex flex-wrap gap-2">
            {stepIndex > 0 && (
              <Button variant="secondary" data-guide-back disabled={busy} onClick={() => goStep(-1)}>
                {t('firstRunBack')}
              </Button>
            )}
            <Button
              data-guide-next
              data-guide-open-today={currentStep === 'intro-remember' ? 'true' : undefined}
              disabled={busy}
              onClick={handlePrimaryNext}
            >
              {nextButtonLabel}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
