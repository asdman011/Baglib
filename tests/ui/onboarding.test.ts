import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import {
  FULL_ONBOARDING_STEPS,
  ONBOARDING_KEY,
  SETUP_ONBOARDING_STEPS,
  TOUR_ONBOARDING_STEPS,
  getOnboardingSteps,
  nextOnboardingPreferences,
  parseOnboardingPreferences,
  resolveOnboardingArrowDelta,
  shouldShowOnboardingOnStartup,
  type OnboardingPreferences,
} from '../../src/shared/onboarding';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { FirstRunGuide } from '../../src/renderer/components/layout/FirstRunGuide';
import { translations, type TranslationKey } from '../../src/renderer/translations';

const ONBOARDING_TRANSLATION_KEYS: readonly TranslationKey[] = [
  'settingReplayTour',
  'settingReplayTourDescription',
  'settingRunSetupAgain',
  'onboardingTourTitle',
  'onboardingWelcomeHeading',
  'onboardingWelcomeTagline',
  'onboardingStart',
  'onboardingStepProgress',
  'onboardingImportBooks',
  'onboardingImportSkipHint',
  'onboardingOpenToday',
  'onboardingDayTitle',
  'onboardingDayBody',
  'onboardingNodeToday',
  'onboardingNodeTodaySub',
  'onboardingNodeRead',
  'onboardingNodeHighlight',
  'onboardingNodeReview',
  'onboardingReadTitle',
  'onboardingReadBody',
  'onboardingSampleLine',
  'onboardingMakeCard',
  'onboardingCardSavedLabel',
  'onboardingRememberTitle',
  'onboardingRememberBody',
  'onboardingCardFront',
  'onboardingCardBack',
  'onboardingGoodLabel',
  'onboardingTimelineToday',
  'onboardingTimelineDays4',
  'onboardingTimelineDays12',
  'onboardingLocalPrivacyNote',
];

test('onboarding flag logic: new user sees full flow, existing user does not see intro, finish/skip never returns', () => {
  assert.equal(shouldShowOnboardingOnStartup(undefined), 'full');
  assert.equal(shouldShowOnboardingOnStartup(null), 'full');
  assert.equal(shouldShowOnboardingOnStartup({ seen: false }), 'full');

  // Existing user who already finished setup before KEY-669 must NOT see the intro on next start.
  assert.equal(shouldShowOnboardingOnStartup({ seen: true }), null);
  assert.equal(shouldShowOnboardingOnStartup({ seen: true, libraryFolder: '/books' }), null);

  // Finishing or skipping full flow sets both seen and introDone so it never returns.
  const afterFull = nextOnboardingPreferences({ seen: false, libraryFolder: '/my-books' }, 'full');
  assert.deepEqual(afterFull, { seen: true, introDone: true, libraryFolder: '/my-books' });
  assert.equal(shouldShowOnboardingOnStartup(afterFull), null);

  // Replaying tour sets introDone without clobbering seen or libraryFolder.
  const afterTour = nextOnboardingPreferences({ seen: true, libraryFolder: '/my-books' }, 'tour');
  assert.deepEqual(afterTour, { seen: true, introDone: true, libraryFolder: '/my-books' });
  assert.equal(shouldShowOnboardingOnStartup(afterTour), null);

  // Re-running setup keeps introDone and libraryFolder intact.
  const afterSetup = nextOnboardingPreferences({ seen: true, introDone: true, libraryFolder: '/my-books' }, 'setup');
  assert.deepEqual(afterSetup, { seen: true, introDone: true, libraryFolder: '/my-books' });
  assert.equal(shouldShowOnboardingOnStartup(afterSetup), null);

  // Parsing ignores invalid shapes gracefully.
  assert.deepEqual(parseOnboardingPreferences('bad'), { seen: false });
  assert.deepEqual(parseOnboardingPreferences({ seen: true, introDone: false, libraryFolder: '  ' }), {
    seen: true,
    introDone: false,
  });
});

test('onboarding step lists match full, setup, and tour modes', () => {
  assert.deepEqual(getOnboardingSteps('full'), FULL_ONBOARDING_STEPS);
  assert.equal(FULL_ONBOARDING_STEPS[0], 'welcome');
  assert.equal(FULL_ONBOARDING_STEPS[4], 'import');
  assert.deepEqual(FULL_ONBOARDING_STEPS.slice(5), TOUR_ONBOARDING_STEPS);

  assert.deepEqual(getOnboardingSteps('setup'), SETUP_ONBOARDING_STEPS);
  assert.equal(SETUP_ONBOARDING_STEPS.length, 4);

  assert.deepEqual(getOnboardingSteps('tour'), TOUR_ONBOARDING_STEPS);
  assert.deepEqual(TOUR_ONBOARDING_STEPS, ['intro-day', 'intro-read', 'intro-remember']);
});

test('arrow key navigation mirrors in RTL', () => {
  assert.equal(resolveOnboardingArrowDelta('ArrowRight', 'ltr'), 1);
  assert.equal(resolveOnboardingArrowDelta('ArrowLeft', 'ltr'), -1);
  assert.equal(resolveOnboardingArrowDelta('ArrowLeft', 'rtl'), 1);
  assert.equal(resolveOnboardingArrowDelta('ArrowRight', 'rtl'), -1);
  assert.equal(resolveOnboardingArrowDelta('Enter', 'ltr'), 0);
});

