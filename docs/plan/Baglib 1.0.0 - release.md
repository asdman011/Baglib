# Baglib 1.0.0

Setup built on 30 December 2026: `release/version-one/Baglib Setup 1.0.0.exe` (local, never in Git). Windows only.

## What a user gets

| | |
| --- | --- |
| Download | 1.05 GB |
| Installed | 2.57 GB: PDF tools and text recognition 1.2, app 0.7, Sunnah 0.34, Quran 0.24, the rest is small; poetry takes about 190 MB more once it is unpacked |
| Free space | about 3 GB, or 4 GB with the setup file on the same drive |
| Sunnah | Sahih al-Bukhari and Sahih Muslim |
| Poetry | the Mu'allaqat, pre-Islamic, Umayyad and Abbasid poems |
| Quran | everything: translations, tafsirs, ayah themes and the rest |
| Text recognition | Waraqa for Arabic, Tesseract with OCRmyPDF |
| "Coming soon" in the app | the other hadith books, the other eras of poetry, speech to text |

What is trimmed is listed in `assets/installer/edition.json`. It concerns the setup only: a development run keeps everything.

## Updating

By hand: download the new setup and run it over the old one. The user's work stays, because it is kept apart from the app. Seamless updates are considered in KEY-983.

## Building it again

1. Change the version in `package.json` and `package-lock.json`.
2. `npm run package`: it builds the app, packs the data and makes the setup. Building the setup needs the user's yes.
3. Check it on a trial with its own app id, never the real one: `scripts/setup-check/run.mjs` (34 checks for each language), `scripts/setup-check/update.mjs` (the user's work stays after an update), `scripts/key230-packaged-tools` and `scripts/key591-packaged-smoke`.

## Checked

Installing, updating from a copy numbered 0.2.0, uninstalling; 34 of 34 checks in Arabic and English; reading a PDF, a PDF tool, a page to PDF, text recognition.

## Not checked

- The setup's own windows clicked by hand, in both languages.
- A computer that never had Baglib.
- An update from an older setup of December.
- Real accounts: cloud backup, Coursera, AI services. The Microsoft and Dropbox sign-ins are not set up yet (KEY-64).
- Listening: read aloud (KEY-155), the athan, playing from a word in the Quran (KEY-487).

## Known in this version

- Windows warns about an unknown publisher: the setup has no signing certificate.
- Some Arabic screens still show Western digits.
- The assistant's button can cover the quick note's button on Home and in the Quran text (QRN-21).
- The name is written "Baglib" in most places and "BagLib" in a few (FND-10, the user decides).

## Before giving it to the public

These tasks were written for the release and are still open: the privacy policy (KEY-709), the check of outside projects (KEY-708) and of imported texts (KEY-710), the book search sources (KEY-711), and the notices and source offer for the GPL and AGPL tools inside the setup (KEY-230, `docs/pdf-workstation-setup.md`).

## Later

New ideas: Jira, epic KEY-655, label `phase-2`. Open design suggestions: `node docs/design/tools/design.mjs` and `docs/design/`.
