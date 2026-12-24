# The old guides, kept as they were (KEY-793, 2026-12-24)

Two guides were taken out of BagLib when the guided tours of KEY-794 and "Your first book" of KEY-798 took their place. The user asked
to keep the exact code, so it can come back, without the app carrying code that never runs.

| Guide | What it did | Tasks |
| --- | --- | --- |
| Setup and intro | Eight steps on the first start: welcome, language, folder, packs, import, and three moving pictures (day, read, remember) | KEY-669 |
| Screen guides | One to three cards the first time a screen opened, with "Show me around again" in Settings | KEY-670 |

## What is here

- `code/`: whole files, in the same folders as in the project, exactly as in commit `016ef520`.
- `pieces/strings-en.txt`, `pieces/strings-ar.txt`: their 101 lines of words in each language.
- `pieces/ui-motion-lines-100-351.css`: their 252 lines of styles from `src/renderer/app/ui-motion.css`.

Nothing here is built, checked, tested or shipped: the folder is outside `src/`, ESLint ignores it, Tailwind does not read it, and the
installer does not take `docs/`.

## Bringing them back

The easy way is Git, because commit `016ef520` has everything in place:

1. `git checkout 016ef520 -- src/renderer/components/layout/FirstRunGuide.tsx src/renderer/components/layout/OnboardingTourStages.tsx src/renderer/components/layout/ScreenGuide.tsx tests/ui/onboarding.test.ts tests/ui/screen-guides.test.ts scripts/onboarding-live scripts/key670-screen-guides-live`
   (or copy the same files from `code/`).
2. `src/shared/onboarding.ts` is now used by the new tours. Add the old exports back beside the new ones; do not overwrite the file.
   Both save under the setting `onboarding.v1`. The new code keeps the old `guides` field, so who has seen what is still known.
3. Put the lines of `pieces/strings-*.txt` back into `src/renderer/locales/en.ts` and `ar.ts`. Five are still there
   (`firstRunPacksHint`, `firstRunPacksPresent`, `firstRunPacksMissing`, `firstRunPacksUnknown`, `firstRunFolderHint`): skip those.
4. Append `pieces/ui-motion-lines-100-351.css` to `src/renderer/app/ui-motion.css`.
5. In `src/renderer/components/layout/AppLayout.tsx`, import both and put `<FirstRunGuide ready={!showSplash} />` and
   `<ScreenGuideHost ready={!showSplash} />` where `<TourHost ready={!showSplash} />` is. Take `TourHost` out, or the two welcomes will meet.
6. In `settings-directory-model.ts` add the entry `screenGuides` back, and its action in `SettingsDirectory.tsx`
   (`git show 016ef520:src/renderer/components/layout/SettingsDirectory.tsx`). `PackStatus` moved to its own file, `PackStatus.tsx`.
7. The events `baglib:first-run` and `baglib:replay-tour` are used by the new tours with the same names. `baglib:show-screen-guide` is free.
8. In `eslint.config.mjs`, add `src/renderer/components/layout/FirstRunGuide.tsx` back to the list that has `TourHost.tsx`.
9. `npm run build:renderer`, both type checks and `node scripts/test-runner.js tests/ui/onboarding.test.ts tests/ui/screen-guides.test.ts`.
