# Dataset delivery plan for installed builds

Status: plan only, 2026-11-01, revised the same day. Nothing here is implemented. No data was downloaded to write it.

The user confirmed that each dataset owner has authorized them to do whatever they want with the data. Rights are not a constraint on this plan, and this supersedes earlier "do not bundle" notes, including the one in `QuranLab-Hadith.md`.

## Recommendation

Ship Quran basic packs and the Sunnah database inside the installer, so both work offline from first launch. Ship poetry as a prebuilt optional pack, because adding it risks the installer's size limit.

| Dataset | Raw size | Compressed | Delivery |
| --- | --- | --- | --- |
| Quran basic packs | about 290 MB | about 290 MB, already zipped | In the installer |
| Sunnah merged database | 1.56 GB | about 320 MB | In the installer |
| Poetry database | 1.6 GB | about 440 MB | Optional prebuilt pack |
| Quran recitation audio | 3.9 GB | not measured | Stays an in-app download |

The compressed Sunnah and poetry figures are gzip estimates from each file's first 300 MB (21% and 27%). "Basic packs" is read here as every local QUL resource except recitation audio.

The Itqan Sunnah file (941 MB) does not ship, because the merged file takes priority over it at lookup.

## Why poetry is separate

- NSIS installers have a size limit near 2 GB. The first real installer, with the app and engine tools, is 668 MB.
- Adding Quran and Sunnah gives an estimated 1.3 GB. Adding poetry too gives about 1.7 GB, which would fit. That is an estimate, so confirm it with a real build before relying on it.
- Today poetry downloads 277 MB and builds locally, which needs `pyarrow` in the bundled Python. A prebuilt database needs neither, so the Python bundle stays smaller and install takes less time.
- If the first build shows that everything fits, poetry can move into the installer.

## Installed disk use

About 3.4 GB is added if all three datasets are installed: 0.3 GB Quran, 1.56 GB Sunnah and 1.6 GB poetry.

## Verified code gaps

- Sunnah reads from `<userData>/sunnah` only when packaged, so it needs a resources path.
- Quran's `localResourcePackage` returns null when packaged, so bundled packs need a packaged path and an install step.
- `suppliedAudioPath` uses `app.getAppPath()/repos`, which does not exist when packaged.
- Poetry's database opens from `<userData>/partitions`, so a prebuilt file must be placed there.

## Decisions for the user

None open. The user chose on 2026-11-01 to keep the poetry pack local for now: it is not hosted anywhere, and the app imports it from a local file. Online hosting can be revisited later.

## Implementation tasks

Tracked in Jira as KEY-264 to KEY-267.

## Packaged acceptance test

On a clean profile with development paths hidden and networking off, in Arabic RTL and English LTR:

1. Quran reads with the basic packs immediately.
2. Sunnah search, chapters and research panels work immediately.
3. Poetry shows a clear offer. The local pack imports, reports progress, survives cancel and retry, and searches.
4. Failures and low disk space give localized errors and leave no partial data.
5. Canonical text matches source hashes after install.
6. Installer size is recorded, and the installer completes on a clean Windows profile.