test('every new onboarding translation key exists in both Arabic and English', () => {
  for (const key of ONBOARDING_TRANSLATION_KEYS) {
    assert.ok(typeof translations.ar[key] === 'string' && translations.ar[key].trim().length > 0, `ar missing ${key}`);
    assert.ok(typeof translations.en[key] === 'string' && translations.en[key].trim().length > 0, `en missing ${key}`);
    assert.match(translations.ar[key], /[\u0600-\u06ff]/, `ar ${key} should contain Arabic text`);
  }
});

async function withOnboardingDom(
  initialPrefs: OnboardingPreferences | undefined,
  run: (ctx: {
    window: ReturnType<typeof parseHTML>['window'];
    getWorkspace: () => ReturnType<typeof useWorkspace>;
    getSavedPrefs: () => OnboardingPreferences | undefined;
  }) => Promise<void>,
) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const previous = new Map(
    ['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT', 'HTMLElement', 'getComputedStyle'].map(key => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: window.HTMLElement,
    getComputedStyle: () => ({ position: 'static', visibility: 'visible', zIndex: '0' }),
  })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const previousAPI = Object.getOwnPropertyDescriptor(window, 'electronAPI');
  let stored: OnboardingPreferences | undefined = initialPrefs;
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      settings: {
        get: async (key: string) => (key === ONBOARDING_KEY ? stored : undefined),
        set: async (key: string, value: OnboardingPreferences) => {
          if (key === ONBOARDING_KEY) stored = value;
          return true;
        },
      },
      sunnah: { catalog: async () => ({ ok: true, data: { hadithCount: 40 } }) },
      poetry: { status: async () => ({ ok: true, data: { phase: 'ready' } }) },
      openDirectoryDialog: async () => null,
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
    },
  });
  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement('div', { dir: workspace.dir }, createElement(FirstRunGuide, { ready: true }));
  }
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
    await act(async () => new Promise(resolve => setTimeout(resolve, 25)));
    await run({ window, getWorkspace: () => workspace, getSavedPrefs: () => stored });
  } finally {
    await act(async () => root.unmount());
    if (previousAPI) Object.defineProperty(window, 'electronAPI', previousAPI);
    else Reflect.deleteProperty(window, 'electronAPI');
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

test('FirstRunGuide: new user walks welcome -> setup -> 3 intro screens -> Open Today, then does not return', async () => {
  await withOnboardingDom(undefined, async ({ window, getWorkspace, getSavedPrefs }) => {
    const dialog = () => window.document.querySelector('[data-first-run]');
    assert.ok(dialog(), 'new user should see onboarding');
    assert.equal(dialog()!.getAttribute('data-first-run-mode'), 'full');
    assert.equal(dialog()!.getAttribute('data-first-run-step-id'), 'welcome');
    assert.equal(window.document.querySelectorAll('[data-onboarding-dot]').length, 8);

    // Walk all 7 next clicks to reach intro-remember.
    const expectedIds = ['language', 'folder', 'packs', 'import', 'intro-day', 'intro-read', 'intro-remember'];
    for (const expectedId of expectedIds) {
      const nextBtn = window.document.querySelector<HTMLButtonElement>('[data-guide-next]')!;
      await act(async () => nextBtn.click());
      assert.equal(dialog()!.getAttribute('data-first-run-step-id'), expectedId);
    }

    // Final button is Open Today.
    const openTodayBtn = window.document.querySelector<HTMLButtonElement>('[data-guide-open-today="true"]')!;
    assert.ok(openTodayBtn, 'final intro screen should show Open Today');
    await act(async () => openTodayBtn.click());
    await act(async () => new Promise(resolve => setTimeout(resolve, 15)));

    assert.equal(dialog(), null, 'dialog should close after Open Today');
    assert.equal(getWorkspace().viewMode, 'dashboard');
    assert.equal(getSavedPrefs()?.seen, true);
    assert.equal(getSavedPrefs()?.introDone, true);
    assert.equal(shouldShowOnboardingOnStartup(getSavedPrefs()), null);
  });
});

test('FirstRunGuide: existing user with setup done does not see onboarding; Replay the tour opens intro only', async () => {
  await withOnboardingDom({ seen: true }, async ({ window, getSavedPrefs }) => {
    assert.equal(window.document.querySelector('[data-first-run]'), null, 'existing user must not see intro on startup');

    // Replay the tour opens only the 3 intro screens.
    await act(async () => {
      window.dispatchEvent(new window.Event('baglib:replay-tour'));
    });
    const dialog = window.document.querySelector('[data-first-run]');
    assert.ok(dialog, 'replay tour should open onboarding dialog');
    assert.equal(dialog!.getAttribute('data-first-run-mode'), 'tour');
    assert.equal(dialog!.getAttribute('data-first-run-step-id'), 'intro-day');
    assert.equal(window.document.querySelectorAll('[data-onboarding-dot]').length, 3);

    // Skip immediately closes and records introDone without losing seen.
    const skipBtn = window.document.querySelector<HTMLButtonElement>('[data-guide-skip]')!;
    await act(async () => skipBtn.click());
    await act(async () => new Promise(resolve => setTimeout(resolve, 15)));
    assert.equal(window.document.querySelector('[data-first-run]'), null);
    assert.deepEqual(getSavedPrefs(), { seen: true, introDone: true });
  });
});
